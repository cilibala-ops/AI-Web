package funds

import (
	"context"
	"net/http"
	"sync/atomic"
	"testing"
	"time"
)

func floatPtr(v float64) *float64 { return &v }

func TestNormalizePurchaseStatus(t *testing.T) {
	tests := []struct {
		name      string
		sgzt      string
		maxSG     string
		wantStat  string
		wantLimit *float64
	}{
		{
			name:      "limited 5 CNY",
			sgzt:      "限大额",
			maxSG:     "5",
			wantStat:  StatusLimited,
			wantLimit: floatPtr(5),
		},
		{
			name:      "suspended with stale MAXSG must be 0",
			sgzt:      "暂停申购",
			maxSG:     "100",
			wantStat:  StatusSuspended,
			wantLimit: floatPtr(0),
		},
		{
			name:      "suspended with unlimited sentinel must still be suspended",
			sgzt:      "暂停申购",
			maxSG:     "100000000000",
			wantStat:  StatusSuspended,
			wantLimit: floatPtr(0),
		},
		{
			name:      "open with 100000000000 sentinel means unlimited",
			sgzt:      "开放申购",
			maxSG:     "100000000000",
			wantStat:  StatusOpen,
			wantLimit: nil,
		},
		{
			name:      "open with finite cap becomes limited",
			sgzt:      "开放申购",
			maxSG:     "1000",
			wantStat:  StatusLimited,
			wantLimit: floatPtr(1000),
		},
		{
			name:      "open with empty MAXSG means unlimited",
			sgzt:      "开放申购",
			maxSG:     "--",
			wantStat:  StatusOpen,
			wantLimit: nil,
		},
		{
			name:      "limited without disclosed MAXSG keeps limited with nil limit",
			sgzt:      "限大额",
			maxSG:     "--",
			wantStat:  StatusLimited,
			wantLimit: nil,
		},
		{
			name:      "closed period is suspended",
			sgzt:      "封闭期",
			maxSG:     "--",
			wantStat:  StatusSuspended,
			wantLimit: floatPtr(0),
		},
		{
			name:      "blank or dash sgzt is suspended not open",
			sgzt:      "--",
			maxSG:     "--",
			wantStat:  StatusSuspended,
			wantLimit: floatPtr(0),
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			gotStat, gotLimit := NormalizePurchaseStatus(tc.sgzt, tc.maxSG)
			if gotStat != tc.wantStat {
				t.Fatalf("status = %q, want %q", gotStat, tc.wantStat)
			}
			if !equalFloatPtr(gotLimit, tc.wantLimit) {
				t.Fatalf("limit = %v, want %v", gotLimit, tc.wantLimit)
			}
		})
	}
}

func TestDetectIndexAndShare(t *testing.T) {
	tests := []struct {
		name      string
		wantIndex string
		wantShare string
	}{
		{"大成纳斯达克100ETF联接(QDII)A", "nasdaq100", "A"},
		{"广发纳指100ETF联接人民币(QDII)C", "nasdaq100", "C"},
		{"建信纳斯达克100指数(QDII)D人民币", "nasdaq100", "D"},
		{"博时标普500ETF联接E(人民币)", "sp500", "E"},
		{"广发纳指100ETF联接(QDII)人民币F", "nasdaq100", "F"},
		{"华泰柏瑞纳斯达克100ETF发起式联接(QDII)I", "nasdaq100", "I"},
		{"南方纳斯达克100指数发起(QDII)T", "nasdaq100", "T"},
		{"摩根标普500指数(QDII)美钞", "sp500", "USD"},
		{"摩根标普500指数(QDII)美汇", "sp500", "USD"},
		{"大成标普500等权重指数(QDII)A美元", "sp500", "USD"},
		{"国泰纳斯达克100指数", "nasdaq100", "OTHER"},
		{"天弘标普500发起(QDII-FOF)A", "sp500", "A"},
		{"景顺长城纳斯达克科技ETF联接(QDII)A人民币", "nasdaq100", "A"},
	}

	for _, tc := range tests {
		gotIdx, gotShare := DetectIndexAndShare(tc.name)
		if gotIdx != tc.wantIndex || gotShare != tc.wantShare {
			t.Errorf("DetectIndexAndShare(%q) = (%q, %q), want (%q, %q)", tc.name, gotIdx, gotShare, tc.wantIndex, tc.wantShare)
		}
	}
}

func TestParseUSIndexCatalog(t *testing.T) {
	sample := []byte(`var r = [
		["513100","NZETF","国泰纳斯达克100ETF","指数型-海外股票","GTNSDK100ETF"],
		["160213","GTNZ100","国泰纳斯达克100指数","指数型-海外股票","GTNSDK100ZS"],
		["016452","NFNZ100A","南方纳斯达克100指数发起(QDII)A","指数型-海外股票","NFNSDK100ZSFQQDIIA"],
		["017091","JSCCNZKJ","景顺长城纳斯达克科技ETF联接(QDII)A人民币","指数型-海外股票","JSCCNSDK"],
		["096001","DCBP500A","大成标普500等权重指数(QDII)A人民币","指数型-海外股票","DCBP500"],
		["000001","HXCZ","华夏成长混合","混合型-灵活","HXCZHH"],
		["050026","BSBP500HD","博时标普500ETF联接后端","指数型-海外股票","BSBP500HD"]
	];`)

	got, err := ParseUSIndexCatalog(sample)
	if err != nil {
		t.Fatalf("ParseUSIndexCatalog error: %v", err)
	}
	if len(got) != 4 {
		t.Fatalf("got %d funds, want 4: %+v", len(got), got)
	}
	wantCodes := map[string]string{
		"160213": "nasdaq100",
		"016452": "nasdaq100",
		"017091": "nasdaq100",
		"096001": "sp500",
	}
	for _, f := range got {
		if wantIdx, ok := wantCodes[f.Code]; !ok || f.IndexType != wantIdx {
			t.Errorf("unexpected discovered fund: %+v", f)
		}
	}
}

func TestClassifyLimitChange(t *testing.T) {
	tests := []struct {
		name        string
		prevStatus  string
		prevLimit   *float64
		newStatus   string
		newLimit    *float64
		wantType    string
		wantChanged bool
	}{
		{"unchanged limited", StatusLimited, floatPtr(5), StatusLimited, floatPtr(5), "", false},
		{"relaxed cap", StatusLimited, floatPtr(5), StatusLimited, floatPtr(100), "relaxed", true},
		{"tightened cap", StatusLimited, floatPtr(100), StatusLimited, floatPtr(10), "tightened", true},
		{"suspended", StatusLimited, floatPtr(50), StatusSuspended, floatPtr(0), "suspended", true},
		{"reopened", StatusSuspended, floatPtr(0), StatusLimited, floatPtr(10), "reopened", true},
		{"relaxed to unlimited", StatusLimited, floatPtr(1000), StatusOpen, nil, "relaxed", true},
		{"tightened from unlimited", StatusOpen, nil, StatusLimited, floatPtr(500), "tightened", true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			gotType, gotChanged := ClassifyLimitChange(tc.prevStatus, tc.prevLimit, tc.newStatus, tc.newLimit)
			if gotChanged != tc.wantChanged || gotType != tc.wantType {
				t.Fatalf("got (%q, %v), want (%q, %v)", gotType, gotChanged, tc.wantType, tc.wantChanged)
			}
		})
	}
}

func TestClassifyDirectLimitChange(t *testing.T) {
	tests := []struct {
		name       string
		prev, next *float64
		want       string
	}{
		{"both missing", nil, nil, ""},
		{"fetch miss", floatPtr(50), nil, ""},
		{"initial zero", nil, floatPtr(0), ""},
		{"initial negative", nil, floatPtr(-1), ""},
		{"first quota", nil, floatPtr(50), "direct_relaxed"},
		{"unchanged", floatPtr(50), floatPtr(50), ""},
		{"increase", floatPtr(50), floatPtr(100), "direct_relaxed"},
		{"decrease", floatPtr(100), floatPtr(50), "direct_tightened"},
		{"suspend", floatPtr(50), floatPtr(0), "direct_tightened"},
		{"reopen", floatPtr(0), floatPtr(50), "direct_relaxed"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, changed := ClassifyDirectLimitChange(tc.prev, tc.next)
			if got != tc.want || changed != (tc.want != "") {
				t.Fatalf("got (%q, %v), want (%q, %v)", got, changed, tc.want, tc.want != "")
			}
		})
	}
}

func TestComputeSummary(t *testing.T) {
	items := []FundItem{
		{WatchlistEntry: WatchlistEntry{Code: "270042", IndexType: "nasdaq100", ShareClass: "A"}, Status: StatusLimited, EffectiveDailyLimit: floatPtr(5), DirectDailyLimit: floatPtr(5)},
		{WatchlistEntry: WatchlistEntry{Code: "539001", IndexType: "nasdaq100", ShareClass: "A"}, Status: StatusLimited, EffectiveDailyLimit: floatPtr(10), DirectDailyLimit: floatPtr(50)},
		{WatchlistEntry: WatchlistEntry{Code: "021000", IndexType: "nasdaq100", ShareClass: "I"}, Status: StatusLimited, EffectiveDailyLimit: nil, DirectDailyLimit: floatPtr(200)},
		// Undisclosed non-buyable T share (no agency or direct limit) -> excluded from standard scope.
		{WatchlistEntry: WatchlistEntry{Code: "030178", IndexType: "nasdaq100", ShareClass: "T"}, Status: StatusLimited, EffectiveDailyLimit: nil, DirectDailyLimit: nil},
		// USD share -> excluded from standard CNY scope.
		{WatchlistEntry: WatchlistEntry{Code: "013404", IndexType: "sp500", ShareClass: "USD"}, Status: StatusLimited, EffectiveDailyLimit: floatPtr(100)},
		// Closed period -> excluded from standard scope.
		{WatchlistEntry: WatchlistEntry{Code: "031256", IndexType: "nasdaq100", ShareClass: "T"}, Status: StatusSuspended, RawStatus: "封闭期", EffectiveDailyLimit: floatPtr(0)},
		{WatchlistEntry: WatchlistEntry{Code: "096001", IndexType: "sp500", ShareClass: "A"}, Status: StatusOpen, EffectiveDailyLimit: nil},
		{WatchlistEntry: WatchlistEntry{Code: "050025", IndexType: "sp500", ShareClass: "A"}, Status: StatusSuspended, RawStatus: "暂停申购", EffectiveDailyLimit: floatPtr(0)},
	}

	sum := ComputeSummary(items, time.Now().Format(time.RFC3339), 600)
	if sum.TotalFunds != 5 || sum.PurchasableCount != 4 || sum.OpenCount != 1 || sum.LimitedCount != 3 || sum.SuspendedCount != 1 {
		t.Fatalf("unexpected counts: %+v", sum)
	}
	if sum.TotalDailyQuota != 15 || sum.TotalDirectQuota != 255 || !sum.HasUnlimited {
		t.Fatalf("unexpected quota: agency=%v direct=%v unlimited=%v", sum.TotalDailyQuota, sum.TotalDirectQuota, sum.HasUnlimited)
	}
	if sum.NasdaqTotal != 3 || sum.NasdaqPurchasable != 3 || sum.SP500Total != 2 || sum.SP500Purchasable != 1 {
		t.Fatalf("unexpected index breakdown: %+v", sum)
	}
}

func TestNextPollInterval(t *testing.T) {
	cst := time.FixedZone("CST", 8*3600)
	trading := 60 * time.Minute

	tests := []struct {
		name string
		now  time.Time
		want time.Duration
	}{
		{"monday 09:30 trading window", time.Date(2026, 12, 21, 9, 30, 0, 0, cst), 60 * time.Minute},
		{"friday 15:59 trading window", time.Date(2026, 12, 25, 15, 59, 0, 0, cst), 60 * time.Minute},
		{"monday 22:00 off-hours", time.Date(2026, 12, 21, 22, 0, 0, 0, cst), 3 * time.Hour},
		{"tuesday 03:00 overnight", time.Date(2026, 12, 22, 3, 0, 0, 0, cst), 3 * time.Hour},
		{"saturday 10:00 weekend", time.Date(2026, 12, 26, 10, 0, 0, 0, cst), 3 * time.Hour},
		{"sunday 14:00 weekend", time.Date(2026, 12, 27, 14, 0, 0, 0, cst), 3 * time.Hour},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := NextPollInterval(tc.now, trading); got != tc.want {
				t.Fatalf("NextPollInterval(%v) = %v, want %v", tc.now, got, tc.want)
			}
		})
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func TestFetchBatchCircuitBreakerOnRateLimit(t *testing.T) {
	var hits atomic.Int32
	client := NewEastMoneyClient()
	client.httpClient.Transport = roundTripFunc(func(*http.Request) (*http.Response, error) {
		hits.Add(1)
		return &http.Response{StatusCode: http.StatusTooManyRequests, Body: http.NoBody}, nil
	})

	codes := []string{"000001", "000002", "000003", "000004", "000005", "000006", "000007", "000008", "000009", "000010"}
	results, errs := client.FetchBatch(context.Background(), codes, 2)

	if len(results) != 0 {
		t.Fatalf("expected 0 results on 429, got %d", len(results))
	}
	if !HasRateLimitError(errs) {
		t.Fatalf("expected HasRateLimitError to be true, errs=%v", errs)
	}
	if gotHits := hits.Load(); gotHits >= int32(len(codes)) {
		t.Fatalf("circuit breaker did not abort early: hits=%d out of %d codes", gotHits, len(codes))
	}
}

func TestParseTrackingErrorHTML(t *testing.T) {
	html := []byte(`<table><tr><th>跟踪标的</th><th style="width: 30%">年化跟踪误差</th><th>同类平均跟踪误差</th></tr><tr><td >S&P 500 EQUAL WEIGHTED TOTAL RETURN</td><td >1.50%</td><td >2.38%</td></tr></table>`)
	got := ParseTrackingErrorHTML(html)
	if got == nil || *got != 1.50 {
		t.Fatalf("ParseTrackingErrorHTML = %v, want 1.50", got)
	}

	if none := ParseTrackingErrorHTML([]byte(`<html>no table</html>`)); none != nil {
		t.Fatalf("expected nil for missing table, got %v", *none)
	}
}

func TestParseAnxinDirectLimitsHTML(t *testing.T) {
	html := []byte(`<table>
		<tr><td>大成标普500等权重指数(QDII)A人民币 （096001）</td><td>限额申购</td><td>代销 50元 直销 500元 10×</td></tr>
		<tr><td>南方纳斯达克100指数发起(QDII)I （021000）</td><td>限额申购</td><td>代销暂停 直销 200元</td></tr>
		<tr><td>国泰纳斯达克100指数 （160213）</td><td>限额申购</td><td>10元</td></tr>
		<tr><td>博时标普500ETF联接A （050025）</td><td>暂停申购</td><td>—</td></tr>
	</table>`)

	got := ParseAnxinDirectLimitsHTML(html)
	want := map[string]float64{
		"096001": 500,
		"021000": 200,
		"160213": 10,
		"050025": 0,
	}
	for code, w := range want {
		v, ok := got[code]
		if !ok || v == nil || *v != w {
			t.Errorf("code %s = %v, want %v", code, v, w)
		}
	}
}

func TestReconcileDirectLimit(t *testing.T) {
	// Undisclosed non-Tiantian D-share with announcement direct=0 becomes suspended.
	snap := &Snapshot{Code: "022525", Status: StatusLimited, EffectiveDailyLimit: nil}
	ReconcileDirectLimit(snap, floatPtr(0))
	if snap.Status != StatusSuspended || snap.EffectiveDailyLimit == nil || *snap.EffectiveDailyLimit != 0 {
		t.Fatalf("expected suspended with 0 limit, got status=%s limit=%v", snap.Status, snap.EffectiveDailyLimit)
	}

	// Direct-only share (e.g. 021000 I-share) with direct=200 stays limited.
	snapDirect := &Snapshot{Code: "021000", Status: StatusLimited, EffectiveDailyLimit: nil}
	ReconcileDirectLimit(snapDirect, floatPtr(200))
	if snapDirect.Status != StatusLimited || snapDirect.DirectDailyLimit == nil || *snapDirect.DirectDailyLimit != 200 {
		t.Fatalf("expected limited with direct=200, got status=%s direct=%v", snapDirect.Status, snapDirect.DirectDailyLimit)
	}
}
