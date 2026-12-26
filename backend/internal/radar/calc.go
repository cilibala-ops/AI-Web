package radar

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
)

var beijingLoc = time.FixedZone("CST", 8*3600)

func bjNow(now time.Time) time.Time {
	return now.In(beijingLoc)
}

func roundN(v float64, decimals int) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	pow := math.Pow(10, float64(decimals))
	return math.Round(v*pow) / pow
}

func round2(v float64) float64 { return roundN(v, 2) }
func round3(v float64) float64 { return roundN(v, 3) }
func round4(v float64) float64 { return roundN(v, 4) }

func parseYMD(s string) (time.Time, error) {
	return time.ParseInLocation("2006-01-02", s, beijingLoc)
}

func dayDiff(a, b string) int {
	ta, err1 := parseYMD(a)
	tb, err2 := parseYMD(b)
	if err1 != nil || err2 != nil {
		return 0
	}
	return int(math.Round(tb.Sub(ta).Hours() / 24))
}

// barClosed returns true if the daily bar for dateStr in tz is closed as of nowBJ.
func barClosed(dateStr, tz string, nowBJ time.Time) bool {
	d, err := parseYMD(dateStr)
	if err != nil {
		return false
	}
	var closeAt time.Time
	switch tz {
	case "us":
		closeAt = time.Date(d.Year(), d.Month(), d.Day()+1, 5, 10, 0, 0, beijingLoc)
	case "hk":
		closeAt = time.Date(d.Year(), d.Month(), d.Day(), 16, 5, 0, 0, beijingLoc)
	default:
		closeAt = time.Date(d.Year(), d.Month(), d.Day(), 15, 5, 0, 0, beijingLoc)
	}
	return !nowBJ.Before(closeAt)
}

func dropUnclosed(bars []DailyBar, tz string, nowBJ time.Time) []DailyBar {
	out := make([]DailyBar, 0, len(bars))
	for _, b := range bars {
		if barClosed(b.Date, tz, nowBJ) {
			out = append(out, b)
		}
	}
	return out
}

func sma(bars []DailyBar, n, end int) (float64, bool) {
	if end < 0 || end >= len(bars) || end+1 < n || n <= 0 {
		return 0, false
	}
	sum := 0.0
	for k := end - n + 1; k <= end; k++ {
		sum += bars[k].Close
	}
	return sum / float64(n), true
}

func annualLogVol(bars []DailyBar, n, end int) (float64, bool) {
	if end < n || n < 2 || end >= len(bars) {
		return 0, false
	}
	rets := make([]float64, 0, n)
	for k := end - n + 1; k <= end; k++ {
		if bars[k-1].Close <= 0 || bars[k].Close <= 0 {
			return 0, false
		}
		rets = append(rets, math.Log(bars[k].Close/bars[k-1].Close))
	}
	mean := 0.0
	for _, r := range rets {
		mean += r
	}
	mean /= float64(len(rets))
	variance := 0.0
	for _, r := range rets {
		d := r - mean
		variance += d * d
	}
	variance /= float64(len(rets) - 1)
	return math.Sqrt(variance*252) * 100, true
}

func quantileSorted(sorted []float64, pct float64) float64 {
	if len(sorted) == 0 {
		return 0
	}
	idx := int(math.Floor(float64(len(sorted)-1) * pct / 100.0))
	if idx < 0 {
		idx = 0
	}
	if idx >= len(sorted) {
		idx = len(sorted) - 1
	}
	return sorted[idx]
}

// ============================================================
// 1. Market Regime & Price Stress Engine
// ============================================================

func AnalyzeRegimeMarket(m RegimeMarketConfig, rawBars []DailyBar, rule RegimeRuleConfig, now time.Time) (*RegimeMarketItem, error) {
	nowBJ := bjNow(now)
	bars := dropUnclosed(rawBars, m.TZ, nowBJ)
	if len(bars) < rule.MaLong+rule.SlopeDays+2 {
		// Fall back to rawBars if filtering unclosed stripped too many or short history
		if len(rawBars) >= rule.MaLong+rule.SlopeDays+2 {
			bars = rawBars
		} else {
			return nil, fmt.Errorf("%s: insufficient bars (%d)", m.Key, len(bars))
		}
	}
	i := len(bars) - 1
	p := bars[i].Close
	ma250, ok1 := sma(bars, rule.MaLong, i)
	ma250Prev, ok2 := sma(bars, rule.MaLong, i-rule.SlopeDays)
	ma60, ok3 := sma(bars, rule.MidMa, i)
	if !ok1 || !ok2 || !ok3 || ma250 <= 0 || ma250Prev <= 0 {
		return nil, fmt.Errorf("%s: failed moving averages", m.Key)
	}
	slope := (ma250/ma250Prev - 1) * 100

	winStart := i - rule.HiWindow + 1
	if winStart < 0 {
		winStart = 0
	}
	hi, lo := bars[winStart].Close, bars[winStart].Close
	for k := winStart + 1; k <= i; k++ {
		if bars[k].Close > hi {
			hi = bars[k].Close
		}
		if bars[k].Close < lo {
			lo = bars[k].Close
		}
	}
	dd52 := (p/hi - 1) * 100
	up52 := (p/lo - 1) * 100

	var mom60 float64
	if i >= rule.MomDays && bars[i-rule.MomDays].Close > 0 {
		mom60 = (p/bars[i-rule.MomDays].Close - 1) * 100
	}
	vol20, _ := annualLogVol(bars, rule.VolShort, i)
	vol250, _ := annualLogVol(bars, rule.VolLong, i)
	volRatio := 0.0
	if vol250 > 0 {
		volRatio = vol20 / vol250
	}

	closeR := round2(p)
	ma250R := round2(ma250)
	ma60R := round2(ma60)
	slopeR := round2(slope)
	ddR := round2(dd52)

	phase := "震荡"
	if closeR > ma250R && ma60R > ma250R && closeR > ma60R && slopeR > rule.SlopeUp && ddR > rule.BullDd {
		phase = "牛"
	} else if closeR < ma250R && ma60R < ma250R && closeR < ma60R && (slopeR < rule.SlopeDn || ddR < rule.BearDeepDd) {
		phase = "熊"
	}

	hits := make([]string, 0, 4)
	if p < ma250 {
		hits = append(hits, "趋势破坏")
	}
	if mom60 < rule.MomBear {
		hits = append(hits, "动量崩塌")
	}
	if dd52 < rule.DeepDd {
		hits = append(hits, "深度回撤")
	}
	if volRatio > rule.VolRatio {
		hits = append(hits, "波动放大")
	}

	var prevC float64
	var chg1 *float64
	if i > 0 && bars[i-1].Close > 0 {
		prevC = round2(bars[i-1].Close)
		v := round2((p/bars[i-1].Close - 1) * 100)
		chg1 = &v
	}

	verdict := buildRegimeVerdict(phase, p > ma250, slope > 0)
	return &RegimeMarketItem{
		Key:         m.Key,
		Group:       m.Group,
		Name:        m.Name,
		Bench:       m.Bench,
		Code:        m.Code,
		Sym:         m.Sym,
		TZ:          m.TZ,
		Src:         m.Src,
		At:          bars[i].Date,
		From:        bars[0].Date,
		N:           len(bars),
		Prev:        prevC,
		Chg1:        chg1,
		Close:       closeR,
		Ma250:       ma250R,
		Ma60:        ma60R,
		GapMa250:    round2((p/ma250 - 1) * 100),
		Slope:       slopeR,
		Dd52:        ddR,
		Up52:        round2(up52),
		Hi52:        round2(hi),
		Lo52:        round2(lo),
		Mom60:       round2(mom60),
		Vol20:       round2(vol20),
		Vol250:      round2(vol250),
		VolRatio:    round2(volRatio),
		Phase:       phase,
		Verdict:     verdict,
		StressHits:  hits,
		StressLevel: len(hits),
	}, nil
}

func buildRegimeVerdict(phase string, overMa, upSlope bool) string {
	switch phase {
	case "牛":
		return "站上年线与60日线、均线多头排列，处于上涨趋势"
	case "熊":
		return "跌破年线与60日线、均线空头排列，处于下跌趋势"
	default:
		if overMa && upSlope {
			return "在年线上方且年线向上，但趋势力度不足，横盘偏强"
		}
		if overMa && !upSlope {
			return "仍在年线上方，但年线已掉头向下，上涨动能减弱"
		}
		if !overMa && upSlope {
			return "在年线下方，但年线已止跌回稳，处于震荡筑底期"
		}
		return "跌破年线且年线向下，但跌幅尚未触发熊市标准"
	}
}

// ApplyRealtimeQuote overlays intraday price & daily change without mutating closing-bar trend/stress.
func ApplyRealtimeQuote(item *RegimeMarketItem, rt *RealtimeQuote, now time.Time) {
	if item == nil || rt == nil || rt.Price <= 0 || rt.Date == "" {
		return
	}
	nowBJ := bjNow(now)
	today := nowBJ.Format("2006-01-02")
	hhmm := nowBJ.Format("15:04")

	if item.Src == "sina" {
		if item.At >= today || rt.Date <= item.At {
			return
		}
		base := item.Close
		// Repeated spot overlays must still measure against the previous close.
		if item.Realtime && item.Prev > 0 {
			base = item.Prev
		}
		if base <= 0 {
			return
		}
		closeHHMM := "15:00"
		if strings.ToUpper(item.Sym) == "TL0" {
			closeHHMM = "15:15"
		}
		chg := round2((rt.Price/base - 1) * 100)
		item.Prev = base
		item.Close = round2(rt.Price)
		item.Chg1 = &chg
		if rt.Date <= today && hhmm >= closeHHMM {
			item.At = rt.Date
			item.Realtime = false
			item.RtTime = ""
			return
		}
		item.Realtime = true
		item.RtTime = rt.Time
		return
	}

	if rt.Date <= item.At || rt.Prev <= 0 {
		return
	}
	chg := round2((rt.Price/rt.Prev - 1) * 100)
	item.Close = round2(rt.Price)
	item.Prev = round2(rt.Prev)
	item.Chg1 = &chg
	if barClosed(rt.Date, item.TZ, nowBJ) {
		item.At = rt.Date
		item.Realtime = false
		item.RtTime = ""
		return
	}
	item.Realtime = true
	item.RtTime = rt.Time
}

// ============================================================
// 2. Dual Momentum Low-Vol Rotation Engine
// ============================================================

// fitLogTrend regresses log closes on consecutive trading-day indices.
// Centering the values keeps small daily moves meaningful at large price levels.
func fitLogTrend(bars []DailyBar) (alpha, beta, sigma, r2 float64) {
	if len(bars) < 2 {
		return
	}
	n := float64(len(bars))
	meanX := (n - 1) / 2
	var meanY, sxx, sxy, sst float64
	base := math.Log(bars[0].Close)
	for i, bar := range bars {
		if bar.Close <= 0 {
			return
		}
		y := math.Log(bar.Close)
		delta := y - meanY
		meanY += delta / float64(i+1)
		sst += delta * (y - meanY)
		dx := float64(i) - meanX
		sxx += dx * dx
		sxy += dx * (y - base)
	}
	beta = sxy / sxx
	alpha = meanY - beta*meanX
	var sse float64
	for i, bar := range bars {
		residual := math.Log(bar.Close) - (alpha + beta*float64(i))
		sse += residual * residual
	}
	sigma = math.Sqrt(sse / n)
	if sigma < 1e-14 {
		sigma = 0 // Ignore roundoff on an exact exponential.
	}
	if sst > 1e-12 {
		r2 = max(0.0, min(1.0, 1-sse/sst))
	}
	return
}

func ComputeDual(
	cfg DualConfig,
	seriesByCode map[string][]DailyBar,
	spotByCode map[string]float64,
	navByCode map[string][]FundNAVPoint,
	now time.Time,
) (*DualSnapshot, error) {
	if len(cfg.Pool) == 0 {
		return nil, fmt.Errorf("dual pool is empty")
	}
	// Collect all required codes (pool + defense + cash).
	codeSet := map[string]bool{}
	allCodes := make([]string, 0, len(cfg.Pool)+2)
	addCode := func(code string) {
		if code != "" && !codeSet[code] {
			codeSet[code] = true
			allCodes = append(allCodes, code)
		}
	}
	for _, etf := range cfg.Pool {
		addCode(etf.Code)
	}
	addCode(cfg.DefenseCode)
	addCode(cfg.CashCode)

	// Build common aligned trading date index across all required series.
	dateCounts := map[string]int{}
	barMaps := make(map[string]map[string]DailyBar, len(allCodes))
	for _, code := range allCodes {
		bars := seriesByCode[code]
		if len(bars) == 0 {
			return nil, fmt.Errorf("dual missing bars for %s", code)
		}
		m := make(map[string]DailyBar, len(bars))
		for _, b := range bars {
			m[b.Date] = b
			dateCounts[b.Date]++
		}
		barMaps[code] = m
	}

	dates := make([]string, 0, len(dateCounts))
	for d, c := range dateCounts {
		if c == len(allCodes) {
			dates = append(dates, d)
		}
	}
	sort.Strings(dates)

	warmup := max(cfg.MaSlow, cfg.MaFast, cfg.VolWin+1)
	if len(dates) <= warmup+5 {
		return nil, fmt.Errorf("dual insufficient aligned trading days (%d)", len(dates))
	}

	// Build aligned slices per code.
	aligned := make(map[string][]DailyBar, len(allCodes))
	for _, code := range allCodes {
		arr := make([]DailyBar, len(dates))
		bm := barMaps[code]
		for i, d := range dates {
			arr[i] = bm[d]
		}
		aligned[code] = arr
	}

	nameOf := func(code string) string {
		for _, etf := range cfg.Pool {
			if etf.Code == code {
				return etf.Name
			}
		}
		if code == cfg.DefenseCode {
			return cfg.DefenseName
		}
		if code == cfg.CashCode {
			return cfg.CashName
		}
		return code
	}

	evalDay := func(t int, applyPrem bool) ([]DualSignalRow, []string, string) {
		rows := make([]DualSignalRow, 0, len(cfg.Pool))
		type cand struct {
			code  string
			slope float64
			vol   float64
			idx   int
		}
		passing := make([]cand, 0, len(cfg.Pool))
		for idx, etf := range cfg.Pool {
			arr := aligned[etf.Code]
			c := arr[t].Close
			mFast, _ := sma(arr, cfg.MaFast, t)
			mSlow, _ := sma(arr, cfg.MaSlow, t)
			_, beta, _, r2 := fitLogTrend(arr[t-cfg.MaFast+1 : t+1])
			rawSlopePct := math.Expm1(beta*float64(cfg.SlopeDays)) * 100
			slope := rawSlopePct * r2
			v, _ := annualLogVol(arr, cfg.VolWin, t)
			pass := c > mFast && c > mSlow && slope > 0

			var premPtr *float64
			blocked := false
			if applyPrem && etf.QDII {
				if navList := navByCode[etf.Code]; len(navList) > 0 && navList[0].NAV > 0 {
					spot := spotByCode[etf.Code]
					if spot > 0 {
						prem := round2((spot/navList[0].NAV - 1) * 100)
						premPtr = &prem
						if prem > cfg.PremLimit*100 {
							blocked = true
							pass = false
						}
					}
				}
			}
			rows = append(rows, DualSignalRow{
				Code:    etf.Code,
				Name:    etf.Name,
				QDII:    etf.QDII,
				Close:   round4(c),
				Ma20:    round4(mFast),
				Ma60:    round4(mSlow),
				Slope:   round3(slope),
				Vol:     round2(v),
				Pass:    pass,
				Prem:    premPtr,
				Blocked: blocked,
			})
			if pass {
				passing = append(passing, cand{code: etf.Code, slope: slope, vol: v, idx: idx})
			}
		}

		// Rank passing candidates by slope desc -> topN -> lowest volatility.
		sort.Slice(passing, func(i, j int) bool {
			if passing[i].slope != passing[j].slope {
				return passing[i].slope > passing[j].slope
			}
			return passing[i].vol < passing[j].vol
		})
		if len(passing) > cfg.TopN && cfg.TopN > 0 {
			passing = passing[:cfg.TopN]
		}
		sort.Slice(passing, func(i, j int) bool {
			if passing[i].vol != passing[j].vol {
				return passing[i].vol < passing[j].vol
			}
			return passing[i].slope > passing[j].slope
		})

		ranked := make([]string, 0, len(passing))
		for rIdx, c := range passing {
			rankNum := rIdx + 1
			rows[c.idx].Rank = &rankNum
			ranked = append(ranked, c.code)
		}

		target := cfg.DefenseCode
		if len(ranked) > 0 {
			target = ranked[0]
		}
		return rows, ranked, target
	}

	// Run T+1 open-execution backtest from warmup onward.
	startIdx := warmup
	nDays := len(dates) - startIdx
	stratNav := make([]float64, nDays)
	stratRets := make([]float64, nDays)
	navDates := make([]string, nDays)

	hold := cfg.DefenseCode
	holdSince := dates[startIdx]
	holdStartIdx := startIdx
	buyPx := aligned[hold][startIdx].Open
	equity := 1.0 - cfg.Cost
	stratNav[0] = equity
	navDates[0] = dates[startIdx]

	minHoldAt := func(idx int) int {
		if cfg.MinHoldMa > 0 && idx+1 >= cfg.MinHoldMa {
			var sum float64
			for _, v := range stratNav[idx+1-cfg.MinHoldMa : idx+1] {
				sum += v
			}
			if stratNav[idx] > sum/float64(cfg.MinHoldMa) {
				return cfg.MinHoldBull
			}
		}
		return cfg.MinHoldBear
	}

	var pendingTarget string
	var pendingType string
	delays := 0
	var legs []DualLegRecord
	var trades []DualTradeRecord

	for idx := 0; idx < nDays; idx++ {
		t := startIdx + idx
		navDates[idx] = dates[t]

		if idx > 0 {
			prevClose := aligned[hold][t-1].Close
			curOpen := aligned[hold][t].Open
			curClose := aligned[hold][t].Close

			if pendingTarget != "" && pendingTarget != hold {
				// Exit old leg at T open, enter new leg at T open with round-trip cost.
				retToOpen := 1.0
				if prevClose > 0 {
					retToOpen = curOpen / prevClose
				}
				equityAfterSell := equity * retToOpen * (1 - cfg.Cost)
				sellPx := curOpen
				legRet := 0.0
				if buyPx > 0 {
					legRet = ((sellPx/buyPx)*(1-cfg.Cost)*(1-cfg.Cost) - 1) * 100
				}
				holdDays := t - holdStartIdx
				legs = append(legs, DualLegRecord{
					Code:     hold,
					Name:     nameOf(hold),
					BuyDate:  holdSince,
					SellDate: dates[t],
					BuyPx:    round3(buyPx),
					SellPx:   round3(sellPx),
					Ret:      round2(legRet),
					HoldDays: holdDays,
					EndType:  pendingType,
				})
				trades = append(trades, DualTradeRecord{
					Date:     dates[t],
					From:     nameOf(hold),
					To:       nameOf(pendingTarget),
					Type:     pendingType,
					HoldDays: holdDays,
				})

				hold = pendingTarget
				holdSince = dates[t]
				holdStartIdx = t
				newOpen := aligned[hold][t].Open
				newClose := aligned[hold][t].Close
				buyPx = newOpen
				intraday := 1.0
				if newOpen > 0 {
					intraday = newClose / newOpen
				}
				equity = equityAfterSell * (1 - cfg.Cost) * intraday
				pendingTarget = ""
				pendingType = ""
			} else {
				r := 1.0
				if prevClose > 0 {
					r = curClose / prevClose
				}
				equity *= r
			}
			stratNav[idx] = equity
			if stratNav[idx-1] > 0 {
				stratRets[idx] = stratNav[idx]/stratNav[idx-1] - 1
			}
		}

		// Compute end-of-day signal for next day execution (except on final bar).
		if t < len(dates)-1 {
			rows, _, best := evalDay(t, false)
			rowMap := make(map[string]DualSignalRow, len(rows))
			for _, r := range rows {
				rowMap[r.Code] = r
			}
			curRow, hasCur := rowMap[hold]
			bestRow, hasBest := rowMap[best]
			heldDays := t - holdStartIdx

			minHold := minHoldAt(idx)

			if best != hold {
				if hold == cfg.DefenseCode {
					// Defense leg is exempt from min-hold and can immediately enter passing offense ETF.
					if hasBest && bestRow.Pass {
						pendingTarget = best
						pendingType = "BUY"
					}
				} else if !hasCur || !curRow.Pass {
					// Current holding broke trend -> exit to best/defense after minHold.
					if heldDays >= minHold {
						pendingTarget = best
						if best == cfg.DefenseCode {
							pendingType = "SELL"
						} else {
							pendingType = "SWITCH"
						}
					} else {
						delays++
					}
				} else if hasBest && bestRow.Pass {
					// Both pass -> switch only if volatility drops by >= switchThr and minHold met.
					if lowerVolSwitch(curRow, bestRow, cfg.SwitchThr) {
						if heldDays >= minHold {
							pendingTarget = best
							pendingType = "SWITCH"
						} else {
							delays++
						}
					}
				}
			}
		}
	}

	// Compute blended volatility-target portfolio (strategy leg + cash bond ETF).
	cashArr := aligned[cfg.CashCode]
	blendNav := make([]float64, nDays)
	blendRets := make([]float64, nDays)
	blendNav[0] = 1.0
	wSum := 1.0
	activeW := 1.0
	cashRets := make([]float64, nDays)
	vWin := cfg.VolWinBlend
	if vWin < 5 {
		vWin = 20
	}
	for idx := 1; idx < nDays; idx++ {
		targetW := 1.0
		if cfg.VolTarget > 0 && idx >= vWin {
			// Realized annualized volatility of strategy returns over past vWin days.
			mean := 0.0
			for k := idx - vWin; k < idx; k++ {
				mean += stratRets[k]
			}
			mean /= float64(vWin)
			varSum := 0.0
			for k := idx - vWin; k < idx; k++ {
				d := stratRets[k] - mean
				varSum += d * d
			}
			realVol := math.Sqrt((varSum / float64(vWin-1)) * 252)
			if realVol > 0 {
				targetW = cfg.VolTarget / realVol
			}
			if targetW > 1.0 {
				targetW = 1.0
			}
			if targetW < cfg.VolFloor {
				targetW = cfg.VolFloor
			}
		}
		turnoverCost := 0.0
		if delta := math.Abs(targetW - activeW); idx == 1 || delta >= 0.05 {
			turnoverCost = delta * cfg.Cost
			activeW = targetW
		}
		wSum += activeW
		t := startIdx + idx
		if cashArr[t-1].Close > 0 {
			cashRets[idx] = cashArr[t].Close/cashArr[t-1].Close - 1
		}
		br := activeW*stratRets[idx] + (1-activeW)*cashRets[idx] - turnoverCost
		blendRets[idx] = br
		blendNav[idx] = blendNav[idx-1] * (1 + br)
	}

	btMetrics := calcPortfolioMetrics(navDates, stratNav, stratRets, cashRets, len(trades), delays)
	blMetrics := calcPortfolioMetrics(navDates, blendNav, blendRets, cashRets, len(trades), delays)

	// Evaluate final day signal WITH QDII premium gate.
	lastIdx := len(dates) - 1
	finalRows, _, finalBest := evalDay(lastIdx, true)
	rowMap := make(map[string]DualSignalRow, len(finalRows))
	for _, r := range finalRows {
		rowMap[r.Code] = r
	}
	heldDays := lastIdx - holdStartIdx
	advice := buildDualAdvice(cfg, hold, finalBest, rowMap, nameOf, heldDays, minHoldAt(nDays-1))

	// Live open leg metrics.
	lastClose := aligned[hold][lastIdx].Close
	prevClose := aligned[hold][lastIdx-1].Close
	liveCumRet := 0.0
	if buyPx > 0 {
		liveCumRet = ((lastClose/buyPx)*(1-cfg.Cost) - 1) * 100
	}
	liveDayRet := 0.0
	if prevClose > 0 {
		liveDayRet = (lastClose/prevClose - 1) * 100
	}
	liveLeg := &DualLegRecord{
		Code:     hold,
		Name:     nameOf(hold),
		BuyDate:  holdSince,
		BuyPx:    round3(buyPx),
		SellPx:   round3(lastClose),
		Ret:      round2(liveCumRet),
		DayRet:   round2(liveDayRet),
		HoldDays: heldDays,
		Open:     true,
	}

	// Account leg stats.
	acct := DualAccountStats{NLegs: len(legs)}
	if len(legs) > 0 {
		sumRet := 0.0
		bestR, worstR := legs[0].Ret, legs[0].Ret
		for _, lg := range legs {
			sumRet += lg.Ret
			if lg.Ret > 0 {
				acct.Wins++
			} else {
				acct.Losses++
			}
			if lg.Ret > bestR {
				bestR = lg.Ret
			}
			if lg.Ret < worstR {
				worstR = lg.Ret
			}
		}
		acct.WinRate = roundN(float64(acct.Wins)/float64(len(legs))*100, 1)
		acct.AvgLeg = round2(sumRet / float64(len(legs)))
		acct.BestLeg = round2(bestR)
		acct.WorstLeg = round2(worstR)
	}

	// Keep recent 40 closed legs and 20 trades for compact payload.
	if len(legs) > 40 {
		legs = legs[len(legs)-40:]
	}
	if len(trades) > 20 {
		trades = trades[len(trades)-20:]
	}

	var premDate string
	var premSpot, premNAV *float64
	for _, etf := range cfg.Pool {
		if etf.QDII {
			if navList := navByCode[etf.Code]; len(navList) > 0 {
				premDate = navList[0].Date
				nv := round4(navList[0].NAV)
				premNAV = &nv
			}
			if sp := spotByCode[etf.Code]; sp > 0 {
				s := round3(sp)
				premSpot = &s
			}
			break
		}
	}

	return &DualSnapshot{
		At:         dates[lastIdx],
		SnapAt:     bjNow(now).Format("2006-01-02 15:04"),
		Params:     cfg,
		HoldCode:   hold,
		HoldName:   nameOf(hold),
		HoldSince:  holdSince,
		TargetCode: finalBest,
		TargetName: nameOf(finalBest),
		Advice:     advice,
		Rows:       finalRows,
		PremDate:   premDate,
		PremSpot:   premSpot,
		PremNAV:    premNAV,
		Backtest:   btMetrics,
		Blend: DualBlendMetrics{
			VolTarget: cfg.VolTarget,
			VolWin:    vWin,
			VolFloor:  cfg.VolFloor,
			AvgW:      round3(wSum / float64(nDays)),
			CurW:      round3(activeW),
			CashCode:  cfg.CashCode,
			CashName:  cfg.CashName,
			Total:     blMetrics.Total,
			Ann:       blMetrics.Ann,
			Sharpe:    blMetrics.Sharpe,
			Mdd:       blMetrics.Mdd,
			Calmar:    blMetrics.Calmar,
			Nav:       downsampleDateValues(navDates, blendNav, 360),
		},
		Account: acct,
		LiveLeg: liveLeg,
		Legs:    legs,
		Trades:  trades,
		Nav:     downsampleDateValues(navDates, stratNav, 360),
	}, nil
}

func lowerVolSwitch(cur, best DualSignalRow, threshold float64) bool {
	return best.Pass && cur.Vol > 0 && (cur.Vol-best.Vol)/cur.Vol >= threshold
}

func buildDualAdvice(cfg DualConfig, hold, best string, rowMap map[string]DualSignalRow, nameOf func(string) string, heldDays, minHold int) DualAdvice {
	cur := rowMap[hold]
	bestRow := rowMap[best]
	if best == hold {
		if hold == cfg.DefenseCode {
			if cur.Pass {
				return DualAdvice{Type: "HOLD", To: hold, Name: nameOf(hold), Text: "防守基金符合条件且排名第一，继续持有。"}
			}
			return DualAdvice{Type: "HOLD", To: hold, Name: nameOf(hold), Text: "暂时没有基金符合条件，继续持有防守基金。"}
		}
		return DualAdvice{Type: "HOLD", To: hold, Name: nameOf(hold), Text: "当前持仓趋势健康且保持最优，继续持有"}
	}
	if hold == cfg.DefenseCode && bestRow.Pass {
		return DualAdvice{Type: "BUY", To: best, Name: nameOf(best), Text: fmt.Sprintf("%s 符合条件且波动较小，可以从防守基金换入。", nameOf(best))}
	}
	switchVol := lowerVolSwitch(cur, bestRow, cfg.SwitchThr)
	if hold != cfg.DefenseCode && (!cur.Pass || switchVol) && heldDays < minHold {
		return DualAdvice{Type: "HOLD", To: hold, Name: nameOf(hold), Text: fmt.Sprintf("候选信号已出现，但当前持仓仍在锁定期（已持 %d 日 / 需满 %d 日），暂时持有，减少反复换仓的损耗。", heldDays, minHold)}
	}
	if !cur.Pass {
		if best == cfg.DefenseCode {
			return DualAdvice{Type: "SELL", To: best, Name: nameOf(best), Text: fmt.Sprintf("%s 已不符合条件，转入防守基金 %s。", nameOf(hold), nameOf(best))}
		}
		return DualAdvice{Type: "SWITCH", To: best, Name: nameOf(best), Text: fmt.Sprintf("当前持仓 %s 不再达标，建议切换至 %s", nameOf(hold), nameOf(best))}
	}
	if switchVol {
		return DualAdvice{Type: "SWITCH", To: best, Name: nameOf(best), Text: fmt.Sprintf("%s 的波动率比当前持仓低至少 %.0f%%，达到换仓条件。", nameOf(best), cfg.SwitchThr*100)}
	}
	return DualAdvice{Type: "HOLD", To: hold, Name: nameOf(hold), Text: fmt.Sprintf("当前持仓仍达标，候选 %s 波动率优势未达 %.0f%% 切换门槛，维持持有", nameOf(best), cfg.SwitchThr*100)}
}

func calcPortfolioMetrics(dates []string, nav, rets, cashRets []float64, trades, delays int) DualMetrics {
	n := len(nav)
	if n < 2 {
		return DualMetrics{}
	}
	total := (nav[n-1]/nav[0] - 1) * 100
	years := float64(n) / 243.0
	if d0, err1 := parseYMD(dates[0]); err1 == nil {
		if d1, err2 := parseYMD(dates[n-1]); err2 == nil {
			if y := d1.Sub(d0).Hours() / (24 * 365.25); y > 0.1 {
				years = y
			}
		}
	}
	ann := (math.Pow(nav[n-1]/nav[0], 1.0/years) - 1) * 100

	peak := nav[0]
	mdd := 0.0
	for _, v := range nav {
		if v > peak {
			peak = v
		}
		if peak > 0 {
			dd := (1 - v/peak) * 100
			if dd > mdd {
				mdd = dd
			}
		}
	}

	mean := 0.0
	for i := 1; i < len(rets); i++ {
		mean += rets[i] - cashRets[i]
	}
	mean /= float64(len(rets) - 1)
	varSum := 0.0
	for i := 1; i < len(rets); i++ {
		d := rets[i] - cashRets[i] - mean
		varSum += d * d
	}
	std := math.Sqrt(varSum / float64(len(rets)-1))
	sharpe := 0.0
	// NAV division can leave machine noise even for identical cash returns.
	if std > 1e-12 {
		sharpe = (mean / std) * math.Sqrt(252)
	}
	calmar := 0.0
	if mdd > 0 {
		calmar = ann / mdd
	}
	return DualMetrics{
		From:   dates[0],
		To:     dates[n-1],
		Days:   n,
		Total:  roundN(total, 1),
		Ann:    roundN(ann, 1),
		Sharpe: round2(sharpe),
		Mdd:    roundN(mdd, 1),
		Calmar: round2(calmar),
		Trades: trades,
		Delays: delays,
	}
}

func downsampleDateValues(dates []string, vals []float64, maxPts int) []DateValuePt {
	n := len(dates)
	if n == 0 {
		return nil
	}
	if n <= maxPts || maxPts <= 2 {
		out := make([]DateValuePt, n)
		for i := 0; i < n; i++ {
			out[i] = DateValuePt{Date: dates[i], Value: round4(vals[i])}
		}
		return out
	}
	step := int(math.Ceil(float64(n) / float64(maxPts)))
	out := make([]DateValuePt, 0, maxPts+2)
	for i := 0; i < n; i += step {
		out = append(out, DateValuePt{Date: dates[i], Value: round4(vals[i])})
	}
	if out[len(out)-1].Date != dates[n-1] {
		out = append(out, DateValuePt{Date: dates[n-1], Value: round4(vals[n-1])})
	}
	return out
}

// ============================================================
// 3. Dividend Style Ratio Thermometer
// ============================================================

func ComputeRatio(cfg RatioConfig, barsA, barsB []DailyBar) (*RatioSnapshot, error) {
	mapB := make(map[string]float64, len(barsB))
	for _, b := range barsB {
		if b.Close > 0 {
			mapB[b.Date] = b.Close
		}
	}
	type pair struct {
		d    string
		a, b float64
		r    float64
	}
	pairs := make([]pair, 0, len(barsA))
	for _, a := range barsA {
		if bVal, ok := mapB[a.Date]; ok && a.Close > 0 && bVal > 0 {
			pairs = append(pairs, pair{d: a.Date, a: a.Close, b: bVal, r: a.Close / bVal})
		}
	}
	if len(pairs) < 250 {
		return nil, fmt.Errorf("ratio insufficient aligned days (%d)", len(pairs))
	}
	maxDays := cfg.Years * 243
	if maxDays > 0 && len(pairs) > maxDays {
		pairs = pairs[len(pairs)-maxDays:]
	}

	n := len(pairs)
	cur := pairs[n-1].r
	prev := pairs[n-2].r
	lo, hi := pairs[0].r, pairs[0].r
	iLo, iHi := 0, 0
	below := 0
	sortedR := make([]float64, n)
	dates := make([]string, n)
	ratios := make([]float64, n)
	for i, p := range pairs {
		sortedR[i] = p.r
		dates[i] = p.d
		ratios[i] = p.r
		if p.r <= cur {
			below++
		}
		if p.r < lo {
			lo, iLo = p.r, i
		}
		if p.r > hi {
			hi, iHi = p.r, i
		}
	}
	sort.Float64s(sortedR)
	pct := float64(below) / float64(n) * 100
	buyLine := quantileSorted(sortedR, cfg.BuyPct)
	sellLine := quantileSorted(sortedR, cfg.SellPct)

	i20 := n - 21
	if i20 < 0 {
		i20 = 0
	}
	chg20 := (cur/pairs[i20].r - 1) * 100

	w250Start := n - 250
	if w250Start < 0 {
		w250Start = 0
	}
	min250, max250 := pairs[w250Start].r, pairs[w250Start].r
	for i := w250Start + 1; i < n; i++ {
		if pairs[i].r < min250 {
			min250 = pairs[i].r
		}
		if pairs[i].r > max250 {
			max250 = pairs[i].r
		}
	}

	zone := "中间区"
	verdict := "红利与成长的比价接近历史中间水平。"
	if pct >= cfg.BuyPct {
		zone = "买入区"
		verdict = fmt.Sprintf("比值处于近 %d 年的高位（分位不低于 %.0f%%），红利相对成长偏弱。", cfg.Years, cfg.BuyPct)
	} else if pct <= cfg.SellPct {
		zone = "卖出区"
		verdict = fmt.Sprintf("比值处于近 %d 年的低位（分位不高于 %.0f%%），红利相对成长偏强。", cfg.Years, cfg.SellPct)
	}

	return &RatioSnapshot{
		At:       pairs[n-1].d,
		From:     pairs[0].d,
		N:        n,
		Years:    cfg.Years,
		LegAName: cfg.LegAName,
		LegACode: cfg.LegACode,
		LegAVal:  round2(pairs[n-1].a),
		LegBName: cfg.LegBName,
		LegBCode: cfg.LegBCode,
		LegBVal:  round2(pairs[n-1].b),
		Current:  round4(cur),
		Prev:     round4(prev),
		Chg:      round4(cur - prev),
		ChgPct:   round2((cur/prev - 1) * 100),
		Pct:      roundN(pct, 1),
		Below:    below,
		Chg20:    round2(chg20),
		Min250:   round3(min250),
		Max250:   round3(max250),
		Low:      round4(lo),
		LowDate:  pairs[iLo].d,
		High:     round4(hi),
		HighDate: pairs[iHi].d,
		BuyPct:   cfg.BuyPct,
		SellPct:  cfg.SellPct,
		BuyLine:  round4(buyLine),
		SellLine: round4(sellLine),
		Zone:     zone,
		Verdict:  verdict,
		Series:   downsampleDateValues(dates, ratios, 420),
	}, nil
}

// ============================================================
// 4. CSI Dividend Long-Term Channel (log-linear compound trend)
// ============================================================

func ComputeDivChannel(cfg DivChannelConfig, bars []DailyBar) (*DivChannelSnapshot, error) {
	filtered := make([]DailyBar, 0, len(bars))
	for _, b := range bars {
		if b.Date >= cfg.FromDate && b.Close > 0 {
			filtered = append(filtered, b)
		}
	}
	n := len(filtered)
	if n < 30 {
		return nil, fmt.Errorf("div_channel insufficient bars (%d)", n)
	}

	nf := float64(n)
	intercept, slope, sigmaLn, _ := fitLogTrend(filtered)
	kSigma := cfg.KSigma
	if kSigma <= 0 {
		kSigma = 1.5
	}

	hi, lo := filtered[0].Close, filtered[0].Close
	hiIdx, loIdx := 0, 0
	peak := filtered[0].Close
	mdd := 0.0
	inside := 0
	var sumClose float64
	allRows := make([]DivChannelRow, n)
	for i, bar := range filtered {
		sumClose += bar.Close
		yHat := intercept + slope*float64(i)
		mid := math.Exp(yHat)
		up := math.Exp(yHat + kSigma*sigmaLn)
		dn := math.Exp(yHat - kSigma*sigmaLn)
		allRows[i] = DivChannelRow{
			Date:  bar.Date,
			Close: round2(bar.Close),
			Mid:   round2(mid),
			Upper: round2(up),
			Lower: round2(dn),
		}
		if sigmaLn == 0 || (bar.Close >= dn && bar.Close <= up) {
			inside++
		}
		if bar.Close > hi {
			hi, hiIdx = bar.Close, i
		}
		if bar.Close < lo {
			lo, loIdx = bar.Close, i
		}
		if bar.Close > peak {
			peak = bar.Close
		}
		dd := (bar.Close/peak - 1) * 100
		if dd < mdd {
			mdd = dd
		}
	}

	first := filtered[0].Close
	last := filtered[n-1].Close
	years := float64(n) / 243.0
	if d0, err1 := parseYMD(filtered[0].Date); err1 == nil {
		if d1, err2 := parseYMD(filtered[n-1].Date); err2 == nil {
			if y := d1.Sub(d0).Hours() / (24 * 365.25); y > 0.1 {
				years = y
			}
		}
	}
	cagr := (math.Pow(last/first, 1.0/years) - 1) * 100
	yHatLast := intercept + slope*float64(n-1)
	midLast := math.Exp(yHatLast)
	chCagr := math.Expm1(slope*float64(n-1)/years) * 100
	curZ := 0.0
	if sigmaLn > 0 {
		curZ = (math.Log(last) - yHatLast) / sigmaLn
	}

	// Downsample to ~420 points while guaranteeing inclusion of first, last, high, low.
	maxPts := 420
	rows := allRows
	if n > maxPts {
		step := int(math.Ceil(float64(n) / float64(maxPts)))
		keep := map[int]bool{0: true, n - 1: true, hiIdx: true, loIdx: true}
		for i := 0; i < n; i += step {
			keep[i] = true
		}
		indices := make([]int, 0, len(keep))
		for idx := range keep {
			indices = append(indices, idx)
		}
		sort.Ints(indices)
		rows = make([]DivChannelRow, len(indices))
		for j, idx := range indices {
			rows[j] = allRows[idx]
		}
	}

	return &DivChannelSnapshot{
		Code:         cfg.IndexCode,
		Name:         cfg.IndexName,
		Source:       fmt.Sprintf("中证指数官网全收益日频数据（%s，含分红再投）", cfg.IndexName),
		From:         filtered[0].Date,
		To:           filtered[n-1].Date,
		Days:         n,
		First:        round2(first),
		Last:         round2(last),
		Chg:          round2((last/first - 1) * 100),
		CAGR:         round2(cagr),
		ChannelCAGR:  round2(chCagr),
		High:         round2(hi),
		HighAt:       filtered[hiIdx].Date,
		Low:          round2(lo),
		LowAt:        filtered[loIdx].Date,
		Avg:          round2(sumClose / nf),
		MDD:          round2(mdd),
		InsidePct:    roundN(float64(inside)/nf*100, 1),
		Sigma:        round2(sigmaLn * 100),
		DeviationPct: round2((last/midLast - 1) * 100),
		BandWidthPct: roundN(math.Expm1(kSigma*sigmaLn)*100, 1),
		KSigma:       kSigma,
		CurrentZ:     round2(curZ),
		Rows:         rows,
	}, nil
}

// ============================================================
// 5. Equity-Bond Spread Thermometer (H00300 vs 930897)
// ============================================================

func ComputeSG(cfg SGConfig, stockBars, bondBars []DailyBar) (*SGSnapshot, error) {
	bondMap := make(map[string]float64, len(bondBars))
	for _, b := range bondBars {
		if b.Close > 0 {
			bondMap[b.Date] = b.Close
		}
	}
	dates := make([]string, 0, len(stockBars))
	a := make([]float64, 0, len(stockBars))
	b := make([]float64, 0, len(stockBars))
	for _, s := range stockBars {
		if bv, ok := bondMap[s.Date]; ok && s.Close > 0 {
			dates = append(dates, s.Date)
			a = append(a, s.Close)
			b = append(b, bv)
		}
	}
	n := len(dates)
	if n < 1500 {
		return nil, fmt.Errorf("sg insufficient aligned history (%d)", n)
	}

	buildWin := func(years int) *SGWindowData {
		pts := years * 243
		if n < pts+200 {
			return nil
		}
		i0 := n - pts
		w := pts - 1
		if a[i0] <= 0 || b[i0] <= 0 {
			return nil
		}
		na := make([]float64, pts)
		nb := make([]float64, pts)
		negDays := 0
		lastNeg := ""
		for k := 0; k < pts; k++ {
			na[k] = a[i0+k] / a[i0] * 100
			nb[k] = b[i0+k] / b[i0] * 100
			if na[k] <= nb[k] {
				negDays++
				lastNeg = dates[i0+k]
			}
		}
		exponent := 1 / float64(years)
		annGapAt := func(idx int) float64 {
			return (math.Pow(a[idx]/a[idx-w], exponent) - math.Pow(b[idx]/b[idx-w], exponent)) * 100
		}
		cur := annGapAt(n - 1)
		rolls := make([]float64, 0, n-w)
		below := 0
		for i := w; i < n; i++ {
			g := annGapAt(i)
			rolls = append(rolls, g)
			if g <= cur {
				below++
			}
		}
		sorted := append([]float64(nil), rolls...)
		sort.Float64s(sorted)
		pct := float64(below) / float64(len(rolls)) * 100
		buyLine := quantileSorted(sorted, cfg.BuyPct)
		sellLine := quantileSorted(sorted, cfg.SellPct)

		zone := "中间区"
		verdict := "股债年化收益差处于历史中间区，股票和债券的相对表现接近平常水平。"
		if cur <= 0 {
			zone = "买入区"
			verdict = fmt.Sprintf("近 %d 年，股票的年化收益没有超过债券。", years)
		} else if pct <= cfg.BuyPct {
			zone = "买入区"
			verdict = "股票的年化收益高于债券，领先幅度处于历史低位。"
		} else if pct >= cfg.SellPct {
			zone = "卖出区"
			verdict = "股债年化收益差处于历史高位，股票过去的领先幅度较大。"
		}

		// Downsample normalized curves to ~420 points.
		maxPts := 420
		step := 1
		if pts > maxPts {
			step = int(math.Ceil(float64(pts) / float64(maxPts)))
		}
		series := make([]SGSeriesPt, 0, maxPts+2)
		for k := 0; k < pts; k += step {
			series = append(series, SGSeriesPt{Date: dates[i0+k], Stock: round2(na[k]), Bond: round2(nb[k])})
		}
		if series[len(series)-1].Date != dates[n-1] {
			series = append(series, SGSeriesPt{Date: dates[n-1], Stock: round2(na[pts-1]), Bond: round2(nb[pts-1])})
		}

		return &SGWindowData{
			Years:      years,
			Points:     pts,
			From:       dates[i0],
			To:         dates[n-1],
			SampleFrom: dates[w],
			SampleSize: len(rolls),
			GainStock:  round2(na[pts-1] - 100),
			GainBond:   round2(nb[pts-1] - 100),
			AnnStock:   round2((math.Pow(a[n-1]/a[i0], exponent) - 1) * 100),
			AnnBond:    round2((math.Pow(b[n-1]/b[i0], exponent) - 1) * 100),
			CumSpread:  round2(na[pts-1] - nb[pts-1]),
			Spread:     round2(cur),
			Pct:        roundN(pct, 1),
			BuyLine:    round2(buyLine),
			SellLine:   round2(sellLine),
			Zone:       zone,
			Verdict:    verdict,
			NegDays:    negDays,
			NegPct:     roundN(float64(negDays)/float64(pts)*100, 1),
			LastNeg:    lastNeg,
			Series:     series,
		}
	}

	sChg := 0.0
	if a[n-2] > 0 {
		sChg = round2((a[n-1]/a[n-2] - 1) * 100)
	}
	bChg := 0.0
	if b[n-2] > 0 {
		bChg = round2((b[n-1]/b[n-2] - 1) * 100)
	}

	return &SGSnapshot{
		At:        dates[n-1],
		From:      dates[0],
		TotalDays: n,
		StockCode: cfg.StockCode,
		StockName: cfg.StockName,
		StockLast: round2(a[n-1]),
		StockChg:  sChg,
		BondCode:  cfg.BondCode,
		BondName:  cfg.BondName,
		BondLast:  round2(b[n-1]),
		BondChg:   bChg,
		BuyPct:    cfg.BuyPct,
		SellPct:   cfg.SellPct,
		W5:        buildWin(5),
		W10:       buildWin(10),
	}, nil
}

// ============================================================
// 6. Federal Reserve Policy Cycle Engine (FRED DFEDTARL + EFFR)
// ============================================================

func ComputeFed(cfg FedConfig, bars []DailyBar, effr *EFFRQuote, prev *FedSnapshot, now time.Time) (*FedSnapshot, error) {
	if len(bars) < 2 {
		return nil, fmt.Errorf("fed insufficient bars (%d)", len(bars))
	}
	minMove := float64(cfg.MinMoveBp)/100.0 - 0.001
	width := float64(cfg.WidthBp) / 100.0
	if width <= 0 {
		width = 0.25
	}

	type rawMove struct {
		date string
		from float64
		to   float64
		bp   int
	}
	var allMoves []rawMove
	lastVal := bars[0].Close
	for i := 1; i < len(bars); i++ {
		diff := bars[i].Close - lastVal
		if math.Abs(diff) >= minMove {
			bp := int(math.Round(diff * 100))
			allMoves = append(allMoves, rawMove{
				date: bars[i].Date,
				from: round2(lastVal),
				to:   round2(bars[i].Close),
				bp:   bp,
			})
			lastVal = bars[i].Close
		}
	}
	if len(allMoves) == 0 {
		return nil, fmt.Errorf("fed no policy moves detected")
	}

	// Group consecutive same-direction moves into cycles.
	var cycles []FedCycle
	for _, mv := range allMoves {
		dir := "加息"
		if mv.bp < 0 {
			dir = "降息"
		}
		fMove := FedMove{
			Date:  mv.date,
			Bp:    mv.bp,
			To:    mv.to,
			Upper: round2(mv.to + width),
		}
		if len(cycles) == 0 || cycles[len(cycles)-1].Type != dir {
			cycles = append(cycles, FedCycle{
				Type:  dir,
				Start: mv.date,
				End:   mv.date,
				From:  mv.from,
				To:    mv.to,
				Bps:   mv.bp,
				Steps: 1,
				Moves: []FedMove{fMove},
			})
		} else {
			c := &cycles[len(cycles)-1]
			c.End = mv.date
			c.To = mv.to
			c.Bps += mv.bp
			c.Steps++
			c.Moves = append(c.Moves, fMove)
		}
	}

	atDate := bars[len(bars)-1].Date
	for i := range cycles {
		c := &cycles[i]
		if i == len(cycles)-1 {
			c.Current = true
			c.End = ""
			c.Days = dayDiff(c.Start, atDate)
			lastMoveDate := c.Moves[len(c.Moves)-1].Date
			c.Since = dayDiff(lastMoveDate, atDate)
			if c.Since > cfg.PauseDays {
				c.Status = "暂停中"
			} else {
				c.Status = "进行中"
			}
		} else {
			c.Days = dayDiff(c.Start, c.End)
		}
	}

	// Reverse cycles so newest is first.
	for i, j := 0, len(cycles)-1; i < j; i, j = i+1, j-1 {
		cycles[i], cycles[j] = cycles[j], cycles[i]
	}
	if len(cycles) > 8 {
		cycles = cycles[:8]
	}

	curRate := round2(bars[len(bars)-1].Close)
	curUpper := round2(curRate + width)
	rangeStr := fmt.Sprintf("%.2f%%-%.2f%%", curRate, curUpper)

	// Rolling 10-year moves list (ascending).
	nowBJ := bjNow(now)
	todayStr := nowBJ.Format("2006-01-02")
	cutoffStr := nowBJ.AddDate(-10, 0, 0).Format("2006-01-02")
	recent := make([]FedMove, 0, len(allMoves))
	hikeCount, hikeBps, cutCount, cutBps := 0, 0, 0, 0
	peakLower := -1.0
	for _, mv := range allMoves {
		if mv.date >= cutoffStr {
			if mv.bp > 0 {
				hikeCount++
				hikeBps += mv.bp
			} else {
				cutCount++
				cutBps += -mv.bp
			}
			if mv.to > peakLower {
				peakLower = mv.to
			}
			recent = append(recent, FedMove{
				Date:  mv.date,
				Bp:    mv.bp,
				To:    mv.to,
				Upper: round2(mv.to + width),
			})
		}
	}
	peakMarked := false
	for i := range recent {
		if !peakMarked && peakLower >= 0 && math.Abs(recent[i].To-peakLower) < 1e-6 {
			recent[i].Peak = true
			peakMarked = true
		}
	}

	span := "—"
	if len(recent) > 0 {
		ym := func(d string) string { return strings.Replace(d[:7], "-", ".", 1) }
		span = ym(recent[0].Date) + "-" + ym(recent[len(recent)-1].Date)
	}
	peakRange := "—"
	if peakLower >= 0 {
		peakRange = fmt.Sprintf("%.2f%%-%.2f%%", peakLower, peakLower+width)
	}

	// Next FOMC meeting from config.
	sortedMeetings := append([]string(nil), cfg.FOMCMeetings...)
	sort.Strings(sortedMeetings)
	nextMeeting := ""
	var nextDays *int
	for _, d := range sortedMeetings {
		if d >= todayStr {
			nextMeeting = d
			diff := dayDiff(todayStr, d)
			nextDays = &diff
			break
		}
	}

	// EFFR verification against target range ± 5bp.
	var effrCopy *EFFRQuote
	if effr != nil && effr.Rate > 0 {
		cp := *effr
		if cp.Rate >= curRate-0.05 && cp.Rate <= curUpper+0.05 {
			cp.State = "in"
		} else {
			cp.State = "out"
		}
		effrCopy = &cp
	}

	// Notice detection relative to previous snapshot.
	var notice *FedNotice
	if prev != nil {
		notice = prev.Notice
		var kinds []string
		if math.Abs(prev.Rate-curRate) >= 0.01 {
			kinds = append(kinds, "新调整")
		}
		if prev.Current.Status != "" && prev.Current.Status != cycles[0].Status {
			kinds = append(kinds, "状态切换")
		}
		if len(kinds) > 0 {
			notice = &FedNotice{
				Kinds:      kinds,
				DetectedAt: todayStr,
				Summary:    fmt.Sprintf("目标区间 %s → %s（%s周期·%s）", prev.Range, rangeStr, cycles[0].Type, cycles[0].Status),
			}
		}
	}

	return &FedSnapshot{
		At:              atDate,
		From:            bars[0].Date,
		Rate:            curRate,
		Upper:           curUpper,
		Range:           rangeStr,
		Current:         cycles[0],
		Cycles:          cycles,
		RecentMoves:     recent,
		Span:            span,
		HikeCount:       hikeCount,
		HikeBps:         hikeBps,
		CutCount:        cutCount,
		CutBps:          cutBps,
		PeakLower:       peakLower,
		PeakRange:       peakRange,
		NextMeeting:     nextMeeting,
		NextMeetingDays: nextDays,
		EFFR:            effrCopy,
		EffrGraceUntil:  cfg.EffrGraceUntil,
		Notice:          notice,
		NoticeFreshDays: cfg.NoticeFreshDays,
	}, nil
}
