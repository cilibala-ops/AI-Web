package stocks

import (
	"math"
	"sort"
	"strings"
	"time"
)

type checkpoint struct {
	date, effective string
	value           float64
	rolling         bool
}

func effectiveDate(date, notice string) string {
	return max(date, notice)
}

func addDays(date string, days int) string {
	t, err := time.Parse(time.DateOnly, date)
	if err != nil {
		return date
	}
	return t.AddDate(0, 0, days).Format(time.DateOnly)
}

// CN quarterly feed omits NOTICE_DATE even though CN annual feed provides it,
// and Q4 single-quarter figures are only disclosed inside the annual report.
func quarterEffectiveDate(market string, q QuarterlyReport, annualNotice map[string]string, hasAnnualNotice bool) string {
	if q.NoticeDate != "" {
		return effectiveDate(q.Date, q.NoticeDate)
	}
	if !hasAnnualNotice || (market != "sh" && market != "sz" && market != "hk") {
		return q.Date
	}
	if notice := annualNotice[q.Date]; notice != "" {
		return effectiveDate(q.Date, notice)
	}
	switch {
	case strings.HasSuffix(q.Date, "-12-31"):
		return addDays(q.Date, 90)
	case strings.HasSuffix(q.Date, "-06-30"):
		return addDays(q.Date, 50)
	default:
		return addDays(q.Date, 28)
	}
}

// Late publication of an older period must never move the active period backwards.
func chronological(points []checkpoint) []checkpoint {
	sort.SliceStable(points, func(i, j int) bool { return points[i].effective < points[j].effective })
	out := points[:0]
	for _, p := range points {
		if len(out) > 0 && p.date < out[len(out)-1].date {
			continue
		}
		out = append(out, p)
	}
	return out
}

func daysBetween(later, earlier string) int {
	a, _ := time.Parse(time.DateOnly, later)
	b, _ := time.Parse(time.DateOnly, earlier)
	return int(a.Sub(b) / (24 * time.Hour))
}

func profitHistory(market string, annual []AnnualReport, quarterly QuarterlyData, fxScale float64) []checkpoint {
	var points []checkpoint
	annualNotice := make(map[string]string, len(annual))
	hasAnnualNotice := false
	for _, a := range annual {
		if a.NoticeDate != "" {
			annualNotice[a.Date] = a.NoticeDate
			hasAnnualNotice = true
		}
		if a.Profit != nil {
			points = append(points, checkpoint{a.Date, effectiveDate(a.Date, a.NoticeDate), *a.Profit * fxScale, false})
		}
	}
	rows := quarterly.History
	if len(rows) == 0 {
		rows = quarterly.Reports
	}
	for i, q := range rows {
		if q.Profit == nil {
			continue
		}
		effective := quarterEffectiveDate(market, q, annualNotice, hasAnnualNotice)
		var profit float64
		switch {
		case quarterly.Basis == "single" || quarterly.Basis == "" && market != "hk":
			if i < 3 {
				continue
			}
			if span := daysBetween(q.Date, rows[i-3].Date); span < 240 || span > 410 {
				continue
			}
			complete := true
			for j := i - 3; j <= i; j++ {
				r := rows[j]
				if r.Profit == nil || j > i-3 && daysBetween(r.Date, rows[j-1].Date) > 135 {
					complete = false
					break
				}
				profit += *r.Profit
				effective = max(effective, quarterEffectiveDate(market, r, annualNotice, hasAnnualNotice))
			}
			if !complete {
				continue
			}
		default:
			if q.IsAnnual || strings.HasSuffix(q.ReportName, "年报") || strings.HasSuffix(q.FiscalLabel, "年报") {
				continue
			}
			j := sort.Search(len(annual), func(j int) bool { return annual[j].Date >= q.Date })
			if j == 0 || j < len(annual) && annual[j].Date == q.Date {
				continue
			}
			a := annual[j-1]
			if gap := daysBetween(q.Date, a.Date); gap <= 0 || gap > 310 || a.Profit == nil {
				continue
			}
			var prev QuarterlyReport
			for _, r := range rows[:i] {
				if d := daysBetween(q.Date, r.Date); d >= 340 && d <= 390 {
					prev = r
					break
				}
			}
			if prev.Profit == nil {
				continue
			}
			profit = *q.Profit + *a.Profit - *prev.Profit
			effective = max(effective, effectiveDate(a.Date, a.NoticeDate), quarterEffectiveDate(market, prev, annualNotice, hasAnnualNotice))
		}
		points = append(points, checkpoint{q.Date, effective, profit * fxScale, true})
	}
	return chronological(points)
}

// Inverse of the linearly interpolated quantiles. Ties share their mid-rank.
func percentile(values []float64, v float64) float64 {
	n := len(values)
	if v < values[0] {
		return 0
	}
	if v > values[n-1] {
		return 100
	}
	if n == 1 {
		return 50
	}
	i := sort.SearchFloat64s(values, v)
	var rank float64
	if values[i] == v {
		end := sort.Search(n, func(k int) bool { return values[k] > v })
		rank = float64(i+end-1) / 2
	} else {
		rank = float64(i-1) + (v-values[i-1])/(values[i]-values[i-1])
	}
	return 100 * rank / float64(n-1)
}

// Use actual fiscal gaps for the log-linear trend. Only replace an endpoint
// CAGR when an unusually small starting year materially inflates it.
func profitGrowth(rows []AnnualReport) *float64 {
	endpoint := annualGrowth(rows, func(r AnnualReport) *float64 { return r.Profit })
	if endpoint == nil {
		return nil
	}
	last := rows[len(rows)-1].Date
	var profits []float64
	var sx, sy, sxx, sxy float64
	for _, r := range rows {
		x := -math.Round(float64(daysBetween(last, r.Date)) / 365.25)
		if x < -5 || r.Profit == nil || *r.Profit <= 0 {
			continue
		}
		profits = append(profits, *r.Profit)
		y := math.Log(*r.Profit)
		sx += x
		sy += y
		sxx += x * x
		sxy += x * y
	}
	if len(profits) < 3 {
		return endpoint
	}
	start := profits[0]
	sort.Float64s(profits)
	n := len(profits)
	median := (profits[(n-1)/2] + profits[n/2]) / 2
	count := float64(n)
	denom := count*sxx - sx*sx
	if start < .25*median && denom > 0 {
		trend := 100 * math.Expm1((count*sxy-sx*sy)/denom)
		if *endpoint-trend > 15 {
			return &trend
		}
	}
	return endpoint
}
