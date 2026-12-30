package funds

import (
	"context"
	"strings"
	"testing"
	"time"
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
