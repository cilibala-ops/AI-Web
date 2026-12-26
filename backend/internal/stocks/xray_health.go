package stocks

import (
	"fmt"
	"math"
	"strings"
)

func clampLerp(v, zero, full float64) float64 {
	return 10 * max(0, min(1, (v-zero)/(full-zero)))
}

func health(x *XRay) {
	rows := x.Reports
	n := len(rows)
	last := rows[n-1]
	checks := make([]HealthCheck, 0, 10)
	var sumScores float64
	validCount := 0
	add := func(title, status, verdict string, score float64) {
		checks = append(checks, HealthCheck{title, status, verdict})
		if status != "na" {
			sumScores += score
			validCount++
		}
	}
	na := func(title string) { add(title, "na", "数据不足", 0) }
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
		status := signal(*v >= 15 && avg >= 12, *v < 5 || avg < 5)
		score := min(clampLerp(*v, 0, 18), clampLerp(avg, 0, 15))
		text := fmt.Sprintf("ROE %.1f%% · %d 年均值 %.1f%%", *v, count, avg)
		if last.ROIC != nil {
			text += fmt.Sprintf(" · 资本回报 %.1f%%", *last.ROIC)
			if *v >= 15 && *last.ROIC < 7 && last.DebtRatio != nil && *last.DebtRatio >= 60 {
				if status == "green" {
					status = "amber"
				}
				score = min(score, 5.5)
				text += "（高回报较多依赖负债杠杆）"
			}
		}
		add(roe, status, text, score)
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
		score := clampLerp(float64(profitable), 0, 5)
		if last.Profit != nil && *last.Profit <= 0 {
			score = 0
		}
		add(stability, signal(profitable == 5, known-profitable >= 2 || last.Profit != nil && *last.Profit <= 0), fmt.Sprintf("近 %d 期有 %d 期盈利", known, profitable), score)
	}
	growth := func(title string, cagr, yoy, current *float64) {
		if current != nil && *current <= 0 {
			add(title, "red", "最新年度为零或负值", 0)
			return
		}
		if cagr == nil && yoy == nil {
			na(title)
			return
		}
		score := 10.0
		var parts []string
		if cagr != nil {
			score = clampLerp(*cagr, -5, 10)
			parts = append(parts, fmt.Sprintf("复合 %+.1f%%", *cagr))
		}
		if yoy != nil {
			score = min(score, clampLerp(*yoy, -20, 10))
			parts = append(parts, fmt.Sprintf("同比 %+.1f%%", *yoy))
		}
		add(title, signal(cagr != nil && *cagr >= 8 && yoy != nil && *yoy >= 5, cagr != nil && *cagr < 0 || yoy != nil && *yoy < -10), strings.Join(parts, " · "), score)
	}
	growth("营收成长性", annualGrowth(rows, func(r AnnualReport) *float64 { return r.Revenue }), last.RevenueYoY, last.Revenue)
	growth("利润成长性", x.DCF.HistCagr, last.ProfitYoY, last.Profit)
	const cash = "利润含金量"
	cashStatus, cashScore, cashText := "na", 0.0, "经营现金流数据不足"
	if v := last.OCFToProfit; v != nil {
		cashStatus, cashScore = signal(*v >= 1, *v < .6), clampLerp(*v, .2, 1.2)
		cashText = fmt.Sprintf("经营现金流约为净利润的 %.2f 倍", *v)
	}
	if adj := last.AdjustedProfit; adj != nil && last.Profit != nil && *last.Profit > 0 {
		share := *adj / *last.Profit
		if share < .6 {
			if cashStatus == "na" {
				cashScore = clampLerp(share, 0, 1)
			}
			if *adj <= 0 {
				cashStatus, cashScore = "red", min(cashScore, 1.5)
				cashText += " · 扣非亏损，依赖非经常损益"
			} else {
				if cashStatus != "red" {
					cashStatus = "amber"
				}
				cashScore = min(cashScore, 5)
				cashText += fmt.Sprintf(" · 主业扣非仅占 %.0f%%", share*100)
			}
		}
	}
	add(cash, cashStatus, cashText, cashScore)
	const gross = "毛利率护城河"
	if v := last.GrossMargin; v != nil {
		text := fmt.Sprintf("毛利率 %.1f%%", *v)
		change := 0.0
		if n >= 3 && rows[n-3].GrossMargin != nil {
			change = *v - *rows[n-3].GrossMargin
			text += fmt.Sprintf(" · 三年 %+.1f 点", change)
		}
		add(gross, signal(*v >= 35 && change >= -2, *v < 10 || change < -5), text, min(clampLerp(*v, 5, 40), clampLerp(change, -8, -1)))
	} else {
		na(gross)
	}
	const net = "净利率效率"
	if v := last.NetMargin; v != nil {
		add(net, signal(*v >= 15, *v < 5), fmt.Sprintf("净利率 %.1f%%", *v), clampLerp(*v, 0, 18))
	} else {
		na(net)
	}
	const debt = "资产负债率安全垫"
	if v := last.DebtRatio; v != nil {
		financial := strings.Contains(x.Name, "银行") || strings.Contains(x.Name, "保险") || strings.Contains(x.Name, "证券") || (*v >= 85 && last.GrossMargin == nil && last.NetMargin != nil && *last.NetMargin > 0)
		if financial {
			add(debt, "na", fmt.Sprintf("%.1f%% · 金融行业特征，宜与同业比较", *v), 0)
		} else {
			add(debt, signal(*v <= 50, *v >= 75), fmt.Sprintf("资产负债率 %.1f%%", *v), clampLerp(*v, 90, 40))
		}
	} else {
		na(debt)
	}
	const valuationLevel = "市盈率历史水位"
	if v := x.Band.PEPct; v != nil {
		add(valuationLevel, signal(*v <= 40, *v >= 80), fmt.Sprintf("近三年 PE 分位 %.1f%%", *v), clampLerp(*v, 95, 35))
	} else {
		na(valuationLevel)
	}
	const position = "距 52 周高点位置"
	if v := x.Drawdown52w; v != nil {
		add(position, signal(*v >= -15, *v < -35), fmt.Sprintf("较高点回撤 %.1f%%", math.Abs(*v)), clampLerp(*v, -45, -12))
	} else {
		na(position)
	}
	x.HealthChecks = checks
	x.HealthBaseScore = int(math.Round(100 * sumScores / (10 * float64(max(validCount, 1)))))
	x.HealthPenalty, x.HealthPenaltyNote = quarterlyPenalty(last, x.Quarterly)
	x.HealthScore = max(0, x.HealthBaseScore+x.HealthPenalty)
	x.HealthGrade = "存在分歧"
	switch {
	case validCount < 5:
	case x.HealthScore >= 85 && x.HealthPenalty > -8:
		x.HealthGrade = "优等白马"
	case x.HealthScore >= 65:
		x.HealthGrade = "质地稳健"
	case x.HealthScore < 45:
		x.HealthGrade = "风险警示"
	}
}

func quarterlyPenalty(annual AnnualReport, q *QuarterlyOverview) (int, string) {
	if annual.Profit == nil || *annual.Profit <= 0 || q == nil || len(q.Reports) == 0 {
		return 0, ""
	}
	n := len(q.Reports)
	last := q.Reports[n-1]
	if last.Profit != nil && *last.Profit <= 0 {
		return -10, "最新季报出现亏损，总分已下调 10 分"
	}
	if yoy := last.ProfitYoY; yoy != nil && *yoy <= -15 {
		if n >= 2 && q.Reports[n-2].ProfitYoY != nil && *q.Reports[n-2].ProfitYoY <= -15 {
			return -8, "近两期季报利润连续明显下滑，总分已下调 8 分"
		}
		if *yoy <= -25 {
			return -6, "最新季报利润同比下滑较大，总分已下调 6 分"
		}
	}
	return 0, ""
}
