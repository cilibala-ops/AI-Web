package etf

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	intradayBuckets = 48
	staleRatioLimit = 0.70
)

var (
	bjLoc = time.FixedZone("CST", 8*3600)

	weekdayCN = [7]string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}
)

func bjNow(t time.Time) time.Time {
	return t.In(bjLoc)
}

func formatTradeDateLabel(dateStr string) string {
	if len(dateStr) < 10 {
		return ""
	}
	t, err := time.ParseInLocation("2006-01-02", dateStr[:10], bjLoc)
	if err != nil {
		return dateStr
	}
	return fmt.Sprintf("%s %s", dateStr[:10], weekdayCN[t.Weekday()])
}

func roundN(v float64, digits int) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	p := math.Pow(10, float64(digits))
	return math.Round(v*p) / p
}

// minuteToBucket maps a 5-minute bar timestamp ("YYYY-MM-DD HH:MM:SS") to bucket 0..47.
// Morning: 09:35..11:30 -> 0..23; Afternoon: 13:05..15:00 -> 24..47.
func minuteToBucket(dayTime string) (int, bool) {
	if len(dayTime) < 16 {
		return 0, false
	}
	hh, err1 := strconv.Atoi(dayTime[11:13])
	mm, err2 := strconv.Atoi(dayTime[14:16])
	if err1 != nil || err2 != nil {
		return 0, false
	}
	mins := hh*60 + mm
	if mins >= 9*60+35 && mins <= 11*60+30 {
		b := (mins - (9*60 + 35)) / 5
		if b >= 0 && b <= 23 {
			return b, true
		}
	}
	if mins >= 13*60+5 && mins <= 15*60 {
		b := 24 + (mins-(13*60+5))/5
		if b >= 24 && b <= 47 {
			return b, true
		}
	}
	return 0, false
}

// defaultLinearCurve provides a fallback 48-point cumulative curve when 5m data is unavailable.
func defaultLinearCurve() []float64 {
	curve := make([]float64, intradayBuckets)
	for i := range curve {
		curve[i] = float64(i+1) / float64(intradayBuckets)
	}
	return curve
}

// BuildBaseline computes the 20-day baseline metrics, 48-point intraday cumulative curve,
// 14:30-15:00 tail share, and 35-day daily turnover series for one ETF.
func BuildBaseline(code string, m5 []MinuteBar, daily []DailyBar, now time.Time) Baseline {
	nowBJ := bjNow(now)
	todayStr := nowBJ.Format("2006-01-02")
	hm := nowBJ.Hour()*60 + nowBJ.Minute()
	todayClosed := hm >= 15*60+2

	// Group 5-minute bars by date.
	type dayBuckets struct {
		vals  [intradayBuckets]float64
		count int
		total float64
	}
	m5ByDate := make(map[string]*dayBuckets)
	for _, bar := range m5 {
		if len(bar.Day) < 16 {
			continue
		}
		bIdx, ok := minuteToBucket(bar.Day)
		if !ok {
			continue
		}
		d := bar.Day[:10]
		entry := m5ByDate[d]
		if entry == nil {
			entry = &dayBuckets{}
			m5ByDate[d] = entry
		}
		if entry.vals[bIdx] == 0 {
			entry.count++
		}
		entry.vals[bIdx] += bar.Amount
		entry.total += bar.Amount
	}

	// Collect complete trading days from 5m bars (at least 44 of 48 buckets present).
	completeDates := make([]string, 0, len(m5ByDate))
	exactAmtYi := make(map[string]float64, len(m5ByDate))
	for d, db := range m5ByDate {
		if d == todayStr && !todayClosed {
			continue
		}
		if db.count >= 44 && db.total > 0 {
			completeDates = append(completeDates, d)
			exactAmtYi[d] = db.total / 1e8
		}
	}
	sort.Strings(completeDates)

	// Build 48-point average cumulative intraday curve from up to 20 complete days.
	curveDates := completeDates
	if len(curveDates) > 20 {
		curveDates = curveDates[len(curveDates)-20:]
	}
	var curve []float64
	tail20AvgPct := 12.5
	var lastTailDate string
	var lastTailPct *float64

	if len(curveDates) > 0 {
		curve = make([]float64, intradayBuckets)
		var progress [intradayBuckets][]float64
		tails := make([]float64, 0, len(curveDates))
		for _, d := range curveDates {
			db := m5ByDate[d]
			var cum, tail float64
			for i, amount := range db.vals {
				cum += amount
				progress[i] = append(progress[i], cum/db.total)
				if i >= 42 { // 14:30–15:00
					tail += amount
				}
			}
			tails = append(tails, tail/db.total*100)
		}
		prev := 0.0
		for i, vals := range progress {
			curve[i] = max(prev, min(1.0, roundN(trimmedMean(vals, 0.10), 5)))
			prev = curve[i]
		}
		curve[intradayBuckets-1] = 1
		tail20AvgPct = roundN(trimmedMean(tails, 0.10), 2)
		lastTailDate = curveDates[len(curveDates)-1]
		v := roundN(tails[len(tails)-1], 2)
		lastTailPct = &v
	} else {
		curve = defaultLinearCurve()
	}

	// Merge daily K-lines with exact 5m summed turnover where available.
	dailyMap := make(map[string]DailyTurnoverPt, len(daily)+len(exactAmtYi))
	for _, b := range daily {
		if b.Date == "" {
			continue
		}
		if b.Date == todayStr && !todayClosed {
			continue
		}
		turn := b.TurnoverYi
		if exact, ok := exactAmtYi[b.Date]; ok && exact > 0 {
			turn = exact
		}
		dailyMap[b.Date] = DailyTurnoverPt{
			Date:       b.Date,
			TurnoverYi: roundN(turn, 4),
			Close:      roundN(b.Close, 4),
		}
	}
	for d, turn := range exactAmtYi {
		if _, exists := dailyMap[d]; !exists {
			dailyMap[d] = DailyTurnoverPt{
				Date:       d,
				TurnoverYi: roundN(turn, 4),
			}
		}
	}

	recent := make([]DailyTurnoverPt, 0, len(dailyMap))
	for _, pt := range dailyMap {
		if pt.TurnoverYi > 0 {
			recent = append(recent, pt)
		}
	}
	sort.Slice(recent, func(i, j int) bool { return recent[i].Date < recent[j].Date })
	if len(recent) > 35 {
		recent = recent[len(recent)-35:]
	}

	baselineDate := ""
	if len(recent) > 0 {
		baselineDate = recent[len(recent)-1].Date
	} else if len(completeDates) > 0 {
		baselineDate = completeDates[len(completeDates)-1]
	}

	avg20 := computeAvg20(recent, "")
	return Baseline{
		Code:            code,
		BaselineDate:    baselineDate,
		Avg20TurnoverYi: roundN(avg20, 4),
		IntradayCurve:   curve,
		Tail20AvgPct:    tail20AvgPct,
		LastTailDate:    lastTailDate,
		LastTailPct:     lastTailPct,
		RecentDaily:     recent,
		UpdatedAt:       now.UTC().Format(time.RFC3339),
	}
}

func trimmedMean(vals []float64, trimFrac float64) float64 {
	k := int(math.Floor(float64(len(vals)) * trimFrac))
	if k < 0 || 2*k >= len(vals) {
		return 0
	}
	sorted := append([]float64(nil), vals...)
	sort.Float64s(sorted)
	kept := sorted[k : len(sorted)-k]
	var sum float64
	for _, v := range kept {
		sum += v
	}
	return sum / float64(len(kept))
}

// computeAvg20 averages up to 20 trading days strictly BEFORE excludeDate (or last 20 if empty).
func computeAvg20(recent []DailyTurnoverPt, excludeDate string) float64 {
	if len(recent) == 0 {
		return 0
	}
	filtered := make([]float64, 0, 20)
	for i := len(recent) - 1; i >= 0 && len(filtered) < 20; i-- {
		if excludeDate != "" && recent[i].Date >= excludeDate {
			continue
		}
		if recent[i].TurnoverYi > 0 {
			filtered = append(filtered, recent[i].TurnoverYi)
		}
	}
	if len(filtered) == 0 {
		// Fallback to whatever positive days exist.
		for i := len(recent) - 1; i >= 0 && len(filtered) < 20; i-- {
			if recent[i].TurnoverYi > 0 {
				filtered = append(filtered, recent[i].TurnoverYi)
			}
		}
	}
	return trimmedMean(filtered, 0.10)
}

// resolveMarketSession determines whether the A-share market is currently live, in lunch,
// preopen, or closed, while cross-checking against the latest quote date to handle public holidays.
func resolveMarketSession(now time.Time, latestQuoteDate string) (state string, label string, elapsedMin float64) {
	nowBJ := bjNow(now)
	todayStr := nowBJ.Format("2006-01-02")
	wd := nowBJ.Weekday()
	hm := nowBJ.Hour()*60 + nowBJ.Minute()
	secFrac := float64(nowBJ.Second()) / 60.0

	if wd == time.Saturday || wd == time.Sunday {
		return "closed", "休市 · 最近交易日收盘复盘", 240
	}
	if hm < 9*60+30 {
		if hm >= 9*60+15 {
			return "preopen", "盘前集合竞价 · 上日收盘复盘", 240
		}
		return "closed", "休市 · 最近交易日收盘复盘", 240
	}
	// If quotes have not moved to today's date, today is a market holiday.
	if latestQuoteDate != "" && latestQuoteDate != todayStr {
		return "closed", "休市 · 最近交易日收盘复盘", 240
	}
	if hm >= 15*60 {
		return "closed", "休市 · 今日收盘复盘", 240
	}
	if hm >= 11*60+30 && hm < 13*60 {
		return "lunch", "午间休市 · 半日同时点统计", 120
	}
	if hm < 11*60+30 {
		elapsed := float64(hm-(9*60+30)) + secFrac
		return "live", "盘中实时跟踪 · 同时点对齐", elapsed
	}
	elapsed := 120.0 + float64(hm-13*60) + secFrac
	return "live", "盘中实时跟踪 · 同时点对齐", elapsed
}

// expectedCurveFraction interpolates the 48-bucket cumulative curve at elapsedMin (0..240).
func expectedCurveFraction(curve []float64, elapsedMin float64) float64 {
	if elapsedMin >= 240 {
		return 1.0
	}
	if len(curve) != intradayBuckets {
		curve = defaultLinearCurve()
	}
	if elapsedMin <= 0 {
		return math.Max(0.02, curve[0]*0.35)
	}
	// Bucket i ends at (i+1)*5 minutes.
	pos := elapsedMin/5.0 - 1.0
	if pos <= 0 {
		// Within first 5 minutes (09:30..09:35): blend from opening auction baseline to curve[0].
		frac := elapsedMin / 5.0
		base := curve[0] * 0.35
		return math.Max(0.02, base+(curve[0]-base)*frac)
	}
	lo := int(math.Floor(pos))
	if lo >= intradayBuckets-1 {
		return 1.0
	}
	hi := lo + 1
	alpha := pos - float64(lo)
	val := curve[lo]*(1-alpha) + curve[hi]*alpha
	return math.Max(0.02, math.Min(1.0, val))
}

func computeActiveNetBuyYi(q Quote) float64 {
	total := q.OuterVol + q.InnerVol
	if total <= 0 || q.TurnoverYi <= 0 {
		return 0
	}
	return ((q.OuterVol - q.InnerVol) / total) * q.TurnoverYi
}

func effectiveFlowPrice(q Quote) float64 {
	if q.VolumeYiFen > 0 && q.TurnoverYi > 0 && q.Price > 0 {
		vwap := q.TurnoverYi / q.VolumeYiFen
		if math.Abs(vwap/q.Price-1) <= 0.12 {
			return vwap
		}
	}
	return q.Price
}

// ComputeDashboard assembles the immutable public dashboard snapshot from config,
// latest quotes, persisted baselines, and persisted daily share rows.
func ComputeDashboard(
	cfg Config,
	quotes map[string]Quote,
	baselines map[string]Baseline,
	shareRows []DailyShareRow,
	now time.Time,
	syncHealth SyncHealthDTO,
	cooldownRemaining int,
) *PublicDashboard {
	// Determine latest trade date & quote timestamp across enabled items.
	latestDate := ""
	latestQuoteTime := ""
	latestBaselineUpdated := ""
	for _, it := range cfg.Items {
		if !it.Enabled {
			continue
		}
		if q, ok := quotes[it.Symbol()]; ok {
			if q.TradeDate > latestDate {
				latestDate = q.TradeDate
			}
			if q.QuoteTime > latestQuoteTime {
				latestQuoteTime = q.QuoteTime
			}
		}
		if b, ok := baselines[it.Code]; ok {
			if b.BaselineDate > latestDate && latestDate == "" {
				latestDate = b.BaselineDate
			}
			if b.UpdatedAt > latestBaselineUpdated {
				latestBaselineUpdated = b.UpdatedAt
			}
		}
	}
	if latestDate == "" {
		latestDate = bjNow(now).Format("2006-01-02")
	}

	marketState, marketLabel, elapsedMin := resolveMarketSession(now, latestDate)
	isIntraday := marketState == "live" || marketState == "lunch"

	// Index daily shares per code -> sorted dates & lookup maps.
	sharesByCode := make(map[string][]DailyShareRow)
	sseDateSet := make(map[string]bool)
	szseDateSet := make(map[string]bool)
	marketByCode := make(map[string]string, len(cfg.Items))
	coreCodeSet := make(map[string]bool, len(cfg.Items))
	for _, it := range cfg.Items {
		marketByCode[it.Code] = it.Market
		if it.Group == GroupCore && it.Enabled {
			coreCodeSet[it.Code] = true
		}
	}
	for _, row := range shareRows {
		if row.SharesYi <= 0 || row.TradeDate == "" {
			continue
		}
		sharesByCode[row.Code] = append(sharesByCode[row.Code], row)
		switch marketByCode[row.Code] {
		case "sh":
			if row.Source == "sse" || row.Source == "qt" {
				sseDateSet[row.TradeDate] = true
			}
		case "sz":
			szseDateSet[row.TradeDate] = true
		}
	}
	for code := range sharesByCode {
		sort.Slice(sharesByCode[code], func(i, j int) bool {
			return sharesByCode[code][i].TradeDate < sharesByCode[code][j].TradeDate
		})
	}

	// Build current share snapshot per enabled item and compare against previous recorded trading day.
	type shareSnapshot struct {
		currSharesYi float64
		prevSharesYi float64
		prevDate     string
		source       string
		hasPrev      bool
		unchanged    bool
	}
	curShareInfo := make(map[string]shareSnapshot, len(cfg.Items))
	marketCompared := map[string]int{"sh": 0, "sz": 0}
	marketUnchanged := map[string]int{"sh": 0, "sz": 0}

	for _, it := range cfg.Items {
		if !it.Enabled {
			continue
		}
		hist := sharesByCode[it.Code]
		q, hasQ := quotes[it.Symbol()]
		info := shareSnapshot{source: "qt"}

		// Prefer authoritative SSE record if it already exists for latestDate; otherwise use quote shares.
		var latestHist *DailyShareRow
		if len(hist) > 0 {
			latestHist = &hist[len(hist)-1]
		}
		if latestHist != nil && latestHist.TradeDate == latestDate && latestHist.Source == "sse" {
			info.currSharesYi = latestHist.SharesYi
			info.source = "sse"
		} else if hasQ && q.SharesYi > 0 {
			info.currSharesYi = q.SharesYi
			info.source = "qt"
		} else if latestHist != nil {
			info.currSharesYi = latestHist.SharesYi
			info.source = latestHist.Source
		}

		// Find most recent historical record strictly before latestDate.
		for i := len(hist) - 1; i >= 0; i-- {
			if hist[i].TradeDate < latestDate && hist[i].SharesYi > 0 {
				info.prevSharesYi = hist[i].SharesYi
				info.prevDate = hist[i].TradeDate
				info.hasPrev = true
				break
			}
		}

		if info.hasPrev && info.currSharesYi > 0 {
			diff := math.Abs(info.currSharesYi - info.prevSharesYi)
			info.unchanged = diff < 1e-5
			// Only apply the stale source heuristic when the current share came from qt.gtimg.cn.
			if info.source == "qt" {
				marketCompared[it.Market]++
				if info.unchanged {
					marketUnchanged[it.Market]++
				}
			}
		}
		curShareInfo[it.Code] = info
	}

	marketStaleNow := map[string]bool{
		"sh": marketCompared["sh"] >= 3 && float64(marketUnchanged["sh"])/float64(marketCompared["sh"]) >= staleRatioLimit,
		"sz": marketCompared["sz"] >= 3 && float64(marketUnchanged["sz"])/float64(marketCompared["sz"]) >= staleRatioLimit,
	}

	// Assemble ETF rows and aggregate core pool metrics.
	items := make([]PublicETFItem, 0, len(cfg.Items))
	var (
		coreCount           int
		coreScaleYi         float64
		coreTurnoverYi      float64
		coreAvg20Yi         float64
		coreExpectedTurnYi  float64
		coreNetBuyYi        float64
		coreWeightedChgNum  float64
		coreTotalSharesYi   float64
		coreHuijinTotalYi   float64
		coreShareDeltaSum   float64
		coreShareFlowSum    float64
		coreShareDeltaCount int
		coreTailWeightedNum float64
		coreTail20Weighted  float64
		coreTailWeightDenom float64
	)

	for _, it := range cfg.Items {
		if !it.Enabled {
			continue
		}
		q := quotes[it.Symbol()]
		b := baselines[it.Code]
		avg20 := computeAvg20(b.RecentDaily, latestDate)
		if avg20 <= 0 {
			avg20 = b.Avg20TurnoverYi
		}
		frac := 1.0
		if isIntraday {
			frac = expectedCurveFraction(b.IntradayCurve, elapsedMin)
		}
		expectedTurn := avg20 * frac
		ratio := 0.0
		if expectedTurn > 0 && q.TurnoverYi > 0 {
			ratio = q.TurnoverYi / expectedTurn
		}
		rawRatio := 0.0
		if avg20 > 0 && q.TurnoverYi > 0 {
			rawRatio = q.TurnoverYi / avg20
		}
		netBuy := computeActiveNetBuyYi(q)
		sInfo := curShareInfo[it.Code]
		sharesYi := sInfo.currSharesYi
		scaleYi := q.MarketCapYi
		if sharesYi > 0 && q.Price > 0 {
			scaleYi = sharesYi * q.Price
		}

		stale := sInfo.source == "qt" && marketStaleNow[it.Market]
		var shareDeltaPtr *float64
		var shareFlowPtr *float64
		if sInfo.hasPrev && sharesYi > 0 && !stale {
			delta := roundN(sharesYi-sInfo.prevSharesYi, 2)
			shareDeltaPtr = &delta
			if q.Price > 0 {
				flow := roundN((sharesYi-sInfo.prevSharesYi)*effectiveFlowPrice(q), 2)
				shareFlowPtr = &flow
			}
		}

		// Build 30-day sparkline with latest quote turnover merged at the tail.
		spark := buildSparkline(b.RecentDaily, latestDate, q.TurnoverYi)

		items = append(items, PublicETFItem{
			Code:            it.Code,
			Market:          it.Market,
			Symbol:          it.Symbol(),
			Name:            it.Name,
			IndexName:       it.IndexName,
			Group:           it.Group,
			HuijinSharesYi:  cloneFloatPtr(it.HuijinSharesYi),
			Price:           roundN(q.Price, 3),
			PrevClose:       roundN(q.PrevClose, 3),
			ChangePct:       roundN(q.ChangePct, 2),
			ScaleYi:         roundN(scaleYi, 2),
			TurnoverYi:      roundN(q.TurnoverYi, 2),
			Avg20TurnoverYi: roundN(avg20, 2),
			Ratio:           roundN(ratio, 2),
			RawDailyRatio:   roundN(rawRatio, 2),
			ActiveNetBuyYi:  roundN(netBuy, 2),
			SharesYi:        roundN(sharesYi, 2),
			PrevShareDate:   sInfo.prevDate,
			ShareDeltaYiFen: shareDeltaPtr,
			ShareFlowYi:     shareFlowPtr,
			ShareSource:     sInfo.source,
			ShareStale:      stale,
			Sparkline:       spark,
		})

		if it.Group == GroupCore {
			coreCount++
			coreScaleYi += scaleYi
			coreTurnoverYi += q.TurnoverYi
			coreAvg20Yi += avg20
			coreExpectedTurnYi += expectedTurn
			coreNetBuyYi += netBuy
			coreWeightedChgNum += q.ChangePct * scaleYi
			coreTotalSharesYi += sharesYi
			if it.HuijinSharesYi != nil {
				coreHuijinTotalYi += *it.HuijinSharesYi
			}
			if shareDeltaPtr != nil {
				coreShareDeltaSum += *shareDeltaPtr
				coreShareDeltaCount++
			}
			if shareFlowPtr != nil {
				coreShareFlowSum += *shareFlowPtr
			}
			if !isIntraday && b.LastTailPct != nil && b.LastTailDate == latestDate && avg20 > 0 {
				coreTailWeightedNum += (*b.LastTailPct) * avg20
				coreTail20Weighted += b.Tail20AvgPct * avg20
				coreTailWeightDenom += avg20
			}
		}
	}

	coreRatio := 0.0
	if coreExpectedTurnYi > 0 && coreTurnoverYi > 0 {
		coreRatio = coreTurnoverYi / coreExpectedTurnYi
	}
	coreRawRatio := 0.0
	if coreAvg20Yi > 0 && coreTurnoverYi > 0 {
		coreRawRatio = coreTurnoverYi / coreAvg20Yi
	}
	expectedProgressPct := 100.0
	if isIntraday && coreAvg20Yi > 0 {
		expectedProgressPct = math.Min(100, math.Max(1, (coreExpectedTurnYi/coreAvg20Yi)*100))
	}
	weightedChg := 0.0
	if coreScaleYi > 0 {
		weightedChg = coreWeightedChgNum / coreScaleYi
	}

	var coreTailPct, coreTail20Pct *float64
	if coreTailWeightDenom > 0 {
		t1 := roundN(coreTailWeightedNum/coreTailWeightDenom, 1)
		t2 := roundN(coreTail20Weighted/coreTailWeightDenom, 1)
		coreTailPct = &t1
		coreTail20Pct = &t2
	}

	tradeDateLabel := formatTradeDateLabel(latestDate)
	verdict := buildVerdict(
		cfg, marketState, tradeDateLabel,
		roundN(coreRatio, 2), roundN(coreRawRatio, 2), roundN(expectedProgressPct, 1),
		roundN(coreTurnoverYi, 2), roundN(coreAvg20Yi, 2), roundN(coreNetBuyYi, 2),
		roundN(weightedChg, 2), roundN(coreScaleYi, 2),
		coreTailPct, coreTail20Pct,
	)

	var coreShareDeltaPtr, coreShareFlowPtr *float64
	if coreShareDeltaCount > 0 {
		d := roundN(coreShareDeltaSum, 2)
		f := roundN(coreShareFlowSum, 2)
		coreShareDeltaPtr = &d
		coreShareFlowPtr = &f
	}

	coreSummary := CoreSummaryDTO{
		Count:             coreCount,
		ScaleYi:           roundN(coreScaleYi, 2),
		TurnoverYi:        roundN(coreTurnoverYi, 2),
		Avg20TurnoverYi:   roundN(coreAvg20Yi, 2),
		Ratio:             roundN(coreRatio, 2),
		RawDailyRatio:     roundN(coreRawRatio, 2),
		ActiveNetBuyYi:    roundN(coreNetBuyYi, 2),
		WeightedChangePct: roundN(weightedChg, 2),
		TotalSharesYi:     roundN(coreTotalSharesYi, 2),
		ShareDeltaYiFen:   coreShareDeltaPtr,
		ShareFlowYi:       coreShareFlowPtr,
		HuijinTotalYi:     roundN(coreHuijinTotalYi, 1),
	}

	charts := computeShareCharts(shareRows, coreCodeSet, marketByCode, len(sseDateSet), len(szseDateSet))

	return &PublicDashboard{
		MarketState:       marketState,
		MarketLabel:       marketLabel,
		TradeDate:         latestDate,
		TradeDateLabel:    tradeDateLabel,
		QuoteTime:         latestQuoteTime,
		BaselineUpdatedAt: latestBaselineUpdated,
		LiveUpdatedAt:     syncHealth.LastLiveAt,
		CooldownRemaining: cooldownRemaining,
		Thresholds: ThresholdsDTO{
			StrongRatio: cfg.StrongRatio,
			MidRatio:    cfg.MidRatio,
		},
		Verdict:     verdict,
		ShareCharts: charts,
		Items:       items,
		CoreSummary: coreSummary,
		SyncHealth:  syncHealth,
	}
}

func buildSparkline(recent []DailyTurnoverPt, latestDate string, latestTurnoverYi float64) []SparkPoint {
	byDate := make(map[string]float64, len(recent)+1)
	dates := make([]string, 0, len(recent)+1)
	for _, pt := range recent {
		if pt.Date == "" {
			continue
		}
		if _, exists := byDate[pt.Date]; !exists {
			dates = append(dates, pt.Date)
		}
		byDate[pt.Date] = pt.TurnoverYi
	}
	if latestDate != "" && latestTurnoverYi > 0 {
		if _, exists := byDate[latestDate]; !exists {
			dates = append(dates, latestDate)
		}
		byDate[latestDate] = latestTurnoverYi
	}
	sort.Strings(dates)
	if len(dates) > 30 {
		dates = dates[len(dates)-30:]
	}
	out := make([]SparkPoint, 0, len(dates))
	for _, d := range dates {
		out = append(out, SparkPoint{
			Date:       d,
			TurnoverYi: roundN(byDate[d], 2),
		})
	}
	return out
}

func buildVerdict(
	cfg Config,
	marketState, tradeDateLabel string,
	ratio, rawDailyRatio, expectedProgressPct float64,
	totalTurnoverYi, avg20TurnoverYi, totalNetBuyYi, weightedChg, totalScaleYi float64,
	tailPct, tail20AvgPct *float64,
) VerdictDTO {
	isIntraday := marketState == "live" || marketState == "lunch"
	ratioLabel := "较20日均额"
	if isIntraday {
		ratioLabel = "同时点倍数"
	}

	level := "cool"
	title := "没看出上班迹象"
	if totalTurnoverYi <= 0 || avg20TurnoverYi <= 0 {
		return VerdictDTO{
			Level:               "cool",
			Title:               "等待首次行情同步",
			Summary:             "系统正在拉取宽基 ETF 实时行情与近 20 日成交额基线，完成后自动给出放量信号评估。",
			RatioLabel:          ratioLabel,
			Ratio:               0,
			RawDailyRatio:       0,
			ExpectedProgressPct: expectedProgressPct,
			TotalTurnoverYi:     totalTurnoverYi,
			Avg20TurnoverYi:     avg20TurnoverYi,
			TotalNetBuyYi:       totalNetBuyYi,
			WeightedChangePct:   weightedChg,
			TotalScaleYi:        totalScaleYi,
		}
	}

	switch {
	case ratio >= cfg.StrongRatio && totalNetBuyYi >= 0:
		level = "hot"
		title = "疑似强力上班信号"
	case ratio >= cfg.StrongRatio && totalNetBuyYi < 0:
		level = "hot"
		title = "显著放量但主动卖盘偏多"
	case ratio >= cfg.MidRatio:
		level = "mid"
		title = "局部温和放量 · 建议留意"
	default:
		level = "cool"
		title = "没看出上班迹象"
	}

	netBuyPhrase := fmt.Sprintf("主动净买入 %.1f 亿元", totalNetBuyYi)
	if totalNetBuyYi < 0 {
		netBuyPhrase = fmt.Sprintf("主动净卖出 %.1f 亿元", -totalNetBuyYi)
	}

	var b strings.Builder
	if isIntraday {
		fmt.Fprintf(&b, "当前成交额为历史同时点均值的 %.2f 倍（已走完约 %.0f%% 日内进度），%s。", ratio, expectedProgressPct, netBuyPhrase)
	} else {
		fmt.Fprintf(&b, "成交额为近 20 日均值的 %.2f 倍，%s，", ratio, netBuyPhrase)
		switch level {
		case "hot":
			b.WriteString("池内宽基成交明显放大。")
		case "mid":
			b.WriteString("部分宽基出现温和放量。")
		default:
			b.WriteString("量价整体偏平静。")
		}
		if tailPct != nil && tail20AvgPct != nil {
			fmt.Fprintf(&b, "尾盘（14:30–15:00）成交占比 %.1f%%（20 日均值 %.1f%%）。", *tailPct, *tail20AvgPct)
		}
		if tradeDateLabel != "" {
			fmt.Fprintf(&b, "（非交易时段，以上为 %s 收盘复盘，开盘后自动切换实时）", tradeDateLabel)
		}
	}

	return VerdictDTO{
		Level:               level,
		Title:               title,
		Summary:             b.String(),
		RatioLabel:          ratioLabel,
		Ratio:               ratio,
		RawDailyRatio:       rawDailyRatio,
		ExpectedProgressPct: expectedProgressPct,
		TotalTurnoverYi:     totalTurnoverYi,
		Avg20TurnoverYi:     avg20TurnoverYi,
		TotalNetBuyYi:       totalNetBuyYi,
		WeightedChangePct:   weightedChg,
		TotalScaleYi:        totalScaleYi,
		TailPct:             tailPct,
		Tail20AvgPct:        tail20AvgPct,
	}
}

// computeShareCharts builds daily net share changes and a chain-linked base-100 index
// across enabled core ETFs. Using chain-linking eliminates artificial jumps when SZSE
// ETFs enter an existing SSE-backfilled series, while staying mathematically identical
// to 100 * S_t / S_0 whenever the covered pool is constant.
func computeShareCharts(
	rows []DailyShareRow,
	coreCodes map[string]bool,
	marketByCode map[string]string,
	sseDays, szseDays int,
) ShareChartsDTO {
	if len(rows) == 0 || len(coreCodes) == 0 {
		return ShareChartsDTO{
			SSEDays:      sseDays,
			SZSEDays:     szseDays,
			CoverageNote: "每日收盘后自动记录场内份额并持续累积，至少 2 个交易日后绘制变化曲线。",
			Daily:        []ShareChartPoint{},
		}
	}

	// Group valid core rows by trade_date -> code -> row.
	byDate := make(map[string]map[string]DailyShareRow)
	for _, r := range rows {
		if !coreCodes[r.Code] || r.SharesYi <= 0 || r.TradeDate == "" {
			continue
		}
		m := byDate[r.TradeDate]
		if m == nil {
			m = make(map[string]DailyShareRow)
			byDate[r.TradeDate] = m
		}
		// Prefer authoritative SSE row over qt row for the same (code, date).
		if prev, exists := m[r.Code]; !exists || (prev.Source != "sse" && r.Source == "sse") {
			m[r.Code] = r
		}
	}

	dates := make([]string, 0, len(byDate))
	for d := range byDate {
		dates = append(dates, d)
	}
	sort.Strings(dates)

	lastShares := make(map[string]float64, len(coreCodes))
	points := make([]ShareChartPoint, 0, len(dates))
	chainIndex := 100.0

	for _, d := range dates {
		dayMap := byDate[d]

		// Detect market-wide stale share feed (>=70% unchanged on qt source).
		compared := map[string]int{"sh": 0, "sz": 0}
		unchanged := map[string]int{"sh": 0, "sz": 0}
		for code, r := range dayMap {
			if prev, ok := lastShares[code]; ok && r.Source == "qt" {
				mk := marketByCode[code]
				compared[mk]++
				if math.Abs(r.SharesYi-prev) < 1e-5 {
					unchanged[mk]++
				}
			}
		}
		shStale := compared["sh"] >= 3 && float64(unchanged["sh"])/float64(compared["sh"]) >= staleRatioLimit
		szStale := compared["sz"] >= 3 && float64(unchanged["sz"])/float64(compared["sz"]) >= staleRatioLimit

		delta := 0.0
		comparableBase := 0.0

		for code, r := range dayMap {
			mk := marketByCode[code]
			isStale := r.Source == "qt" && ((mk == "sh" && shStale) || (mk == "sz" && szStale))
			if prev, ok := lastShares[code]; ok {
				comparableBase += prev
				if !isStale {
					delta += r.SharesYi - prev
					lastShares[code] = r.SharesYi
				}
				// When stale, carry forward prev (lastShares[code] unchanged) to avoid false jumps.
			} else {
				// First appearance of this ETF: register without creating a synthetic inflow jump.
				lastShares[code] = r.SharesYi
			}
		}

		dailyRate := 0.0
		if comparableBase > 0 {
			dailyRate = delta / comparableBase
			chainIndex = chainIndex * (1.0 + dailyRate)
		}

		totalShares := 0.0
		for _, v := range lastShares {
			totalShares += v
		}

		points = append(points, ShareChartPoint{
			Date:             d,
			DeltaYiFen:       roundN(delta, 2),
			DailyRate:        roundN(dailyRate, 6),
			IndexBase100:     roundN(chainIndex, 2),
			TotalSharesYiFen: roundN(totalShares, 2),
			CoveredCoreCount: len(lastShares),
			SHStale:          shStale,
			SZStale:          szStale,
		})
	}

	startDate, endDate := "", ""
	if len(points) > 0 {
		startDate = points[0].Date
		endDate = points[len(points)-1].Date
	}

	note := fmt.Sprintf("已覆盖 %d 个交易日（%s ~ %s）。", len(points), startDate, endDate)
	if sseDays > szseDays && szseDays > 0 {
		note += fmt.Sprintf("沪市核心 ETF 已通过上交所官方接口回补 %d 个交易日，深市核心 ETF 已累积 %d 个交易日，加仓指数采用链式对齐口径消除并入跳变。", sseDays, szseDays)
	} else if sseDays > 0 && szseDays == 0 {
		note += "当前展示上交所官方回补份额序列，深市核心 ETF 将于收盘同步后自动并入。"
	}

	return ShareChartsDTO{
		StartDate:    startDate,
		EndDate:      endDate,
		TradingDays:  len(points),
		SSEDays:      sseDays,
		SZSEDays:     szseDays,
		CoverageNote: note,
		Daily:        points,
	}
}
