package etf

import (
	"context"
	"errors"
	"fmt"
	"math"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"observatory/internal/db"
)

func TestParseTencentQuotesAndSinaAndSSE(t *testing.T) {
	// Include raw non-UTF8 GBK bytes in the name slot [1] to verify ASCII-only parsing.
	gbkName := string([]byte{0xbb, 0xa6, 0xc9, 0xee, '3', '0', '0'})
	fields := make([]string, 75)
	fields[1] = gbkName
	fields[2] = "510300"
	fields[3] = "3.978"
	fields[4] = "4.006"
	fields[7] = "3846932"
	fields[8] = "5517741"
	fields[30] = "20261225161439"
	fields[32] = "-0.70"
	fields[37] = "374361"
	fields[44] = "2710.88"
	fields[57] = "374361.3571"
	fields[72] = "68146687700"
	payload := `v_sh510300="` + joinTilde(fields) + `";`

	quotes := ParseTencentQuotes([]byte(payload))
	q, ok := quotes["sh510300"]
	if !ok {
		t.Fatalf("expected sh510300 quote")
	}
	if q.Price != 3.978 || q.PrevClose != 4.006 || q.TradeDate != "2026-12-25" || q.QuoteTime != "2026-12-25 16:14:39" {
		t.Fatalf("unexpected quote basics: %+v", q)
	}
	if math.Abs(q.TurnoverYi-37.43613571) > 1e-4 {
		t.Fatalf("unexpected turnoverYi: %v", q.TurnoverYi)
	}
	if math.Abs(q.SharesYi-681.466877) > 1e-4 {
		t.Fatalf("unexpected sharesYi: %v", q.SharesYi)
	}

	if q.VolumeYiFen != 9.364673 {
		t.Fatal("expected combined inner and outer volume", q.VolumeYiFen)
	}
	fields[6] = "9500000"
	withVolume := ParseTencentQuotes([]byte("v_sh510300=" + joinTilde(fields) + ";"))["sh510300"]
	if withVolume.VolumeYiFen != 9.5 {
		t.Fatal("expected reported volume", withVolume.VolumeYiFen)
	}

	// Active net buy: (3846932 - 5517741) / (3846932 + 5517741) * 37.43613571 ≈ -6.679
	netBuy := computeActiveNetBuyYi(q)
	if math.Abs(netBuy-(-6.679)) > 0.02 {
		t.Fatalf("unexpected active net buy: %v", netBuy)
	}

	// Sina 5m
	m5Raw := `/*<script>*/var _x=([{"day":"2026-12-25 14:40:00","open":"3.989","high":"3.990","low":"3.985","close":"3.986","volume":"10941400","amount":"43631754.59"}]);`
	m5, err := ParseSina5m([]byte(m5Raw))
	if err != nil || len(m5) != 1 || math.Abs(m5[0].Amount-43631754.59) > 1 {
		t.Fatalf("ParseSina5m failed: len=%d err=%v", len(m5), err)
	}

	// Sina daily
	dRaw := `var _x=([{"day":"2026-12-24","open":"4.000","high":"4.000","low":"4.000","close":"4.000","volume":"1000000000"}]);`
	daily, err := ParseSinaDaily([]byte(dRaw))
	if err != nil || len(daily) != 1 || math.Abs(daily[0].TurnoverYi-40.0) > 1e-4 {
		t.Fatalf("ParseSinaDaily failed: %+v err=%v", daily, err)
	}

	// SSE shares (万份 -> 亿份)
	sseRaw := `{"pageHelp":{"data":[{"STAT_DATE":"2026-12-25","SEC_CODE":"510300","TOT_VOL":"6,814,668.77"}]}}`
	sseMap, statDate, err := ParseSSEDailyShares([]byte(sseRaw))
	if err != nil || statDate != "2026-12-25" || math.Abs(sseMap["510300"]-681.466877) > 1e-4 {
		t.Fatalf("ParseSSEDailyShares failed: map=%v date=%s err=%v", sseMap, statDate, err)
	}
}

func joinTilde(parts []string) string {
	out := ""
	for i, p := range parts {
		if i > 0 {
			out += "~"
		}
		out += p
	}
	return out
}

func synthetic5mDay(date string, bucketAmounts [48]float64) []MinuteBar {
	bars := make([]MinuteBar, 0, 48)
	for i := 0; i < 48; i++ {
		var mins int
		if i < 24 {
			mins = 9*60 + 35 + i*5
		} else {
			mins = 13*60 + 5 + (i-24)*5
		}
		ts := fmt.Sprintf("%s %02d:%02d:00", date, mins/60, mins%60)
		bars = append(bars, MinuteBar{
			Day: ts, Open: 4.0, High: 4.0, Low: 4.0, Close: 4.0,
			Volume: bucketAmounts[i] / 4.0,
			Amount: bucketAmounts[i],
		})
	}
	return bars
}

func TestBuildBaselineAndIntradayAlignment(t *testing.T) {
	// Put 60% of volume in morning (buckets 0..23), 25% in 13:05..14:30 (24..41), 15% in 14:35..15:00 (42..47).
	var pattern [48]float64
	for i := 0; i < 24; i++ {
		pattern[i] = 60e8 / 24.0
	}
	for i := 24; i < 42; i++ {
		pattern[i] = 25e8 / 18.0
	}
	for i := 42; i < 48; i++ {
		pattern[i] = 15e8 / 6.0
	}
	m5 := append(synthetic5mDay("2026-12-23", pattern), synthetic5mDay("2026-12-24", pattern)...)
	daily := []DailyBar{
		{Date: "2026-12-23", Close: 4.0, TurnoverYi: 99.0},
		{Date: "2026-12-24", Close: 4.0, TurnoverYi: 99.0},
	}

	nowClosed := time.Date(2026, 12, 24, 16, 0, 0, 0, bjLoc)
	b := BuildBaseline("510300", m5, daily, nowClosed)

	// Exact 5m sum is 100.0 亿元, overriding the 99.0 daily estimate.
	if math.Abs(b.Avg20TurnoverYi-100.0) > 1e-3 {
		t.Fatalf("expected avg20=100.0, got %v", b.Avg20TurnoverYi)
	}
	if math.Abs(b.IntradayCurve[23]-0.60) > 1e-3 {
		t.Fatalf("expected 11:30 curve=0.60, got %v", b.IntradayCurve[23])
	}
	if math.Abs(b.Tail20AvgPct-15.0) > 0.05 {
		t.Fatalf("expected tail20AvgPct=15.0, got %v", b.Tail20AvgPct)
	}
	if b.LastTailPct == nil || math.Abs(*b.LastTailPct-15.0) > 0.05 {
		t.Fatalf("expected lastTailPct=15.0, got %v", b.LastTailPct)
	}

	// Verify intraday lunch alignment on Friday 2026-12-25 12:00:
	// Current turnover 120 亿 against 20d avg 100 亿 * 60% expected progress = 2.00x!
	lunchTime := time.Date(2026, 12, 25, 12, 0, 0, 0, bjLoc)
	cfg := Config{
		StrongRatio: 1.8,
		MidRatio:    1.3,
		Items: []ETFConfigItem{
			{Code: "510300", Market: "sh", Name: "沪深300ETF", IndexName: "沪深300", Group: GroupCore, Enabled: true, SortOrder: 1},
		},
	}
	quotes := map[string]Quote{
		"sh510300": {
			Symbol: "sh510300", Code: "510300", Market: "sh",
			Price: 4.0, PrevClose: 3.9, ChangePct: 2.56,
			OuterVol: 700, InnerVol: 300, TurnoverYi: 120.0,
			SharesYi: 680.0, TradeDate: "2026-12-25", QuoteTime: "2026-12-25 11:30:00",
		},
	}
	dash := ComputeDashboard(cfg, quotes, map[string]Baseline{"510300": b}, nil, lunchTime, SyncHealthDTO{Status: "ok"}, 0)
	if dash.MarketState != "lunch" {
		t.Fatalf("expected lunch market state, got %s", dash.MarketState)
	}
	if math.Abs(dash.Verdict.Ratio-2.0) > 0.02 {
		t.Fatalf("expected aligned ratio 2.0, got %v", dash.Verdict.Ratio)
	}
	if dash.Verdict.Level != "hot" {
		t.Fatalf("expected hot verdict level, got %s", dash.Verdict.Level)
	}

	// Holiday guard: weekday 10:30 BJ, but quote is still from previous day -> must fall back to closed review!
	holidayTime := time.Date(2026, 12, 28, 10, 30, 0, 0, bjLoc)
	dashHoliday := ComputeDashboard(cfg, quotes, map[string]Baseline{"510300": b}, nil, holidayTime, SyncHealthDTO{Status: "ok"}, 0)
	if dashHoliday.MarketState != "closed" {
		t.Fatalf("expected holiday closed state, got %s", dashHoliday.MarketState)
	}
	if math.Abs(dashHoliday.Verdict.Ratio-1.20) > 0.02 {
		t.Fatalf("expected full-day ratio 1.20 on holiday, got %v", dashHoliday.Verdict.Ratio)
	}
}

func TestShareChartsChainLinkAndStaleGuard(t *testing.T) {
	coreCodes := map[string]bool{"510300": true, "510310": true, "510050": true, "159915": true}
	markets := map[string]string{"510300": "sh", "510310": "sh", "510050": "sh", "159915": "sz"}

	// Day 1-2: only 3 SSE ETFs exist (total 1000 -> 1050, +5%).
	// Day 3: SZSE 159915 enters with 500 亿份 while SSE stays flat (0 change) -> MUST produce 0 delta and NO index jump!
	// Day 4: All 3 SSE qt rows unchanged (>=70% stale) while SZSE rises +30 -> SSE stale flagged, only SZSE +30 counted.
	rows := []DailyShareRow{
		{Code: "510300", TradeDate: "2026-12-22", SharesYi: 500, Source: "sse"},
		{Code: "510310", TradeDate: "2026-12-22", SharesYi: 300, Source: "sse"},
		{Code: "510050", TradeDate: "2026-12-22", SharesYi: 200, Source: "sse"},

		{Code: "510300", TradeDate: "2026-12-23", SharesYi: 530, Source: "sse"},
		{Code: "510310", TradeDate: "2026-12-23", SharesYi: 310, Source: "sse"},
		{Code: "510050", TradeDate: "2026-12-23", SharesYi: 210, Source: "sse"},

		{Code: "510300", TradeDate: "2026-12-24", SharesYi: 530, Source: "sse"},
		{Code: "510310", TradeDate: "2026-12-24", SharesYi: 310, Source: "sse"},
		{Code: "510050", TradeDate: "2026-12-24", SharesYi: 210, Source: "sse"},
		{Code: "159915", TradeDate: "2026-12-24", SharesYi: 500, Source: "qt"},

		{Code: "510300", TradeDate: "2026-12-25", SharesYi: 530, Source: "qt"},
		{Code: "510310", TradeDate: "2026-12-25", SharesYi: 310, Source: "qt"},
		{Code: "510050", TradeDate: "2026-12-25", SharesYi: 210, Source: "qt"},
		{Code: "159915", TradeDate: "2026-12-25", SharesYi: 530, Source: "qt"},
	}

	charts := computeShareCharts(rows, coreCodes, markets, 4, 2)
	if len(charts.Daily) != 4 {
		t.Fatalf("expected 4 chart days, got %d", len(charts.Daily))
	}
	// Day 2: +50 / 1000 = +5% -> index 105.00
	if math.Abs(charts.Daily[1].DeltaYiFen-50.0) > 0.01 || math.Abs(charts.Daily[1].IndexBase100-105.0) > 0.02 {
		t.Fatalf("unexpected day 2: %+v", charts.Daily[1])
	}
	// Day 3 (SZSE entry): 0 delta, index stays 105.00!
	if math.Abs(charts.Daily[2].DeltaYiFen) > 0.01 || math.Abs(charts.Daily[2].IndexBase100-105.0) > 0.02 {
		t.Fatalf("SZSE entry caused artificial jump: %+v", charts.Daily[2])
	}
	// Day 4: SH stale flagged, SZ +30 over comparable base (1050 + 500 = 1550)
	if !charts.Daily[3].SHStale || math.Abs(charts.Daily[3].DeltaYiFen-30.0) > 0.01 {
		t.Fatalf("unexpected day 4 stale handling: %+v", charts.Daily[3])
	}
}

type mockUpstream struct {
	mu         sync.Mutex
	failQuotes bool
	quoteCalls atomic.Int32
	sseCalls   atomic.Int32
	quoteDelay time.Duration
}

func (m *mockUpstream) FetchQuotes(ctx context.Context, syms []string) (map[string]Quote, error) {
	m.quoteCalls.Add(1)
	if m.quoteDelay > 0 {
		select {
		case <-time.After(m.quoteDelay):
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	m.mu.Lock()
	fail := m.failQuotes
	m.mu.Unlock()
	if fail {
		return nil, errors.New("upstream timeout")
	}
	out := make(map[string]Quote, len(syms))
	for _, sym := range syms {
		out[sym] = Quote{
			Symbol: sym, Code: sym[2:], Market: sym[:2],
			Price: 4.0, PrevClose: 3.95, ChangePct: 1.27,
			OuterVol: 6000, InnerVol: 4000, TurnoverYi: 50.0,
			MarketCapYi: 2000.0, SharesYi: 500.0,
			TradeDate: "2026-12-25", QuoteTime: "2026-12-25 15:00:00",
		}
	}
	return out, nil
}

func (m *mockUpstream) FetchSina5m(_ context.Context, _ string, _ int) ([]MinuteBar, error) {
	var pat [48]float64
	for i := range pat {
		pat[i] = 40e8 / 48.0
	}
	return append(synthetic5mDay("2026-12-23", pat), synthetic5mDay("2026-12-24", pat)...), nil
}

func (m *mockUpstream) FetchSinaDaily(_ context.Context, _ string, _ int) ([]DailyBar, error) {
	return []DailyBar{
		{Date: "2026-12-23", Open: 4.0, High: 4.0, Low: 4.0, Close: 4.0, TurnoverYi: 40.0},
		{Date: "2026-12-24", Open: 4.0, High: 4.0, Low: 4.0, Close: 4.0, TurnoverYi: 40.0},
		{Date: "2026-12-25", Open: 4.0, High: 4.0, Low: 4.0, Close: 4.0, TurnoverYi: 50.0},
	}, nil
}

func (m *mockUpstream) FetchTencentDaily(ctx context.Context, sym string, count int) ([]DailyBar, error) {
	return m.FetchSinaDaily(ctx, sym, count)
}

func (m *mockUpstream) FetchSSEDailyShares(_ context.Context, tradeDate string) (map[string]float64, string, error) {
	m.sseCalls.Add(1)
	d := tradeDate
	if d == "" {
		d = "2026-12-25"
	}
	base := 500.0
	if d == "2026-12-24" {
		base = 495.0
	} else if d == "2026-12-23" {
		base = 490.0
	}
	return map[string]float64{"510300": base, "510310": base * 0.6}, d, nil
}

func TestServiceSyncRateLimitAndHealthPreservation(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "etf_test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()

	mock := &mockUpstream{}
	now := time.Date(2026, 12, 25, 16, 0, 0, 0, bjLoc)
	svc := NewService(conn, mock)
	svc.nowFn = func() time.Time { return now }

	// Shrink config to 3 ETFs for fast test.
	smallCfg := Config{
		StrongRatio: 1.8,
		MidRatio:    1.3,
		Items: []ETFConfigItem{
			{Code: "510300", Market: "sh", Name: "沪深300ETF", IndexName: "沪深300", Group: GroupCore, HuijinSharesYi: fptr(735.1), Enabled: true, SortOrder: 1},
			{Code: "510310", Market: "sh", Name: "沪深300易方达", IndexName: "沪深300", Group: GroupCore, HuijinSharesYi: fptr(558.9), Enabled: true, SortOrder: 2},
			{Code: "159915", Market: "sz", Name: "创业板ETF", IndexName: "创业板指", Group: GroupCore, HuijinSharesYi: fptr(170.2), Enabled: true, SortOrder: 3},
		},
	}
	if _, err := svc.SaveConfig(t.Context(), smallCfg); err != nil {
		t.Fatalf("SaveConfig failed: %v", err)
	}

	if err := svc.SyncBaseline(t.Context(), "test"); err != nil {
		t.Fatalf("SyncBaseline failed: %v", err)
	}
	if _, err := svc.BackfillSSEShares(t.Context(), 10, "test"); err != nil {
		t.Fatalf("BackfillSSEShares failed: %v", err)
	}

	dash := svc.GetPublicDashboard()
	if dash.SyncHealth.Status != "ok" || len(dash.Items) != 3 {
		t.Fatalf("unexpected dashboard after sync: status=%s items=%d", dash.SyncHealth.Status, len(dash.Items))
	}
	if len(dash.ShareCharts.Daily) < 2 {
		t.Fatalf("expected backfilled share chart points, got %d", len(dash.ShareCharts.Daily))
	}

	// Advance clock past global cooldown, then verify per-IP rate limit fires BEFORE singleflight.
	now = now.Add(30 * time.Second)
	_, executed, err := svc.RefreshLive(t.Context(), "1.2.3.4")
	if err != nil || !executed {
		t.Fatalf("first RefreshLive should succeed: executed=%v err=%v", executed, err)
	}
	// Same IP immediately -> ErrRateLimit without hitting upstream again.
	callsBefore := mock.quoteCalls.Load()
	_, _, err = svc.RefreshLive(t.Context(), "1.2.3.4")
	if !errors.Is(err, ErrRateLimit) {
		t.Fatalf("expected ErrRateLimit for rapid same-IP call, got %v", err)
	}
	if mock.quoteCalls.Load() != callsBefore {
		t.Fatalf("rate-limited request must not hit upstream")
	}

	// Advance past cooldown and simulate upstream failure -> healthy snapshot MUST stay intact!
	now = now.Add(30 * time.Second)
	mock.mu.Lock()
	mock.failQuotes = true
	mock.mu.Unlock()
	dashAfterFail, executed, err := svc.RefreshLive(t.Context(), "5.6.7.8")
	if err == nil || executed {
		t.Fatalf("expected live error on failing upstream")
	}
	if dashAfterFail.SyncHealth.Status != "ok" || dashAfterFail.CoreSummary.TurnoverYi <= 0 {
		t.Fatalf("healthy snapshot was corrupted after live failure: %+v", dashAfterFail.SyncHealth)
	}

	// Admin overview + reset + clear cache round-trip.
	ov := svc.GetAdminOverview(t.Context())
	if ov.ShareDatesTotal < 2 || len(ov.Logs) == 0 {
		t.Fatalf("unexpected admin overview: dates=%d logs=%d", ov.ShareDatesTotal, len(ov.Logs))
	}
	if err := svc.ClearCache(t.Context()); err != nil {
		t.Fatalf("ClearCache failed: %v", err)
	}
	resetCfg, err := svc.ResetConfig(t.Context())
	if err != nil || len(resetCfg.Items) != 24 {
		t.Fatalf("ResetConfig expected 24 items, got %d err=%v", len(resetCfg.Items), err)
	}
}

func TestTrimmedBaselineResistsPulses(t *testing.T) {
	if trimmedMean(nil, .1) != 0 || trimmedMean([]float64{1, 9}, .1) != 5 {
		t.Fatal("small sample mean")
	}
	var bars []MinuteBar
	for d := 1; d <= 20; d++ {
		var amounts [48]float64
		for i := range amounts {
			amounts[i] = 1e8
		}
		if d <= 2 {
			amounts[0] = 1e11
		}
		if d >= 19 {
			for i := range amounts {
				amounts[i] = 1e5
			}
			amounts[47] = 1e8
		}
		bars = append(bars, synthetic5mDay(fmt.Sprintf("2026-11-%02d", d), amounts)...)
	}
	b := BuildBaseline("510300", bars, nil, time.Date(2026, 12, 25, 16, 0, 0, 0, bjLoc))
	if b.Avg20TurnoverYi != 48 || b.Tail20AvgPct != 12.5 || b.LastTailPct == nil || *b.LastTailPct < 95 || len(b.IntradayCurve) != 48 {
		t.Fatal(b)
	}
	for i, v := range b.IntradayCurve {
		if v != roundN(float64(i+1)/48, 5) {
			t.Fatal(i, v)
		}
	}
}

func TestShareFlowUsesAverageTradePrice(t *testing.T) {
	cfg := DefaultConfig()
	cfg.Items = cfg.Items[:1]
	item := cfg.Items[0]
	rows := []DailyShareRow{{Code: item.Code, TradeDate: "2026-12-24", SharesYi: 100, Source: "sse"}}
	for _, tc := range []struct{ volume, want float64 }{{10, 8.4}, {0, 8}, {5, 8}} {
		q := Quote{Price: 4, TradeDate: "2026-12-25", SharesYi: 102, TurnoverYi: 42, VolumeYiFen: tc.volume}
		dash := ComputeDashboard(cfg, map[string]Quote{item.Symbol(): q}, nil, rows, time.Now(), SyncHealthDTO{}, 0)
		got := dash.Items[0]
		if got.ShareFlowYi == nil || *got.ShareFlowYi != tc.want || got.ScaleYi != 408 || dash.CoreSummary.ShareFlowYi == nil || *dash.CoreSummary.ShareFlowYi != tc.want {
			t.Fatal(tc, got, dash.CoreSummary)
		}
	}
}
