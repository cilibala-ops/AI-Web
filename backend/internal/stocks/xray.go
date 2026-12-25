package stocks

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"observatory/internal/radar"
)

type HealthCheck struct {
	Title   string `json:"title"`
	Status  string `json:"status"`
	Verdict string `json:"verdict"`
}

type BandPoint struct {
	Date  string   `json:"date"`
	Price float64  `json:"price"`
	PE    *float64 `json:"pe"`
	P20   *float64 `json:"p20"`
	P50   *float64 `json:"p50"`
	P80   *float64 `json:"p80"`
}

type ValuationBand struct {
	Points   []BandPoint `json:"points"`
	PEMin    *float64    `json:"peMin"`
	PEMax    *float64    `json:"peMax"`
	PEMedian *float64    `json:"peMedian"`
	PEPct    *float64    `json:"pePct"`
}

type DCFBaseline struct {
	MarketCap        *float64 `json:"marketCap"`
	BaseEarnings     *float64 `json:"baseEarnings"`
	HistCagr         *float64 `json:"histCagr"`
	Currency         string   `json:"currency"`
	ImpliedGrowth10y *float64 `json:"impliedGrowth10y"`
}

type QuarterlyCard struct {
	Title    string `json:"title"`
	Subtitle string `json:"subtitle"`
	Value    string `json:"value"`
	Detail   string `json:"detail"`
	Status   string `json:"status"`
}

type QuarterlyOverview struct {
	Basis       string            `json:"basis"`
	BasisLabel  string            `json:"basisLabel"`
	LatestLabel string            `json:"latestLabel"`
	LatestDate  string            `json:"latestDate"`
	Status      string            `json:"status"`
	Tag         string            `json:"tag"`
	Summary     string            `json:"summary"`
	Cards       []QuarterlyCard   `json:"cards"`
	Reports     []QuarterlyReport `json:"reports"`
}

type XRay struct {
	StockMatch
	Quote        StockQuote         `json:"quote"`
	Reports      []AnnualReport     `json:"reports"`
	Drawdown52w  *float64           `json:"drawdown52w"`
	HealthChecks []HealthCheck      `json:"healthChecks"`
	HealthScore  int                `json:"healthScore"`
	HealthGrade  string             `json:"healthGrade"`
	Band         ValuationBand      `json:"band"`
	DCF          DCFBaseline        `json:"dcf"`
	FetchedAt    string             `json:"fetchedAt"`
	Quarterly    *QuarterlyOverview `json:"quarterly"`
}

func ptr(v float64) *float64 { return &v }

// Use up to five fiscal intervals. Skip missing starting years, never
// annualize a turnaround from a loss using a later positive base.
func annualGrowth(reports []AnnualReport, metric func(AnnualReport) *float64) *float64 {
	last := reports[len(reports)-1]
	end := metric(last)
	if end == nil || *end <= 0 {
		return nil
	}
	endDate, _ := time.Parse(time.DateOnly, last.Date)
	for _, r := range reports[:len(reports)-1] {
		startDate, _ := time.Parse(time.DateOnly, r.Date)
		years := math.Round(endDate.Sub(startDate).Hours() / (365.25 * 24))
		start := metric(r)
		if years > 5 || years < 1 || start == nil {
			continue
		}
		if *start <= 0 {
			return nil
		}
		return ptr(100 * (math.Pow(*end / *start, 1/years) - 1))
	}
	return nil
}

// Rates in percentage points. Treat each year's earnings as distributable,
// then add the terminal value at the end of year ten. Keep xrayMath.ts in sync.
func solveReverseDCF(capital, earnings, wacc, multiple float64) *float64 {
	if capital <= 0 || earnings <= 0 || wacc <= -100 || multiple <= 0 {
		return nil
	}
	value := func(g float64) float64 {
		ratio := (100 + g) / (100 + wacc)
		pv, term := 0.0, earnings
		for i := 0; i < 10; i++ {
			term *= ratio
			pv += term
		}
		return pv + term*multiple
	}
	lo, hi := -100.0, 100.0
	for hi < 12800 && value(hi) < capital {
		hi *= 2
	}
	if value(hi) < capital {
		return nil
	}
	for i := 0; i < 80; i++ {
		mid := (lo + hi) / 2
		if value(mid) < capital {
			lo = mid
		} else {
			hi = mid
		}
	}
	return ptr((lo + hi) / 2)
}

func baseline(market string, q StockQuote, reports []AnnualReport) DCFBaseline {
	b := DCFBaseline{Currency: "CNY", HistCagr: annualGrowth(reports, func(r AnnualReport) *float64 { return r.Profit })}
	if market == "us" {
		b.Currency = "USD"
	} else if market == "hk" {
		b.Currency = "HKD"
	}
	if cap := q.MarketCapYi; cap != nil && *cap > 0 {
		b.MarketCap = ptr(*cap * 1e8)
	}
	if profit := reports[len(reports)-1].Profit; profit != nil && *profit > 0 {
		b.BaseEarnings = profit
		if b.MarketCap != nil {
			b.ImpliedGrowth10y = solveReverseDCF(*b.MarketCap, *profit, 9, 15)
		}
	}
	return b
}

// Tencent bars and F10 reports are ascending. Keep the last trade of each
// ISO week, including the incomplete current week. No forward EPS backfill.
func valuation(q StockQuote, reports []AnnualReport, bars []radar.DailyBar) (ValuationBand, *float64) {
	band := ValuationBand{Points: []BandPoint{}}
	if len(bars) == 0 {
		return band, nil
	}
	last, _ := time.Parse(time.DateOnly, bars[len(bars)-1].Date)
	cutoff := last.AddDate(0, 0, -52*7)
	high := 0.0
	lastWeek := 0
	for _, b := range bars {
		date, err := time.Parse(time.DateOnly, b.Date)
		if err != nil || b.Close <= 0 || date.Before(last.AddDate(-3, 0, 0)) {
			continue
		}
		if !date.Before(cutoff) {
			high = max(high, b.High, b.Close)
		}
		year, week := date.ISOWeek()
		key := year*100 + week
		if key == lastWeek {
			band.Points = band.Points[:len(band.Points)-1]
		}
		lastWeek = key
		band.Points = append(band.Points, BandPoint{Date: b.Date, Price: b.Close})
	}
	var drawdown *float64
	if high > 0 {
		drawdown = pct(q.Price, max(high, q.Price))
	}
	var values []float64
	j := 0
	for i := range band.Points {
		p := &band.Points[i]
		for j < len(reports) && reports[j].Date <= p.Date {
			j++
		}
		if j == 0 {
			continue
		}
		if eps := reports[j-1].EPS; eps != nil && *eps > 0 {
			p.PE = ptr(p.Price / *eps)
			values = append(values, *p.PE)
		}
	}
	if len(values) == 0 {
		return band, drawdown
	}
	sort.Float64s(values)
	n := len(values)
	quantile := func(fraction float64) float64 {
		pos := fraction * float64(n-1)
		i := int(pos)
		return values[i] + (pos-float64(i))*(values[min(n-1, i+1)]-values[i])
	}
	low, median, upper := quantile(.2), quantile(.5), quantile(.8)
	band.PEMin, band.PEMax, band.PEMedian = &values[0], &values[n-1], &median
	if pe := q.PETTM; pe != nil && *pe > 0 {
		rank := sort.Search(n, func(i int) bool { return values[i] > *pe })
		band.PEPct = ptr(100 * float64(rank) / float64(n))
	}
	for i := range band.Points {
		p := &band.Points[i]
		if p.PE != nil {
			eps := p.Price / *p.PE
			p.P20, p.P50, p.P80 = ptr(eps*low), ptr(eps*median), ptr(eps*upper)
		}
	}
	return band, drawdown
}

func signal(green, red bool) string {
	if red {
		return "red"
	}
	if green {
		return "green"
	}
	return "amber"
}

func health(x XRay) ([]HealthCheck, int, string) {
	rows := x.Reports
	n := len(rows)
	last := rows[n-1]
	checks := make([]HealthCheck, 0, 10)
	add := func(title, status, verdict string) { checks = append(checks, HealthCheck{title, status, verdict}) }
	na := func(title string) { add(title, "na", "数据不足") }
	const roe = "盈利能力"
	if v := last.ROE; v != nil {
		sum, count := 0.0, 0
		for _, r := range rows[max(0, n-3):] {
			if r.ROE != nil {
				sum += *r.ROE
				count++
			}
		}
		avg := sum / float64(count)
		add(roe, signal(*v >= 15 && avg >= 12, *v < 5 || avg < 5), fmt.Sprintf("ROE %.1f%% · %d 年均值 %.1f%%", *v, count, avg))
	} else {
		na(roe)
	}
	const stability = "盈利稳定性"
	profitable, known := 0, 0
	for _, r := range rows[max(0, n-5):] {
		if r.Profit != nil {
			known++
			if *r.Profit > 0 {
				profitable++
			}
		}
	}
	if known == 0 {
		na(stability)
	} else {
		add(stability, signal(profitable == 5, known-profitable >= 2 || last.Profit != nil && *last.Profit <= 0), fmt.Sprintf("近 %d 期有 %d 期盈利", known, profitable))
	}
	growth := func(title string, cagr, yoy, current *float64) {
		if current != nil && *current <= 0 {
			add(title, "red", "最新年度为零或负值")
			return
		}
		if cagr == nil && yoy == nil {
			na(title)
			return
		}
		var parts []string
		if cagr != nil {
			parts = append(parts, fmt.Sprintf("复合 %+.1f%%", *cagr))
		}
		if yoy != nil {
			parts = append(parts, fmt.Sprintf("同比 %+.1f%%", *yoy))
		}
		add(title, signal(cagr != nil && *cagr >= 8 && yoy != nil && *yoy >= 5, cagr != nil && *cagr < 0 || yoy != nil && *yoy < -10), strings.Join(parts, " · "))
	}
	growth("营收成长性", annualGrowth(rows, func(r AnnualReport) *float64 { return r.Revenue }), last.RevenueYoY, last.Revenue)
	growth("利润成长性", x.DCF.HistCagr, last.ProfitYoY, last.Profit)
	const cash = "利润含金量"
	if v := last.OCFToProfit; v != nil {
		add(cash, signal(*v >= 1, *v < .6), fmt.Sprintf("经营现金流约为净利润的 %.2f 倍", *v))
	} else {
		na(cash)
	}
	const gross = "毛利率护城河"
	if v := last.GrossMargin; v != nil {
		text := fmt.Sprintf("毛利率 %.1f%%", *v)
		change := 0.0
		if n >= 3 && rows[n-3].GrossMargin != nil {
			change = *v - *rows[n-3].GrossMargin
			text += fmt.Sprintf(" · 三年 %+.1f 点", change)
		}
		add(gross, signal(*v >= 35 && change >= -2, *v < 10 || change < -5), text)
	} else {
		na(gross)
	}
	const net = "净利率效率"
	if v := last.NetMargin; v != nil {
		add(net, signal(*v >= 15, *v < 5), fmt.Sprintf("净利率 %.1f%%", *v))
	} else {
		na(net)
	}
	const debt = "资产负债率安全垫"
	if v := last.DebtRatio; v != nil {
		financial := strings.Contains(x.Name, "银行") || strings.Contains(x.Name, "保险") || strings.Contains(x.Name, "证券") || (*v >= 85 && last.GrossMargin == nil && last.NetMargin != nil && *last.NetMargin > 0)
		if financial {
			add(debt, "na", fmt.Sprintf("%.1f%% · 金融行业特征，宜与同业比较", *v))
		} else {
			add(debt, signal(*v <= 50, *v >= 75), fmt.Sprintf("资产负债率 %.1f%%", *v))
		}
	} else {
		na(debt)
	}
	const valuationLevel = "市盈率历史水位"
	if v := x.Band.PEPct; v != nil {
		add(valuationLevel, signal(*v <= 40, *v >= 80), fmt.Sprintf("近三年 PE 分位 %.1f%%", *v))
	} else {
		na(valuationLevel)
	}
	const position = "距 52 周高点位置"
	if v := x.Drawdown52w; v != nil {
		add(position, signal(*v >= -15, *v < -35), fmt.Sprintf("较高点回撤 %.1f%%", math.Abs(*v)))
	} else {
		na(position)
	}
	points, total := 0, 0
	for _, c := range checks {
		switch c.Status {
		case "green":
			points += 2
		case "amber":
			points++
		case "na":
			continue
		}
		total += 2
	}
	score := int(math.Round(100 * float64(points) / float64(max(total, 1))))
	grade := "存在分歧"
	switch {
	case total < 10: // Too little evidence for a strong grade.
	case score >= 85:
		grade = "优等白马"
	case score >= 65:
		grade = "质地稳健"
	case score < 45:
		grade = "风险警示"
	}
	return checks, score, grade
}

func buildQuarterly(data QuarterlyData, annual []AnnualReport) *QuarterlyOverview {
	q := &QuarterlyOverview{
		Basis: data.Basis, Status: "na", Tag: "暂无数据", Summary: "暂无该标的的近期季报数据，可参考下方多年年报趋势。",
		Cards: []QuarterlyCard{}, Reports: []QuarterlyReport{},
	}
	period, unit := "单季", "季"
	switch data.Basis {
	case "cumulative":
		q.BasisLabel, period, unit = "港股累计口径", "报告期", "期"
	case "semiannual":
		q.BasisLabel, period, unit = "半年报口径", "报告期", "期"
	default:
		q.Basis, q.BasisLabel = "single", "单季口径"
	}
	rows := data.Reports
	n := len(rows)
	if n == 0 {
		return q
	}
	last := rows[n-1]
	q.LatestLabel, q.LatestDate, q.Reports = last.ReportName, last.Date, rows
	var year AnnualReport
	if len(annual) > 0 {
		year = annual[len(annual)-1]
	}
	sales := quarterlyGrowth("卖货增速", "最新"+period+"营收同比", last.RevenueYoY, year.RevenueYoY)
	earnings := quarterlyGrowth("赚钱增速", "最新"+period+"利润同比", last.ProfitYoY, year.ProfitYoY)
	if last.Profit != nil && *last.Profit <= 0 {
		earnings.Status, earnings.Value, earnings.Detail = "red", "当期亏损", "本期没有赚到钱，需留意后续能否恢复盈利。"
	} else if last.RevenueYoY != nil && *last.RevenueYoY > 0 && last.ProfitYoY != nil && *last.ProfitYoY < 0 {
		earnings.Detail = "卖得多却赚得少，留意成本和费用的变化。"
	}
	q.Cards = []QuarterlyCard{sales, earnings, quarterlyRhythm(rows[max(0, n-4):], unit), quarterlyEfficiency(rows, q.Basis)}
	q.Status, q.Tag, q.Summary = quarterlyDiagnosis(rows)
	return q
}

func quarterlyDiagnosis(rows []QuarterlyReport) (status, tag, summary string) {
	last := rows[len(rows)-1]
	var prev QuarterlyReport
	if len(rows) > 1 {
		prev = rows[len(rows)-2]
	}
	r, p := last.RevenueYoY, last.ProfitYoY
	prefix := "最新一期"
	if last.ReportName != "" {
		prefix = fmt.Sprintf("最新一期（%s）", last.ReportName)
	}
	metrics := ""
	switch {
	case r != nil && p != nil:
		metrics = fmt.Sprintf("营收同比 %+.1f%%、净利润同比 %+.1f%%，", *r, *p)
	case p != nil:
		metrics = fmt.Sprintf("净利润同比 %+.1f%%，", *p)
	case r != nil:
		metrics = fmt.Sprintf("营收同比 %+.1f%%，", *r)
	}
	switch {
	case last.Profit != nil && *last.Profit <= 0:
		return "red", "业绩承压", prefix + "出现亏损，暂时没有赚到钱，接下来重点关注何时恢复盈利。"
	case p == nil:
		return "na", "有待观察", prefix + "缺少利润同比数据，暂时难以判断赚钱势头。"
	case *p < 0 && prev.ProfitYoY != nil && *prev.ProfitYoY < 0:
		return "red", "业绩承压", prefix + metrics + "最近两期利润都低于去年同期，盈利尚未回暖。"
	case *p <= 0 && r != nil && *r > 0:
		return "amber", "增收不增利", prefix + metrics + "东西卖得更多但赚得更少，建议留意成本、降价或费用变化。"
	case *p < 0:
		return "red", "业绩承压", prefix + metrics + "净利润低于去年同期，需观察下一期能否止跌。"
	case *p > 0 && prev.ProfitYoY != nil && *prev.ProfitYoY <= 0:
		return "green", "企稳回暖", prefix + metrics + "上期下滑后本期重新转正，有企稳回暖迹象，可观察后续能否延续。"
	case r == nil || *r <= 0 || *p == 0:
		return "amber", "有待观察", prefix + metrics + "营收与利润尚未同步向上，建议结合下期财报继续观察。"
	case *p >= 20 && *r >= 20:
		return "green", "势头向好", prefix + metrics + "营收和利润保持高速增长，生意扩张与赚钱势头都很强劲。"
	case prev.ProfitYoY != nil && prev.RevenueYoY != nil && *prev.ProfitYoY-*p >= 2 && *r < *prev.RevenueYoY:
		return "amber", "增速放缓", prefix + metrics + "收入和利润仍在增长，但扩张速度都比上一期有所放缓。"
	case *p >= 10 && *r >= 10:
		return "green", "势头向好", prefix + metrics + "营收和利润双双保持两位数增长，生意越做越大、赚得也更多。"
	default:
		return "green", "稳健增长", prefix + metrics + "收入与净利润均较去年同期稳步提升。"
	}
}

func quarterlyGrowth(title, subtitle string, rate, annual *float64) QuarterlyCard {
	c := QuarterlyCard{Title: title, Subtitle: subtitle, Status: "na", Value: "—", Detail: "本期缺少同比数据。"}
	if rate == nil {
		return c
	}
	c.Status, c.Value = signal(*rate > 0, *rate < 0), fmt.Sprintf("%+.1f%%", *rate)
	c.Detail = "暂无完整年度增速可对比。"
	if annual != nil {
		c.Detail = fmt.Sprintf("最新年报同比 %+.1f%%，%s。", *annual, rateChange(*rate-*annual, "本期增速"))
	}
	return c
}

func rateChange(delta float64, subject string) string {
	if math.Abs(delta) < .05 {
		return subject + "基本持平"
	}
	if delta < 0 {
		return fmt.Sprintf("%s下降 %.1f 个百分点", subject, -delta)
	}
	return fmt.Sprintf("%s提高 %.1f 个百分点", subject, delta)
}

func quarterlyRhythm(rows []QuarterlyReport, unit string) QuarterlyCard {
	c := QuarterlyCard{Title: "近期节奏", Subtitle: "近 4 " + unit + "增长次数", Status: "na", Value: "—", Detail: "暂无利润同比数据。"}
	positive, known, streak := 0, 0, 0
	last := rows[len(rows)-1].ProfitYoY
	for _, row := range rows {
		v := row.ProfitYoY
		if v == nil {
			streak = 0
			continue
		}
		known++
		if *v > 0 {
			positive++
		}
		if last != nil && (*last > 0 && *v > 0 || *last < 0 && *v < 0) {
			streak++
		} else {
			streak = 0
		}
	}
	if known == 0 {
		return c
	}
	c.Value = fmt.Sprintf("%d / %d", positive, known)
	c.Status = signal(positive*2 > known, positive == 0 && last != nil && *last < 0)
	c.Detail = fmt.Sprintf("有数据的 %d %s中，%d %s利润同比增长。", known, unit, positive, unit)
	if streak >= 2 {
		direction := "增长"
		if *last < 0 {
			direction, c.Status = "下滑", "red"
		}
		c.Detail = fmt.Sprintf("利润同比连续 %d %s%s。", streak, unit, direction)
	}
	return c
}

func quarterlyEfficiency(rows []QuarterlyReport, basis string) QuarterlyCard {
	c := QuarterlyCard{Title: "赚钱效率", Subtitle: "毛利率与净利率", Status: "na", Value: "—", Detail: "本期缺少利润率数据。"}
	n := len(rows)
	last := rows[n-1]
	label, margin := "毛利率", func(r QuarterlyReport) *float64 { return r.GrossMargin }
	if last.GrossMargin == nil {
		label, margin = "净利率", func(r QuarterlyReport) *float64 { return r.NetMargin }
	}
	v := margin(last)
	if v == nil {
		return c
	}
	c.Value, c.Detail = fmt.Sprintf("%s %.1f%%", label, *v), "暂无可比数据"
	lag := 4
	if basis == "semiannual" {
		lag = 2
	}
	var prior *float64
	comparison := "比去年同期"
	if n > lag {
		candidate := rows[n-1-lag]
		// Missing disclosures can shift the index. Allow for 52/53-week
		// fiscal years, but don't label a different quarter as last year's.
		end, endErr := time.Parse(time.DateOnly, last.Date)
		start, startErr := time.Parse(time.DateOnly, candidate.Date)
		if endErr != nil || startErr != nil || math.Abs(end.Sub(start).Hours()/24-365) <= 14 {
			prior = margin(candidate)
		}
	}
	if prior == nil && n > 1 {
		prior, comparison = margin(rows[n-2]), "比上期"
	}
	if prior != nil {
		delta := *v - *prior
		c.Status, c.Detail = signal(delta >= -.5 && *v > 0, delta <= -3 || *v <= 0), rateChange(delta, comparison)
	} else if *v <= 0 {
		c.Status = "red"
	}
	if last.GrossMargin != nil && last.NetMargin != nil {
		c.Detail += fmt.Sprintf("，净利率 %.1f%%", *last.NetMargin)
	}
	c.Detail += "。"
	return c
}
