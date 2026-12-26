package stocks

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"path/filepath"
	"reflect"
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
			if q.Get("reportName") == "RPT_USSK_FN_CASHFLOW" {
				return nil, errors.New("cash flow unavailable")
			}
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
	x.DCF = baseline("hk", StockQuote{MarketCapYi: ptr(40)}, x.Reports, "HKD", 1, QuarterlyData{})
	near(t, x.DCF.HistCagr, 12)
	near(t, x.DCF.MarketCap, 4e9)
	health(&x)
	checks, score, grade := x.HealthChecks, x.HealthScore, x.HealthGrade
	if len(checks) != 10 || score != 100 || grade != "优等白马" || x.DCF.Currency != "HKD" {
		t.Fatal(checks, score, grade)
	}
	last := &x.Reports[5]
	last.Profit, last.ROE, last.OCFToProfit, last.DebtRatio = ptr(-5), ptr(-4), nil, ptr(91)
	last.NetMargin, last.GrossMargin, last.RevenueYoY = ptr(-20), ptr(9), ptr(-25)
	x.Band.PEPct, x.Drawdown52w = ptr(99), ptr(-50)
	x.DCF = baseline("sh", StockQuote{MarketCapYi: ptr(40)}, x.Reports, "CNY", 1, QuarterlyData{})
	health(&x)
	checks, score, grade = x.HealthChecks, x.HealthScore, x.HealthGrade
	if score != 0 || grade != "风险警示" || checks[7].Status != "red" || checks[4].Status != "na" || x.DCF.ImpliedGrowth10y != nil {
		t.Fatal(checks, score, grade)
	}
	x.Name = "招商银行"
	health(&x)
	checks = x.HealthChecks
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
	b, d := valuation("us", StockQuote{Price: 80, PETTM: ptr(25)}, reports, bars, 1, QuarterlyData{})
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
	calls        atomic.Int32
	quarterlyErr error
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

func (m *xrayMock) FetchQuarterly(context.Context, string, string) (QuarterlyData, error) {
	return QuarterlyData{Basis: "single", Reports: []QuarterlyReport{{
		Date: "2026-03-31", Label: "26Q1", ReportName: "2026 Q1", PeriodType: "single", Profit: ptr(-100),
	}}}, m.quarterlyErr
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
		near(t, x.Quote.PB, 555)
		near(t, x.Drawdown52w, -20)
		near(t, x.DCF.ImpliedGrowth10y, 9.5)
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
	// Fill to capacity, read the oldest entries and verify eviction by fetch time.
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
	err = conn.QueryRow(`SELECT count(*),sum(symbol='usNVDA'),sum(symbol IN ('usBABA','hk00700')) FROM stocks_xray_cache`).Scan(&count, &kept, &evicted)
	if err != nil || count != 500 || kept != 1 || evicted != 1 {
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

func TestFetchQuarterly(t *testing.T) {
	for _, tc := range []struct {
		market, code, basis, body, labels, latest, latestFiscal string
		metrics                                                 [6]float64
	}{
		{"sh", "600519", "single", `{"data":[
			{"REPORT_DATE":"2024-09-30"},
			{"REPORT_DATE":"2026-09-30 00:00:00","TOTALOPERATEREVE":"100","TOTALOPERATEREVETZ":3,"PARENTNETPROFIT":40,"PARENTNETPROFITTZ":"3.8","GROSS_PROFIT_RATIO":null,"XSMLL":60,"XSJLL":39},
			{"REPORT_DATE":"2026-09-30"},{"REPORT_DATE":"2026-02-30"},{"REPORT_DATE":"bad"},
			{"REPORT_DATE":"2025-03-31"},{"REPORT_DATE":"2025-06-30"},{"REPORT_DATE":"2025-09-30"},
			{"REPORT_DATE":"2024-12-31"},{"REPORT_DATE":"2026-03-31"},{"REPORT_DATE":"2025-12-31"},{"REPORT_DATE":"2026-06-30"}
		]}`, "24-12 25-03 25-06 25-09 25-12 26-03 26-06 26-09", "2026-09", "2026 Q3", [6]float64{100, 3, 40, 3.8, 60, 39}},
		{"sz", "300750", "single", `{"data":[
			{"REPORT_DATE":"2026-12-31","TOTALOPERATEREVE":200,"TOTALOPERATEREVETZ":5,"PARENTNETPROFIT":15,"PARENTNETPROFITTZ":-1,"GROSS_PROFIT_RATIO":20,"NET_PROFIT_RATIO":7.5,"XSMLL":10,"XSJLL":5}
		]}`, "26-12", "2026-12", "2026 Q4", [6]float64{200, 5, 15, -1, 20, 7.5}},
		{"us", "NVDA", "single", `{"result":{"data":[
			{"REPORT_DATE":"2026-10-25","DATE_TYPE_CODE":"004"},
			{"REPORT_DATE":"2026-10-25","DATE_TYPE_CODE":"006","REPORT_TYPE":"2027/Q3","OPERATE_INCOME":120,"OPERATE_INCOME_YOY":22,"PARENT_HOLDER_NETPROFIT":"30","PARENT_HOLDER_NETPROFIT_YOY":18,"GROSS_PROFIT_RATIO":60,"NET_PROFIT_RATIO":25},
			{"REPORT_DATE":"2026-10-25","DATE_TYPE_CODE":"006"},
			{"REPORT_DATE":"2026-07-26","DATE_TYPE_CODE":"002"},{"REPORT_DATE":"2026-07-26","DATE_TYPE_CODE":"008","REPORT_TYPE":"2027/Q2"},
			{"REPORT_DATE":"2026-04-26","DATE_TYPE_CODE":"003","REPORT_TYPE":"2027/Q1"},
			{"REPORT_DATE":"2026-01-25","DATE_TYPE_CODE":"001"},{"REPORT_DATE":"2026-01-25","DATE_TYPE_CODE":"007"},
			{"REPORT_DATE":"2025-01-31","DATE_TYPE_CODE":"001"},{"REPORT_DATE":"2025-07-31","DATE_TYPE_CODE":"002"},{"REPORT_DATE":"2025-10-31","DATE_TYPE_CODE":"004"}
		]}}`, "26-01 26-04 26-07 26-10", "2026-10", "2027财年 Q3", [6]float64{120, 22, 30, 18, 60, 25}},
		{"hk", "00700", "cumulative", `{"result":{"data":[
			{"REPORT_DATE":"2026-09-30","DATE_TYPE_CODE":"004","REPORT_TYPE":"2026年三季报","OPERATE_INCOME":300,"OPERATE_INCOME_YOY":5,"HOLDER_PROFIT":60,"HOLDER_PROFIT_YOY":7,"GROSS_PROFIT_RATIO":55,"NET_PROFIT_RATIO":20},
			{"REPORT_DATE":"2026-06-30","DATE_TYPE_CODE":"002"},{"REPORT_DATE":"2026-06-30","DATE_TYPE_CODE":"002"},
			{"REPORT_DATE":"2026-03-31","DATE_TYPE_CODE":"003"},{"REPORT_DATE":"2025-12-31","DATE_TYPE_CODE":"001"},{"REPORT_DATE":"2025-09-30","DATE_TYPE_CODE":"006"}
		]}}`, "25-12 26-03 26-06 26-09", "2026-09", "2026年三季报", [6]float64{300, 5, 60, 7, 55, 20}},
		{"hk", "09988", "cumulative", `{"result":{"data":[
			{"REPORT_DATE":"2026-06-30","DATE_TYPE_CODE":"003","REPORT_TYPE":"2027年一季报","OPERATE_INCOME":240,"OPERATE_INCOME_YOY":8,"HOLDER_PROFIT":40,"HOLDER_PROFIT_YOY":12,"GROSS_PROFIT_RATIO":40,"NET_PROFIT_RATIO":16.7},
			{"REPORT_DATE":"2026-03-31","DATE_TYPE_CODE":"001","REPORT_TYPE":"2026年年报"}
		]}}`, "26-03 26-06", "2026-06", "2027财年一季报", [6]float64{240, 8, 40, 12, 40, 16.7}},
		{"hk", "01299", "semiannual", `{"result":{"data":[
			{"REPORT_DATE":"2026-06-30","DATE_TYPE_CODE":"002","OPERATE_INCOME":100,"OPERATE_INCOME_YOY":3,"HOLDER_PROFIT":12,"HOLDER_PROFIT_YOY":-5,"GROSS_PROFIT_RATIO":25,"NET_PROFIT_RATIO":"12"},
			{"REPORT_DATE":"2025-12-31","DATE_TYPE_CODE":"001","REPORT_TYPE":"2025年年报"},{"REPORT_DATE":"2025-06-30","DATE_TYPE_CODE":"002"},
			{"REPORT_DATE":"2024-12-31","DATE_TYPE_CODE":"001"},{"REPORT_DATE":"2024-06-30","DATE_TYPE_CODE":"002"},
			{"REPORT_DATE":"2023-12-31","DATE_TYPE_CODE":"001"},{"REPORT_DATE":"2023-06-30","DATE_TYPE_CODE":"002"},
			{"REPORT_DATE":"2022-12-31","DATE_TYPE_CODE":"001"},{"REPORT_DATE":"2022-09-30","DATE_TYPE_CODE":"004"}
		]}}`, "22-12 23-06 23-12 24-06 24-12 25-06 25-12 26-06", "2026-06", "2026年中报", [6]float64{100, 3, 12, -5, 25, 12}},
	} {
		t.Run(tc.code, func(t *testing.T) {
			u := NewHTTPXRayUpstream()
			u.client.Transport = transport(func(r *http.Request) (*http.Response, error) {
				q := r.URL.Query()
				if tc.market == "sh" || tc.market == "sz" {
					if r.URL.Host != "emweb.securities.eastmoney.com" || r.URL.Path != "/PC_HSF10/NewFinanceAnalysis/ZYZBAjaxNew" || q.Get("type") != "2" || q.Get("code") != strings.ToUpper(tc.market)+tc.code {
						t.Fatal(r.URL)
					}
				} else {
					report, filter, size := "RPT_USF10_FN_GMAININDICATOR", `(SECURITY_CODE="NVDA")`, "48"
					if tc.market == "hk" {
						report, filter, size = "RPT_HKF10_FN_MAININDICATOR", `(SECUCODE="`+tc.code+`.HK")`, "24"
					}
					if r.URL.Host != "datacenter.eastmoney.com" || r.URL.Path != "/securities/api/data/v1/get" || q.Get("reportName") != report ||
						q.Get("filter") != filter || q.Get("pageSize") != size || q.Get("sortColumns") != "REPORT_DATE" || q.Get("sortTypes") != "-1" ||
						q.Get("columns") != "ALL" || q.Get("pageNumber") != "1" || !strings.Contains(r.URL.RawQuery, "%22") {
						t.Fatal(r.URL)
					}
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(tc.body))}, nil
			})
			got, err := u.FetchQuarterly(t.Context(), tc.market, tc.code)
			labels := strings.Fields(tc.labels)
			if err != nil || got.Basis != tc.basis || len(got.Reports) != len(labels) {
				t.Fatal(got, err)
			}
			for i, r := range got.Reports {
				if r.Label != labels[i] || r.PeriodType != tc.basis || len(r.Date) != 10 || i > 0 && r.Date <= got.Reports[i-1].Date {
					t.Fatal(r)
				}
			}
			last := got.Reports[len(labels)-1]
			if last.ReportName != tc.latest || last.FiscalLabel != tc.latestFiscal {
				t.Fatal(last)
			}
			if tc.code == "09988" && !got.Reports[0].IsAnnual {
				t.Fatal(got.Reports[0])
			}
			if tc.code == "NVDA" && got.Reports[0].FiscalLabel != "2026财年 Q4" {
				t.Fatal(got.Reports[0])
			}
			for i, v := range []*float64{last.Revenue, last.RevenueYoY, last.Profit, last.ProfitYoY, last.GrossMargin, last.NetMargin} {
				near(t, v, tc.metrics[i])
			}
		})
	}
}

func TestBuildQuarterly(t *testing.T) {
	empty := buildQuarterly(QuarterlyData{}, nil)
	b, err := json.Marshal(empty)
	if err != nil || empty.Status != "na" || empty.Tag != "暂无数据" || empty.Summary == "" || !strings.Contains(string(b), `"cards":[],"reports":[]`) {
		t.Fatal(string(b), err)
	}
	for _, tc := range []struct {
		previous, revenue, profit, amount float64
		tag, status, detail               string
	}{
		{-5, 3, 3.8, 20, "企稳回暖", "green", "本期增速"},
		{10, 15, 20, 20, "势头向好", "green", "本期增速"},
		{120, 100, 105, 20, "势头向好", "green", "本期增速"},
		{5, 3, -2, 20, "增收不增利", "amber", "卖得多却赚得少"},
		{-1, 3, -2, 20, "业绩承压", "red", "卖得多却赚得少"},
		{5, 10, 20, -2, "业绩承压", "red", "没有赚到钱"},
		{5, 10, 20, 0, "业绩承压", "red", "没有赚到钱"},
		{10, 3, 4, 20, "增速放缓", "amber", "本期增速"},
		{1, 5, 6, 20, "稳健增长", "green", "本期增速"},
	} {
		t.Run(tc.tag, func(t *testing.T) {
			q := buildQuarterly(QuarterlyData{Basis: "single", Reports: []QuarterlyReport{
				{RevenueYoY: ptr(5), ProfitYoY: ptr(tc.previous), GrossMargin: ptr(31)},
				{Date: "2026-09-30", ReportName: "2026 Q3", RevenueYoY: ptr(tc.revenue), ProfitYoY: ptr(tc.profit), Profit: ptr(tc.amount), GrossMargin: ptr(32), NetMargin: ptr(15)},
			}}, []AnnualReport{{}, {RevenueYoY: ptr(2), ProfitYoY: ptr(3)}})
			if q.Tag != tc.tag || q.Status != tc.status || q.Summary == "" || q.LatestLabel != "2026 Q3" || q.LatestDate != "2026-09-30" || q.BasisLabel != "单季口径" || len(q.Cards) != 4 {
				t.Fatal(q)
			}
			if !strings.Contains(q.Cards[0].Detail, "+2.0%") || !strings.Contains(q.Cards[1].Detail, tc.detail) || !strings.Contains(q.Cards[3].Detail, "比上期提高 1.0 个百分点，净利率 15.0%") {
				t.Fatal(q.Cards)
			}
			if tc.amount <= 0 && q.Cards[1].Value != "当期亏损" || tc.tag == "企稳回暖" && (q.Cards[0].Value != "+3.0%" || q.Cards[1].Value != "+3.8%") ||
				tc.previous < 0 && tc.profit < 0 && !strings.Contains(q.Cards[2].Detail, "连续 2 季下滑") {
				t.Fatal(q.Cards)
			}
		})
	}
	rows := []QuarterlyReport{
		{ProfitYoY: ptr(1), NetMargin: ptr(10)}, {ProfitYoY: ptr(-1)}, {ProfitYoY: ptr(1), NetMargin: ptr(17)},
		{ProfitYoY: ptr(2), NetMargin: ptr(18)}, {ProfitYoY: ptr(3), NetMargin: ptr(16)},
	}
	for _, basis := range []string{"single", "cumulative", "semiannual"} {
		q := buildQuarterly(QuarterlyData{Basis: basis, Reports: rows}, nil)
		unit, change := "期", "比去年同期提高 6.0"
		if basis == "single" {
			unit = "季"
		} else if basis == "semiannual" {
			change = "比去年同期下降 1.0"
		}
		if q.Cards[2].Value != "3 / 4" || !strings.Contains(q.Cards[2].Detail, "连续 3 "+unit+"增长") ||
			q.Cards[3].Value != "净利率 16.0%" || !strings.Contains(q.Cards[3].Detail, change) ||
			basis == "semiannual" && q.Cards[3].Status != "amber" ||
			basis != "semiannual" && q.Cards[3].Status != "green" ||
			basis != "single" && q.Cards[0].Subtitle != "最新报告期营收同比" {
			t.Fatal(q.Cards)
		}
	}
	squeeze := buildQuarterly(QuarterlyData{Basis: "single", Reports: []QuarterlyReport{
		{GrossMargin: ptr(40)}, {GrossMargin: ptr(36.5), NetMargin: ptr(12)},
	}}, nil)
	if squeeze.Cards[3].Status != "red" {
		t.Fatal(squeeze.Cards[3])
	}
	missing := buildQuarterly(QuarterlyData{Reports: []QuarterlyReport{{}}}, nil)
	if len(missing.Cards) != 4 || missing.Status != "na" {
		t.Fatal(missing)
	}
	for _, c := range missing.Cards {
		if c.Status != "na" || c.Value != "—" {
			t.Fatal(c)
		}
	}
}

func TestXRayLegacyCacheAndQuarterlyFailure(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	mock := &xrayMock{}
	s := NewService(conn, mock, nil)
	s.SetXRayUpstream(mock)
	now := time.Now().UTC()
	s.now = func() time.Time { return now }
	ctx := t.Context()
	_, err = conn.Exec(`INSERT INTO stocks_xray_cache VALUES ('usNVDA','{"reports":[{"date":"2025-12-31"}],"quarterly":{"reports":[{"date":"2026-10-25","label":"27Q3"}]},"dcf":{"reportCurrency":"USD"}}',?)`, stamp(now))
	if err != nil {
		t.Fatal(err)
	}
	get := func() XRay {
		t.Helper()
		x, err := s.GetXRay(ctx, "NVDA", "ip")
		if err != nil || x.Quarterly == nil || x.Quarterly.Reports == nil || x.Quarterly.Cards == nil || x.SchemaVersion != xraySchemaVersion {
			t.Fatal(x, err)
		}
		return x
	}
	fresh := get()
	if fresh.Quarterly.Tag != "业绩承压" || !reflect.DeepEqual(get(), fresh) || mock.calls.Load() != 1 {
		t.Fatal(fresh)
	}
	now = now.Add(xrayTTL)
	mock.quarterlyErr = errors.New("quarterly offline")
	degraded := get()
	if degraded.Quarterly.Status != "na" || len(degraded.Quarterly.Reports) != 0 || len(degraded.Quarterly.Cards) != 0 || !reflect.DeepEqual(get(), degraded) || mock.calls.Load() != 2 {
		t.Fatal(degraded)
	}
	if fresh.HealthPenalty != -10 || degraded.HealthPenalty != 0 || fresh.HealthBaseScore != degraded.HealthBaseScore {
		t.Fatal(fresh, degraded)
	}
	fresh.FetchedAt, fresh.Quarterly = degraded.FetchedAt, degraded.Quarterly
	health(&fresh)
	if !reflect.DeepEqual(fresh, degraded) {
		t.Fatal("quarterly results affected the annual X-Ray")
	}
}

type blockedQuote struct {
	xrayMock
	started, release chan struct{}
}

func (m *blockedQuote) FetchQuote(ctx context.Context, symbol string) (StockQuote, error) {
	if symbol == "usNVDA" {
		close(m.started)
		select {
		case <-m.release:
		case <-ctx.Done():
			return StockQuote{}, ctx.Err()
		}
	}
	return m.xrayMock.FetchQuote(ctx, symbol)
}

func TestXRayPerIPFlightAndReadOnlyCache(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "lookup.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	m := &blockedQuote{started: make(chan struct{}), release: make(chan struct{})}
	s := NewService(conn, m, nil)
	s.SetXRayUpstream(m)
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
	defer cancel()
	for range 30 {
		if !s.allowLookup("blocked") {
			t.Fatal("premature limit")
		}
	}
	result := make(chan error, 1)
	go func() { _, err := s.GetXRay(ctx, "NVDA", "allowed"); result <- err }()
	select {
	case <-m.started:
	case <-ctx.Done():
		t.Fatal("lookup not started")
	}
	_, limited := s.GetXRay(ctx, "NVDA", "blocked")
	close(m.release)
	if err := <-result; err != nil || !errors.Is(limited, ErrRateLimit) {
		t.Fatal(err, limited)
	}
	if _, err := s.GetXRay(ctx, "BABA", "allowed"); err != nil {
		t.Fatal(err)
	}
	changes := func() int {
		var n int
		if err := conn.QueryRow("SELECT total_changes()").Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	before := changes()
	s.clearLookups() // exercise SQLite read-through as well as the in-memory hit
	for range 2 {
		if _, err := s.GetXRay(ctx, "NVDA", "blocked"); err != nil {
			t.Fatal(err)
		}
	}
	if changes() != before || m.calls.Load() != 2 {
		t.Fatal("cache hit wrote SQLite or fetched upstream")
	}
}

type missingStock struct {
	xrayMock
	searches atomic.Int32
}

func (m *missingStock) Search(context.Context, string) ([]StockMatch, error) {
	m.searches.Add(1)
	return []StockMatch{{Symbol: "usTEST"}}, nil
}
func (m *missingStock) FetchQuote(context.Context, string) (StockQuote, error) {
	m.calls.Add(1)
	return StockQuote{}, ErrNoData
}
func TestLookupExpiryAndWarmStart(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "lookup.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	ctx := t.Context()
	m := &missingStock{}
	s := NewService(conn, m, nil)
	s.SetXRayUpstream(m)
	now := time.Now()
	s.now = func() time.Time { return now }
	check := func(negative, search int32) {
		t.Helper()
		if _, err := s.GetXRay(ctx, "TEST", "ip"); !errors.Is(err, ErrNoData) {
			t.Fatal(err)
		}
		hits, err := s.SearchStocks(ctx, "TEST")
		if err != nil || len(hits) != 1 || hits[0].Symbol != "usTEST" || m.searches.Load() != search || m.calls.Load() != negative {
			t.Fatal(hits, err, m.searches.Load(), m.calls.Load())
		}
		hits[0].Symbol = ""
	}
	check(1, 1)
	check(1, 1)
	now = now.Add(2 * time.Minute)
	check(2, 1)
	now = now.Add(3 * time.Minute)
	check(3, 2)
	if _, err := s.DeleteXRayCache(ctx, ""); err != nil {
		t.Fatal(err)
	}
	check(4, 3)
	if s.marketFresh(ctx) {
		t.Fatal("empty database considered fresh")
	}
	if err := s.save("chains", s.Chains(), now); err != nil {
		t.Fatal(err)
	}
	if s.marketFresh(ctx) {
		t.Fatal("missing earnings considered fresh")
	}
	if err := s.save("earnings", map[string][]radar.DailyBar{}, now); err != nil {
		t.Fatal(err)
	}
	if !s.marketFresh(ctx) {
		t.Fatal("fresh market not detected")
	}
	now = now.Add(4 * time.Hour)
	if s.marketFresh(ctx) {
		t.Fatal("stale market considered fresh")
	}
}

func TestFXAndAdditionalIndicators(t *testing.T) {
	u := NewHTTPXRayUpstream()
	u.client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		var body string
		switch {
		case strings.HasPrefix(r.URL.Path, "/q=wh"):
			if r.URL.Path != "/q=whUSDCNY,whUSDHKD,whUSDTWD,whEURUSD,whGBPUSD,whUSDJPY" {
				t.Fatal(r.URL)
			}
			body = `v_whUSDCNY="310~人民币~USDCNY~7~0";
v_whUSDHKD="310~港元~USDHKD~8";
v_whUSDTWD="310~台币~USDTWD~30";
v_whEURUSD="310~欧元~EURUSD~1.2";
v_whGBPUSD="310~英镑~GBPUSD~NaN";
v_whUSDJPY="310~日元~USDJPY~0";`
		case r.URL.Host == "qt.gtimg.cn":
			f := make([]string, 59)
			f[3], f[46], f[51], f[58] = "100", "5", "6", "7"
			body = strings.Join(f, "~")
		case r.URL.Query().Get("reportName") == "RPT_USSK_FN_CASHFLOW":
			q := r.URL.Query()
			if q.Get("filter") != `(SECURITY_CODE="TSM")(DATE_TYPE_CODE="001")` || q.Get("columns") != "REPORT_DATE,ITEM_NAME,AMOUNT" || q.Get("pageSize") != "40" {
				t.Fatal(q)
			}
			body = `{"result":{"data":[{"REPORT_DATE":"2025-12-31 00:00:00","ITEM_NAME":"经营活动产生的现金流量净额","AMOUNT":"75"},{"REPORT_DATE":"2025-12-31","ITEM_NAME":"其他","AMOUNT":1}]}}`
		default:
			body = `{"result":{"data":[{"REPORT_DATE":"2025-12-31","NOTICE_DATE":"2026-01-15 12:00:00","DATE_TYPE_CODE":"007","CURRENCY_ABBR":"新台币","PARENT_HOLDER_NETPROFIT":50}]}}`
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	rates, err := u.FetchFXRates(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for k, want := range map[string]float64{"USD": 1, "CNY": 1.0 / 7, "TWD": 1.0 / 30, "HKD": .125, "EUR": 1.2, "JPY": 1.0 / 152, "GBP": 1.27, "CHF": 1.13} {
		got := rates[k]
		near(t, &got, want)
	}
	for sym, want := range map[string]float64{"sz300750": 5, "usTSM.N": 6, "hk00700": 7} {
		q, err := u.FetchQuote(t.Context(), sym)
		if err != nil {
			t.Fatal(err)
		}
		near(t, q.PB, want)
	}
	us, err := u.FetchFinancials(t.Context(), "us", "TSM")
	if err != nil || us.ReportCurrency != "TWD" || us.Reports[0].NoticeDate != "2026-01-15" {
		t.Fatal(us, err)
	}
	near(t, us.Reports[0].OCF, 75)
	near(t, us.Reports[0].OCFToProfit, 1.5)
	q, err := u.FetchQuarterly(t.Context(), "us", "TSM")
	if err != nil || q.ReportCurrency != "TWD" || q.Reports[0].NoticeDate != "2026-01-15" {
		t.Fatal(q, err)
	}
	hk, err := parseFinancials("hk", []byte(`{"result":{"data":[{"CURRENCY":"人民币","REPORT_DATE":"2025-12-31","NOTICE_DATE":"2025-12-01","ROIC_YEARLY":6,"HOLDER_PROFIT":20,"NETCASH_OPERATE":30,"PER_NETCASH_OPERATE":4,"BASIC_EPS":2}]}}`))
	if err != nil || hk.ReportCurrency != "CNY" || hk.Reports[0].NoticeDate != "" {
		t.Fatal(hk, err)
	}
	near(t, hk.Reports[0].OCF, 30)
	near(t, hk.Reports[0].OCFToProfit, 1.5)
	near(t, hk.Reports[0].ROIC, 6)
	cn, err := parseFinancials("sh", []byte(`{"data":[{"REPORT_DATE":"2025-12-31","NOTICE_DATE":"2026-02-31","ROIC":11},{"REPORT_DATE":"2024-12-31","NOTICE_DATE":"2026-04-17","ROIC":10}]}`))
	if err != nil || cn.ReportCurrency != "CNY" || cn.Reports[1].NoticeDate != "" || cn.Reports[0].NoticeDate != "2025-03-31" {
		t.Fatal(cn, err)
	}
	near(t, cn.Reports[1].ROIC, 11)
}

type adrSource struct {
	xrayMock
	fxCalls atomic.Int32
}

func (m *adrSource) FetchFXRates(context.Context) (map[string]float64, error) {
	m.fxCalls.Add(1)
	return map[string]float64{"TWD": 1.0 / 30, "CNY": 1.0 / 7, "HKD": 1.0 / 8}, nil
}
func (m *adrSource) FetchQuote(context.Context, string) (StockQuote, error) {
	return StockQuote{Price: 100, MarketCapYi: ptr(100)}, nil
}
func (m *adrSource) FetchFinancials(_ context.Context, market, code string) (Financials, error) {
	cur, profit := "TWD", 12e9
	if code == "PDD" || market == "hk" {
		cur, profit = "CNY", 2.8e9
	}
	if market == "sh" {
		cur = "CNY"
	}
	return Financials{ReportCurrency: cur, Reports: []AnnualReport{{Date: "2025-12-31", Profit: ptr(profit), BPS: ptr(1), EPS: ptr(100)}}}, nil
}
func TestCrossCurrencyAndFXCache(t *testing.T) {
	m := &adrSource{}
	conn, err := db.Open(filepath.Join(t.TempDir(), "fx.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	s := NewService(conn, m, nil)
	s.SetXRayUpstream(m)
	now := time.Now()
	s.now = func() time.Time { return now }
	rows, err := s.CompareStocks(t.Context(), []string{"TSM", "PDD", "00700"}, "ip")
	if err != nil || m.fxCalls.Load() != 1 {
		t.Fatal(err, m.fxCalls.Load())
	}
	for i, x := range rows {
		scale := []float64{1.0 / 30, 1.0 / 7, 8.0 / 7}[i]
		profit := []float64{4e8, 4e8, 32e8}[i]
		if x.Quote.PB != nil || x.DCF.Currency != []string{"USD", "USD", "HKD"}[i] || x.DCF.BasisLabel != "最新年报利润" {
			t.Fatal(x)
		}
		near(t, x.DCF.FXRate, scale)
		near(t, x.DCF.AnnualEarnings, profit)
		near(t, x.DCF.BaseEarnings, profit)
		near(t, x.Band.Points[0].PE, 1e10/profit)
		near(t, x.DCF.ImpliedGrowth10y, *solveReverseDCF(1e10, profit, 9.5, 15))
	}
	x, err := s.GetXRay(t.Context(), "600519", "ip")
	if err != nil || x.DCF.FXRate != nil || x.DCF.DefaultWacc != 8.5 {
		t.Fatal(x, err)
	}
	near(t, x.Quote.PB, 100)
	quarterly := QuarterlyData{ReportCurrency: "USD", Reports: []QuarterlyReport{{Revenue: ptr(10), Profit: ptr(3), ProfitYoY: ptr(15)}}}
	cur, scale := s.alignCurrencies(t.Context(), "USD", Financials{ReportCurrency: "CNY"}, &quarterly)
	if cur != "CNY" || quarterly.ReportCurrency != cur {
		t.Fatal(cur, quarterly)
	}
	near(t, &scale, 1.0/7)
	near(t, quarterly.Reports[0].Profit, 21)
	near(t, quarterly.Reports[0].Revenue, 70)
	near(t, quarterly.Reports[0].ProfitYoY, 15)
	cur, scale = s.alignCurrencies(t.Context(), "USD", Financials{ReportCurrency: "USD", currencyDefaulted: true}, &quarterly)
	if cur != "CNY" {
		t.Fatal("explicit quarter currency ignored")
	}
	near(t, &scale, 1.0/7)
	now = now.Add(11 * time.Hour)
	s.fxRates(t.Context())
	if m.fxCalls.Load() != 1 {
		t.Fatal("early FX expiry")
	}
	now = now.Add(time.Hour)
	s.fxRates(t.Context())
	if m.fxCalls.Load() != 2 {
		t.Fatal("stale FX")
	}
	s.clearLookups()
	s.fxRates(t.Context())
	if m.fxCalls.Load() != 3 {
		t.Fatal("FX not cleared")
	}
}

func TestRollingProfitUsesDisclosuresAndAdjustedPrices(t *testing.T) {
	annual := []AnnualReport{
		{Date: "2024-12-31", NoticeDate: "2025-02-01", Profit: ptr(1e9), EPS: ptr(100)},
		{Date: "2025-12-31", NoticeDate: "2026-06-01", Profit: ptr(2e9), EPS: ptr(10)},
	}
	quarters := QuarterlyData{Basis: "single", Reports: []QuarterlyReport{
		{Date: "2025-06-30", Profit: ptr(1e9)}, {Date: "2025-09-30", Profit: ptr(1e9)},
		{Date: "2025-12-31", Profit: ptr(1e9)}, {Date: "2026-03-31", NoticeDate: "2026-05-01", Profit: ptr(1e9)},
	}}
	bars := []radar.DailyBar{{Date: "2025-01-24", Close: 100}, {Date: "2025-02-07", Close: 100}, {Date: "2026-04-24", Close: 100}, {Date: "2026-05-01", Close: 100}, {Date: "2026-06-05", Close: 200}}
	quote := StockQuote{MarketCapYi: ptr(200), Price: 200}
	b, _ := valuation("us", quote, annual, bars, .5, quarters)
	if b.Points[0].PE != nil {
		t.Fatal("unpublished annual")
	}
	for i, want := range []float64{20, 20, 5, 10} {
		near(t, b.Points[i+1].PE, want)
	}
	near(t, b.PEPct, 100.0/3)
	near(t, b.Points[3].P50, 300)
	quote.PETTM = ptr(7.5)
	b, _ = valuation("us", quote, annual, bars, .5, quarters)
	near(t, b.PEPct, 100.0/6)
	d := baseline("us", quote, annual, "CNY", .5, quarters)
	if d.BasisLabel != "滚动四季度利润" {
		t.Fatal(d)
	}
	near(t, d.TtmEarnings, 2e9)
	near(t, d.BaseEarnings, 2e9)
	near(t, d.AnnualEarnings, 1e9)
	near(t, d.ImpliedGrowth10y, *solveReverseDCF(2e10, 2e9, 9.5, 15))
	quarters.Reports[1].Profit = nil
	if baseline("us", quote, annual, "CNY", .5, quarters).TtmEarnings != nil {
		t.Fatal("missing quarter")
	}
	quote.MarketCapYi = nil
	b, _ = valuation("us", quote, annual, bars, .5, quarters)
	if b.Points[0].PE != nil {
		t.Fatal("unpublished EPS")
	}
	near(t, b.Points[1].PE, 2)
	for _, basis := range []string{"cumulative", "semiannual"} {
		data := QuarterlyData{Basis: basis, Reports: []QuarterlyReport{
			{Date: "2025-06-30", Profit: ptr(5e8)}, {Date: "2025-12-31", Profit: ptr(2e9)},
			{Date: "2026-06-30", NoticeDate: "2026-08-15", Profit: ptr(1e9)},
		}}
		d := baseline("hk", quote, annual, "CNY", 1.1, data)
		near(t, d.TtmEarnings, 2.75e9)
		data.Reports[0].Date = "2025-03-31"
		if baseline("hk", quote, annual, "CNY", 1.1, data).TtmEarnings != nil {
			t.Fatal("wrong prior period")
		}
	}
}

func TestContinuousHealthAndWarnings(t *testing.T) {
	x := XRay{Reports: []AnnualReport{{NetMargin: ptr(8)}}}
	health(&x)
	score := x.HealthBaseScore
	x.Reports[0].NetMargin = ptr(9)
	health(&x)
	if x.HealthBaseScore <= score || x.HealthGrade != "存在分歧" {
		t.Fatal(x)
	}
	x.Reports[0] = AnnualReport{ROE: ptr(22), ROIC: ptr(6), DebtRatio: ptr(60), Profit: ptr(100), AdjustedProfit: ptr(-1), OCFToProfit: ptr(1.5)}
	health(&x)
	if x.HealthChecks[0].Status != "amber" || !strings.Contains(x.HealthChecks[0].Verdict, "负债杠杆") || x.HealthChecks[4].Status != "red" || !strings.Contains(x.HealthChecks[4].Verdict, "扣非亏损") || x.HealthBaseScore != 38 {
		t.Fatal(x)
	}
	x.Reports[0].AdjustedProfit = ptr(45)
	health(&x)
	if x.HealthChecks[4].Status != "amber" || !strings.Contains(x.HealthChecks[4].Verdict, "45%") || x.HealthBaseScore != 46 {
		t.Fatal(x)
	}
	x.Reports = nil
	for i := 0; i < 5; i++ {
		x.Reports = append(x.Reports, AnnualReport{ROE: ptr(25), NetMargin: ptr(25), DebtRatio: ptr(25), Profit: ptr(10), OCFToProfit: ptr(2)})
	}
	for _, tc := range []struct {
		profit, prev, yoy float64
		penalty           int
		grade             string
	}{
		{-1, -20, -30, -10, "质地稳健"}, {1, -15, -25, -8, "质地稳健"}, {1, -14, -25, -6, "优等白马"}, {1, -14, -24, 0, "优等白马"},
	} {
		x.Quarterly = &QuarterlyOverview{Reports: []QuarterlyReport{{ProfitYoY: ptr(tc.prev)}, {Profit: ptr(tc.profit), ProfitYoY: ptr(tc.yoy)}}}
		health(&x)
		if x.HealthBaseScore != 100 || x.HealthPenalty != tc.penalty || x.HealthScore != 100+tc.penalty || x.HealthGrade != tc.grade || (x.HealthPenaltyNote == "") != (tc.penalty == 0) {
			t.Fatal(x)
		}
	}
	x.Reports[4].Profit = ptr(-1)
	x.Quarterly.Reports[1].Profit = ptr(-1)
	health(&x)
	if x.HealthPenalty != 0 {
		t.Fatal("duplicate loss penalty")
	}
}

func TestDepressedBaseTrend(t *testing.T) {
	var rows []AnnualReport
	for i, v := range []float64{1, 100, 100, 100, 100, 100} {
		rows = append(rows, AnnualReport{Date: fmt.Sprintf("%d-12-31", 2020+i), Profit: ptr(v)})
	}
	near(t, profitGrowth(rows), 100*(math.Pow(100, 1.0/7)-1))
	rows[0].Profit = ptr(-1)
	if profitGrowth(rows) != nil {
		t.Fatal("loss base")
	}
}

func TestCNQuarterlyInheritsAnnualDisclosureLag(t *testing.T) {
	annual := []AnnualReport{
		{Date: "2024-12-31", NoticeDate: "2025-04-02", Profit: ptr(1e9)},
		{Date: "2025-12-31", NoticeDate: "2026-04-17", Profit: ptr(2e9)},
	}
	quarters := QuarterlyData{Basis: "single", Reports: []QuarterlyReport{
		{Date: "2025-03-31", Profit: ptr(5e8)},
		{Date: "2025-06-30", Profit: ptr(5e8)},
		{Date: "2025-09-30", Profit: ptr(5e8)},
		{Date: "2025-12-31", Profit: ptr(5e8)}, // Q4 lacks NoticeDate in CN ZYZBAjaxNew?type=2
		{Date: "2026-03-31", Profit: ptr(1.5e9)},
	}}
	bars := []radar.DailyBar{
		{Date: "2026-01-09", Close: 100}, // Must still use 2024 annual (1e9), NOT 2025 Q4 TTM (2e9)
		{Date: "2026-04-10", Close: 100}, // Still before 2026-04-17 annual disclosure -> 1e9
		{Date: "2026-04-24", Close: 100}, // After 2026-04-17 annual, before inferred Q1 (+28d = 04-28) -> 2e9
		{Date: "2026-05-08", Close: 100}, // After 2026 Q1 disclosure -> TTM = 3e9
	}
	b, _ := valuation("sh", StockQuote{MarketCapYi: ptr(300), Price: 100}, annual, bars, 1, quarters)
	for i, want := range []float64{30, 30, 15, 10} {
		near(t, b.Points[i].PE, want)
	}
}
