package funds

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"observatory/internal/db"
)

func testService(t *testing.T) *Service {
	t.Helper()
	conn, err := db.Open(filepath.Join(t.TempDir(), "funds.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	client := NewEastMoneyClient()
	transport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		body := `{"Datas":{"FCODE":"096001","SHORTNAME":"大成标普500等权重指数(QDII)A人民币"}}`
		if r.URL.String() == client.catalogURL {
			body = `var r = [["096001","DCBP500A","大成标普500等权重指数(QDII)A人民币","指数型-海外股票","DCBP500"]];`
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	client.catalogClient.Transport = transport
	client.httpClient.Transport = transport
	return NewService(conn, client)
}

func TestHideAcrossCatalogAndRestore(t *testing.T) {
	s := testService(t)
	const code = "096001"
	if _, err := s.db.Exec("DELETE FROM watchlist_funds WHERE code != ?", code); err != nil {
		t.Fatal(err)
	}
	if err := s.saveSnapshotAndDetectEvent(&Snapshot{Code: code, Status: StatusOpen}); err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteFund(code); err != nil {
		t.Fatal(err)
	}
	if n, err := s.SyncCatalog(t.Context()); err != nil || n != 1 {
		t.Fatalf("catalog: %d, %v", n, err)
	}
	if err := s.DeleteFund(code); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("repeat hide: %v", err)
	}
	if err := s.UpdateFund(code, UpdateFundInput{}); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("hidden update: %v", err)
	}
	if list, err := s.listWatchlist(); err != nil || len(list) != 0 {
		t.Fatalf("watchlist: %+v, %v", list, err)
	}
	if dashboard, err := s.buildDashboardFromDB(); err != nil || len(dashboard.Funds) != 0 {
		t.Fatalf("dashboard: %+v, %v", dashboard, err)
	}
	if n, err := s.BackfillStaticMeta(t.Context()); err != nil || n != 0 {
		t.Fatalf("backfill: %d, %v", n, err)
	}
	// Keep the asynchronous metadata backfill idle during this test.
	s.backoffUntil = time.Now().Add(time.Hour)
	if _, err := s.AddFund(t.Context(), AddFundInput{Code: code}); err != nil {
		t.Fatal(err)
	}
	if list, err := s.listWatchlist(); err != nil || len(list) != 1 || list[0].Code != code {
		t.Fatalf("restore: %+v, %v", list, err)
	}
}

func TestRefreshAllRecordsOnlyNewRMBFundsAfterBootstrap(t *testing.T) {
	s := testService(t)
	if _, err := s.db.Exec("DELETE FROM watchlist_funds"); err != nil {
		t.Fatal(err)
	}
	catalog := `["100001","","标普500A人民币","指数型"],["100002","","标普500C人民币","指数型"]`
	s.client.catalogClient.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		body := `<tr><td>标普500D人民币（100003）</td><td>限额申购</td><td>代销暂停 直销 200元</td></tr>`
		if r.URL.String() == s.client.catalogURL {
			body = "var r = [" + catalog + "];"
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	s.client.httpClient.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		code := r.URL.Query().Get("FCODE")
		status := "限大额申购"
		if code == "100005" {
			status = "封闭期"
		}
		body := fmt.Sprintf(`{"Datas":{"FCODE":%q,"SHORTNAME":"标普500","SGZT":%q}}`, code, status)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})

	refresh := func(want int) []LimitEvent {
		t.Helper()
		if n, err := s.SyncCatalog(t.Context()); err != nil || n != want {
			t.Fatalf("sync: got %d, want %d, err=%v", n, want, err)
		}
		if n, err := s.RefreshAll(t.Context(), false); err != nil || n != want {
			t.Fatalf("refresh: got %d, want %d, err=%v", n, want, err)
		}
		events, err := s.ListEvents(10)
		if err != nil {
			t.Fatal(err)
		}
		return events
	}
	if events := refresh(2); len(events) != 0 {
		t.Fatalf("bootstrap events: %+v", events)
	}
	catalog += `,["100003","","标普500D人民币","指数型"],["100004","","标普500A美元","指数型"],["100005","","标普500I人民币","指数型"]`
	events := refresh(5)
	if len(events) != 1 || events[0].Code != "100003" || events[0].ChangeType != "added" {
		t.Fatalf("expected only the new RMB fund: %+v", events)
	}
	ev := events[0]
	if ev.PrevStatus != "" || ev.PrevLimit != nil || ev.NewStatus != StatusLimited || ev.LimitChannel != "direct" || !equalFloatPtr(ev.NewLimit, floatPtr(200)) {
		t.Fatalf("expected initial direct quota: %+v", ev)
	}
	if history := s.loadHistoryByCode(10)[ev.Code]; len(history) != 1 || history[0].LimitChannel != "direct" {
		t.Fatalf("lost channel: %+v", history)
	}
}

func TestDirectLimitEvents(t *testing.T) {
	s := testService(t)
	snap := &Snapshot{Code: "096001", Status: StatusLimited, EffectiveDailyLimit: floatPtr(50)}
	save := func(direct *float64) {
		t.Helper()
		snap.DirectDailyLimit = direct
		if err := s.saveSnapshotAndDetectEvent(snap); err != nil {
			t.Fatal(err)
		}
	}
	save(floatPtr(100))
	save(floatPtr(200))
	save(nil) // A fetch miss must preserve the previous quota for the next comparison.
	save(floatPtr(150))
	snap.Status, snap.EffectiveDailyLimit = StatusSuspended, floatPtr(0)
	save(floatPtr(0))

	events := s.loadHistoryByCode(10)[snap.Code]
	want := []struct {
		changeType, newStatus string
		prev, next            float64
	}{
		{"suspended", StatusSuspended, 50, 0},
		{"direct_tightened", StatusLimited, 200, 150},
		{"direct_relaxed", StatusLimited, 100, 200},
	}
	if len(events) != len(want) {
		t.Fatalf("unexpected events: %+v", events)
	}
	for i, w := range want {
		ev := events[i]
		if ev.ChangeType != w.changeType || ev.PrevStatus != StatusLimited || ev.NewStatus != w.newStatus ||
			!equalFloatPtr(ev.PrevLimit, &w.prev) || !equalFloatPtr(ev.NewLimit, &w.next) {
			t.Fatalf("event %d: got %+v, want %+v", i, ev, w)
		}
	}
}

func TestDirectLimitFetchMissKeepsReconciledSuspension(t *testing.T) {
	s := testService(t)
	snap := &Snapshot{Code: "096001", Status: StatusLimited, RawStatus: "限大额"}
	ReconcileDirectLimit(snap, floatPtr(0))
	if err := s.saveSnapshotAndDetectEvent(snap); err != nil {
		t.Fatal(err)
	}

	// Simulate a subsequent refresh where direct-limit fetch timed out (DirectDailyLimit == nil).
	next := &Snapshot{Code: "096001", Status: StatusLimited, RawStatus: "限大额"}
	if err := s.saveSnapshotAndDetectEvent(next); err != nil {
		t.Fatal(err)
	}

	var status string
	var eff, direct *float64
	if err := s.db.QueryRow("SELECT status, effective_daily_limit, direct_daily_limit FROM fund_snapshots WHERE code = ?", snap.Code).Scan(&status, &eff, &direct); err != nil {
		t.Fatal(err)
	}
	if status != StatusSuspended || !equalFloatPtr(eff, floatPtr(0)) || !equalFloatPtr(direct, floatPtr(0)) {
		t.Fatalf("expected reconciled suspension preserved, got status=%s eff=%v direct=%v", status, eff, direct)
	}
	if events := s.loadHistoryByCode(10)[snap.Code]; len(events) != 0 {
		t.Fatalf("expected no false reopen events on direct fetch miss, got %+v", events)
	}
}

func TestRefreshAllResilientToUpstreamFailures(t *testing.T) {
	s := testService(t)
	if _, err := s.db.Exec("DELETE FROM watchlist_funds"); err != nil {
		t.Fatal(err)
	}

	catalog := `var r = [["100001","","标普500A人民币","指数型"],["100002","","标普500D人民币","指数型"]];`
	directFail := false
	eastmoneyFailCode := ""

	s.client.catalogClient.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if r.URL.String() == s.client.catalogURL {
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(catalog))}, nil
		}
		if directFail {
			return &http.Response{StatusCode: http.StatusServiceUnavailable, Body: http.NoBody}, nil
		}
		body := `<tr><td>标普500A人民币（100001）</td><td>限额申购</td><td>代销 50元 直销 500元</td></tr>` +
			`<tr><td>标普500D人民币（100002）</td><td>暂停申购</td><td>—</td></tr>`
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	s.client.httpClient.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		code := r.URL.Query().Get("FCODE")
		if code == eastmoneyFailCode {
			return &http.Response{StatusCode: http.StatusInternalServerError, Body: http.NoBody}, nil
		}
		if code == "100001" {
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"Datas":{"FCODE":"100001","SHORTNAME":"标普500A人民币","SGZT":"限大额","MAXSG":"50"}}`))}, nil
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"Datas":{"FCODE":"100002","SHORTNAME":"标普500D人民币","SGZT":"限大额"}}`))}, nil
	})

	if _, err := s.SyncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := s.RefreshAll(t.Context(), false); err != nil {
		t.Fatal(err)
	}

	assertStable := func(stage string) {
		t.Helper()
		dash, err := s.buildDashboardFromDB()
		if err != nil {
			t.Fatalf("%s: dashboard: %v", stage, err)
		}
		if dash.Summary.TotalFunds != 2 || dash.Summary.LimitedCount != 1 || dash.Summary.SuspendedCount != 1 {
			t.Fatalf("%s: unexpected summary %+v", stage, dash.Summary)
		}
		if len(dash.Events) != 0 {
			t.Fatalf("%s: unexpected false events %+v", stage, dash.Events)
		}
	}
	assertStable("initial baseline")

	// Degraded mode 1: anxinletech direct-limit source fails with 503.
	directFail = true
	if _, err := s.RefreshAll(t.Context(), false); err != nil {
		t.Fatal(err)
	}
	assertStable("direct source 503")

	// Degraded mode 2: EastMoney fails for one fund while direct source is also down.
	eastmoneyFailCode = "100001"
	if _, err := s.RefreshAll(t.Context(), false); err != nil {
		t.Fatal(err)
	}
	assertStable("partial eastmoney 500 + direct 503")
}

func TestAddFundRecordsNewFundOnce(t *testing.T) {
	s := testService(t)
	s.backoffUntil = time.Now().Add(time.Hour) // Keep asynchronous metadata backfill idle.
	const code = "096001"
	if _, err := s.db.Exec("DELETE FROM watchlist_funds WHERE code = ?", code); err != nil {
		t.Fatal(err)
	}
	fund, err := s.AddFund(t.Context(), AddFundInput{Code: code})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteFund(code); err != nil {
		t.Fatal(err)
	}
	if _, err := s.AddFund(t.Context(), AddFundInput{Code: code}); err != nil {
		t.Fatal(err)
	}
	events, err := s.ListEvents(10)
	if err != nil || len(events) != 1 {
		t.Fatalf("expected one addition across add and restore: %+v, %v", events, err)
	}
	ev := events[0]
	if ev.ChangeType != "added" || ev.Code != code || ev.FundName != fund.Name || ev.DetectedAt != fund.FetchedAt ||
		ev.PrevStatus != "" || ev.PrevLimit != nil || ev.NewStatus != fund.Status || !equalFloatPtr(ev.NewLimit, fund.EffectiveDailyLimit) {
		t.Fatalf("unexpected addition: %+v", ev)
	}
}

func TestSnapshotAndEventCommitTogether(t *testing.T) {
	s := testService(t)
	snap := &Snapshot{Code: "096001", Status: StatusOpen}
	if err := s.saveSnapshotAndDetectEvent(snap); err != nil {
		t.Fatal(err)
	}
	snap.Status = StatusSuspended
	check := func(want string, n int) {
		t.Helper()
		var status string
		var count int
		err := s.db.QueryRow("SELECT status,(SELECT COUNT(*) FROM fund_limit_events) FROM fund_snapshots WHERE code=?", snap.Code).Scan(&status, &count)
		if err != nil || status != want || count != n {
			t.Fatalf("status=%s, events=%d, err=%v", status, count, err)
		}
	}
	for _, statement := range []string{"INSERT ON fund_limit_events", "UPDATE ON fund_snapshots"} {
		if _, err := s.db.Exec("CREATE TRIGGER reject_write BEFORE " + statement + " BEGIN SELECT RAISE(ABORT,'test failure'); END"); err != nil {
			t.Fatal(err)
		}
		if err := s.saveSnapshotAndDetectEvent(snap); err == nil {
			t.Fatalf("ignored failure: %s", statement)
		}
		check(StatusOpen, 0)
		if _, err := s.db.Exec("DROP TRIGGER reject_write"); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.saveSnapshotAndDetectEvent(snap); err != nil {
		t.Fatal(err)
	}
	check(StatusSuspended, 1)
}

func TestHistoryLimitPerFund(t *testing.T) {
	s := testService(t)
	_, err := s.db.Exec(`
  WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<503)
  INSERT INTO fund_limit_events(code,fund_name,new_status,change_type,detected_at)
  SELECT CASE WHEN n<=2 THEN '096001' ELSE '270042' END,'test','open','reopened','' FROM seq`)
	if err != nil {
		t.Fatal(err)
	}
	history := s.loadHistoryByCode(10)
	if got := history["096001"]; len(got) != 2 || got[0].ID != 2 || got[1].ID != 1 {
		t.Fatalf("quiet fund: %+v", got)
	}
	if got := history["270042"]; len(got) != 10 || got[0].ID != 503 || got[9].ID != 494 {
		t.Fatalf("busy fund: %+v", got)
	}
}

func TestAdminRefreshErrors(t *testing.T) {
	s := testService(t)
	s.client.catalogClient.Transport = roundTripFunc(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: http.StatusTooManyRequests, Body: http.NoBody}, nil
	})
	if _, _, err := s.AdminRefresh(t.Context()); !errors.Is(err, ErrRateLimited) {
		t.Fatalf("upstream: %v", err)
	}
	if s.rateLimitRemaining() <= 0 {
		t.Fatal("missing backoff after 429")
	}
	if _, _, err := s.AdminRefresh(t.Context()); !errors.Is(err, ErrRateLimited) {
		t.Fatalf("backoff: %v", err)
	}
	s.backoffUntil = time.Time{}
	s.lastCatalogSync = time.Now()
	if err := s.db.Close(); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.AdminRefresh(t.Context()); err == nil || errors.Is(err, ErrRateLimited) {
		t.Fatalf("closed database: %v", err)
	}
}

func TestPendingIsNotSuspension(t *testing.T) {
	s := testService(t)
	d, err := s.GetDashboard(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if len(d.Funds) == 0 || d.Summary.PendingCount != len(d.Funds) || d.Summary.SuspendedCount != 0 || d.Summary.PurchasableCount != 0 {
		t.Fatalf("unexpected cold start: %+v", d.Summary)
	}
	for _, f := range d.Funds {
		if f.Status != StatusPending || !f.Stale || f.FetchedAt != "" {
			t.Fatalf("unexpected pending item: %+v", f)
		}
	}
}

func TestUnconfirmedLimitDoesNotTriggerSuspension(t *testing.T) {
	s := testService(t)
	const code = "096001"
	if err := s.saveSnapshotAndDetectEvent(&Snapshot{Code: code, Status: StatusLimited, DirectDailyLimit: floatPtr(200)}); err != nil {
		t.Fatal(err)
	}
	for _, quote := range []string{"—", "待公布", "代销 50元 直销 —", "代销不限 直销待定"} {
		row := "<tr><td>示例（096001）</td><td>限额申购</td><td>" + quote + "</td></tr>"
		limits := ParseAnxinDirectLimitsHTML([]byte(row))
		if _, ok := limits[code]; ok {
			t.Fatalf("unexpected direct quote: %s", quote)
		}
		next := &Snapshot{Code: code, Status: StatusLimited}
		ReconcileDirectLimit(next, limits[code])
		event, err := s.saveSnapshotAndDetectEventWithOptions(next, true)
		if err != nil || event != nil || !equalFloatPtr(next.DirectDailyLimit, floatPtr(200)) || next.Status != StatusLimited {
			t.Fatalf("%s: event=%+v err=%v, snapshot=%+v", quote, event, err, next)
		}
	}
	limits := ParseAnxinDirectLimitsHTML([]byte("<tr><td>示例（096001）</td><td>限额申购</td><td>代销 50元 直销 暂停</td></tr>"))
	if !equalFloatPtr(limits[code], floatPtr(0)) {
		t.Fatal("explicit suspension missing")
	}
}

func TestDashboardCacheWatchlistWrites(t *testing.T) {
	s := testService(t)
	s.backoffUntil = time.Now().Add(time.Hour) // Keep asynchronous metadata backfill idle.
	if _, err := s.db.Exec("DELETE FROM watchlist_funds"); err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	const code = "096001"
	check := func(note string, starred bool) {
		t.Helper()
		admin, err := s.AdminDashboard(ctx)
		if err != nil {
			t.Fatal(err)
		}
		public, err := s.GetDashboard(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if note == "" {
			if len(admin.Funds)+len(public.Funds)+len(admin.Events)+len(public.Events) != 0 {
				t.Fatal("expected empty dashboards")
			}
			return
		}
		if len(admin.Funds) != 1 || admin.Funds[0].Note != note || admin.Funds[0].Starred != starred ||
			len(public.Funds) != 1 || public.Funds[0].Note != "" || public.Funds[0].Starred != starred {
			t.Fatalf("unexpected admin/public funds: %+v / %+v", admin.Funds, public.Funds)
		}
	}
	check("", false)
	if _, err := s.AddFund(ctx, AddFundInput{Code: code, Note: "private"}); err != nil {
		t.Fatal(err)
	}
	check("private", false)
	note, star := "edited", true
	if err := s.UpdateFund(code, UpdateFundInput{Note: &note, Starred: &star}); err != nil {
		t.Fatal(err)
	}
	check("edited", true)
	if err := s.DeleteFund(code); err != nil {
		t.Fatal(err)
	}
	check("", false)
}

func TestDashboardCacheHitAndIsolation(t *testing.T) {
	s := testService(t)
	ctx := t.Context()
	const code = "096001"
	note := "private"
	if err := s.UpdateFund(code, UpdateFundInput{Note: &note}); err != nil {
		t.Fatal(err)
	}
	limit := 100.0
	snap := &Snapshot{Code: code, Status: StatusLimited, EffectiveDailyLimit: &limit, FetchedAt: time.Now().Format(time.RFC3339)}
	if _, err := s.saveSnapshotAndDetectEventWithOptions(snap, true); err != nil {
		t.Fatal(err)
	}
	public, err := s.GetDashboard(ctx)
	if err != nil || public.Funds[0].Stale || public.Funds[0].Note != "" {
		t.Fatalf("unexpected public dashboard: %+v, %v", public, err)
	}
	*public.Funds[0].EffectiveDailyLimit = -1
	*public.Funds[0].History[0].NewLimit = -1
	public.Events[0].FundName = "changed"
	*public.Events[0].NewLimit = -1

	// A warm read must succeed without any further SQLite access.
	if err := s.db.Close(); err != nil {
		t.Fatal(err)
	}
	admin, err := s.AdminDashboard(ctx)
	if err != nil {
		t.Fatal(err)
	}
	f := admin.Funds[0]
	if f.Note != note || *f.EffectiveDailyLimit != limit || *f.History[0].NewLimit != limit ||
		admin.Events[0].FundName == "changed" || *admin.Events[0].NewLimit != limit {
		t.Fatal("public response mutated the cached dashboard")
	}
	admin.Funds[0].Note = "changed"
	admin.Funds[0].History[0].Code = "changed"
	again, err := s.AdminDashboard(ctx)
	if err != nil || again.Funds[0].Note != note || again.Funds[0].History[0].Code != code {
		t.Fatal("admin response mutated the cached dashboard", err)
	}
}

func TestDashboardRechecksStaleness(t *testing.T) {
	now := time.Now()
	s := &Service{rawSnapshot: &DashboardPayload{Funds: []FundItem{
		{Status: StatusOpen, FetchedAt: now.Add(-5 * time.Hour).Format(time.RFC3339)},
		{Status: StatusOpen, FetchedAt: now.Format(time.RFC3339), Stale: true},
		{Status: StatusPending, FetchedAt: now.Format(time.RFC3339)},
	}}}
	for _, read := range []func(context.Context) (*DashboardPayload, error){s.GetDashboard, s.AdminDashboard} {
		got, err := read(t.Context())
		if err != nil || !got.Funds[0].Stale || got.Funds[1].Stale || !got.Funds[2].Stale {
			t.Fatalf("staleness not recomputed: %+v, %v", got, err)
		}
	}
}

func TestDashboardInvalidationDuringRead(t *testing.T) {
	s := testService(t)
	// Occupy SQLite's single connection until the reader has captured its generation.
	conn, err := s.db.Conn(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	waits := s.db.Stats().WaitCount
	done := make(chan error, 1)
	go func() {
		_, err := s.GetDashboard(t.Context())
		done <- err
	}()
	deadline := time.Now().Add(5 * time.Second)
	for s.db.Stats().WaitCount == waits {
		if time.Now().After(deadline) {
			t.Fatal("dashboard query did not start")
		}
		time.Sleep(time.Millisecond)
	}
	s.invalidateSnapshot()
	if err := conn.Close(); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if s.rawSnapshot != nil {
		t.Fatal("in-flight read repopulated an invalidated dashboard")
	}
}

func TestFundHistoryWindowQueryPlan(t *testing.T) {
	s := testService(t)
	// Isolate the window ordering from the outer, global ORDER BY id DESC.
	rows, err := s.db.Query("EXPLAIN QUERY PLAN " + rankedEventsSQL)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var plan []string
	for rows.Next() {
		var id, parent, unused int
		var detail string
		if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		plan = append(plan, detail)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	details := strings.Join(plan, "\n")
	if !strings.Contains(details, "idx_fund_limit_events_code_id") || strings.Contains(details, "TEMP B-TREE") {
		t.Fatalf("unexpected fund history window plan:\n%s", details)
	}
}

func TestWarmBootAndBootstrapPreview(t *testing.T) {
	s := testService(t)
	ctx := t.Context()
	if delay, _ := s.initialPollDelay(ctx, time.Hour); delay != 2*time.Second {
		t.Fatal(delay)
	}
	if _, err := s.db.Exec("UPDATE watchlist_funds SET note='private'"); err != nil {
		t.Fatal(err)
	}
	snap := &Snapshot{Code: "096001", Name: "示例", Status: StatusLimited, EffectiveDailyLimit: floatPtr(50), FetchedAt: time.Now().Add(-10 * time.Minute).Format(time.RFC3339)}
	if err := s.saveSnapshotAndDetectEvent(snap); err != nil {
		t.Fatal(err)
	}
	if delay, missing := s.initialPollDelay(ctx, time.Hour); !missing || delay < 49*time.Minute || delay > 50*time.Minute {
		t.Fatal(delay, missing)
	}
	_, preview, err := s.BootstrapPreview(ctx, 1)
	if err != nil || len(preview) != 1 || preview[0].Note != "" || preview[0].Stale {
		t.Fatal(preview, err)
	}
	*preview[0].EffectiveDailyLimit = 1
	admin, err := s.AdminDashboard(ctx)
	if err != nil || *admin.Funds[0].EffectiveDailyLimit != 50 || admin.Funds[0].Note != "private" {
		t.Fatal("preview shared private data or mutable fields", err)
	}
}
