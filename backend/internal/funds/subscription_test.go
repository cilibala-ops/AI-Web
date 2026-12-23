package funds

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"observatory/internal/mailer"
)

type testSender struct {
	disabled bool
	fail     string
	sent     []mailer.Message
}

func (m *testSender) Enabled() bool { return !m.disabled }
func (m *testSender) Send(ctx context.Context, msg mailer.Message) error {
	m.sent = append(m.sent, msg)
	if msg.To == m.fail {
		return errors.New("simulated failure")
	}
	return ctx.Err()
}

func subscriptionFixture(t *testing.T) (*SubscriptionService, *testSender, *time.Time) {
	t.Helper()
	out := &testSender{}
	s := NewSubscriptionService(testService(t).db, out, "https://funds.example.org/")
	now := time.Date(2026, 5, 1, 19, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return now }
	return s, out, &now
}

func requestCode(t *testing.T, s *SubscriptionService, m *testSender, email string) string {
	t.Helper()
	if err := s.RequestVerificationCode(t.Context(), email, "ip"); err != nil {
		t.Fatal(err)
	}
	msg := m.sent[len(m.sent)-1]
	code := regexp.MustCompile(`>([0-9]{6})<`).FindStringSubmatch(msg.HTMLBody)
	if len(code) != 2 || msg.To != strings.ToLower(strings.TrimSpace(email)) || !strings.Contains(msg.HTMLBody, "10 分钟") {
		t.Fatalf("bad verification message: %+v", msg)
	}
	return code[1]
}

func TestVerificationAndResubscription(t *testing.T) {
	s, m, now := subscriptionFixture(t)
	const email = "reader@example.org"
	for _, bad := range []string{"", "not an email", "A <a@example.org>", "a@b\r\nBcc:x@example.org", "\ta@b", strings.Repeat("a", 250) + "@test.org"} {
		if err := s.RequestVerificationCode(t.Context(), bad, "ip"); err != ErrInvalidEmail {
			t.Errorf("%q: %v", bad, err)
		}
	}
	m.disabled = true
	if err := s.RequestVerificationCode(t.Context(), email, "ip"); err != ErrMailDisabled {
		t.Fatal(err)
	}
	m.disabled = false
	code := requestCode(t, s, m, " Reader@Example.ORG ")
	var hash, expiry string
	if err := s.db.QueryRow("SELECT code_hash,expires_at FROM email_verification_codes WHERE email=?", email).Scan(&hash, &expiry); err != nil || hash != fmt.Sprintf("%x", sha256.Sum256([]byte(code))) || expiry != timestamp(now.Add(10*time.Minute)) {
		t.Fatalf("hash or TTL: %v", err)
	}
	if err := s.VerifyAndSubscribe(email, code, "invalid", nil); err != ErrInvalidScope {
		t.Fatal(err)
	}
	var tooMany []string
	for i := range 201 {
		tooMany = append(tooMany, fmt.Sprintf("%06d", i))
	}
	for _, codes := range [][]string{nil, {"11111"}, {"123456", "１２３４５６"}, {"123456 "}, tooMany} {
		if err := s.VerifyAndSubscribe(email, code, "watched", codes); err != ErrInvalidFundCodes {
			t.Fatal(err)
		}
	}
	if err := s.VerifyAndSubscribe(email, code, "watched", []string{"200000", "000001", "200000"}); err != nil {
		t.Fatal(err)
	}
	if err := s.VerifyAndSubscribe(email, code, "all", nil); err != ErrInvalidCode {
		t.Fatal("replay", err)
	}
	p, err := s.ListSubscribers()
	if err != nil || p.Total != 1 || p.ActiveCount != 1 || !p.SMTPEnabled {
		t.Fatal(p, err)
	}
	sub := p.Subscribers[0]
	if !slices.Equal(sub.FundCodes, []string{"000001", "200000"}) || !regexp.MustCompile(`^[0-9a-f]{64}$`).MatchString(sub.token) {
		t.Fatal(sub)
	}
	if err := s.UnsubscribeByToken(""); err != ErrInvalidToken {
		t.Fatal(err)
	}
	if err := s.UnsubscribeByToken("missing"); err != sql.ErrNoRows {
		t.Fatal(err)
	}
	if err := s.UnsubscribeByToken(sub.token); err != nil {
		t.Fatal(err)
	}
	*now = now.Add(time.Minute)
	code = requestCode(t, s, m, email)
	if err := s.VerifyAndSubscribe(strings.ToUpper(email), code, "sp500", []string{"bad"}); err != nil {
		t.Fatal(err)
	}
	p, err = s.ListSubscribers()
	if err != nil || p.Total != 1 || p.ActiveCount != 1 {
		t.Fatal(p, err)
	}
	updated := p.Subscribers[0]
	if updated.ID != sub.ID || updated.token == sub.token || updated.Scope != "sp500" || updated.FundCodes == nil || len(updated.FundCodes) != 0 {
		t.Fatal(updated)
	}
	// Old unsubscribe token must be invalidated after re-verification.
	if err := s.UnsubscribeByToken(sub.token); err != sql.ErrNoRows {
		t.Fatalf("expected rotated old token to be rejected, got %v", err)
	}
	if err := s.UnsubscribeByToken(updated.token); err != nil {
		t.Fatal(err)
	}
	// Inactive subscriber should not receive admin test emails.
	if err := s.AdminSendTestEmail(t.Context(), updated.ID); err != ErrSubscriberInactive {
		t.Fatalf("expected ErrSubscriberInactive, got %v", err)
	}
}

func TestVerificationExpiryAndLockout(t *testing.T) {
	s, m, now := subscriptionFixture(t)
	const email = "a@example.org"
	code := requestCode(t, s, m, email)
	wrong := "000000"
	if wrong == code {
		wrong = "111111"
	}
	for range 6 {
		if err := s.VerifyAndSubscribe(email, wrong, "all", nil); err != ErrInvalidCode {
			t.Fatal(err)
		}
	}
	var attempts int
	if err := s.db.QueryRow("SELECT attempts FROM email_verification_codes").Scan(&attempts); err != nil || attempts != 5 {
		t.Fatal(attempts, err)
	}
	if err := s.VerifyAndSubscribe(email, code, "all", nil); err != ErrInvalidCode {
		t.Fatal("locked", err)
	}
	*now = now.Add(time.Minute)
	code = requestCode(t, s, m, email)
	*now = now.Add(10 * time.Minute)
	if err := s.VerifyAndSubscribe(email, code, "all", nil); err != ErrInvalidCode {
		t.Fatal("expired", err)
	}
	m.fail = email
	if err := s.RequestVerificationCode(t.Context(), email, "ip"); err != ErrMailDelivery {
		t.Fatal(err)
	}
	// Failed resend must not invalidate the previously delivered code (though here it was expired, let's also verify active preservation).
	m.fail = ""
	*now = now.Add(time.Minute)
	validCode := requestCode(t, s, m, email)
	*now = now.Add(time.Minute)
	m.fail = email
	if err := s.RequestVerificationCode(t.Context(), email, "ip"); err != ErrMailDelivery {
		t.Fatal(err)
	}
	if err := s.VerifyAndSubscribe(email, validCode, "all", nil); err != nil {
		t.Fatalf("expected prior delivered code to remain usable after failed resend: %v", err)
	}
}

func TestLimitLabelUnlimitedDirect(t *testing.T) {
	unlim := unlimitedThreshold
	if got := limitLabel(StatusLimited, &unlim, true); got != "不限额" {
		t.Fatalf("expected 不限额 for unlimited direct limit, got %q", got)
	}
}

func TestVerificationRateLimits(t *testing.T) {
	s, m, now := subscriptionFixture(t)
	const email = "a@example.org"
	requestCode(t, s, m, email)
	if err := s.RequestVerificationCode(t.Context(), "A@example.org", "elsewhere"); err != ErrCodeRateLimit {
		t.Fatal("cooldown", err)
	}
	for range 4 {
		*now = now.Add(time.Minute)
		requestCode(t, s, m, email)
	}
	*now = now.Add(time.Minute)
	if err := s.RequestVerificationCode(t.Context(), email, "ip"); err != ErrCodeRateLimit {
		t.Fatal("hourly", err)
	}
	*now = now.Add(55 * time.Minute)
	requestCode(t, s, m, email)
	for i := range 10 {
		if err := s.RequestVerificationCode(t.Context(), fmt.Sprintf("user%d@example.org", i), "other"); err != nil {
			t.Fatal(i, err)
		}
	}
	if err := s.RequestVerificationCode(t.Context(), "blocked@example.org", "other"); err != ErrCodeRateLimit {
		t.Fatal("ip", err)
	}
	*now = now.Add(10 * time.Minute)
	if err := s.RequestVerificationCode(t.Context(), "blocked@example.org", "other"); err != nil {
		t.Fatal(err)
	}
	if len(s.ipRequests) != 1 {
		t.Fatal("stale entries")
	}
}

func TestConcurrentVerification(t *testing.T) {
	s, m, _ := subscriptionFixture(t)
	const email = "a@example.org"
	code := requestCode(t, s, m, email)
	results := make(chan error, 2)
	for range 2 {
		go func() { results <- s.VerifyAndSubscribe(email, code, "all", nil) }()
	}
	a, b := <-results, <-results
	if !(a == nil && b == ErrInvalidCode || b == nil && a == ErrInvalidCode) {
		t.Fatal(a, b)
	}
}

func TestNotifyLimitEvents(t *testing.T) {
	s, m, _ := subscriptionFixture(t)
	for _, name := range []string{"fail", "all", "nasdaq100", "sp500", "watched", "inactive", "miss"} {
		email := name + "@example.org"
		scope := name
		codes := []string{"000002"}
		switch name {
		case "fail", "inactive":
			scope = "all"
		case "miss":
			scope = "watched"
			codes = []string{"999999"}
		}
		if err := s.VerifyAndSubscribe(email, requestCode(t, s, m, email), scope, codes); err != nil {
			t.Fatal(err)
		}
	}
	p, err := s.ListSubscribers()
	if err != nil {
		t.Fatal(err)
	}
	tokens := map[string]string{}
	for _, sub := range p.Subscribers {
		tokens[sub.Email] = sub.token
	}
	if err := s.UnsubscribeByToken(tokens["inactive@example.org"]); err != nil {
		t.Fatal(err)
	}
	m.sent = nil
	m.fail = "fail@example.org"
	events := []DetectedLimitEvent{
		{LimitEvent: LimitEvent{Code: "000001", FundName: "纳指<A>", ChangeType: "relaxed", PrevStatus: StatusLimited, PrevLimit: floatPtr(50), NewStatus: StatusOpen}, IndexType: "nasdaq100"},
		{LimitEvent: LimitEvent{Code: "000002", FundName: "标普C", ChangeType: "direct_tightened", PrevLimit: floatPtr(200), NewLimit: floatPtr(100)}, IndexType: "sp500"},
		{LimitEvent: LimitEvent{Code: "000003", ChangeType: "added"}},
		{LimitEvent: LimitEvent{Code: "000004", ChangeType: "reopened"}, ShareClass: "USD"},
		{LimitEvent: LimitEvent{Code: "000005", ChangeType: "suspended"}, RawStatus: "仍在封闭期"},
	}
	s.NotifyLimitEvents(t.Context(), events[2:])
	if len(m.sent) > 0 {
		t.Fatal("noise triggered delivery")
	}
	s.NotifyLimitEvents(t.Context(), events)
	if len(m.sent) != 5 {
		t.Fatalf("sent %d messages", len(m.sent))
	}
	seen := map[string]bool{}
	for _, msg := range m.sent {
		name, _, _ := strings.Cut(msg.To, "@")
		if seen[name] || name == "inactive" || name == "miss" {
			t.Fatalf("unexpected recipient %s", name)
		}
		seen[name] = true
		both := name == "all" || name == "fail"
		if strings.Contains(msg.HTMLBody, ">000001 ·") != (both || name == "nasdaq100") ||
			strings.Contains(msg.HTMLBody, ">000002 ·") != (both || name == "sp500" || name == "watched") ||
			strings.Contains(msg.Subject, "2 只") != both {
			t.Fatalf("wrong digest for %s: %s", name, msg.HTMLBody)
		}
		for _, part := range []string{"北京时间 2026-05-02 03:00:00", "https://funds.example.org/funds", "/api/funds/subscriptions/unsubscribe?token=" + tokens[msg.To], "订阅范围"} {
			if !strings.Contains(msg.HTMLBody, part) {
				t.Errorf("missing %s", part)
			}
		}
		if both {
			for _, part := range []string{"纳指&lt;A&gt;", "50 元/日", "开放申购", "直销收紧", "200 元/日", "100 元/日", "标普 500", "纳斯达克 100"} {
				if !strings.Contains(msg.HTMLBody, part) {
					t.Errorf("missing %s", part)
				}
			}
		}
	}
	p, err = s.ListSubscribers()
	if err != nil || p.ActiveCount != 6 || p.InactiveCount != 1 || p.Subscribers[6].Active {
		t.Fatal(p, err)
	}
	for _, sub := range p.Subscribers {
		name, _, _ := strings.Cut(sub.Email, "@")
		if (sub.LastNotifiedAt != "") != (seen[name] && sub.Email != m.fail) {
			t.Fatal(sub)
		}
	}
}

func TestRefreshAllNotifiesCommittedBatch(t *testing.T) {
	s := testService(t)
	if _, err := s.db.Exec("DELETE FROM watchlist_funds"); err != nil {
		t.Fatal(err)
	}
	for _, code := range []string{"100001", "100002"} {
		if _, err := s.db.Exec("INSERT INTO watchlist_funds(code,index_type,share_class,created_at,updated_at) VALUES(?,'sp500','C','','')", code); err != nil {
			t.Fatal(err)
		}
		if err := s.saveSnapshotAndDetectEvent(&Snapshot{Code: code, Status: StatusOpen}); err != nil {
			t.Fatal(err)
		}
	}
	s.client.httpClient.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		body := fmt.Sprintf(`{"Datas":{"FCODE":%q,"SHORTNAME":"标普500","SGZT":"暂停申购"}}`, r.URL.Query().Get("FCODE"))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	result := make(chan []DetectedLimitEvent, 1)
	s.SetEventNotifier(func(ctx context.Context, events []DetectedLimitEvent) {
		if d, ok := ctx.Deadline(); !ok || time.Until(d) > 10*time.Minute || ctx.Err() != nil {
			result <- nil
			return
		}
		result <- events
	})
	if n, err := s.RefreshAll(t.Context(), false); err != nil || n != 2 {
		t.Fatal(n, err)
	}
	select {
	case events := <-result:
		if len(events) != 2 {
			t.Fatalf("events: %+v", events)
		}
		for _, ev := range events {
			if ev.ID == 0 || ev.ChangeType != "suspended" || ev.ShareClass != "C" || ev.IndexType != "sp500" || ev.RawStatus != "暂停申购" {
				t.Fatal(ev)
			}
		}
	case <-time.After(3 * time.Second):
		t.Fatal("missing batch")
	}
}

func TestNotificationPagesAndCancellation(t *testing.T) {
	s, m, _ := subscriptionFixture(t)
	_, err := s.db.Exec(`WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<51)
		INSERT INTO fund_subscribers(email,unsubscribe_token,created_at,updated_at)
		SELECT 'reader'||i||'@example.org','token-'||i,'','' FROM ids`)
	if err != nil {
		t.Fatal(err)
	}
	events := []DetectedLimitEvent{{LimitEvent: LimitEvent{Code: "000001", FundName: "标普500", ChangeType: "reopened", PrevStatus: StatusSuspended, NewStatus: StatusOpen}, IndexType: "sp500"}}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	s.NotifyLimitEvents(ctx, events)
	if len(m.sent) != 0 {
		t.Fatal("delivery after cancellation")
	}
	s.NotifyLimitEvents(t.Context(), events)
	if len(m.sent) != 51 {
		t.Fatalf("got %d deliveries", len(m.sent))
	}
	for i, msg := range m.sent {
		if msg.To != fmt.Sprintf("reader%d@example.org", i+1) || !strings.Contains(msg.Subject, "标普500 恢复申购") {
			t.Fatalf("unexpected message %d: %s %s", i, msg.To, msg.Subject)
		}
	}
}

func TestSubscriptionRollbackPreservesCode(t *testing.T) {
	s, m, _ := subscriptionFixture(t)
	const email = "retry@example.org"
	code := requestCode(t, s, m, email)
	if _, err := s.db.Exec(`CREATE TRIGGER fail_sub BEFORE INSERT ON fund_subscribers BEGIN SELECT RAISE(ABORT,'test'); END`); err != nil {
		t.Fatal(err)
	}
	if err := s.VerifyAndSubscribe(email, code, "all", nil); err == nil {
		t.Fatal("expected insert failure")
	}
	if _, err := s.db.Exec("DROP TRIGGER fail_sub"); err != nil {
		t.Fatal(err)
	}
	if err := s.VerifyAndSubscribe(email, code, "all", nil); err != nil {
		t.Fatal("code consumed on rollback", err)
	}
}
