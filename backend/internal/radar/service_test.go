package radar

import (
	"context"
	"errors"
	"math"
	"path/filepath"
	"testing"
	"time"

	"observatory/internal/db"
)

type fakeUpstream struct {
	failFed bool
}

func (f *fakeUpstream) FetchTencentKline(_ context.Context, sym string, count int, _ string) ([]DailyBar, error) {
	n := 400
	if count > 2000 {
		n = 2500
	}
	dates := genTradingDates("2015-01-05", n)
	bars := make([]DailyBar, n)
	for i, d := range dates {
		v := 100.0 + float64(i)*0.25 + 5*math.Sin(float64(i)/20.0)
		if sym == "sz159941" {
			v = 1.0 + float64(i)*0.01
		}
		bars[i] = DailyBar{Date: d, Open: v, Close: v}
	}
	return bars, nil
}

func (f *fakeUpstream) FetchTencentRealtime(_ context.Context, syms []string) (map[string]RealtimeQuote, error) {
	out := make(map[string]RealtimeQuote, len(syms))
	for _, s := range syms {
		out[s] = RealtimeQuote{Price: 1.5, Prev: 1.48, Date: "2026-12-25", Time: "11:00"}
	}
	return out, nil
}

func (f *fakeUpstream) FetchSinaFuturesDaily(ctx context.Context, sym string) ([]DailyBar, error) {
	return f.FetchTencentKline(ctx, sym, 400, "")
}

func (f *fakeUpstream) FetchSinaFuturesMin(_ context.Context, _ string) (*RealtimeQuote, error) {
	return &RealtimeQuote{Price: 788.0, Date: "2026-12-25", Time: "11:00"}, nil
}

func (f *fakeUpstream) FetchCSIndexPerf(_ context.Context, _ string, _, _ string) ([]DailyBar, error) {
	dates := genTradingDates("2008-01-02", 2800)
	bars := make([]DailyBar, len(dates))
	for i, d := range dates {
		v := 3000.0 * math.Pow(1.0003, float64(i))
		bars[i] = DailyBar{Date: d, Open: v, Close: v}
	}
	return bars, nil
}

func (f *fakeUpstream) FetchEastMoneyNAV(_ context.Context, _ string, _ int) ([]FundNAVPoint, error) {
	return []FundNAVPoint{{Date: "2026-12-24", NAV: 1.40}}, nil
}

func (f *fakeUpstream) FetchFredSeries(_ context.Context, _, _ string) ([]DailyBar, error) {
	if f.failFed {
		return nil, errors.New("fred unavailable")
	}
	return []DailyBar{
		{Date: "2022-03-17", Close: 0.25},
		{Date: "2023-07-27", Close: 5.25},
		{Date: "2024-09-19", Close: 4.75},
		{Date: "2026-12-24", Close: 4.00},
	}, nil
}

func (f *fakeUpstream) FetchNYFedEFFR(_ context.Context) (*EFFRQuote, error) {
	return &EFFRQuote{Date: "2026-12-23", Rate: 4.12}, nil
}

func TestService_SyncPersistenceAndDegradation(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "radar.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()

	up := &fakeUpstream{}
	svc := NewService(conn, up)
	now := time.Date(2026, 12, 25, 16, 0, 0, 0, beijingLoc)
	svc.nowFn = func() time.Time { return now }

	res := svc.SyncAll(context.Background(), "test")
	for _, k := range AllModuleKeys {
		if res[k] != "ok" {
			t.Fatalf("module %s failed: %s", k, res[k])
		}
	}

	checkReuse := func(s *Service) PublicDashboard {
		t.Helper()
		a, b := s.GetPublicDashboard(), s.GetPublicDashboard()
		if a.Regime == nil || a.Dual == nil || a.Ratio == nil || a.DivChannel == nil || a.SG == nil || a.Fed == nil ||
			a.Regime != b.Regime || a.Dual != b.Dual || a.Ratio != b.Ratio || a.DivChannel != b.DivChannel || a.SG != b.SG || a.Fed != b.Fed {
			t.Fatal("expected all six decoded module snapshots to be reused")
		}
		return a
	}
	dash := checkReuse(svc)

	// Simulate FRED outage -> old Fed snapshot must remain intact while status marks error
	up.failFed = true
	if err := svc.SyncModule(context.Background(), ModuleFed, "test_outage"); err == nil {
		t.Fatalf("expected fed failure")
	}
	dash2 := svc.GetPublicDashboard()
	if dash2.Fed != dash.Fed || dash2.Health[ModuleFed].Status != "error" {
		t.Fatalf("expected graceful fallback to prior snapshot with error status: %+v", dash2.Health[ModuleFed])
	}

	// Reload from DB to verify SQLite persistence
	svcReloaded := NewService(conn, up)
	checkReuse(svcReloaded)

	// Cooldown behavior for public live refresh
	_, exec1, _ := svc.RefreshLive(context.Background())
	_, exec2, _ := svc.RefreshLive(context.Background())
	if !exec1 || exec2 {
		t.Fatalf("expected first live refresh to execute and immediate second to hit cooldown (got %v, %v)", exec1, exec2)
	}
}
