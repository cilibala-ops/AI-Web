package radar

import (
	"fmt"
	"math"
	"testing"
	"time"
)

func genTradingDates(start string, count int) []string {
	t, _ := time.Parse("2006-01-02", start)
	out := make([]string, 0, count)
	for len(out) < count {
		if t.Weekday() != time.Saturday && t.Weekday() != time.Sunday {
			out = append(out, t.Format("2006-01-02"))
		}
		t = t.AddDate(0, 0, 1)
	}
	return out
}

func TestAnalyzeRegimeMarket_BullAndBear(t *testing.T) {
	dates := genTradingDates("2024-01-02", 320)
	rule := DefaultConfig().Regime.Rule
	now := time.Date(2026, 12, 25, 16, 0, 0, 0, beijingLoc)
	mk := RegimeMarketConfig{Key: "cn", Group: "A股", Name: "沪深300", Bench: "沪深300", Code: "000300", Sym: "sh000300", TZ: "cn", Src: "tencent", Enabled: true}

	// Steady uptrend -> Bull, 0 stress
	upBars := make([]DailyBar, len(dates))
	for i, d := range dates {
		p := 3000.0 + float64(i)*4.5
		upBars[i] = DailyBar{Date: d, Open: p, Close: p}
	}
	bullItem, err := AnalyzeRegimeMarket(mk, upBars, rule, now)
	if err != nil {
		t.Fatalf("uptrend error: %v", err)
	}
	if bullItem.Phase != "牛" {
		t.Errorf("expected phase 牛, got %s (close=%.2f ma60=%.2f ma250=%.2f slope=%.2f dd=%.2f)",
			bullItem.Phase, bullItem.Close, bullItem.Ma60, bullItem.Ma250, bullItem.Slope, bullItem.Dd52)
	}
	if bullItem.StressLevel != 0 {
		t.Errorf("expected 0 stress in uptrend, got %d (%v)", bullItem.StressLevel, bullItem.StressHits)
	}

	// Steady downtrend -> Bear, >=3 stress hits
	dnBars := make([]DailyBar, len(dates))
	for i, d := range dates {
		p := 5000.0 * math.Pow(0.998, float64(i))
		dnBars[i] = DailyBar{Date: d, Open: p, Close: p}
	}
	bearItem, err := AnalyzeRegimeMarket(mk, dnBars, rule, now)
	if err != nil {
		t.Fatalf("downtrend error: %v", err)
	}
	if bearItem.Phase != "熊" {
		t.Errorf("expected phase 熊, got %s", bearItem.Phase)
	}
	if bearItem.StressLevel < 2 {
		t.Errorf("expected >=2 stress hits in bear market, got %d (%v)", bearItem.StressLevel, bearItem.StressHits)
	}
}

func TestApplyRealtimeQuote_PreservesTrend(t *testing.T) {
	item := &RegimeMarketItem{
		Key:   "cn",
		TZ:    "cn",
		Src:   "tencent",
		At:    "2026-12-24",
		Close: 4000,
		Phase: "震荡",
	}
	// Intraday CN market at 10:30 Beijing time -> sets Realtime=true
	nowIntraday := time.Date(2026, 12, 25, 10, 30, 0, 0, beijingLoc)
	ApplyRealtimeQuote(item, &RealtimeQuote{Price: 4040, Prev: 4000, Date: "2026-12-25", Time: "10:29"}, nowIntraday)
	if !item.Realtime || item.RtTime != "10:29" || item.Close != 4040 || item.Chg1 == nil || *item.Chg1 != 1.0 {
		t.Fatalf("unexpected intraday overlay: %+v", item)
	}
	if item.Phase != "震荡" {
		t.Fatalf("phase must not mutate on realtime overlay")
	}

	// After CN close 15:10 -> closes out realtime badge and advances At date
	nowClosed := time.Date(2026, 12, 25, 15, 10, 0, 0, beijingLoc)
	ApplyRealtimeQuote(item, &RealtimeQuote{Price: 4060, Prev: 4000, Date: "2026-12-25", Time: "15:00"}, nowClosed)
	if item.Realtime || item.At != "2026-12-25" || item.Close != 4060 {
		t.Fatalf("expected closed quote to advance date and clear realtime badge: %+v", item)
	}
}

func TestComputeDivChannel_ExactLinearFit(t *testing.T) {
	dates := genTradingDates("2016-01-04", 200)
	bars := make([]DailyBar, len(dates))
	for i, d := range dates {
		// Linear trend + alternating residual ±100 -> sigma == 100
		res := 100.0
		if i%2 == 1 {
			res = -100.0
		}
		v := 5000.0 + float64(i)*10.0 + res
		bars[i] = DailyBar{Date: d, Open: v, Close: v}
	}
	snap, err := ComputeDivChannel(DefaultConfig().DivChannel, bars)
	if err != nil {
		t.Fatalf("ComputeDivChannel error: %v", err)
	}
	if math.Abs(snap.Sigma-100.0) > 2.0 {
		t.Errorf("expected sigma ~100, got %.2f", snap.Sigma)
	}
	if snap.InsidePct < 99.0 {
		t.Errorf("expected ~100%% inside ±1.5σ channel, got %.1f%%", snap.InsidePct)
	}
	if len(snap.Rows) != 200 {
		t.Errorf("expected 200 rows, got %d", len(snap.Rows))
	}
}

func TestComputeRatioAndSG(t *testing.T) {
	dates := genTradingDates("2008-01-02", 2800)
	barsA := make([]DailyBar, len(dates))
	barsB := make([]DailyBar, len(dates))
	for i, d := range dates {
		va := 1000.0 * math.Pow(1.0003, float64(i)) * (1 + 0.1*math.Sin(float64(i)/90.0))
		vb := 1000.0 * math.Pow(1.0002, float64(i))
		barsA[i] = DailyBar{Date: d, Open: va, Close: va}
		barsB[i] = DailyBar{Date: d, Open: vb, Close: vb}
	}

	ratioSnap, err := ComputeRatio(DefaultConfig().Ratio, barsA, barsB)
	if err != nil {
		t.Fatalf("ComputeRatio error: %v", err)
	}
	if ratioSnap.Pct < 0 || ratioSnap.Pct > 100 || ratioSnap.BuyLine < ratioSnap.SellLine {
		t.Errorf("invalid ratio stats: %+v", ratioSnap)
	}

	sgSnap, err := ComputeSG(DefaultConfig().SG, barsA, barsB)
	if err != nil {
		t.Fatalf("ComputeSG error: %v", err)
	}
	if sgSnap.W5 == nil || sgSnap.W10 == nil {
		t.Fatalf("expected both W5 and W10 windows")
	}
	if sgSnap.W10.BuyLine > sgSnap.W10.SellLine {
		t.Errorf("expected buyLine <= sellLine, got %.2f vs %.2f", sgSnap.W10.BuyLine, sgSnap.W10.SellLine)
	}
}

func TestComputeFed_CyclesAndEFFR(t *testing.T) {
	bars := []DailyBar{
		{Date: "2022-01-01", Close: 0.00},
		{Date: "2022-03-17", Close: 0.25},
		{Date: "2022-05-05", Close: 0.75},
		{Date: "2024-09-19", Close: 0.25},
		{Date: "2026-09-17", Close: 0.50},
		{Date: "2026-12-10", Close: 0.75},
		{Date: "2026-12-24", Close: 0.75},
	}
	cfg := DefaultConfig().Fed
	now := time.Date(2026, 12, 25, 10, 0, 0, 0, beijingLoc)
	effr := &EFFRQuote{Date: "2026-12-23", Rate: 0.88}
	snap, err := ComputeFed(cfg, bars, effr, nil, now)
	if err != nil {
		t.Fatalf("ComputeFed error: %v", err)
	}
	if snap.Range != "0.75%-1.00%" {
		t.Errorf("unexpected range: %s", snap.Range)
	}
	if snap.Current.Type != "加息" || snap.Current.Status != "进行中" || snap.Current.Steps != 2 {
		t.Errorf("unexpected current cycle: %+v", snap.Current)
	}
	if snap.EFFR == nil || snap.EFFR.State != "in" {
		t.Errorf("expected EFFR in range, got %+v", snap.EFFR)
	}
	if snap.NextMeeting != "2027-01-27" {
		t.Errorf("expected next meeting 2027-01-27, got %s", snap.NextMeeting)
	}
}

func TestComputeDual_PremiumGateBlocksQDII(t *testing.T) {
	dates := genTradingDates("2023-01-03", 220)
	series := map[string][]DailyBar{
		"518880": make([]DailyBar, len(dates)),
		"159941": make([]DailyBar, len(dates)),
		"515450": make([]DailyBar, len(dates)),
		"511010": make([]DailyBar, len(dates)),
	}
	for i, d := range dates {
		// 159941 surges strongly (highest slope), 515450 steady uptrend, 518880 flat/down
		series["518880"][i] = DailyBar{Date: d, Open: 3.0 - float64(i)*0.002, Close: 3.0 - float64(i)*0.002}
		series["159941"][i] = DailyBar{Date: d, Open: 1.0 + float64(i)*0.015, Close: 1.0 + float64(i)*0.015}
		series["515450"][i] = DailyBar{Date: d, Open: 1.0 + float64(i)*0.005, Close: 1.0 + float64(i)*0.005}
		series["511010"][i] = DailyBar{Date: d, Open: 100.0 + float64(i)*0.02, Close: 100.0 + float64(i)*0.02}
	}
	cfg := DefaultConfig().Dual
	// QDII premium = (1.65 / 1.30 - 1) = 26.9% > 15% cap -> must block 159941
	spot := map[string]float64{"159941": 1.65, "515450": 1.5, "518880": 2.5, "511010": 105}
	nav := map[string][]FundNAVPoint{"159941": {{Date: dates[len(dates)-2], NAV: 1.30}}}

	snap, err := ComputeDual(cfg, series, spot, nav, time.Date(2026, 12, 25, 16, 0, 0, 0, beijingLoc))
	if err != nil {
		t.Fatalf("ComputeDual error: %v", err)
	}
	var qdiiRow *DualSignalRow
	for i := range snap.Rows {
		if snap.Rows[i].Code == "159941" {
			qdiiRow = &snap.Rows[i]
		}
	}
	if qdiiRow == nil || !qdiiRow.Blocked || qdiiRow.Pass {
		t.Fatalf("expected 159941 to be blocked by QDII premium gate, got %+v", qdiiRow)
	}
	if snap.TargetCode != "515450" {
		t.Errorf("expected target fallback to 515450, got %s (%s)", snap.TargetCode, fmt.Sprintf("%+v", snap.Advice))
	}
}

func TestParseTencentKline_RescalesUnadjustedHFQLastBar(t *testing.T) {
	raw := []byte(`{"code":0,"data":{"sz159941":{"hfqday":[["2026-12-24","6.568","6.648","6.652","6.564","100"],["2026-12-25","1.67","1.68","1.68","1.65","200"]],"qt":{"sz159941":["51","纳指ETF","159941","1.676","1.662","1.667","0","0","0","0","0","0","0","0","0","0","0","0","0","0","0","0","0","0","0","0","0","0","0","","20261225150900"]}}}}`)
	bars, err := parseTencentKline(raw, "sz159941", "hfq")
	if err != nil {
		t.Fatalf("parseTencentKline error: %v", err)
	}
	if len(bars) != 2 {
		t.Fatalf("expected 2 bars, got %d", len(bars))
	}
	if bars[1].High != 6.72 || bars[1].Low != 6.60 || bars[1].Volume != 200 {
		t.Fatalf("bad adjusted range: %+v", bars[1])
	}
	// factor = 6.648 / 1.662 = 4.0 -> 1.68 * 4.0 = 6.72
	if math.Abs(bars[1].Close-6.72) > 0.01 {
		t.Fatalf("expected rescaled HFQ close ~6.72, got %.4f", bars[1].Close)
	}
}

func TestTencentOptionalOHLCV(t *testing.T) {
	bars, err := parseTencentKline([]byte(`{"data":{"x":{"qfqday":[["2024-01-01",3,2],["2024-01-02","NaN",4,"bad",0,-1],["2024-01-03",5,6,"8",2,100]]}}}`), "x", "qfq")
	if err != nil || len(bars) != 3 || bars[0].High != 3 || bars[0].Low != 2 || bars[0].Volume != 0 || bars[1].High != 4 || bars[1].Low != 4 || bars[1].Volume != 0 || bars[2].High != 8 || bars[2].Low != 2 || bars[2].Volume != 100 {
		t.Fatalf("optional fields: %+v %v", bars, err)
	}
}

func TestTencentKlinePath(t *testing.T) {
	cases := []struct {
		sym, fq, wantPath, wantTail string
	}{
		{"sh600519", "qfq", "/appstock/app/fqkline/get", ",qfq"},
		{"sz159941", "hfq", "/appstock/app/fqkline/get", ",hfq"},
		{"hk00700", "qfq", "/appstock/app/hkfqkline/get", ",qfq"},
		{"usNVDA.OQ", "qfq", "/appstock/app/usfqkline/get", ",qfq"},
		{"usNDX", "", "/appstock/app/newfqkline/get", ",qfq"},
		{"sh000300", "", "/appstock/app/kline/kline", ""},
	}
	for _, tc := range cases {
		gotPath, gotTail := tencentKlinePath(tc.sym, tc.fq)
		if gotPath != tc.wantPath || gotTail != tc.wantTail {
			t.Errorf("tencentKlinePath(%q, %q) = (%q, %q), want (%q, %q)", tc.sym, tc.fq, gotPath, gotTail, tc.wantPath, tc.wantTail)
		}
	}
}

func TestSentimentThresholdsAndDivergence(t *testing.T) {
	industries, _ := (&fakeUpstream{}).FetchTencentIndustries(t.Context())
	industries = append(industries, TencentIndustryRow{TencentRankRow: TencentRankRow{Code: "pt02", Name: "银行", ZDF: "0"}, Turnover: "10000", MarketCap: "200", Advances: "4/22"})
	top := []TencentRankRow{
		{Code: "sh600120", ZDF: "9.80"}, {Code: "sz300340", ZDF: "19.5"}, {Code: "sh688001", ZDF: "19.5"},
		{Code: "sz000001", Name: "*ST测试", ZDF: "4.8"}, {Code: "bj830001", ZDF: "29.5"}, {Code: "bj430001", ZDF: "29.5"}, {Code: "bj920001", ZDF: "29.5"},
		{StockType: "GP-A-CYB", ZDF: "19.49"}, {StockType: "GP-A-KCB", ZDF: "10"}, {Code: "bj920003", ZDF: "29.49"}, {Code: "sz000002", ZDF: "5"},
	}
	bottom := append([]TencentRankRow(nil), top...)
	for i := range bottom {
		bottom[i].ZDF = "-" + top[i].ZDF
	}
	snap, err := ComputeSentimentSnapshot(industries, top, bottom, []TencentRankRow{{ZDF: "-1.1"}, {ZDF: "-1.3"}},
		RealtimeQuote{Price: 101, Prev: 100}, map[string]RealtimeQuote{"hk00700": {Price: 99, Prev: 100}},
		map[string]RealtimeQuote{"usNVDA_OQ": {Price: 103, Prev: 100}}, []SentimentBreadthPt{{MA20: 90, MA60: 70, MA250: 50}}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	o := snap.Overview
	if o.LimitUp != 7 || o.LimitDown != 7 || o.StrongUp != 10 || o.DeepDown != 10 || o.MedianChg != -1.2 || o.HS300Chg != 1 || o.Divergence != -2.2 ||
		o.Verdict != "权重护盘、中小盘承压" || o.UpRatio != 50 || o.DownCount != 50 || o.TotalCount != 100 || o.TurnoverYi != 264.13 || o.MA20Pct != 90 || o.MA60Pct != 70 || o.MA250Pct != 50 {
		t.Fatalf("bad overview %+v", o)
	}
	item := snap.Industries[0]
	if *item.NetInflowYi != 5.4596 || *item.LeaderChg != 9.91 || *item.Chg20 != -2.99 || snap.HKTech[0].Chg != -1 || snap.USMega[0].Chg != 3 || snap.USMega[0].Name != "英伟达" {
		t.Fatalf("bad heatmap %+v", snap)
	}
}

func TestSentimentScoreBounds(t *testing.T) {
	for _, tc := range []struct {
		ratio, chg, zone string
		want             int
	}{
		{"0/100", "-100", "极度冰点", 0}, {"50/100", "0", "温和中性", 50}, {"100/100", "100", "情绪过热", 100},
	} {
		industries, _ := (&fakeUpstream{}).FetchTencentIndustries(t.Context())
		industries[0].Advances = tc.ratio
		rows := []TencentRankRow{{Code: "sh600120", ZDF: tc.chg}}
		v := float64(tc.want)
		snap, err := ComputeSentimentSnapshot(industries, rows, rows, rows, RealtimeQuote{Price: 100, Prev: 100}, nil, nil, []SentimentBreadthPt{{MA20: v, MA60: v, MA250: v}}, time.Now())
		if err != nil || snap.Overview.Score != tc.want || snap.Overview.Zone != tc.zone {
			t.Fatalf("case %+v: %+v, %v", tc, snap, err)
		}
	}
}

func TestBreadthAlignedMovingAverages(t *testing.T) {
	dates := genTradingDates("2024-01-02", 370)
	rising, flat, mixed := []DailyBar{}, []DailyBar{}, []DailyBar{}
	for i, d := range dates {
		rising = append(rising, DailyBar{Date: d, Close: float64(i + 1)})
		flat = append(flat, DailyBar{Date: d, Close: 10})
		v := 1.
		if i >= 310 {
			v = 20
		}
		if i >= 350 {
			v = 5
		}
		if i == 369 {
			v = 10
		}
		mixed = append(mixed, DailyBar{Date: d, Close: v})
	}
	history := ComputeBreadthHistory([][]DailyBar{rising, flat, mixed})
	if len(history) != 120 || history[0].D != dates[250] || history[119] != (SentimentBreadthPt{D: dates[369], MA20: 66.67, MA60: 33.33, MA250: 66.67}) {
		t.Fatalf("incorrect breadth: %+v", history)
	}
	history = ComputeBreadthHistory([][]DailyBar{rising, flat[:369]})
	if history[118].MA20 != 50 || history[119].MA20 != 100 || len(ComputeBreadthHistory([][]DailyBar{rising[:249]})) != 0 {
		t.Fatal("misaligned dates or insufficient warmup")
	}
}
