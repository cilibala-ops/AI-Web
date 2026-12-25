package stocks

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"observatory/internal/db"
	"observatory/internal/radar"
)

func TestNormalizeSymbol(t *testing.T) {
	for raw, want := range map[string]string{
		"600519": "sh600519", "SH600519": "sh600519", "sz300750": "sz300750", "300750": "sz300750", "000858": "sz000858",
		"00700": "hk00700", "hk09988": "hk09988", "usnvda.oq": "usNVDA.OQ", "NVDA": "usNVDA", "usNVDA": "usNVDA",
		"BABA": "usBABA", "BABA.N": "usBABA.N", " usBRK-B ": "usBRK-B",
		"usBRK.B": "usBRK.B", "BRK.A.N": "usBRK.A.N", "USB": "usUSB",
	} {
		got, market, code, err := NormalizeSymbol(raw)
		if err != nil || got != want || market != want[:2] || code != strings.TrimSuffix(strings.TrimSuffix(want[2:], ".OQ"), ".N") {
			t.Error(raw, got, market, code, err)
		}
	}
	for _, raw := range []string{"", "sh518880", "sh000858", "sz600519", "hk700", "1234567", "NVDA.OQ/../", "a,b", "usX.N.N", "../", "A&b", "usABC%00", "us", "sh600519?", "us123", "xx600519", "usINVALID"} {
		if _, _, _, err := NormalizeSymbol(raw); !errors.Is(err, ErrSymbol) {
			t.Errorf("accepted %q", raw)
		}
	}
}

func TestXRaySources(t *testing.T) {
	u := NewHTTPXRayUpstream()
	u.client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		var response string
		switch r.URL.Host {
		case "smartbox.gtimg.cn":
			if r.URL.Query().Get("q") != "茅&n" || r.URL.Query().Get("t") != "all" {
				t.Fatal(r.URL)
			}
			response = `v_hint="sh~600519~\u8d35\u5dde\u8305\u53f0~gzmt~GP-A^us~nvda.oq~\u82f1\u4f1f\u8fbe~ywd~GP^hk~00700~腾讯~tx~GP^sz~300750~宁德~nd~GP-A^bj~12345~北~b~GP^sh~600519~指数~x~ZS";`
		case "qt.gtimg.cn":
			if r.URL.Path != "/q=usNVDA" && r.URL.Path != "/q=sh600519" {
				t.Fatal(r.URL)
			}
			f := make([]string, 47)
			f[1], f[3], f[4], f[32], f[39], f[45], f[46] = "\xff", "102", "100", "2", "23.5", "800", "6.8"
			response = `v_sym="` + strings.Join(f, "~") + `";`
		case "emweb.securities.eastmoney.com":
			if r.URL.Query().Get("code") != "SH600519" || r.URL.Query().Get("type") != "1" {
				t.Fatal(r.URL)
			}
			response = `{"data":[{"REPORT_DATE":"2025-12-31 00:00:00","SECURITY_NAME_ABBR":"贵州茅台","ROEJQ":23,"TOTALOPERATEREVE":100,"PARENTNETPROFIT":40,"KCFJCXSYJLR":38,"MGJYXJJE":3,"EPSJB":2,"BPS":"8.5"},{"REPORT_DATE":"2025-09-30"},{"REPORT_DATE":"2024-12-31","EPSJB":-1,"MGJYXJJE":2}]}`
		case "datacenter.eastmoney.com":
			q := r.URL.Query()
			if q.Get("sortColumns") != "REPORT_DATE" || q.Get("pageSize") != "10" {
				t.Fatal(r.URL)
			}
			switch q.Get("filter") {
			case `(SECUCODE="00700.HK")(DATE_TYPE_CODE="001")`:
				if q.Get("reportName") != "RPT_HKF10_FN_MAININDICATOR" {
					t.Fatal(r.URL)
				}
				response = `{"result":{"data":[{"REPORT_DATE":"2025-12-31","HOLDER_PROFIT":12,"HOLDER_PROFIT_YOY":"10","PER_NETCASH_OPERATE":6,"BASIC_EPS":3,"BPS":4,"ROE_AVG":20,"NET_PROFIT_RATIO":15}]}}`
			case `(SECURITY_CODE="NVDA")(DATE_TYPE_CODE="001")`:
				if q.Get("reportName") != "RPT_USF10_FN_GMAININDICATOR" {
					t.Fatal(r.URL)
				}
				response = `{"result":{"data":[{"REPORT_DATE":"2026-01-25","SECUCODE":"NVDA.O","PARENT_HOLDER_NETPROFIT":30,"PARENT_HOLDER_NETPROFIT_YOY":15,"OPERATE_CASH_FLOW_PER_SHARE":3,"BASIC_EPS":3,"BPS":null,"BVPS":7,"OPERATE_INCOME":100,"DEBT_ASSET_RATIO":20,"GROSS_PROFIT_RATIO":50}]}}`
			default:
				t.Fatal(r.URL)
			}
		default:
			t.Fatal(r.URL)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(response))}, nil
	})
	matches, err := u.Search(t.Context(), "茅&n")
	if err != nil || len(matches) != 4 || matches[0].Name != "贵州茅台" || matches[1].Symbol != "usNVDA.OQ" || matches[1].Name != "英伟达" {
		t.Fatal(matches, err)
	}
	q, err := u.FetchQuote(t.Context(), "usNVDA.OQ")
	if err != nil || q.PB != nil || q.Price != 102 {
		t.Fatal(q, err)
	}
	near(t, q.PrevClose, 100)
	near(t, q.ChangePct, 2)
	near(t, q.MarketCapYi, 800)
	near(t, q.PETTM, 23.5)
	q, err = u.FetchQuote(t.Context(), "sh600519")
	if err != nil {
		t.Fatal(err)
	}
	near(t, q.PB, 6.8)
	cn, err := u.FetchFinancials(t.Context(), "sh", "600519")
	if err != nil || len(cn.Reports) != 2 || cn.Name != "贵州茅台" || cn.Reports[0].OCFToProfit != nil {
		t.Fatal(cn, err)
	}
	a := cn.Reports[1]
	near(t, a.OCF, 60)
	near(t, a.OCFToProfit, 1.5)
	near(t, a.BPS, 8.5)
	near(t, a.AdjustedProfit, 38)
	hk, err := u.FetchFinancials(t.Context(), "hk", "00700")
	if err != nil {
		t.Fatal(err)
	}
	a = hk.Reports[0]
	near(t, a.Profit, 12)
	near(t, a.OCFToProfit, 2)
	near(t, a.ProfitYoY, 10)
	near(t, a.NetMargin, 15)
	us, err := u.FetchFinancials(t.Context(), "us", "NVDA")
	if err != nil || us.SecuCode != "NVDA.O" {
		t.Fatal(us, err)
	}
	a = us.Reports[0]
	near(t, a.Profit, 30)
	near(t, a.OCF, 30)
	near(t, a.BPS, 7)
	near(t, a.DebtRatio, 20)
	near(t, a.GrossMargin, 50)
}

func TestXRayHealth(t *testing.T) {
	x := XRay{Band: ValuationBand{PEPct: ptr(30)}, Drawdown52w: ptr(-10)}
	for i := 0; i < 6; i++ {
		x.Reports = append(x.Reports, AnnualReport{Date: fmt.Sprintf("%d-12-31", 2020+i), Profit: ptr(1e8 * math.Pow(1.12, float64(i))), Revenue: ptr(1e9 * math.Pow(1.1, float64(i))), ProfitYoY: ptr(12), RevenueYoY: ptr(10), GrossMargin: ptr(55), NetMargin: ptr(20), DebtRatio: ptr(35), ROE: ptr(20), OCFToProfit: ptr(1.3)})
	}
	x.DCF = baseline("hk", StockQuote{MarketCapYi: ptr(40)}, x.Reports)
	near(t, x.DCF.HistCagr, 12)
	near(t, x.DCF.MarketCap, 4e9)
	checks, score, grade := health(x)
	if len(checks) != 10 || score != 100 || grade != "优等白马" || x.DCF.Currency != "HKD" {
		t.Fatal(checks, score, grade)
	}
	last := &x.Reports[5]
	last.Profit, last.ROE, last.OCFToProfit, last.DebtRatio = ptr(-5), ptr(-4), nil, ptr(91)
	last.NetMargin, last.GrossMargin, last.RevenueYoY = ptr(-20), ptr(9), ptr(-25)
	x.Band.PEPct, x.Drawdown52w = ptr(99), ptr(-50)
	x.DCF = baseline("sh", StockQuote{MarketCapYi: ptr(40)}, x.Reports)
	checks, score, grade = health(x)
	if score != 0 || grade != "风险警示" || checks[7].Status != "red" || checks[4].Status != "na" || x.DCF.ImpliedGrowth10y != nil {
		t.Fatal(checks, score, grade)
	}
	x.Name = "招商银行"
	checks, _, _ = health(x)
	if checks[7].Status == "red" || !strings.Contains(checks[7].Verdict, "金融行业") {
		t.Fatal(checks[7])
	}
}

func TestValuationAndDCF(t *testing.T) {
	reports := []AnnualReport{{Date: "2024-12-31", EPS: ptr(1)}, {Date: "2025-12-31", EPS: ptr(2)}}
	bars := []radar.DailyBar{
		{Date: "2024-10-01", Close: 400}, {Date: "2025-12-15", Close: 7}, {Date: "2025-12-19", Close: 10},
		{Date: "2025-12-26", Close: 20}, {Date: "2026-01-02", Close: 60}, {Date: "2026-01-09", Close: 80, High: 100},
	}
	b, d := valuation(StockQuote{Price: 80, PETTM: ptr(25)}, reports, bars)
	if len(b.Points) != 5 || b.Points[0].PE != nil {
		t.Fatal(b)
	}
	near(t, d, -20)
	near(t, b.PEMin, 10)
	near(t, b.PEMax, 40)
	near(t, b.PEMedian, 25)
	near(t, b.PEPct, 50)
	near(t, b.Points[3].PE, 30)
	near(t, b.Points[3].P20, 32)
	near(t, b.Points[3].P50, 50)
	near(t, b.Points[3].P80, 68)
	for _, g := range []float64{-15, 0, 9, 23.5} {
		capital := 0.0
		for i := 1; i <= 10; i++ {
			capital += 100 * math.Pow((100+g)/109, float64(i))
		}
		capital += 1500 * math.Pow((100+g)/109, 10)
		near(t, solveReverseDCF(capital, 100, 9, 15), g)
	}
	if solveReverseDCF(100, -1, 9, 15) != nil {
		t.Fatal("negative earnings")
	}
}

type xrayMock struct {
	radar.Upstream
	calls atomic.Int32
}

func (m *xrayMock) Search(context.Context, string) ([]StockMatch, error) { return []StockMatch{}, nil }

func (m *xrayMock) FetchQuote(context.Context, string) (StockQuote, error) {
	m.calls.Add(1)
	return StockQuote{Price: 100, MarketCapYi: ptr(100), PB: ptr(555)}, nil
}

func (m *xrayMock) FetchFinancials(_ context.Context, market, code string) (Financials, error) {
	suffix := ".O"
	if code == "BABA" {
		suffix = ".N"
	}
	return Financials{Name: code, SecuCode: code + suffix, Reports: []AnnualReport{{Date: "2025-12-31", EPS: ptr(2), BPS: ptr(10), Profit: ptr(4e8)}}}, nil
}

func (m *xrayMock) FetchTencentKline(_ context.Context, symbol string, count int, fq string) ([]radar.DailyBar, error) {
	if count != 750 || fq != "qfq" || symbol == "usNVDA" || symbol == "usBABA" {
		return nil, errors.New("bad kline query")
	}
	return []radar.DailyBar{{Date: "2026-01-01", Close: 100, High: 125}}, nil
}

func TestXRayCacheCompareAndLimits(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	mock := &xrayMock{}
	s := NewService(conn, mock, nil)
	s.SetXRayUpstream(mock)
	now := time.Date(2026, 12, 26, 0, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return now }
	ctx := t.Context()
	var wg sync.WaitGroup
	for i := 0; i < 12; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := s.GetXRay(ctx, "NVDA", "ip"); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	now = now.Add(11 * time.Hour)
	rows, err := s.CompareStocks(ctx, []string{"usNVDA.OQ", "BABA", "00700"}, "ip")
	if err != nil || mock.calls.Load() != 3 || rows[0].Symbol != "usNVDA.OQ" || rows[1].Symbol != "usBABA.N" || rows[2].Symbol != "hk00700" {
		t.Fatal(rows, err)
	}
	for _, x := range rows {
		near(t, x.Quote.PB, 10)
		near(t, x.Drawdown52w, -20)
		near(t, x.DCF.ImpliedGrowth10y, 9)
	}
	for _, bad := range [][]string{{}, {"NVDA", "usNVDA.OQ"}, {"A", "B", "C", "D"}, {"A", "../"}} {
		if _, err := s.CompareStocks(ctx, bad, "ip"); err == nil {
			t.Fatal("invalid comparison")
		}
	}
	now = now.Add(time.Hour)
	if _, err = s.GetXRay(ctx, "NVDA", "ip"); err != nil || mock.calls.Load() != 4 {
		t.Fatal("TTL", err)
	}
	// Fill to capacity, touch the oldest entry and insert one more.
	_, err = conn.Exec(`WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n<497)
 INSERT INTO stocks_xray_cache SELECT 'fill'||n,'{}',? FROM ids`, stamp(now))
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"NVDA", "BABA", "00700", "AAPL"} {
		if _, err = s.GetXRay(ctx, key, "ip"); err != nil {
			t.Fatal(err)
		}
	}
	var count, kept, evicted int
	err = conn.QueryRow(`SELECT count(*),sum(symbol='usNVDA'),sum(symbol='fill1') FROM stocks_xray_cache`).Scan(&count, &kept, &evicted)
	if err != nil || count != 500 || kept != 1 || evicted != 0 {
		t.Fatal(err, count, kept, evicted)
	}
	for i := 0; i < 30; i++ {
		if !s.allowLookup("limited") {
			t.Fatal(i)
		}
	}
	if _, err := s.GetXRay(ctx, "NVDA", "limited"); err != nil {
		t.Fatal("charged cache hit")
	}
	if _, err := s.GetXRay(ctx, "TSLA", "limited"); !errors.Is(err, ErrRateLimit) {
		t.Fatal(err)
	}
	now = now.Add(5 * time.Minute)
	if _, err := s.GetXRay(ctx, "TSLA", "limited"); err != nil {
		t.Fatal(err)
	}
}

func TestAdminStocksOverviewAndCacheDeletion(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "admin.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	sec := &mockSEC{}
	s := NewService(conn, &mockMarket{}, sec)
	s.barDelay, s.managerDelay = 0, 0
	ctx := t.Context()
	cold, err := s.AdminOverview(ctx)
	if err != nil || len(cold.Managers) != 10 || cold.Managers[0].Status != "pending" || cold.XRayCache.Items == nil {
		t.Fatal(cold, err)
	}
	if err = s.AdminSync(ctx, "all"); err != nil {
		t.Fatal(err)
	}
	sec.fail = true
	if err = s.AdminSync(ctx, "13f"); err == nil {
		t.Fatal("expected upstream failure")
	}
	_, err = conn.Exec(`WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n<100)
 INSERT INTO stocks_xray_cache SELECT 'fill'||n,'{}','2026-01-01T00:00:00Z' FROM ids`)
	if err != nil {
		t.Fatal(err)
	}
	_, err = conn.Exec(`INSERT INTO stocks_xray_cache VALUES
	('usNVDA','{"symbol":"usNVDA.OQ","name":"英伟达","market":"us"}','2026-02-03T00:00:00Z'),
	('sh600519','{"name":"贵州茅台","market":"sh"}','2026-02-02T00:00:00Z')`)
	if err != nil {
		t.Fatal(err)
	}
	out, err := s.AdminOverview(ctx)
	if err != nil || out.ChainCount != len(s.Chains().Chains) || out.EarningsCount != 16 || out.ChainsUpdatedAt == "" || out.ChainsHistoryAt == "" || out.EarningsUpdatedAt == "" {
		t.Fatal(out, err)
	}
	for i, m := range out.Managers {
		if m.Manager != managers[i] || m.Status != "error" || m.ErrorMsg != "offline" || m.TotalValueUSD != 200 || m.HoldingCount != 1 || m.ReportDate != "2026-09-30" || m.FetchedAt == "" {
			t.Fatal(m)
		}
	}
	cache := out.XRayCache
	if cache.Count != 102 || cache.Capacity != 500 || cache.TTLHours != 12 || len(cache.Items) != 100 || cache.Items[0].StockMatch != (StockMatch{"usNVDA", "us", "英伟达"}) || cache.Items[1].Symbol != "sh600519" {
		t.Fatal(cache)
	}
	if _, err := s.DeleteXRayCache(ctx, " "); err != ErrSymbol {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		key  string
		want int64
	}{{"usNVDA.OQ", 1}, {"usNVDA", 0}, {"sh600519", 1}, {"", 100}, {"", 0}} {
		if n, err := s.DeleteXRayCache(ctx, tc.key); err != nil || n != tc.want {
			t.Fatal(tc, n, err)
		}
	}
}
