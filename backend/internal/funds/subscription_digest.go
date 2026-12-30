package funds

import (
	"context"
	"database/sql"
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

func (s *SubscriptionService) loadQueuedDigestEvents(ctx context.Context) ([]DetectedLimitEvent, int64, error) {
	rows, err := s.db.QueryContext(ctx, `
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
	queued, _, err := s.loadQueuedDigestEvents(ctx)
	if err != nil || len(queued) == 0 {
		return 0
	}
	return len(CollapseLimitEvents(queued))
}

// FlushDigest collapses all queued events into net changes, delivers digest emails to
// matching active subscribers, and clears the flushed queue entries.
func (s *SubscriptionService) FlushDigest(ctx context.Context) {
	if !s.Enabled() || ctx.Err() != nil {
		return
	}
	queued, maxQueueID, err := s.loadQueuedDigestEvents(ctx)
	if err != nil {
		log.Printf("[subscriptions] load digest queue: %v", err)
		return
	}
	if len(queued) == 0 {
		return
	}

	collapsed := CollapseLimitEvents(queued)
	if len(collapsed) > 0 {
		s.deliverLimitEvents(ctx, collapsed)
		if ctx.Err() != nil {
			return
		}
	}

	if _, err := s.db.ExecContext(ctx, "DELETE FROM fund_digest_queue WHERE id <= ?", maxQueueID); err != nil {
		log.Printf("[subscriptions] clear digest queue up to %d: %v", maxQueueID, err)
	}
}

// StartDigestScheduler runs a background goroutine that flushes the digest queue at
// 09:30 and 14:30 Beijing Time (UTC+8) each day, returning a done channel for graceful shutdown.
func (s *SubscriptionService) StartDigestScheduler(ctx context.Context) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)
		anchor := s.now()
		for {
			next := NextDigestTime(anchor)
			wait := next.Sub(s.now())
			if wait < 0 {
				wait = 0
			}
			log.Printf("[subscriptions] next QDII digest scheduled at %s (in %s)",
				next.In(beijingTZ).Format(time.DateTime), wait.Round(time.Second))

			timer := time.NewTimer(wait)
			select {
			case <-timer.C:
				flushCtx, cancel := context.WithTimeout(ctx, 10*time.Minute)
				s.FlushDigest(flushCtx)
				cancel()
				now := s.now()
				// Advance past the fired slot so minor timer jitter never double-fires.
				if !now.After(next) {
					anchor = next.Add(time.Second)
				} else {
					anchor = now
				}
			case <-ctx.Done():
				timer.Stop()
				return
			}
		}
	}()
	return done
}
