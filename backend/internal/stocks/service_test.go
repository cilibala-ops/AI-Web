package stocks

import (
	"context"
	"errors"
	"io"
	"math"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"observatory/internal/db"
	"observatory/internal/radar"
)

func near(t *testing.T, x *float64, want float64) {
	t.Helper()
	if x == nil {
		t.Fatalf("missing value, want %v", want)
	}
	if math.Abs(*x-want) > 1e-7 {
		t.Fatalf("got %v, want %v", *x, want)
	}
}

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestSECDiscoveryAndAggregation(t *testing.T) {
	const row = `<ns:infoTable><ns:nameOfIssuer>APPLE INC</ns:nameOfIssuer><titleOfClass>COM</titleOfClass><ns:cusip>037833100</ns:cusip><ns:value>472572546</ns:value><ns:shrsOrPrnAmt><ns:sshPrnamt>1000000</ns:sshPrnamt></ns:shrsOrPrnAmt></ns:infoTable>`
	u := NewHTTPSECUpstream()
	var last time.Time
	u.client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		if r.UserAgent() != "ObservatoryApp research@kaopu.yellven.top" || time.Since(last) < 250*time.Millisecond {
			t.Fatal("SEC request policy")
		}
		last = time.Now()
		var body string
		switch r.URL.Path {
		case "/submissions/CIK0001067983.json":
			body = `{"filings":{"recent":{"form":["4","13F-HR","13F-HR/A","13F-HR"],"accessionNumber":["","123-45","","999"],"reportDate":["","2026-09-30","","2026-06-30"],"filingDate":["","2026-11-13","","2026-08-14"]}}}`
		case "/Archives/edgar/data/1067983/12345/index.json":
			body = `{"directory":{"item":[{"name":"PrimaryDoc.xml"},{"name":"table.XML"}]}}`
		case "/Archives/edgar/data/1067983/12345/table.XML":
			body = `<informationTable xmlns="urn:default" xmlns:ns="urn:sec">` + row + row + strings.Replace(row, "</ns:infoTable>", "<putCall>Call</putCall></ns:infoTable>", 1) + "</informationTable>"
		case "/files/company_tickers.json":
			body = `{"0":{"ticker":"TEST","title":"Test, Inc. /DE/"}}`
		default:
			t.Fatal(r.URL)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	f, err := u.Filings(t.Context(), managers[0].CIK)
	if err != nil || len(f) != 2 || f[1].ReportDate != "2026-06-30" {
		t.Fatal(f, err)
	}
	rows, err := u.Positions(t.Context(), managers[0].CIK, f[0])
	if err != nil {
		t.Fatal(err)
	}
	m, total := aggregate(rows, nil)
	h := m[key{"037833100", ""}]
	if len(m) != 2 || h.ValueUSD != 945145092 || h.Shares != 2000000 || h.Class != "COM" || h.Ticker != "AAPL" || total != 3*472572546 || m[key{"037833100", "CALL"}].Shares != 1000000 {
		t.Fatal(m, total)
	}
	near(t, h.AvgEstPrice, 472.572546)
	near(t, &h.WeightPct, 200.0/3)
	tickers, err := u.Tickers(t.Context())
	if err != nil || tickers[normalizeIssuer("TEST CORP")] != "TEST" {
		t.Fatal(tickers, err)
	}
	if _, err := parsePositions([]byte("<error/>")); err == nil {
		t.Fatal("accepted empty table")
	}
}

func TestChangesAndConsensus(t *testing.T) {
	var old, cur []Position
	for _, id := range []string{"A", "B", "C", "D", "E", "F"} {
		old = append(old, Position{CUSIP: id, Shares: 100, Value: int64(id[0])})
	}
	for id, n := range map[string]int64{"A": 102, "B": 98, "C": 99, "D": 101, "G": 25} {
		cur = append(cur, Position{CUSIP: id, Shares: n, Value: n})
	}
	d := compare(Summary{}, cur, old, nil)
	for _, h := range d.Holdings {
		if h.Action != map[string]string{"A": "ADD", "B": "TRIM", "C": "HOLD", "D": "HOLD", "G": "NEW"}[h.CUSIP] {
			t.Fatal(h)
		}
		if h.CUSIP == "B" {
			near(t, h.ShareChangePct, -2)
		}
		if h.CUSIP == "G" && h.ShareChangePct != nil {
			t.Fatal("missing baseline")
		}
	}
	if len(d.Exited) != 2 || d.Exited[0].CUSIP != "F" || d.Exited[1].Action != "EXIT" {
		t.Fatal(d.Exited)
	}
	all := map[string]Detail{}
	for i, m := range managers[:3] {
		rows := []Position{{CUSIP: "A", Value: 5}, {CUSIP: "OPT", PutCall: "Put", Value: 500}}
		if i < 2 {
			rows = append(rows, Position{CUSIP: "B", Value: 50}, Position{CUSIP: "C", Value: 90})
		}
		all[m.CIK] = compare(Summary{Manager: m, ReportDate: "2026-09-30"}, rows, old, nil)
	}
	list := overview(all).Consensus
	if len(list) != 3 || list[0].CUSIP != "A" || list[0].HolderCount != 3 || list[1].CUSIP != "C" || list[1].TotalValueUSD != 180 || list[2].Holders[0].Name != "巴菲特" {
		t.Fatal(list)
	}
}

type mockSEC struct {
	calls, tickers int
	fail           bool
}

func (m *mockSEC) Tickers(context.Context) (map[string]string, error) {
	m.tickers++
	return map[string]string{"TEST": "XYZ"}, nil
}
func (m *mockSEC) Filings(context.Context, string) ([]Filing, error) {
	m.calls++
	if m.fail {
		return nil, errors.New("offline")
	}
	return []Filing{{ReportDate: "2026-09-30", FilingDate: "2026-11-14"}, {ReportDate: "2026-06-30"}}, nil
}
func (m *mockSEC) Positions(context.Context, string, Filing) ([]Position, error) {
	return []Position{{Issuer: "TEST INC", CUSIP: "X", Value: 200, Shares: 5}}, nil
}

type mockMarket struct {
	radar.Upstream
	calls, klines int
}

func (m *mockMarket) FetchTencentRealtime(_ context.Context, syms []string) (map[string]radar.RealtimeQuote, error) {
	m.calls++
	q := map[string]radar.RealtimeQuote{}
	for _, sym := range syms {
		p := 100.0
		if strings.HasPrefix(sym, "us") {
			p += float64(m.calls + 1)
		}
		q[sym] = radar.RealtimeQuote{Price: p, Prev: 100}
	}
	if len(q) != 40 {
		return nil, errors.New("incomplete batch")
	}
	return q, nil
}
func (m *mockMarket) FetchTencentKline(_ context.Context, sym string, n int, fq string) ([]radar.DailyBar, error) {
	if fq != "qfq" || (n != 40 && n != 520) {
		return nil, errors.New("unexpected request")
	}
	m.klines++
	var bars []radar.DailyBar
	for i := 0; i < n; i++ {
		v := 100.
		if i == n-1 {
			v = 120
		} else if i == n-6 {
			v = 110
		}
		if !strings.HasPrefix(sym, "us") {
			v = 100
		}
		bars = append(bars, radar.DailyBar{Date: time.Date(2026, 12, 26, 0, 0, 0, 0, time.UTC).AddDate(0, 0, i-n+1).Format(time.DateOnly), Close: v})
	}
	return bars, nil
}

func TestSyncPersistenceAndCooldown(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "stocks.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	market, sec := &mockMarket{}, &mockSEC{}
	now := time.Now()
	service := func() *Service {
		s := NewService(conn, market, sec)
		s.now = func() time.Time { return now }
		s.barDelay, s.managerDelay = 0, 0
		return s
	}
	s := service()
	if len(s.Earnings().Items) != 16 || len(s.Overview().Managers) != 10 || market.calls != 0 || sec.calls != 0 {
		t.Fatal("cold reads")
	}
	ctx := t.Context()
	if err = s.AdminSync(ctx, "all"); err != nil {
		t.Fatal(err)
	}
	c := s.Chains().Chains[0]
	near(t, c.OverseasAvg1d, 2)
	near(t, c.DomesticAvg1d, 0)
	near(t, c.Spread1d, 2)
	near(t, c.Spread5d, 100.0/11)
	near(t, c.Nodes[0].Change20d, 20)
	if !strings.Contains(c.Verdict, "滞涨") || market.klines != 56 {
		t.Fatal(c.Verdict, market.klines)
	}
	live, ran, err := s.RefreshChainsLive(ctx)
	if !ran || err != nil {
		t.Fatal(err)
	}
	near(t, live.Chains[0].Spread1d, 3)
	near(t, c.Nodes[0].Change1d, 2)
	s = service()
	if s.Overview().Synced != 10 || s.Overview().Consensus[0].Ticker != "XYZ" || s.Earnings().Items[0].Volatility20d == nil {
		t.Fatal("restart")
	}
	now = now.Add(59 * time.Second)
	live, ran, err = s.RefreshChainsLive(ctx)
	if ran || err != nil || market.calls != 2 || market.klines != 56 {
		t.Fatal("cooldown")
	}
	near(t, live.Chains[0].Spread1d, 3)
	near(t, live.Chains[0].Spread5d, 100.0/11)
	near(t, live.Chains[0].Nodes[0].Change20d, 20)
	now = now.Add(time.Second)
	if _, ran, err = s.RefreshChainsLive(ctx); !ran || err != nil {
		t.Fatal("cooldown expiry")
	}
	if err = s.syncManagers(ctx, false); err != nil || sec.calls != 10 {
		t.Fatal("unexpected refetch")
	}
	sec.fail = true
	if err = s.AdminSync(ctx, "13f"); err == nil || sec.tickers != 1 {
		t.Fatal("ticker TTL")
	}
	d, _ := service().Manager(managers[0].CIK)
	if d.Status != "error" || d.TotalValueUSD != 200 {
		t.Fatal(d)
	}
	now = now.Add(25 * time.Hour)
	if err = s.syncManagers(ctx, false); err == nil || sec.tickers != 2 {
		t.Fatal("ticker expiry")
	}
}

func TestEarningsAndTopology(t *testing.T) {
	for _, c := range topology().Chains {
		nodes := map[string]bool{}
		for _, n := range c.Nodes {
			nodes[n.Symbol] = true
		}
		for _, e := range c.Edges {
			if !nodes[e.From] || !nodes[e.To] || e.Relation == "" {
				t.Fatal(e)
			}
		}
	}
	f := flagships[0]
	var e Earnings
	schedule(&e, f, time.Date(2026, 12, 31, 16, 0, 0, 0, time.UTC))
	if e.Quarter != "2027-01 期" || e.FiscalQuarter != "2027财年 Q4" || e.DaysUntil != 48 {
		t.Fatal(e)
	}
	schedule(&e, flagships[1], time.Date(2026, 12, 31, 16, 0, 0, 0, time.UTC))
	if e.Quarter != "2026-12 期" || e.FiscalQuarter != "2027财年 Q1" {
		t.Fatal(e)
	}
	schedule(&e, flagships[3], time.Date(2026, 12, 31, 16, 0, 0, 0, time.UTC))
	if e.Quarter != "2026-12 期" || e.FiscalQuarter != "" {
		t.Fatal(e)
	}
	schedule(&e, flagships[8], time.Date(2026, 12, 31, 16, 0, 0, 0, time.UTC))
	if e.Quarter != "2027-02 期" || e.FiscalQuarter != "2027财年 Q1" {
		t.Fatal(e)
	}
	schedule(&e, f, time.Date(2027, 2, 25, 0, 0, 0, 0, time.UTC))
	if e.DaysUntil != 0 {
		t.Fatal(e)
	}
	b := []radar.DailyBar{{Date: "2026-02-24", Close: 100}, {Date: "2026-02-25", Close: 105}, {Date: "2026-02-26", Close: 94.5}}
	e = volatility(f, b)
	near(t, e.PostEarningsAvgAbs, 10)
	if e.SampleCount != 1 || e.Volatility20d != nil || e.MaxAbs1y != nil {
		t.Fatal(e)
	}
	f.beforeOpen = true
	near(t, volatility(f, b).PostEarningsAvgAbs, 5)
	bars, _ := (&mockMarket{}).FetchTencentKline(t.Context(), "usNVDA.OQ", 520, "qfq")
	e = volatility(f, bars)
	near(t, e.MaxAbs1y, 20)
	x, y := math.Log(1.1), math.Log(1.2)
	near(t, e.Volatility20d, math.Sqrt((2*x*x+y*y-y*y/20)/19*252)*100)
}

func TestTransmissionVerdicts(t *testing.T) {
	for _, tc := range []struct {
		lead, local float64
		want        string
	}{
		{1, 1.2, "共振走强"}, {-1, -2, "同步回调"}, {0.2, 0, "走势平稳"}, {1.5, 0, "滞涨"},
	} {
		hk := 3.0
		c := Chain{Nodes: []Node{
			{Symbol: "usA", Tier: "overseas", Change1d: &tc.lead},
			{Symbol: "usB", Tier: "overseas"},
			{Symbol: "hkC", Tier: "midstream", Change1d: &hk},
			{Symbol: "shD", Tier: "domestic", Change1d: &tc.local},
		}}
		summarize(&c)
		near(t, c.HKAvg1d, 3)
		near(t, c.Spread1d, tc.lead-tc.local)
		if c.Spread5d != nil || !strings.Contains(c.Verdict, tc.want) {
			t.Fatal(c)
		}
	}
}

type blockingMarket struct {
	radar.Upstream
	started, release chan struct{}
}

func (m *blockingMarket) FetchTencentRealtime(ctx context.Context, syms []string) (map[string]radar.RealtimeQuote, error) {
	close(m.started)
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-m.release:
		return (&mockMarket{}).FetchTencentRealtime(ctx, syms)
	}
}

func TestConcurrentReadAndRefresh(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "stocks.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	m := &blockingMarket{started: make(chan struct{}), release: make(chan struct{})}
	s := NewService(conn, m, &mockSEC{})
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() { _, _, err := s.RefreshChainsLive(ctx); done <- err }()
	<-m.started
	if s.Chains().UpdatedAt != "" || s.Overview().Synced != 0 || len(s.Earnings().Items) != 16 {
		t.Fatal("snapshot changed before response")
	}
	if c, ran, err := s.RefreshChainsLive(ctx); ran || err != nil || c.RefreshAfter == "" {
		t.Fatal("concurrent refresh")
	}
	close(m.release)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

func TestCalendarCoverage(t *testing.T) {
	for _, f := range flagships {
		if len(f.events) != 8 || len(f.windows) != 4 {
			t.Fatal(f.symbol)
		}
		for i, day := range f.events {
			date, err := time.Parse(time.DateOnly, day)
			if err != nil {
				t.Fatal(err)
			}
			var e Earnings
			schedule(&e, f, date)
			if date.Year() != 2025+i/4 || int(date.Month())*100+date.Day() < f.windows[i%4][0] || int(date.Month())*100+date.Day() > f.windows[i%4][1] || e.DaysUntil != 0 || e.WindowEnd < day || i > 0 && day <= f.events[i-1] {
				t.Fatalf("%s %s outside expected window %v", f.symbol, day, e)
			}
		}
	}
}

func TestSplitAdjustmentAndWeightDelta(t *testing.T) {
	for _, tc := range []struct {
		shares, value int64
		want          float64
		split         bool
		action        string
	}{
		{1000, 10000, 0, true, "HOLD"},
		{1010, 10100, 1, true, "HOLD"},
		{1100, 11000, 10, true, "ADD"},
		{920, 9200, -8, true, "TRIM"},
		{10, 10000, 0, true, "HOLD"},
		{1000, 100000, 900, false, "ADD"},
	} {
		d := compare(Summary{}, []Position{{CUSIP: "A", Shares: tc.shares, Value: tc.value}, {CUSIP: "B", Shares: 1, Value: 1000}}, []Position{{CUSIP: "A", Shares: 100, Value: 10000}, {CUSIP: "B", Shares: 1, Value: 10000}}, nil)
		h := d.Holdings[0]
		if h.SplitAdjusted != tc.split || h.Action != tc.action {
			t.Fatal(tc, h)
		}
		near(t, h.ShareChangePct, tc.want)
		near(t, h.WeightDeltaPct, h.WeightPct-50)
	}
}

func TestConsensusGroupsDualClasses(t *testing.T) {
	for _, tc := range []struct{ a, b, ticker, name string }{
		{"02079K305", "02079K107", "GOOGL", "谷歌 A/C"},
		{"084670108", "084670702", "BRK.B", "伯克希尔 A/B"},
	} {
		details := map[string]Detail{}
		for i, m := range managers[:2] {
			rows := []Position{{CUSIP: tc.a, Value: 200, Shares: 20}, {CUSIP: "X", Value: 800, Shares: 80}}
			if i == 0 {
				rows = []Position{{CUSIP: tc.b, Value: 300, Shares: 30}, {CUSIP: tc.a, Value: 100, Shares: 10}, {CUSIP: "X", Value: 600, Shares: 60}, {CUSIP: tc.a, PutCall: "PUT", Value: 0, Shares: 1}}
			}
			prior := []Position{{CUSIP: tc.b, Value: 300, Shares: 30}, {CUSIP: "X", Value: 700, Shares: 70}}
			details[m.CIK] = compare(Summary{Manager: m, ReportDate: "2026-09-30"}, rows, prior, nil)
		}
		list := overview(details).Consensus
		if len(list) != 2 || list[0].CUSIP != "X" {
			t.Fatal(list)
		}
		c := list[1]
		if c.Ticker != tc.ticker || c.Name != tc.name || c.HolderCount != 2 || c.TotalValueUSD != 600 || c.Holders[0].WeightPct != 40 || c.Holders[0].Action != "ADD" || c.BuyCount != 2 {
			t.Fatal(c)
		}
		near(t, &c.AvgWeightPct, 30)
		near(t, &c.ConvictionScore, 107)
		// The issuer gained value (300 -> 400) even as its weight fell (30% -> 20%).
		m := managers[0]
		details[m.CIK] = compare(Summary{Manager: m, ReportDate: "2026-09-30"},
			[]Position{{CUSIP: tc.b, Value: 300, Shares: 30}, {CUSIP: tc.a, Value: 100, Shares: 10}, {CUSIP: "X", Value: 1600, Shares: 160}},
			[]Position{{CUSIP: tc.b, Value: 300, Shares: 30}, {CUSIP: "X", Value: 700, Shares: 70}}, nil)
		if overview(details).Consensus[1].Holders[0].Action != "ADD" {
			t.Fatal("missed value increase")
		}
	}
}

func TestEarningsOrdinaryDaysAndVolatilityFloor(t *testing.T) {
	f := flagship{events: []string{"2025-01-02", "2025-01-06"}}
	bars := []radar.DailyBar{
		{Date: "2025-01-01", Close: 100}, {Date: "2025-01-02", Close: 101},
		{Date: "2025-01-03", Close: 101 * 1.06}, {Date: "2025-01-06", Close: 101 * 1.06 * .99},
		{Date: "2025-01-07", Close: 101 * 1.06 * .99 * .96},
	}
	e := volatility(f, bars)
	if e.SampleCount != 2 || e.WinCount != 1 {
		t.Fatal(e)
	}
	near(t, e.PostEarningsAvgAbs, 5)
	near(t, e.JumpRatio, 5)
	if volatility(f, bars[1:3]).JumpRatio != nil {
		t.Fatal("no normal sessions")
	}
	c := Chain{Nodes: []Node{{Tier: "overseas", Change1d: ptr(1.5), Vol20d: ptr(5)}, {Tier: "domestic", Change1d: ptr(0), Vol20d: ptr(3)}}}
	summarize(&c)
	if strings.Contains(c.Verdict, "滞涨") {
		t.Fatal(c)
	}
	c.Nodes[0].Change1d = ptr(-1.5)
	summarize(&c)
	if strings.Contains(c.Verdict, "相对强势") {
		t.Fatal(c)
	}
	c.Nodes[0].Change1d = ptr(4)
	summarize(&c)
	if !strings.Contains(c.Verdict, "滞涨") {
		t.Fatal(c)
	}
	bars = make([]radar.DailyBar, 21)
	for i := range bars {
		bars[i].Close = 100
	}
	bars[20].Close = 110
	near(t, dailyVolatility(bars), math.Sqrt(5))
	if dailyVolatility(bars[:20]) != nil {
		t.Fatal("incomplete history")
	}
}
