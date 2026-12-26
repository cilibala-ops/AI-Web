package radar

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

type basketStock struct {
	code, name string
	weight     float64
}

// Relative size tiers, independent of quote availability and trading currency.
var hkTechBasket = []basketStock{
	{"hk00700", "腾讯控股", 40}, {"hk09988", "阿里巴巴", 24}, {"hk03690", "美团", 8}, {"hk01810", "小米集团", 12},
	{"hk09618", "京东集团", 5}, {"hk09999", "网易", 8}, {"hk01024", "快手", 3}, {"hk09888", "百度集团", 4},
	{"hk02015", "理想汽车", 3}, {"hk09868", "小鹏汽车", 2}, {"hk00981", "中芯国际", 6}, {"hk01211", "比亚迪股份", 12},
	{"hk00268", "金蝶国际", 1}, {"hk02382", "舜宇光学", 1}, {"hk00772", "阅文集团", 1}, {"hk06618", "京东健康", 2},
}

var usMegaBasket = []basketStock{
	{"usNVDA.OQ", "英伟达", 40}, {"usAAPL.OQ", "苹果", 35}, {"usMSFT.OQ", "微软", 35}, {"usAMZN.OQ", "亚马逊", 24},
	{"usGOOG.OQ", "谷歌", 30}, {"usMETA.OQ", "脸书母公司", 18}, {"usTSLA.OQ", "特斯拉", 12}, {"usAVGO.OQ", "博通", 16},
	{"usTSM.N", "台积电", 14}, {"usAMD.OQ", "超威半导体", 4}, {"usNFLX.OQ", "奈飞", 5}, {"usORCL.N", "甲骨文", 6},
	{"usCRM.N", "赛富时", 3}, {"usPLTR.OQ", "帕兰提尔", 4}, {"usMU.OQ", "美光科技", 3}, {"usPDD.OQ", "拼多多", 2},
	{"usBABA.N", "阿里巴巴美股", 4}, {"usJPM.N", "摩根大通", 8},
}

func quoteHeatmap(basket []basketStock, quotes map[string]RealtimeQuote, group string) []HeatmapItem {
	out := make([]HeatmapItem, 0, len(basket))
	for _, stock := range basket {
		q, ok := quotes[stock.code]
		if !ok && strings.HasPrefix(stock.code, "us") {
			// Tencent may normalize the exchange suffix in its variable name.
			q, ok = quotes[strings.ReplaceAll(stock.code, ".", "_")]
			if !ok {
				ticker, _, _ := strings.Cut(stock.code, ".")
				q = quotes[ticker]
			}
		}
		if q.Price > 0 && q.Prev > 0 {
			out = append(out, HeatmapItem{Code: stock.code, Name: stock.name, Group: group, Weight: stock.weight,
				Price: q.Price, Chg: round2((q.Price/q.Prev - 1) * 100)})
		}
	}
	return out
}

func rankNumber(s string) *float64 {
	n, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil || math.IsNaN(n) || math.IsInf(n, 0) {
		return nil
	}
	return &n
}

func industryItem(r TencentIndustryRow) (HeatmapItem, error) {
	a, b, _ := strings.Cut(r.Advances, "/")
	up, e1 := strconv.Atoi(a)
	total, e2 := strconv.Atoi(b)
	chg, turn, capYi := rankNumber(r.ZDF), rankNumber(r.Turnover), rankNumber(r.MarketCap)
	if r.Code == "" || r.Name == "" || e1 != nil || e2 != nil || up < 0 || total < up || chg == nil || turn == nil || *turn < 0 || capYi == nil || *capYi < 0 {
		return HeatmapItem{}, fmt.Errorf("行业数据不完整：%s", r.Name)
	}
	flow := rankNumber(r.NetInflow)
	if flow != nil {
		*flow = round4(*flow / 1e4)
	}
	return HeatmapItem{
		Code: r.Code, Name: r.Name, Group: "申万行业", Chg: *chg, Chg5: rankNumber(r.ZDF5), Chg20: rankNumber(r.ZDF20),
		TurnoverYi: *turn / 1e4, MktCapYi: *capYi, NetInflowYi: flow, Weight: *turn / 1e4,
		UpCount: up, TotalCount: total, LeaderCode: r.Leader.Code, LeaderName: r.Leader.Name, LeaderChg: rankNumber(r.Leader.ZDF),
	}, nil
}

func limitThreshold(r TencentRankRow) float64 {
	code := strings.TrimLeft(r.Code, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ")
	kind := strings.ToUpper(r.StockType)
	switch {
	case strings.Contains(strings.ToUpper(r.Name), "ST") || strings.HasSuffix(kind, "-ST") || kind == "ST":
		return 4.8
	case strings.HasPrefix(code, "30") || strings.HasPrefix(code, "688") || strings.Contains(kind, "CYB") || strings.Contains(kind, "KCB"):
		return 19.5
	case strings.HasPrefix(code, "8") || strings.HasPrefix(code, "4") || strings.HasPrefix(code, "92"):
		return 29.5
	default:
		return 9.8
	}
}

func rankCounts(rows []TencentRankRow, sign float64) (limits, strong int) {
	for _, r := range rows {
		chg := rankNumber(r.ZDF)
		if chg == nil {
			continue
		}
		move := sign * (*chg)
		if move >= limitThreshold(r) {
			limits++
		}
		if move >= 5 {
			strong++
		}
	}
	return
}

const breadthDays = 120

// Each stock's moving averages use its own trading sessions. Align eligible
// observations by actual date so suspensions cannot shift another stock's data.
func ComputeBreadthHistory(series [][]DailyBar) []SentimentBreadthPt {
	type counts struct{ n, short, mid, long int }
	byDate := map[string]counts{}
	for _, bars := range series {
		for i := max(249, len(bars)-breadthDays); i < len(bars); i++ {
			b := bars[i]
			c := byDate[b.Date]
			c.n++
			if v, _ := sma(bars, 20, i); b.Close > v {
				c.short++
			}
			if v, _ := sma(bars, 60, i); b.Close > v {
				c.mid++
			}
			if v, _ := sma(bars, 250, i); b.Close > v {
				c.long++
			}
			byDate[b.Date] = c
		}
	}
	dates := make([]string, 0, len(byDate))
	for date := range byDate {
		dates = append(dates, date)
	}
	sort.Strings(dates)
	dates = dates[max(0, len(dates)-breadthDays):]
	history := make([]SentimentBreadthPt, 0, len(dates))
	for _, d := range dates {
		c := byDate[d]
		pct := func(n int) float64 { return round2(100 * float64(n) / float64(c.n)) }
		history = append(history, SentimentBreadthPt{D: d, MA20: pct(c.short), MA60: pct(c.mid), MA250: pct(c.long)})
	}
	return history
}

func sentimentZone(score int) string {
	switch {
	case score < 20:
		return "极度冰点"
	case score < 40:
		return "偏冷分歧"
	case score < 60:
		return "温和中性"
	case score < 80:
		return "活跃偏暖"
	default:
		return "情绪过热"
	}
}

func sentimentVerdict(o SentimentOverview) string {
	switch {
	case o.Divergence <= -0.5 && o.MedianChg < 0 && o.HS300Chg >= 0:
		return "权重护盘、中小盘承压"
	case o.UpRatio >= 70 && o.MedianChg > 0:
		return "全市场普涨"
	case o.UpRatio <= 30 && o.MedianChg < 0:
		return "全市场普跌"
	case o.Divergence >= 0.5:
		return "多数个股跑赢沪深300"
	case o.Divergence <= -0.5:
		return "多数个股跑输沪深300"
	default:
		return "个股中位数与指数走势接近"
	}
}

func ComputeSentimentSnapshot(industries []TencentIndustryRow, topGainers, bottomLosers, medianRows []TencentRankRow,
	hs300Quote RealtimeQuote, hkQuotes, usQuotes map[string]RealtimeQuote, breadthSeries []SentimentBreadthPt, now time.Time) (*SentimentSnapshot, error) {
	in := sentimentInputs{industries: industries, gainers: topGainers, losers: bottomLosers, median: medianRows}
	return computeSentimentSnapshot(in, hs300Quote, hkQuotes, usQuotes, breadthSeries, now)
}

func computeSentimentSnapshot(in sentimentInputs, hs300Quote RealtimeQuote, hkQuotes, usQuotes map[string]RealtimeQuote,
	breadthSeries []SentimentBreadthPt, now time.Time) (*SentimentSnapshot, error) {
	if hs300Quote.Price <= 0 || hs300Quote.Prev <= 0 || len(in.gainers) == 0 || len(in.losers) == 0 || len(in.median) == 0 {
		return nil, fmt.Errorf("缺少沪深300行情或全市场排行")
	}
	snap := &SentimentSnapshot{At: hs300Quote.Date, SnapAt: bjNow(now).Format("2006-01-02 15:04"),
		HKTech: quoteHeatmap(hkTechBasket, hkQuotes, "港股科技"), USMega: quoteHeatmap(usMegaBasket, usQuotes, "美股权重"),
		BreadthHistory: breadthSeries}
	if snap.At == "" {
		snap.At = bjNow(now).Format("2006-01-02")
	}
	o := &snap.Overview
	for _, r := range in.industries {
		item, err := industryItem(r)
		if err != nil {
			return nil, err
		}
		snap.Industries = append(snap.Industries, item)
		o.TotalCount += item.TotalCount
		o.UpCount += item.UpCount
		o.TurnoverYi += item.TurnoverYi
	}
	if o.TotalCount == 0 {
		return nil, fmt.Errorf("行业成分股家数为空")
	}
	o.TurnoverYi = round2(o.TurnoverYi)
	o.DownCount = o.TotalCount - o.UpCount
	o.UpRatio = round2(100 * float64(o.UpCount) / float64(o.TotalCount))
	o.LimitUp, o.StrongUp = rankCounts(in.gainers, 1)
	o.LimitDown, o.DeepDown = rankCounts(in.losers, -1)
	o.StrongUp = max(o.StrongUp, in.strongUp)
	o.DeepDown = max(o.DeepDown, in.deepDown)
	for _, r := range in.median {
		chg := rankNumber(r.ZDF)
		if chg == nil {
			return nil, fmt.Errorf("涨跌幅中位数无效")
		}
		o.MedianChg += *chg
	}
	o.MedianChg = round3(o.MedianChg / float64(len(in.median)))
	o.HS300Chg = round2(100 * (hs300Quote.Price/hs300Quote.Prev - 1))
	o.Divergence = round3(o.MedianChg - o.HS300Chg)
	o.BreadthZone = "等待同步"
	breadth := 50.0
	if n := len(breadthSeries); n > 0 {
		last := breadthSeries[n-1]
		o.MA20Pct, o.MA60Pct, o.MA250Pct = last.MA20, last.MA60, last.MA250
		breadth = (last.MA20 + last.MA60 + last.MA250) / 3
		o.BreadthZone = sentimentZone(int(math.Round(breadth)))
	} else {
		snap.BreadthHistory = []SentimentBreadthPt{}
	}
	// Scale each input to 0..100. The median saturates at ±3 percentage
	// points. A balanced or empty tail contributes a neutral 50.
	balance := func(up, down int) float64 {
		if up+down == 0 {
			return 50
		}
		return 100 * float64(up) / float64(up+down)
	}
	medianScore := max(0.0, min(100.0, 50+o.MedianChg*50/3))
	score := 0.4*o.UpRatio + 0.25*medianScore + 0.15*breadth + 0.1*balance(o.LimitUp, o.LimitDown) + 0.1*balance(o.StrongUp, o.DeepDown)
	o.Score = max(0, min(100, int(math.Round(score))))
	o.Zone = sentimentZone(o.Score)
	o.Verdict = sentimentVerdict(*o)
	return snap, nil
}
