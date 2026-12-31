package funds

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"strings"
	"time"
)

// Digest schedule slots in Beijing Time (UTC+8): 09:30 and 14:30 daily.
var digestSlotsCST = [][2]int{
	{9, 30},
	{14, 30},
}

func isEligibleLimitEvent(ev DetectedLimitEvent) bool {
	return ev.ChangeType != "added" && ev.ShareClass != "USD" && !strings.Contains(ev.RawStatus, "封闭")
}

// NextDigestTime returns the next scheduled Beijing-time digest slot strictly after now.
func NextDigestTime(now time.Time) time.Time {
	cst := now.In(beijingTZ)
	y, m, d := cst.Date()
	for _, slot := range digestSlotsCST {
		candidate := time.Date(y, m, d, slot[0], slot[1], 0, 0, beijingTZ)
		if cst.Before(candidate) {
			return candidate
		}
	}
	tomorrow := time.Date(y, m, d+1, digestSlotsCST[0][0], digestSlotsCST[0][1], 0, 0, beijingTZ)
	return tomorrow
}

type collapseKey struct {
	code   string
	direct bool
}

type collapseAccumulator struct {
	first DetectedLimitEvent
	last  DetectedLimitEvent
	count int
}

// CollapseLimitEvents folds multiple events for the same fund & channel within a digest
// window into a single net change, dropping pairs that revert back to their starting state.
func CollapseLimitEvents(events []DetectedLimitEvent) []DetectedLimitEvent {
	order := make([]collapseKey, 0, len(events))
	acc := make(map[collapseKey]*collapseAccumulator, len(events))
	for _, ev := range events {
		if !isEligibleLimitEvent(ev) {
			continue
		}
		key := collapseKey{
			code:   ev.Code,
			direct: strings.HasPrefix(ev.ChangeType, "direct_"),
		}
		item, exists := acc[key]
		if !exists {
			order = append(order, key)
			acc[key] = &collapseAccumulator{first: ev, last: ev, count: 1}
			continue
		}
		item.last = ev
		item.count++
	}

	out := make([]DetectedLimitEvent, 0, len(order))
	for _, key := range order {
		item := acc[key]
		if item.count == 1 {
			out = append(out, item.first)
			continue
		}

		merged := item.last
		merged.PrevStatus = item.first.PrevStatus
		merged.PrevLimit = cloneFloat(item.first.PrevLimit)
		merged.NewStatus = item.last.NewStatus
		merged.NewLimit = cloneFloat(item.last.NewLimit)

		var changeType string
		var changed bool
		if key.direct {
			changeType, changed = ClassifyDirectLimitChange(merged.PrevLimit, merged.NewLimit)
		} else {
			changeType, changed = ClassifyLimitChange(merged.PrevStatus, merged.PrevLimit, merged.NewStatus, merged.NewLimit)
		}
		if !changed {
			continue
		}
		merged.ChangeType = changeType
		out = append(out, merged)
	}
	return out
}

// EnqueueLimitEvents persists eligible detected limit events into fund_digest_queue
// so they can be collapsed and delivered at the next scheduled digest window.
func (s *SubscriptionService) EnqueueLimitEvents(ctx context.Context, events []DetectedLimitEvent) {
	if !s.Enabled() {
		return
	}
	var eligible []DetectedLimitEvent
	for _, ev := range events {
		if isEligibleLimitEvent(ev) {
			eligible = append(eligible, ev)
		}
	}
	if len(eligible) == 0 {
		return
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		log.Printf("[subscriptions] begin enqueue digest tx: %v", err)
		return
	}
	defer tx.Rollback()

	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO fund_digest_queue (
			event_id, code, fund_name, prev_status, new_status,
			prev_limit, new_limit, change_type, limit_channel,
			detected_at, index_type, share_class, raw_status
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`)
	if err != nil {
		log.Printf("[subscriptions] prepare enqueue digest: %v", err)
		return
	}
	defer stmt.Close()

	for _, ev := range eligible {
		if _, err := stmt.ExecContext(ctx,
			ev.ID, ev.Code, ev.FundName, ev.PrevStatus, ev.NewStatus,
			nullFloat(ev.PrevLimit), nullFloat(ev.NewLimit), ev.ChangeType, ev.LimitChannel,
			ev.DetectedAt, ev.IndexType, ev.ShareClass, ev.RawStatus,
		); err != nil {
			log.Printf("[subscriptions] enqueue digest event %s: %v", ev.Code, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		log.Printf("[subscriptions] commit enqueue digest: %v", err)
	}
}

func loadQueuedDigestEvents(ctx context.Context, q subscriptionQueryer) ([]DetectedLimitEvent, int64, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT id, event_id, code, fund_name, prev_status, new_status,
		       prev_limit, new_limit, change_type, limit_channel,
		       detected_at, index_type, share_class, raw_status
		FROM fund_digest_queue
		ORDER BY id ASC
	`)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var events []DetectedLimitEvent
	var maxQueueID int64
	for rows.Next() {
		var qID int64
		var ev DetectedLimitEvent
		var prevLimit, newLimit sql.NullFloat64
		if err := rows.Scan(
			&qID, &ev.ID, &ev.Code, &ev.FundName, &ev.PrevStatus, &ev.NewStatus,
			&prevLimit, &newLimit, &ev.ChangeType, &ev.LimitChannel,
			&ev.DetectedAt, &ev.IndexType, &ev.ShareClass, &ev.RawStatus,
		); err != nil {
			return nil, 0, err
		}
		ev.PrevLimit = toFloatPtr(prevLimit)
		ev.NewLimit = toFloatPtr(newLimit)
		maxQueueID = qID
		events = append(events, ev)
	}
	return events, maxQueueID, rows.Err()
}

// PendingDigestCount returns the number of net-changed events queued for the next digest.
func (s *SubscriptionService) PendingDigestCount(ctx context.Context) int {
	queued, _, err := loadQueuedDigestEvents(ctx, s.db)
	if err != nil || len(queued) == 0 {
		return 0
	}
	return len(CollapseLimitEvents(queued))
}

// PendingRetryCount counts recipients whose digest is awaiting delivery.
func (s *SubscriptionService) PendingRetryCount(ctx context.Context) int {
	var count int
	if err := s.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM fund_digest_deliveries").Scan(&count); err != nil {
		log.Printf("[subscriptions] count pending deliveries: %v", err)
	}
	return count
}

// FlushDigest transfers the queue to per-recipient deliveries before any SMTP I/O.
func (s *SubscriptionService) FlushDigest(ctx context.Context) {
	s.digestMu.Lock()
	defer s.digestMu.Unlock()
	if !s.Enabled() || ctx.Err() != nil {
		return
	}
	if err := s.materializeDigestDeliveries(ctx); err != nil {
		log.Printf("[subscriptions] prepare digest deliveries: %v", err)
		return
	}
	// A retry may be due at this slot even when there were no new events.
	s.deliverDueDigestDeliveries(ctx)
}

// RetryPendingDeliveries never consumes events queued for a future digest slot.
func (s *SubscriptionService) RetryPendingDeliveries(ctx context.Context) {
	s.digestMu.Lock()
	defer s.digestMu.Unlock()
	if s.Enabled() && ctx.Err() == nil {
		s.deliverDueDigestDeliveries(ctx)
	}
}

type digestDelivery struct {
	ID, SubscriberID int64
	EventsJSON       string
	Attempts         int
	CreatedAt        string
}

func loadExistingDeliveries(ctx context.Context, tx *sql.Tx) (map[int64]digestDelivery, error) {
	rows, err := tx.QueryContext(ctx, "SELECT id, subscriber_id, events_json FROM fund_digest_deliveries")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	existing := make(map[int64]digestDelivery)
	for rows.Next() {
		var row digestDelivery
		if err := rows.Scan(&row.ID, &row.SubscriberID, &row.EventsJSON); err != nil {
			return nil, err
		}
		existing[row.SubscriberID] = row
	}
	return existing, rows.Err()
}

func (s *SubscriptionService) materializeDigestDeliveries(ctx context.Context) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	queued, maxQueueID, err := loadQueuedDigestEvents(ctx, tx)
	if err != nil {
		return err
	}
	if len(queued) == 0 {
		return tx.Commit()
	}

	if collapsed := CollapseLimitEvents(queued); len(collapsed) > 0 {
		subs, err := loadSubscribers(ctx, tx, " WHERE active = 1 ORDER BY id ASC")
		if err != nil {
			return err
		}
		existing, err := loadExistingDeliveries(ctx, tx)
		if err != nil {
			return err
		}

		nowStr := timestamp(s.now())
		for _, sub := range subs {
			matched := matchSubscriberEvents(sub, collapsed)
			if len(matched) == 0 {
				continue
			}
			if err := mergeDigestDelivery(ctx, tx, sub.ID, existing[sub.ID], matched, nowStr); err != nil {
				return err
			}
		}
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM fund_digest_queue WHERE id <= ?", maxQueueID); err != nil {
		return err
	}
	return tx.Commit()
}

func (row digestDelivery) events() []DetectedLimitEvent {
	var events []DetectedLimitEvent
	if err := json.Unmarshal([]byte(row.EventsJSON), &events); err != nil {
		log.Printf("[subscriptions] invalid events for delivery %d: %v", row.ID, err)
		return nil
	}
	return events
}

func mergeDigestDelivery(ctx context.Context, tx *sql.Tx, subscriberID int64, row digestDelivery, matched []DetectedLimitEvent, nowStr string) error {
	if row.ID != 0 {
		matched = CollapseLimitEvents(append(row.events(), matched...))
		if len(matched) == 0 {
			_, err := tx.ExecContext(ctx, "DELETE FROM fund_digest_deliveries WHERE id = ?", row.ID)
			return err
		}
	}
	data, err := json.Marshal(matched)
	if err != nil {
		return err
	}
	if row.ID == 0 {
		_, err = tx.ExecContext(ctx, `INSERT INTO fund_digest_deliveries
			(subscriber_id, events_json, attempts, last_error, next_retry_at, created_at, updated_at)
			VALUES (?, ?, 0, '', ?, ?, ?)`, subscriberID, string(data), nowStr, nowStr, nowStr)
	} else {
		// New events make the delivery due now without resetting its expiry budget.
		_, err = tx.ExecContext(ctx, `UPDATE fund_digest_deliveries
			SET events_json = ?, next_retry_at = ?, updated_at = ? WHERE id = ?`,
			string(data), nowStr, nowStr, row.ID)
	}
	return err
}

func (s *SubscriptionService) loadDueDigestDeliveries(ctx context.Context) ([]digestDelivery, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, subscriber_id, events_json, attempts, created_at
		FROM fund_digest_deliveries WHERE next_retry_at <= ? ORDER BY id ASC`, timestamp(s.now()))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var due []digestDelivery
	for rows.Next() {
		var row digestDelivery
		if err := rows.Scan(&row.ID, &row.SubscriberID, &row.EventsJSON, &row.Attempts, &row.CreatedAt); err != nil {
			return nil, err
		}
		due = append(due, row)
	}
	return due, rows.Err()
}

func (s *SubscriptionService) deliverDueDigestDeliveries(ctx context.Context) {
	due, err := s.loadDueDigestDeliveries(ctx)
	if err != nil {
		log.Printf("[subscriptions] load due deliveries: %v", err)
		return
	}
	for _, row := range due {
		if ctx.Err() != nil {
			return
		}
		fresh, err := scanSubscriber(s.db.QueryRowContext(ctx, subscriberQuery+" WHERE id=?", row.SubscriberID))
		if errors.Is(err, sql.ErrNoRows) || (err == nil && !fresh.Active) {
			s.dropDigestDelivery(ctx, row.ID)
			continue
		}
		if err != nil {
			log.Printf("[subscriptions] reload subscriber %d: %v", row.SubscriberID, err)
			continue
		}
		matched := matchSubscriberEvents(fresh, row.events())
		if len(matched) == 0 {
			s.dropDigestDelivery(ctx, row.ID)
			continue
		}
		if err := s.sender.Send(ctx, s.alertMessage(fresh, matched)); err != nil {
			if ctx.Err() != nil {
				log.Printf("[subscriptions] digest delivery %d interrupted: %v", row.ID, ctx.Err())
				return
			}
			s.recordDigestFailure(ctx, row, err)
			continue
		}
		if err := s.completeDigestDelivery(ctx, row); err != nil {
			log.Printf("[subscriptions] record successful delivery %d: %v", row.ID, err)
		}
	}
}

func (s *SubscriptionService) dropDigestDelivery(ctx context.Context, id int64) {
	if _, err := s.db.ExecContext(ctx, "DELETE FROM fund_digest_deliveries WHERE id = ?", id); err != nil {
		log.Printf("[subscriptions] remove delivery %d: %v", id, err)
	}
}

func (s *SubscriptionService) completeDigestDelivery(ctx context.Context, row digestDelivery) error {
	// Once SMTP accepts the message, finish recording success even during shutdown.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "DELETE FROM fund_digest_deliveries WHERE id = ?", row.ID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE fund_subscribers SET last_notified_at = ? WHERE id = ?", timestamp(s.now()), row.SubscriberID); err != nil {
		return err
	}
	return tx.Commit()
}

const (
	maxDigestDeliveryAttempts = 8
	maxDigestDeliveryAge      = 72 * time.Hour
)

func nextDeliveryRetryTime(now time.Time, attempts int) time.Time {
	slot := NextDigestTime(now)
	delays := [...]time.Duration{2 * time.Minute, 5 * time.Minute, 10 * time.Minute}
	if attempts > 0 && attempts <= len(delays) {
		if retry := now.Add(delays[attempts-1]); retry.Before(slot) {
			return retry
		}
	}
	return slot
}

func (s *SubscriptionService) recordDigestFailure(ctx context.Context, row digestDelivery, sendErr error) {
	now := s.now()
	attempts := row.Attempts + 1
	created, err := time.Parse(time.RFC3339, row.CreatedAt)
	if attempts >= maxDigestDeliveryAttempts || (err == nil && now.Sub(created) >= maxDigestDeliveryAge) {
		log.Printf("[subscriptions] warning: dropping expired digest delivery %d (subscriber %d) after %d failures: %v",
			row.ID, row.SubscriberID, attempts, sendErr)
		s.dropDigestDelivery(ctx, row.ID)
		return
	}
	next := nextDeliveryRetryTime(now, attempts)
	log.Printf("[subscriptions] digest delivery %d (subscriber %d) failed (attempt %d/%d, retry at %s): %v",
		row.ID, row.SubscriberID, attempts, maxDigestDeliveryAttempts, next.In(beijingTZ).Format(time.DateTime), sendErr)
	message := []rune(sendErr.Error())
	if _, err := s.db.ExecContext(ctx, `UPDATE fund_digest_deliveries
		SET attempts = ?, last_error = ?, next_retry_at = ?, updated_at = ? WHERE id = ?`,
		attempts, string(message[:min(len(message), 300)]), timestamp(next), timestamp(now), row.ID); err != nil {
		log.Printf("[subscriptions] schedule retry for delivery %d: %v", row.ID, err)
	}
}

func (s *SubscriptionService) earliestDigestRetry(ctx context.Context) time.Time {
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT next_retry_at FROM fund_digest_deliveries
		ORDER BY next_retry_at, id LIMIT 1`).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return time.Time{}
	}
	if err != nil {
		log.Printf("[subscriptions] read next digest retry: %v", err)
		return time.Time{}
	}
	next, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		log.Printf("[subscriptions] invalid digest retry time: %v", err)
		return time.Time{}
	}
	return next
}

// StartDigestScheduler reserves queue consumption for the two Beijing-time slots.
// When a retry coincides with a slot, merge that slot's events before sending.
func (s *SubscriptionService) StartDigestScheduler(ctx context.Context) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)
		anchor := s.now()
		var lastRetry time.Time
		for ctx.Err() == nil {
			nextDigest := NextDigestTime(anchor)
			next := nextDigest
			var retry time.Time
			if s.Enabled() {
				retry = s.earliestDigestRetry(ctx)
			}
			if !retry.IsZero() && retry.Before(nextDigest) {
				next = retry
				// A database error can leave the same row due. Avoid a busy loop.
				if retry.Equal(lastRetry) {
					next = s.now().Add(time.Minute)
					if next.After(nextDigest) {
						next = nextDigest
					}
				}
			}
			log.Printf("[subscriptions] next QDII digest at %s, scheduler wake at %s",
				nextDigest.In(beijingTZ).Format(time.DateTime), next.In(beijingTZ).Format(time.DateTime))
			timer := time.NewTimer(max(0, next.Sub(s.now())))
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}

			runCtx, cancel := context.WithTimeout(ctx, 10*time.Minute)
			if next.Before(nextDigest) {
				lastRetry = retry
				s.RetryPendingDeliveries(runCtx)
				cancel()
				continue
			}
			s.FlushDigest(runCtx)
			cancel()
			lastRetry = time.Time{}
			anchor = s.now()
			// Advance past the fired slot so minor timer jitter never double-fires.
			if !anchor.After(nextDigest) {
				anchor = nextDigest.Add(time.Second)
			}
		}
	}()
	return done
}
