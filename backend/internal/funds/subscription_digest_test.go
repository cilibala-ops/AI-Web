package funds

import (
	"context"
	"strings"
	"testing"
	"time"

	"observatory/internal/mailer"
)

func TestNextDigestTime(t *testing.T) {
	cst := func(y int, m time.Month, d, h, min, sec int) time.Time {
		return time.Date(y, m, d, h, min, sec, 0, beijingTZ)
	}
	cases := []struct {
		name string
		now  time.Time
		want time.Time
	}{
		{"midnight_before_morning", cst(2026, 12, 30, 0, 15, 0), cst(2026, 12, 30, 9, 30, 0)},
		{"before_morning_slot", cst(2026, 12, 30, 9, 29, 59), cst(2026, 12, 30, 9, 30, 0)},
		{"exact_morning_slot", cst(2026, 12, 30, 9, 30, 0), cst(2026, 12, 30, 14, 30, 0)},
		{"between_slots", cst(2026, 12, 30, 11, 45, 0), cst(2026, 12, 30, 14, 30, 0)},
		{"exact_afternoon_slot", cst(2026, 12, 30, 14, 30, 0), cst(2026, 12, 31, 9, 30, 0)},
		{"evening_rolls_to_next_day", cst(2026, 12, 30, 22, 10, 0), cst(2026, 12, 31, 9, 30, 0)},
		{"utc_input_converted", time.Date(2026, 12, 30, 1, 0, 0, 0, time.UTC), cst(2026, 12, 30, 9, 30, 0)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := NextDigestTime(tc.now)
			if !got.Equal(tc.want) {
				t.Fatalf("NextDigestTime(%s) = %s, want %s", tc.now.In(beijingTZ), got.In(beijingTZ), tc.want)
			}
		})
	}
}

func TestCollapseLimitEvents(t *testing.T) {
	events := []DetectedLimitEvent{
		// 000001: suspend then reopen at same limit -> cancels out
		{LimitEvent: LimitEvent{ID: 1, Code: "000001", FundName: "基金A", PrevStatus: StatusLimited, PrevLimit: floatPtr(10), NewStatus: StatusSuspended, NewLimit: floatPtr(0), ChangeType: "suspended"}, IndexType: "nasdaq100"},
		{LimitEvent: LimitEvent{ID: 2, Code: "000001", FundName: "基金A", PrevStatus: StatusSuspended, PrevLimit: floatPtr(0), NewStatus: StatusLimited, NewLimit: floatPtr(10), ChangeType: "reopened"}, IndexType: "nasdaq100"},

		// 000002: suspend then reopen at lower limit -> collapses to tightened 100 -> 10
		{LimitEvent: LimitEvent{ID: 3, Code: "000002", FundName: "基金B", PrevStatus: StatusLimited, PrevLimit: floatPtr(100), NewStatus: StatusSuspended, NewLimit: floatPtr(0), ChangeType: "suspended"}, IndexType: "nasdaq100"},
		{LimitEvent: LimitEvent{ID: 4, Code: "000002", FundName: "基金B", PrevStatus: StatusSuspended, PrevLimit: floatPtr(0), NewStatus: StatusLimited, NewLimit: floatPtr(10), ChangeType: "reopened"}, IndexType: "nasdaq100"},

		// 000003: multi-step tighten -> collapses to 100 -> 20
		{LimitEvent: LimitEvent{ID: 5, Code: "000003", FundName: "基金C", PrevStatus: StatusLimited, PrevLimit: floatPtr(100), NewStatus: StatusLimited, NewLimit: floatPtr(50), ChangeType: "tightened"}, IndexType: "sp500"},
		{LimitEvent: LimitEvent{ID: 6, Code: "000003", FundName: "基金C", PrevStatus: StatusLimited, PrevLimit: floatPtr(50), NewStatus: StatusLimited, NewLimit: floatPtr(20), ChangeType: "tightened"}, IndexType: "sp500"},

		// 000004: direct channel flap -> cancels out
		{LimitEvent: LimitEvent{ID: 7, Code: "000004", FundName: "基金D", PrevLimit: floatPtr(200), NewLimit: floatPtr(100), ChangeType: "direct_tightened"}, IndexType: "sp500"},
		{LimitEvent: LimitEvent{ID: 8, Code: "000004", FundName: "基金D", PrevLimit: floatPtr(100), NewLimit: floatPtr(200), ChangeType: "direct_relaxed"}, IndexType: "sp500"},

		// 000005: direct channel multi-step -> collapses to 200 -> 50
		{LimitEvent: LimitEvent{ID: 9, Code: "000005", FundName: "基金E", PrevLimit: floatPtr(200), NewLimit: floatPtr(100), ChangeType: "direct_tightened"}, IndexType: "sp500"},
		{LimitEvent: LimitEvent{ID: 10, Code: "000005", FundName: "基金E", PrevLimit: floatPtr(100), NewLimit: floatPtr(50), ChangeType: "direct_tightened"}, IndexType: "sp500"},

		// Noise events should be ignored
		{LimitEvent: LimitEvent{ID: 11, Code: "000006", ChangeType: "added"}},
		{LimitEvent: LimitEvent{ID: 12, Code: "000007", ChangeType: "reopened"}, ShareClass: "USD"},
		{LimitEvent: LimitEvent{ID: 13, Code: "000008", ChangeType: "suspended"}, RawStatus: "封闭期"},
	}

	got := CollapseLimitEvents(events)
	if len(got) != 3 {
		t.Fatalf("expected 3 collapsed events, got %d: %+v", len(got), got)
	}

	if got[0].Code != "000002" || got[0].ChangeType != "tightened" || !equalFloatPtr(got[0].PrevLimit, floatPtr(100)) || !equalFloatPtr(got[0].NewLimit, floatPtr(10)) {
		t.Fatalf("unexpected collapsed[0]: %+v", got[0])
	}
	if got[1].Code != "000003" || got[1].ChangeType != "tightened" || !equalFloatPtr(got[1].PrevLimit, floatPtr(100)) || !equalFloatPtr(got[1].NewLimit, floatPtr(20)) {
		t.Fatalf("unexpected collapsed[1]: %+v", got[1])
	}
	if got[2].Code != "000005" || got[2].ChangeType != "direct_tightened" || !equalFloatPtr(got[2].PrevLimit, floatPtr(200)) || !equalFloatPtr(got[2].NewLimit, floatPtr(50)) {
		t.Fatalf("unexpected collapsed[2]: %+v", got[2])
	}
}

func TestDigestEnqueueFlushAndCancelOut(t *testing.T) {
	s, m, _ := subscriptionFixture(t)
	if err := s.VerifyAndSubscribe("reader@example.org", requestCode(t, s, m, "reader@example.org"), "all", nil); err != nil {
		t.Fatal(err)
	}
	m.sent = nil

	// Batch 1: 000001 suspends, 000002 tightens 100 -> 50
	s.EnqueueLimitEvents(t.Context(), []DetectedLimitEvent{
		{LimitEvent: LimitEvent{ID: 1, Code: "000001", FundName: "纳指A", PrevStatus: StatusLimited, PrevLimit: floatPtr(10), NewStatus: StatusSuspended, NewLimit: floatPtr(0), ChangeType: "suspended"}, IndexType: "nasdaq100"},
		{LimitEvent: LimitEvent{ID: 2, Code: "000002", FundName: "标普C", PrevStatus: StatusLimited, PrevLimit: floatPtr(100), NewStatus: StatusLimited, NewLimit: floatPtr(50), ChangeType: "tightened"}, IndexType: "sp500"},
	})
	// Batch 2: 000001 reopens to 10 (cancels out), 000002 tightens 50 -> 10
	s.EnqueueLimitEvents(t.Context(), []DetectedLimitEvent{
		{LimitEvent: LimitEvent{ID: 3, Code: "000001", FundName: "纳指A", PrevStatus: StatusSuspended, PrevLimit: floatPtr(0), NewStatus: StatusLimited, NewLimit: floatPtr(10), ChangeType: "reopened"}, IndexType: "nasdaq100"},
		{LimitEvent: LimitEvent{ID: 4, Code: "000002", FundName: "标普C", PrevStatus: StatusLimited, PrevLimit: floatPtr(50), NewStatus: StatusLimited, NewLimit: floatPtr(10), ChangeType: "tightened"}, IndexType: "sp500"},
	})

	// No immediate emails sent during enqueue.
	if len(m.sent) != 0 {
		t.Fatalf("expected 0 immediate emails, got %d", len(m.sent))
	}
	if pending := s.PendingDigestCount(t.Context()); pending != 1 {
		t.Fatalf("expected 1 net pending digest event, got %d", pending)
	}

	s.FlushDigest(t.Context())
	if len(m.sent) != 1 {
		t.Fatalf("expected 1 digest email, got %d", len(m.sent))
	}
	msg := m.sent[0]
	if strings.Contains(msg.HTMLBody, "000001") {
		t.Fatalf("cancelled-out fund 000001 should not appear in digest: %s", msg.HTMLBody)
	}
	for _, want := range []string{"000002", "标普C", "100 元/日", "10 元/日", "定时汇总"} {
		if !strings.Contains(msg.HTMLBody, want) {
			t.Errorf("digest missing %q: %s", want, msg.HTMLBody)
		}
	}
	if pending := s.PendingDigestCount(t.Context()); pending != 0 {
		t.Fatalf("expected queue cleared after flush, got %d", pending)
	}

	// Second flush should be a no-op.
	m.sent = nil
	s.FlushDigest(t.Context())
	if len(m.sent) != 0 {
		t.Fatalf("expected 0 emails on empty flush, got %d", len(m.sent))
	}

	// Queue with only cancelling events should clear queue without sending any email.
	s.EnqueueLimitEvents(t.Context(), []DetectedLimitEvent{
		{LimitEvent: LimitEvent{ID: 5, Code: "000003", FundName: "纳指D", PrevStatus: StatusLimited, PrevLimit: floatPtr(20), NewStatus: StatusSuspended, NewLimit: floatPtr(0), ChangeType: "suspended"}, IndexType: "nasdaq100"},
		{LimitEvent: LimitEvent{ID: 6, Code: "000003", FundName: "纳指D", PrevStatus: StatusSuspended, PrevLimit: floatPtr(0), NewStatus: StatusLimited, NewLimit: floatPtr(20), ChangeType: "reopened"}, IndexType: "nasdaq100"},
	})
	s.FlushDigest(t.Context())
	if len(m.sent) != 0 {
		t.Fatalf("expected 0 emails when all events cancel out, got %d", len(m.sent))
	}
	var rawCount int
	if err := s.db.QueryRow("SELECT COUNT(*) FROM fund_digest_queue").Scan(&rawCount); err != nil || rawCount != 0 {
		t.Fatalf("expected raw queue cleared, got count=%d err=%v", rawCount, err)
	}
}

func TestDigestSchedulerCancellation(t *testing.T) {
	s, _, _ := subscriptionFixture(t)
	ctx, cancel := context.WithCancel(t.Context())
	done := s.StartDigestScheduler(ctx)
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("digest scheduler did not exit after context cancellation")
	}
}

const (
	digestA = "a@example.org"
	digestB = "b@example.org"
)

func digestFixture(t *testing.T, recipients ...string) (*SubscriptionService, *testSender, *time.Time) {
	t.Helper()
	s, m, now := subscriptionFixture(t)
	*now = time.Date(2026, 5, 1, 9, 30, 0, 0, beijingTZ)
	for _, email := range recipients {
		if err := s.VerifyAndSubscribe(email, requestCode(t, s, m, email), "all", nil); err != nil {
			t.Fatal(err)
		}
	}
	m.sent = nil
	m.fail = digestB
	s.EnqueueLimitEvents(t.Context(), []DetectedLimitEvent{digestChange("000001", 100, 50)})
	return s, m, now
}

func digestChange(code string, from, to float64) DetectedLimitEvent {
	change, _ := ClassifyLimitChange(StatusLimited, &from, StatusLimited, &to)
	return DetectedLimitEvent{
		LimitEvent: LimitEvent{
			Code: code, FundName: "纳指基金", ChangeType: change,
			PrevStatus: StatusLimited, PrevLimit: &from, NewStatus: StatusLimited, NewLimit: &to,
		},
		IndexType: "nasdaq100",
	}
}

func checkDigestCounts(t *testing.T, s *SubscriptionService, queued, pending int) {
	t.Helper()
	p, err := s.ListSubscribers()
	if err != nil {
		t.Fatal(err)
	}
	if p.PendingDigestCount != queued || p.PendingRetryCount != pending {
		t.Fatalf("queued=%d pending=%d, want %d and %d", p.PendingDigestCount, p.PendingRetryCount, queued, pending)
	}
}

func TestDigestPartialFailureRetryLeavesNextWindowQueued(t *testing.T) {
	s, m, now := digestFixture(t, digestA, digestB)
	ctx := t.Context()
	s.FlushDigest(ctx)
	checkDigestCounts(t, s, 0, 1)
	if len(m.sent) != 2 || m.sent[0].To != digestA || m.sent[1].To != digestB {
		t.Fatalf("expected one initial attempt per recipient, got %d", len(m.sent))
	}
	morning := *now
	checkNotified := func(email, want string) {
		t.Helper()
		var got string
		if err := s.db.QueryRow("SELECT last_notified_at FROM fund_subscribers WHERE email=?", email).Scan(&got); err != nil || got != want {
			t.Fatalf("last_notified_at for %s = %q, want %q, err=%v", email, got, want, err)
		}
	}
	checkNotified(digestA, timestamp(morning))
	checkNotified(digestB, "")

	// Recreate the service so retries must come from SQLite.
	s = NewSubscriptionService(s.db, m, s.publicBaseURL)
	s.now = func() time.Time { return *now }
	m.sent, m.fail = nil, ""
	*now = morning.Add(time.Minute)
	s.EnqueueLimitEvents(ctx, []DetectedLimitEvent{digestChange("000002", 200, 20)})
	s.RetryPendingDeliveries(ctx)
	checkDigestCounts(t, s, 1, 1)
	if len(m.sent) != 0 {
		t.Fatal("retried before the backoff elapsed")
	}
	*now = morning.Add(2 * time.Minute)
	s.RetryPendingDeliveries(ctx)
	checkDigestCounts(t, s, 1, 0)
	if len(m.sent) != 1 || m.sent[0].To != digestB || !strings.Contains(m.sent[0].HTMLBody, "000001") || strings.Contains(m.sent[0].HTMLBody, "000002") {
		t.Fatal("expected only the failed morning digest for B")
	}
	checkNotified(digestA, timestamp(morning))
	checkNotified(digestB, timestamp(*now))

	m.sent = nil
	*now = NextDigestTime(*now)
	s.FlushDigest(ctx)
	checkDigestCounts(t, s, 0, 0)
	if len(m.sent) != 2 || m.sent[0].To != digestA || m.sent[1].To != digestB {
		t.Fatal("expected afternoon digest for both subscribers")
	}
	for _, msg := range m.sent {
		if !strings.Contains(msg.HTMLBody, "000002") || strings.Contains(msg.HTMLBody, "000001") {
			t.Fatal("afternoon digest should contain only the new fund")
		}
	}
}

func TestDigestAcrossWindows(t *testing.T) {
	for _, tc := range []struct {
		name         string
		limit        float64
		wantMessages int
	}{
		{"merge", 10, 2},
		{"cancel", 100, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, m, now := digestFixture(t, digestA, digestB)
			s.FlushDigest(t.Context())
			checkDigestCounts(t, s, 0, 1)
			m.sent, m.fail = nil, ""
			s.EnqueueLimitEvents(t.Context(), []DetectedLimitEvent{digestChange("000001", 50, tc.limit)})
			*now = NextDigestTime(*now)
			s.FlushDigest(t.Context())
			checkDigestCounts(t, s, 0, 0)
			if len(m.sent) != tc.wantMessages {
				t.Fatalf("sent %d, want %d", len(m.sent), tc.wantMessages)
			}
			bodies := map[string]string{}
			for _, msg := range m.sent {
				bodies[msg.To] = msg.HTMLBody
			}
			if !strings.Contains(bodies[digestA], "50 元/日") || !strings.Contains(bodies[digestA], limitLabel(StatusLimited, &tc.limit, false)) {
				t.Fatal("A did not receive just the afternoon change")
			}
			if tc.wantMessages == 2 {
				body := bodies[digestB]
				if !strings.Contains(body, "100 元/日") || !strings.Contains(body, "10 元/日") || strings.Contains(body, "50 元/日") {
					t.Fatal("B should receive one net change from 100 to 10")
				}
			}
		})
	}
}

func TestDigestRetryRechecksSubscriber(t *testing.T) {
	for _, action := range []string{"unsubscribe", "watched", "delete"} {
		t.Run(action, func(t *testing.T) {
			s, m, now := digestFixture(t, digestB)
			s.FlushDigest(t.Context())
			checkDigestCounts(t, s, 0, 1)
			sub, err := scanSubscriber(s.db.QueryRow(subscriberQuery))
			if err != nil {
				t.Fatal(err)
			}
			switch action {
			case "unsubscribe":
				err = s.UnsubscribeByToken(sub.token)
			case "watched":
				scope := "watched"
				_, err = s.AdminUpdateSubscriber(sub.ID, AdminUpdateSubscriberInput{Scope: &scope, FundCodes: []string{"000002"}})
			case "delete":
				err = s.AdminDeleteSubscriber(sub.ID)
				checkDigestCounts(t, s, 0, 0)
			}
			if err != nil {
				t.Fatal(err)
			}
			*now = now.Add(2 * time.Minute)
			m.sent, m.fail = nil, ""
			s.RetryPendingDeliveries(t.Context())
			checkDigestCounts(t, s, 0, 0)
			if len(m.sent) != 0 {
				t.Fatal("sent an unwanted retry after subscription change")
			}
		})
	}
}

func TestDigestRetryBackoffAndEmptySlot(t *testing.T) {
	s, m, now := digestFixture(t, digestB)
	morning := *now
	afternoon := morning.Add(5 * time.Hour)
	s.FlushDigest(t.Context())
	for i, want := range []time.Time{
		morning.Add(2 * time.Minute), morning.Add(7 * time.Minute), morning.Add(17 * time.Minute), afternoon,
	} {
		if got := s.earliestDigestRetry(t.Context()); !got.Equal(want) {
			t.Fatalf("after failure %d: next retry = %v, want %v", i+1, got, want)
		}
		*now = want
		if i < 3 {
			s.RetryPendingDeliveries(t.Context())
		}
	}
	checkDigestCounts(t, s, 0, 1)
	m.fail = ""
	s.FlushDigest(t.Context())
	checkDigestCounts(t, s, 0, 0)
	if len(m.sent) != 5 || m.sent[4].To != digestB {
		t.Fatal("empty afternoon flush missed the slot-aligned retry")
	}
	for _, attempt := range []int{1, 2, 3, 4, 7} {
		if got := nextDeliveryRetryTime(afternoon.Add(-time.Minute), attempt); !got.Equal(afternoon) {
			t.Fatalf("attempt %d overshot afternoon slot: %v", attempt, got)
		}
	}
	if got := nextDeliveryRetryTime(afternoon, 4); !got.Equal(morning.Add(24 * time.Hour)) {
		t.Fatalf("expected next morning, got %v", got)
	}
}

func TestDigestRetryExpiry(t *testing.T) {
	t.Run("attempts", func(t *testing.T) {
		s, m, now := digestFixture(t, digestB)
		created := timestamp(*now)
		s.FlushDigest(t.Context())
		for failures := 1; failures < 8; failures++ {
			var attempts int
			var start, lastError string
			err := s.db.QueryRow("SELECT attempts, created_at, last_error FROM fund_digest_deliveries").Scan(&attempts, &start, &lastError)
			if err != nil || attempts != failures || start != created || lastError != "simulated failure" {
				t.Fatalf("failure %d: attempts=%d created=%s last_error=%q err=%v", failures, attempts, start, lastError, err)
			}
			*now = s.earliestDigestRetry(t.Context())
			if failures < 4 {
				s.RetryPendingDeliveries(t.Context())
			} else {
				// New changes must not reset the failure count or age.
				s.EnqueueLimitEvents(t.Context(), []DetectedLimitEvent{digestChange("000002", 200, 20)})
				s.FlushDigest(t.Context())
			}
		}
		checkDigestCounts(t, s, 0, 0)
		if len(m.sent) != 8 {
			t.Fatalf("expected expiration after 8 attempts, got %d", len(m.sent))
		}
	})
	t.Run("age", func(t *testing.T) {
		s, m, now := digestFixture(t, digestB)
		s.FlushDigest(t.Context())
		*now = now.Add(72 * time.Hour)
		s.FlushDigest(t.Context())
		checkDigestCounts(t, s, 0, 0)
		if len(m.sent) != 2 {
			t.Fatal("expected final attempt at expiry")
		}
	})
}

type digestSendFunc func(context.Context, mailer.Message) error

func (f digestSendFunc) Enabled() bool                                      { return true }
func (f digestSendFunc) Send(ctx context.Context, msg mailer.Message) error { return f(ctx, msg) }

func TestDigestCancellationDuringSMTP(t *testing.T) {
	s, m, now := digestFixture(t, digestA, digestB)
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	s.sender = digestSendFunc(func(ctx context.Context, msg mailer.Message) error {
		// Both rows are committed and the only SQLite connection is free during SMTP.
		if msg.To != digestA || s.PendingRetryCount(ctx) != 2 {
			t.Fatal("expected both pending deliveries before the first send")
		}
		s.EnqueueLimitEvents(ctx, []DetectedLimitEvent{digestChange("000002", 200, 20)})
		cancel()
		return ctx.Err()
	})
	s.FlushDigest(ctx)
	checkDigestCounts(t, s, 1, 2)
	var unchanged int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM fund_digest_deliveries
		WHERE attempts = 0 AND last_error = '' AND next_retry_at = ?`, timestamp(*now)).Scan(&unchanged)
	if err != nil || unchanged != 2 {
		t.Fatalf("unchanged deliveries=%d, err=%v", unchanged, err)
	}
	s.sender, m.fail = m, ""
	s.RetryPendingDeliveries(t.Context())
	checkDigestCounts(t, s, 1, 0)
	if len(m.sent) != 2 {
		t.Fatal("interrupted deliveries were not resumed")
	}
}

func TestDigestMaterializationRollsBack(t *testing.T) {
	s, m, _ := digestFixture(t, digestA, digestB)
	if _, err := s.db.Exec(`CREATE TRIGGER block_digest_cleanup BEFORE DELETE ON fund_digest_queue
		BEGIN SELECT RAISE(ABORT, 'simulated queue error'); END`); err != nil {
		t.Fatal(err)
	}
	s.FlushDigest(t.Context())
	checkDigestCounts(t, s, 1, 0)
	if len(m.sent) != 0 {
		t.Fatal("sent mail before queue transaction committed")
	}
	if _, err := s.db.Exec("DROP TRIGGER block_digest_cleanup"); err != nil {
		t.Fatal(err)
	}
	m.fail = ""
	s.FlushDigest(t.Context())
	checkDigestCounts(t, s, 0, 0)
	if len(m.sent) != 2 {
		t.Fatal("expected both deliveries after recovery")
	}
}

func TestDigestSchedulerChoosesRetryOrFlush(t *testing.T) {
	for _, tc := range []struct {
		name       string
		delay      time.Duration
		wantQueued int
	}{
		{"retry_before_slot", 2 * time.Minute, 1},
		{"retry_at_slot", 5 * time.Hour, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, _, now := digestFixture(t, digestB)
			s.FlushDigest(t.Context())
			s.EnqueueLimitEvents(t.Context(), []DetectedLimitEvent{digestChange("000002", 200, 20)})
			due := now.Add(tc.delay)
			if _, err := s.db.Exec("UPDATE fund_digest_deliveries SET next_retry_at=?", timestamp(due)); err != nil {
				t.Fatal(err)
			}

			// Start just before the deadline, then advance the clock to avoid real waits.
			first := true
			s.now = func() time.Time {
				if first {
					first = false
					return due.Add(-time.Second)
				}
				return due
			}
			ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
			defer cancel()
			var sent []mailer.Message
			s.sender = digestSendFunc(func(_ context.Context, msg mailer.Message) error {
				sent = append(sent, msg)
				cancel()
				return nil
			})
			<-s.StartDigestScheduler(ctx)
			checkDigestCounts(t, s, tc.wantQueued, 0)
			if len(sent) != 1 || sent[0].To != digestB || !strings.Contains(sent[0].HTMLBody, "000001") {
				t.Fatal("scheduler missed the pending delivery")
			}
			if strings.Contains(sent[0].HTMLBody, "000002") != (tc.wantQueued == 0) {
				t.Fatal("scheduler consumed the new event at the wrong time")
			}
		})
	}
}

func TestDigestCorruptPendingEvents(t *testing.T) {
	for _, action := range []string{"retry", "merge"} {
		t.Run(action, func(t *testing.T) {
			s, m, now := digestFixture(t, digestB)
			s.FlushDigest(t.Context())
			if _, err := s.db.Exec("UPDATE fund_digest_deliveries SET events_json='['"); err != nil {
				t.Fatal(err)
			}
			m.sent, m.fail = nil, ""
			*now = NextDigestTime(*now)
			if action == "retry" {
				s.RetryPendingDeliveries(t.Context())
				if len(m.sent) != 0 {
					t.Fatal("corrupt events should be discarded")
				}
			} else {
				s.EnqueueLimitEvents(t.Context(), []DetectedLimitEvent{digestChange("000002", 200, 20)})
				s.FlushDigest(t.Context())
				if len(m.sent) != 1 || !strings.Contains(m.sent[0].HTMLBody, "000002") {
					t.Fatal("corrupt events should not suppress new changes")
				}
			}
			checkDigestCounts(t, s, 0, 0)
		})
	}
}
