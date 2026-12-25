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

type XRay struct {
	StockMatch
	Quote        StockQuote     `json:"quote"`
	Reports      []AnnualReport `json:"reports"`
	Drawdown52w  *float64       `json:"drawdown52w"`
	HealthChecks []HealthCheck  `json:"healthChecks"`
	HealthScore  int            `json:"healthScore"`
	HealthGrade  string         `json:"healthGrade"`
	Band         ValuationBand  `json:"band"`
	DCF          DCFBaseline    `json:"dcf"`
	FetchedAt    string         `json:"fetchedAt"`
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
