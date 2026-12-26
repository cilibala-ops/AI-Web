package radar

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"path/filepath"
	"reflect"
	"sync/atomic"
	"testing"
	"time"

	"observatory/internal/db"
)

type fakeUpstream struct {
	failFed      bool
	breadthCalls atomic.Int32
	normalCalls  atomic.Int32
	total        int
	failRank     bool
}

func (f *fakeUpstream) FetchTencentKline(_ context.Context, sym string, count int, fq string) ([]DailyBar, error) {
	n := 400
	if fq == "qfq" {
		f.breadthCalls.Add(1)
		if count == 320 {
			f.normalCalls.Add(1)
		}
		n = count
	}
	if count > 2000 {
		n = 2500
	}
	dates := genTradingDates("2015-01-05", n)
	if fq == "qfq" {
		dates = genTradingDates("2015-01-05", 370)
		dates = dates[370-n:]
	}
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
		if a.Regime == nil || a.Dual == nil || a.Ratio == nil || a.DivChannel == nil || a.SG == nil || a.Fed == nil || a.Sentiment == nil || a.Sentiment != b.Sentiment ||
			a.Regime != b.Regime || a.Dual != b.Dual || a.Ratio != b.Ratio || a.DivChannel != b.DivChannel || a.SG != b.SG || a.Fed != b.Fed {
			t.Fatal("expected all seven decoded module snapshots to be reused")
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

func (f *fakeUpstream) FetchTencentIndustries(context.Context) ([]TencentIndustryRow, error) {
	return []TencentIndustryRow{{
		TencentRankRow: TencentRankRow{Code: "pt01801790", Name: "非银金融", ZDF: "0.82"},
		Advances:       "46/78", Turnover: "2631291", MarketCap: "63591.17", ZDF5: "0.80", ZDF20: "-2.99", NetInflow: "54595.90",
		Leader: TencentRankRow{Code: "sh600120", Name: "浙江东方", ZDF: "9.91"},
	}}, nil
}

func (f *fakeUpstream) FetchTencentAStockRank(_ context.Context, direct string, offset, count int) (TencentRankPage, error) {
	total := f.total
	if total == 0 {
		total = 4606
	}
	page := TencentRankPage{Total: total}
	switch {
	case f.failRank:
		return page, errors.New("排行异常")
	case direct == "down" && offset == 0 && count == 200:
		page.Rows = []TencentRankRow{{Code: "sh600120", ZDF: "9.91"}}
	case direct == "up" && offset == 0 && count == 200:
		page.Rows = []TencentRankRow{{Code: "sz300340", ZDF: "-20.03"}}
	case direct == "down" && offset == 2302 && count == 2:
		page.Rows = []TencentRankRow{{ZDF: "-0.30"}, {ZDF: "-0.33"}}
	default:
		return page, errors.New("unexpected rank request")
	}
	return page, nil
}

func TestSentimentLiveReusesBreadth(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "radar.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	ctx := context.Background()
	up := &fakeUpstream{}
	svc := NewService(conn, up)
	if err = svc.SyncModule(ctx, ModuleSentiment, "schedule"); err != nil {
		t.Fatal(err)
	}
	full := svc.GetPublicDashboard().Sentiment
	if len(full.BreadthHistory) != 120 || full.Overview.MedianChg != -0.315 || len(full.HKTech) != 16 || len(full.USMega) != 18 || up.breadthCalls.Load() != 30 {
		t.Fatalf("unexpected full snapshot: %+v", full.Overview)
	}
	up.total = 4605
	svc = NewService(conn, up)
	dash, executed, err := svc.RefreshLive(ctx)
	if !executed || err != nil || dash.Sentiment.Overview.MedianChg != -0.30 || !reflect.DeepEqual(full.BreadthHistory, dash.Sentiment.BreadthHistory) {
		t.Fatalf("live refresh failed: %v %+v", err, dash.Sentiment.Overview)
	}
	if err = svc.SyncModule(ctx, ModuleSentiment, "intraday"); err != nil || up.breadthCalls.Load() != 30 {
		t.Fatalf("intraday requested breadth or failed: %v", err)
	}
	last, _ := parseYMD(full.BreadthHistory[119].D)
	svc.nowFn = func() time.Time { return last.AddDate(0, 0, 1) }
	if err := svc.SyncModule(ctx, ModuleSentiment, "schedule"); err != nil {
		t.Fatal(err)
	}
	prev := svc.GetPublicDashboard().Sentiment
	if len(prev.BreadthHistory) != 120 || prev.BreadthHistory[0] != full.BreadthHistory[0] || prev.BreadthHistory[119].D != full.BreadthHistory[119].D || up.normalCalls.Load() != 30 {
		t.Fatal("320-bar refresh must retain the older annual observations")
	}
	up.failRank = true
	if err = svc.SyncModule(ctx, ModuleSentiment, "live"); err == nil || svc.GetPublicDashboard().Sentiment != prev || svc.GetPublicDashboard().Health[ModuleSentiment].Status != "ok" {
		t.Fatal("rank outage should retain last snapshot")
	}
}

func TestNormalizeLegacyRadarConfig(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "radar.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	cfg := DefaultConfig()
	cfg.Ratio.LegBSym, cfg.Ratio.LegBCode, cfg.Ratio.LegBName = "sh000922", "000922", "中证红利"
	cfg.Ratio.Years = 8
	cfg.Modules = cfg.Modules[:6]
	cfg.Modules[0].Enabled = false
	cfg.Modules[0].SortOrder = 99
	cfg.Modules[0].Title = "自定义"
	raw, _ := json.Marshal(cfg)
	if _, err = conn.Exec(`INSERT INTO radar_config (key,value_json,updated_at) VALUES (?,?,?)`, configDBKey, string(raw), ""); err != nil {
		t.Fatal(err)
	}
	svc := NewService(conn, &fakeUpstream{})
	var stored Config
	var saved string
	if err = conn.QueryRow(`SELECT value_json FROM radar_config WHERE key=?`, configDBKey).Scan(&saved); err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal([]byte(saved), &stored); err != nil {
		t.Fatal(err)
	}
	if r := stored.Ratio; r.LegBSym != "H00922" || r.LegBCode != "H00922" || r.LegBName != "中证红利全收益" || r.Years != 8 {
		t.Fatal("legacy dividend leg not upgraded", r)
	}
	mods := stored.Modules
	if len(mods) != 7 || mods[6] != DefaultConfig().Modules[6] || mods[5].Title != "自定义" || mods[5].Enabled {
		t.Fatalf("unexpected migration %+v", mods)
	}
	mods[6].Enabled = false
	mods[6].SortOrder = 0
	if _, err = svc.SaveConfig(context.Background(), stored); err != nil {
		t.Fatal(err)
	}
	svc = NewService(conn, &fakeUpstream{})
	h := svc.GetAdminOverview(context.Background()).Health
	if len(h) != 7 || h[0].Key != ModuleSentiment || h[0].Enabled || h[0].SortOrder != 1 {
		t.Fatalf("admin choices lost: %+v", h)
	}
	if _, ok := svc.GetPublicDashboard().Health[ModuleSentiment]; ok {
		t.Fatal("disabled module visible")
	}
}

type blockedBreadth struct {
	fakeUpstream
	entered chan struct{}
	release chan struct{}
}

func (u *blockedBreadth) FetchTencentKline(ctx context.Context, sym string, count int, fq string) ([]DailyBar, error) {
	if fq == "qfq" {
		select {
		case u.entered <- struct{}{}:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		select {
		case <-u.release:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	return u.fakeUpstream.FetchTencentKline(ctx, sym, count, fq)
}

func TestLiveDoesNotWaitForBreadthBackfill(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "radar.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	up := &blockedBreadth{entered: make(chan struct{}, 30), release: make(chan struct{})}
	svc := NewService(conn, up)
	done := make(chan error, 1)
	go func() { done <- svc.SyncModule(ctx, ModuleSentiment, "schedule") }()
	for range 3 {
		select {
		case <-up.entered:
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	live := make(chan error, 1)
	go func() { live <- svc.SyncModule(ctx, ModuleSentiment, "live") }()
	select {
	case err := <-live:
		if err != nil || len(svc.GetPublicDashboard().Sentiment.BreadthHistory) != 0 {
			t.Fatalf("cold live refresh: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("live waited on the full sync")
	}
	if len(up.entered) != 0 {
		t.Fatal("more than three concurrent breadth requests")
	}
	close(up.release)
	if err := <-done; err != nil || len(svc.GetPublicDashboard().Sentiment.BreadthHistory) != 120 {
		t.Fatalf("full sync: %v", err)
	}
}

type spotProbe struct {
	fakeUpstream
	history atomic.Int32
	entered chan struct{}
	release chan struct{}
}

func (p *spotProbe) FetchTencentKline(ctx context.Context, sym string, n int, fq string) ([]DailyBar, error) {
	p.history.Add(1)
	return p.fakeUpstream.FetchTencentKline(ctx, sym, n, fq)
}

func (p *spotProbe) FetchTencentRealtime(ctx context.Context, syms []string) (map[string]RealtimeQuote, error) {
	if len(syms) == 1 && syms[0] == "probe" && p.entered != nil {
		close(p.entered)
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-p.release:
			return nil, errors.New("报价失败")
		}
	}
	return p.fakeUpstream.FetchTencentRealtime(ctx, syms)
}

func TestLiveFailurePreservesHealthAndIsolatesScheduledSync(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "live.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	p := &spotProbe{entered: make(chan struct{}), release: make(chan struct{})}
	s := NewService(conn, p)
	ctx, cancel := context.WithTimeout(t.Context(), 6*time.Second)
	defer cancel()
	seed := func(module string, payload any) {
		data, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		s.recordSuccess(module, "schedule", s.cfgRev, data, "2026-12-24", "2026-12-24T08:00:00Z", 10)
	}
	seed(ModuleRegime, RegimeSnapshot{Markets: []RegimeMarketItem{{Sym: "probe", Close: 100, Phase: "牛", At: "2026-12-24"}}})
	seed(ModuleRatio, RatioSnapshot{N: 2500})
	live := make(chan error, 1)
	go func() { _, _, err := s.RefreshLive(ctx); live <- err }()
	select {
	case <-p.entered:
	case <-ctx.Done():
		t.Fatal("spot path not used")
	}
	if n := p.history.Load(); n != 0 {
		t.Fatal("unexpected history fetch", n)
	}
	// The scheduled worker must complete independently of the blocked spot quote.
	if err := s.SyncModule(ctx, ModuleRegime, "schedule"); err != nil {
		t.Fatal(err)
	}
	if p.history.Load() == 0 {
		t.Fatal("scheduled sync joined the live flight")
	}
	prior := s.GetPublicDashboard().Regime
	close(p.release)
	if err := <-live; err == nil {
		t.Fatal("expected warning")
	}
	if s.GetPublicDashboard().Regime != prior {
		t.Fatal("live failure replaced full sync")
	}
	for _, svc := range []*Service{s, NewService(conn, p)} {
		h := svc.GetPublicDashboard().Health[ModuleRegime]
		if h.Status != "ok" || h.ErrorMsg != "" {
			t.Fatal(h)
		}
	}
	var failures int
	if err := conn.QueryRow("SELECT count(*) FROM radar_sync_logs WHERE trigger='live' AND module=? AND status='error'", ModuleRegime).Scan(&failures); err != nil || failures != 1 {
		t.Fatal(failures, err)
	}
}

func TestLiveSpotDetachedFromFirstCaller(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "live.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	p := &spotProbe{}
	s := NewService(conn, p)
	s.nowFn = func() time.Time { return time.Date(2026, 12, 25, 11, 0, 0, 0, beijingLoc) }
	s.recordSuccess(ModuleRegime, "schedule", s.cfgRev, []byte(`{"markets":[{"sym":"probe","close":100,"phase":"牛","at":"2026-12-24"}]}`), "", "", 1)
	old := s.GetPublicDashboard().Regime
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := s.SyncModule(ctx, ModuleRegime, "live"); err != nil {
		t.Fatal(err)
	}
	next := s.GetPublicDashboard().Regime
	if p.history.Load() != 0 || old.Markets[0].Close != 100 || next.Markets[0].Close != 1.5 || next.Bull != 1 || next.SnapAt == "" {
		t.Fatal(old, next)
	}
}

type ratioSource struct {
	fakeUpstream
	fail             bool
	code, start, end string
	fallback         atomic.Bool
}

func (u *ratioSource) FetchCSIndexPerf(ctx context.Context, code, start, end string) ([]DailyBar, error) {
	u.code, u.start, u.end = code, start, end
	if u.fail {
		return nil, errors.New("指数暂不可用")
	}
	return u.fakeUpstream.FetchCSIndexPerf(ctx, code, start, end)
}

func (u *ratioSource) FetchTencentKline(ctx context.Context, sym string, count int, fq string) ([]DailyBar, error) {
	if sym == "sh000922" && fq == "" {
		u.fallback.Store(true)
	}
	return u.fakeUpstream.FetchTencentKline(ctx, sym, count, fq)
}

func TestRatioTotalReturnAndFallback(t *testing.T) {
	cfg := DefaultConfig().Ratio
	for _, fail := range []bool{false, true} {
		up := &ratioSource{fail: fail}
		s := &Service{upstream: up, nowFn: func() time.Time { return time.Date(2026, 12, 25, 16, 0, 0, 0, beijingLoc) }}
		r, err := s.fetchAndComputeRatio(t.Context(), cfg)
		if err != nil {
			t.Fatal(err)
		}
		if up.code != "H00922" || up.start != "2015-12-25" || up.end != "2026-12-25" || up.fallback.Load() != fail {
			t.Fatal(up.code, up.start, up.end, up.fallback.Load())
		}
		if fail && (r.LegBCode != "000922" || r.LegBName != "中证红利") || !fail && (r.LegBCode != "H00922" || r.LegBName != "中证红利全收益") {
			t.Fatal(r.LegBCode, r.LegBName)
		}
	}
}

type tailSource struct {
	fakeUpstream
	gainers, losers      int
	gainCalls, lossCalls atomic.Int32
	failAt               int32
}

func (u *tailSource) FetchTencentAStockRank(_ context.Context, dir string, offset, count int) (TencentRankPage, error) {
	page := TencentRankPage{Total: u.total}
	if offset != 0 && !(dir == "down" && offset == (u.total-1)/2 && count == 2) {
		calls := &u.gainCalls
		if dir == "up" {
			calls = &u.lossCalls
		}
		if calls.Add(1) == u.failAt {
			return page, nil
		}
		if count > 200 || offset < 200 || offset+count > min(u.total, 5000) {
			return page, errors.New("越界")
		}
	}
	for i := offset; i < offset+count; i++ {
		rank := i
		if dir == "up" {
			rank = u.total - 1 - i
		}
		v := "0"
		if rank < u.gainers {
			v = "5.00"
		} else if rank >= u.total-u.losers {
			v = "-5.00"
		}
		page.Rows = append(page.Rows, TencentRankRow{ZDF: v})
	}
	return page, nil
}

func TestSentimentTailSearchAndFallback(t *testing.T) {
	for _, tc := range []struct {
		total, up, down  int
		fail             int32
		wantUp, wantDown int
	}{
		{4606, 473, 301, 0, 473, 301},
		{4605, 2876, 120, 0, 2876, 120},
		{501, 207, 200, 0, 207, 200},
		{4606, 473, 301, 3, 200, 200},
		{10000, 4921, 77, 0, 4921, 77},
		{10000, 5213, 234, 0, 5000, 234},
		{4606, 120, 3578, 0, 120, 3578},
		{4606, 199, 199, 0, 199, 199},
	} {
		up := &tailSource{fakeUpstream: fakeUpstream{total: tc.total}, gainers: tc.up, losers: tc.down, failAt: tc.fail}
		s := &Service{upstream: up}
		in, err := s.fetchSentimentInputs(t.Context(), true)
		if err != nil {
			t.Fatal(err)
		}
		snap, err := computeSentimentSnapshot(in, in.quotes["sh000300"], nil, nil, nil, time.Now())
		if err != nil {
			t.Fatal(err)
		}
		o := snap.Overview
		if o.StrongUp != tc.wantUp || o.DeepDown != tc.wantDown || o.LimitUp != 0 || o.LimitDown != 0 || up.gainCalls.Load() > 5 || up.lossCalls.Load() > 5 ||
			(tc.up < 200 && up.gainCalls.Load() != 0) || (tc.down < 200 && up.lossCalls.Load() != 0) {
			t.Fatalf("case %+v: %+v, requests %d/%d", tc, o, up.gainCalls.Load(), up.lossCalls.Load())
		}
	}
}

func TestLegacyUnitsAreNotRepublished(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "legacy.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	s := NewService(conn, &fakeUpstream{})
	s.recordSuccess(ModuleSG, "schedule", s.cfgRev, []byte(`{"w5":{"spread":61}}`), "", "", 1)
	s.recordSuccess(ModuleDivChannel, "schedule", s.cfgRev, []byte(`{"sigma":500}`), "", "", 1)
	s = NewService(conn, &fakeUpstream{})
	if d := s.GetPublicDashboard(); d.SG != nil || d.DivChannel != nil {
		t.Fatal("old cumulative spread or point-based channel was republished with new units")
	}
	for _, module := range []string{ModuleSG, ModuleDivChannel} {
		if err := s.SyncModule(t.Context(), module, "startup"); err != nil {
			t.Fatal(err)
		}
	}
	if d := NewService(conn, &fakeUpstream{}).GetPublicDashboard(); d.SG == nil || d.DivChannel == nil {
		t.Fatal("refreshed snapshots should survive restart")
	}
}
