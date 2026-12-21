package funds

import (
	"database/sql"
	"errors"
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
