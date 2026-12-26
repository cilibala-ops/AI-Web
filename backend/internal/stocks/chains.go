package stocks

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"observatory/internal/radar"
)

func topology() Chains {
	lead := func(symbol, name string) Node { return Node{Symbol: symbol, Name: name, Tier: "overseas"} }
	mid := func(symbol, name string) Node { return Node{Symbol: symbol, Name: name, Tier: "midstream"} }
	local := func(symbol, name string) Node { return Node{Symbol: symbol, Name: name, Tier: "domestic"} }
	chains := []Chain{
		{ID: "ai_compute", Name: "AI 算力与光通信链", Nodes: []Node{
			lead("usNVDA.OQ", "英伟达"), lead("usAVGO.OQ", "博通"), lead("usTSM.N", "台积电"), lead("usMU.OQ", "美光科技"),
			mid("usAMD.OQ", "AMD"), mid("hk00700", "腾讯控股"), mid("hk09988", "阿里巴巴"),
			local("sz300308", "中际旭创"), local("sz300502", "新易盛"), local("sh601138", "工业富联"), local("sz002463", "沪电股份"), local("sh688041", "海光信息"), local("sh688981", "中芯国际"),
		}, Edges: []Edge{
			{"usNVDA.OQ", "usAMD.OQ", "加速卡竞争"}, {"usNVDA.OQ", "hk00700", "云端推理需求"}, {"usAVGO.OQ", "hk09988", "数据中心互联"},
			{"usTSM.N", "usAMD.OQ", "算力芯片代工"}, {"usMU.OQ", "usAMD.OQ", "高带宽内存"},
			{"hk00700", "sz300308", "光模块需求"}, {"hk00700", "sz300502", "光互联扩容"}, {"hk09988", "sh601138", "AI 服务器代工"},
			{"hk09988", "sz002463", "高速 PCB 需求"}, {"usAMD.OQ", "sh688041", "国产处理器映射"}, {"hk09988", "sh688981", "本土晶圆产能"},
			{"usNVDA.OQ", "sz300308", "光模块核心供应"}, {"usNVDA.OQ", "sh601138", "AI 服务器代工"},
		}},
		{ID: "apple_edge", Name: "端侧 AI 与果链", Nodes: []Node{
			lead("usAAPL.OQ", "苹果"), lead("usQCOM.OQ", "高通"),
			mid("hk00285", "比亚迪电子"), mid("hk02018", "瑞声科技"), mid("hk02382", "舜宇光学"),
			local("sz002475", "立讯精密"), local("sz300433", "蓝思科技"), local("sz002241", "歌尔股份"), local("sz002938", "鹏鼎控股"),
		}, Edges: []Edge{
			{"usAAPL.OQ", "hk00285", "消费电子组装"}, {"usAAPL.OQ", "hk02018", "声学器件"}, {"usAAPL.OQ", "hk02382", "镜头模组"}, {"usQCOM.OQ", "hk02382", "移动影像升级"}, {"usQCOM.OQ", "hk00285", "换机需求"},
			{"hk00285", "sz002475", "整机组装映射"}, {"hk00285", "sz300433", "精密结构件"}, {"hk02018", "sz002241", "声学零件映射"}, {"hk02382", "sz002938", "摄像模组软板"},
		}},
		{ID: "ev_robotics", Name: "智能驾驶与人形机器人链", Nodes: []Node{
			lead("usTSLA.OQ", "特斯拉"), mid("sz002594", "比亚迪"), mid("hk01810", "小米集团"), mid("hk02015", "理想汽车"), mid("hk09868", "小鹏汽车"),
			local("sh601689", "拓普集团"), local("sz002050", "三花智控"), local("sz002920", "德赛西威"), local("sz300750", "宁德时代"),
		}, Edges: []Edge{
			{"usTSLA.OQ", "sz002594", "整车竞争"}, {"usTSLA.OQ", "hk01810", "智能座舱竞争"}, {"usTSLA.OQ", "hk02015", "高端电动车需求"}, {"usTSLA.OQ", "hk09868", "智驾与机器人"},
			{"sz002594", "sz002050", "热管理系统"}, {"hk01810", "sh601689", "轻量化底盘"}, {"hk02015", "sz002920", "智驾域控制器"}, {"hk09868", "sz300750", "动力电池需求"}, {"hk09868", "sh601689", "执行器总成"},
		}},
		{ID: "gold_resources", Name: "黄金与全球资源链", Nodes: []Node{
			lead("sh518880", "黄金ETF"), lead("usNEM.N", "纽蒙特"), lead("usSCCO.N", "南方铜业"),
			mid("hk02899", "紫金矿业(H)"), mid("hk00883", "中国海洋石油"),
			local("sh601899", "紫金矿业"), local("sh600547", "山东黄金"), local("sh600489", "中金黄金"), local("sh603993", "洛阳钼业"),
		}, Edges: []Edge{
			{"sh518880", "hk02899", "金价敏感度"}, {"usNEM.N", "hk02899", "金矿估值映射"}, {"usSCCO.N", "hk02899", "铜价联动"}, {"usSCCO.N", "hk00883", "资源周期联动"},
			{"hk02899", "sh601899", "同股跨市"}, {"hk02899", "sh600547", "金矿盈利弹性"}, {"hk02899", "sh600489", "黄金采选映射"}, {"hk02899", "sh603993", "铜矿产能映射"}, {"hk00883", "sh603993", "大宗商品周期"},
		}},
	}
	for i := range chains {
		summarize(&chains[i])
	}
	return Chains{Chains: chains}
}

func pct(last, base float64) *float64 {
	if base <= 0 || last <= 0 {
		return nil
	}
	v := (last/base - 1) * 100
	if math.IsInf(v, 0) || math.IsNaN(v) {
		return nil
	}
	return &v
}
func trailing(b []radar.DailyBar, n int) *float64 {
	if len(b) <= n {
		return nil
	}
	return pct(b[len(b)-1].Close, b[len(b)-1-n].Close)
}

// Sample standard deviation of the last 20 daily percentage returns.
func dailyVolatility(b []radar.DailyBar) *float64 {
	if len(b) < 21 {
		return nil
	}
	b = b[len(b)-21:]
	var sum, squares float64
	for i := 1; i < len(b); i++ {
		r := pct(b[i].Close, b[i-1].Close)
		if r == nil {
			return nil
		}
		sum += *r
		squares += *r * *r
	}
	return ptr(math.Sqrt(max(0, (squares-sum*sum/20)/19)))
}

func summarize(c *Chain) {
	avg := func(tier string, five bool) *float64 {
		var sum, count float64
		for _, n := range c.Nodes {
			x := n.Change1d
			if five {
				x = n.Change5d
			}
			if x != nil && (n.Tier == tier || (tier == "hk" && strings.HasPrefix(n.Symbol, "hk"))) {
				sum += *x
				count++
			}
		}
		if count == 0 {
			return nil
		}
		sum /= count
		return &sum
	}
	diff := func(a, b *float64) *float64 {
		if a == nil || b == nil {
			return nil
		}
		v := *a - *b
		return &v
	}
	c.OverseasAvg1d, c.DomesticAvg1d = avg("overseas", false), avg("domestic", false)
	c.OverseasAvg5d, c.DomesticAvg5d = avg("overseas", true), avg("domestic", true)
	c.HKAvg1d, c.HKAvg5d = avg("hk", false), avg("hk", true)
	c.Spread1d, c.Spread5d = diff(c.OverseasAvg1d, c.DomesticAvg1d), diff(c.OverseasAvg5d, c.DomesticAvg5d)
	if c.Spread1d == nil {
		c.Verdict = "等待跨市场行情同步"
		return
	}
	var vol, count float64
	for _, node := range c.Nodes {
		if node.Vol20d != nil {
			vol += *node.Vol20d
			count++
		}
	}
	// Retain a one-point floor. A small spread on a volatile chain is noise.
	threshold := max(1, .75*vol/max(count, 1))
	a, b := *c.OverseasAvg1d, *c.DomesticAvg1d
	switch {
	case a >= 0.5 && a-b >= threshold:
		c.Verdict = "海外龙头走强，映射板块滞涨"
	case a >= 0.5 && b >= 0.5:
		c.Verdict = "海内外共振走强"
	case a <= -0.5 && b <= -0.5:
		c.Verdict = "海外承压，映射板块同步回调"
	case b-a >= threshold:
		c.Verdict = "映射板块相对强势"
	case a-b >= threshold:
		c.Verdict = "海外龙头相对强势"
	default:
		c.Verdict = "海内外走势平稳"
	}
}

// Windows are estimates in calendar order. firstQ is the fiscal quarter
// reported in the first window of the year, and firstEndMonth is that period's
// calendar ending month (12 means December of the prior year). Events are actual
// reporting dates, never inferred from those windows. Before-open releases
// include that session (A shares use the exchange's dated announcement).
type flagship struct {
	symbol, name  string
	windows       [4][2]int // MMDD, inclusive
	firstQ        int
	firstEndMonth int
	beforeOpen    bool
	events        []string
}

// Historical inputs: marketbeat.com/stocks/{exchange}/{ticker}/earnings/
// cross-checked with issuer IR calendars (Alphabet, Tesla, TSMC), HKEX
// results announcements, and SSE/SZSE quarterly reports. Extend when published.
var flagships = []flagship{
	{"usNVDA.OQ", "英伟达", [4][2]int{{218, 303}, {515, 531}, {818, 831}, {1114, 1130}}, 4, 1, false, []string{
		"2025-02-26", "2025-05-28", "2025-08-27", "2025-11-19",
		"2026-02-25", "2026-05-20", "2026-08-26", "2026-11-17"}},
	{"usAAPL.OQ", "苹果", [4][2]int{{124, 205}, {424, 507}, {724, 806}, {1024, 1107}}, 1, 12, false, []string{
		"2025-01-30", "2025-05-01", "2025-07-31", "2025-10-30",
		"2026-01-29", "2026-04-30", "2026-07-30", "2026-11-02"}},
	{"usMSFT.OQ", "微软", [4][2]int{{122, 203}, {422, 505}, {722, 805}, {1022, 1105}}, 2, 12, false, []string{
		"2025-01-29", "2025-04-30", "2025-07-30", "2025-10-29",
		"2026-01-28", "2026-04-29", "2026-07-29", "2026-10-28"}},
	{"usMETA.OQ", "Meta", [4][2]int{{122, 205}, {420, 505}, {720, 805}, {1020, 1105}}, 4, 12, false, []string{
		"2025-01-29", "2025-04-30", "2025-07-30", "2025-10-29",
		"2026-01-28", "2026-04-29", "2026-07-29", "2026-10-21"}},
	{"usGOOG.OQ", "谷歌", [4][2]int{{125, 210}, {420, 505}, {718, 801}, {1020, 1105}}, 4, 12, false, []string{
		"2025-02-04", "2025-04-24", "2025-07-23", "2025-10-29",
		"2026-02-04", "2026-04-29", "2026-07-22", "2026-10-28"}},
	{"usAMZN.OQ", "亚马逊", [4][2]int{{125, 210}, {423, 508}, {723, 808}, {1023, 1108}}, 4, 12, false, []string{
		"2025-02-06", "2025-05-01", "2025-07-31", "2025-10-30",
		"2026-02-05", "2026-04-29", "2026-07-30", "2026-10-29"}},
	{"usTSLA.OQ", "特斯拉", [4][2]int{{118, 202}, {415, 430}, {715, 731}, {1015, 1031}}, 4, 12, false, []string{
		"2025-01-29", "2025-04-22", "2025-07-23", "2025-10-22",
		"2026-01-28", "2026-04-22", "2026-07-22", "2026-10-21"}},
	{"usTSM.N", "台积电", [4][2]int{{110, 122}, {410, 422}, {710, 722}, {1010, 1022}}, 4, 12, true, []string{
		"2025-01-16", "2025-04-17", "2025-07-17", "2025-10-16",
		"2026-01-15", "2026-04-16", "2026-07-16", "2026-10-15"}},
	{"usAVGO.OQ", "博通", [4][2]int{{301, 315}, {601, 615}, {901, 915}, {1201, 1215}}, 1, 2, false, []string{
		"2025-03-06", "2025-06-05", "2025-09-04", "2025-12-11",
		"2026-03-04", "2026-06-03", "2026-09-02", "2026-12-09"}},
	{"usPDD.OQ", "拼多多", [4][2]int{{315, 331}, {515, 531}, {815, 831}, {1115, 1130}}, 4, 12, true, []string{
		"2025-03-20", "2025-05-27", "2025-08-25", "2025-11-18",
		"2026-03-25", "2026-05-27", "2026-08-24", "2026-11-19"}},
	{"usBABA.N", "阿里巴巴", [4][2]int{{215, 325}, {510, 531}, {810, 831}, {1110, 1130}}, 3, 12, true, []string{
		"2025-02-20", "2025-05-15", "2025-08-29", "2025-11-25",
		"2026-03-19", "2026-05-13", "2026-08-14", "2026-11-19"}},
	{"hk00700", "腾讯控股", [4][2]int{{310, 331}, {508, 525}, {808, 825}, {1108, 1125}}, 4, 12, false, []string{
		"2025-03-19", "2025-05-14", "2025-08-13", "2025-11-13",
		"2026-03-18", "2026-05-13", "2026-08-12", "2026-11-18"}},
	{"hk03690", "美团", [4][2]int{{315, 331}, {520, 607}, {820, 907}, {1120, 1207}}, 4, 12, false, []string{
		"2025-03-25", "2025-05-26", "2025-08-27", "2025-11-28",
		"2026-03-26", "2026-06-01", "2026-08-28", "2026-11-27"}},
	{"sh600519", "贵州茅台", [4][2]int{{325, 420}, {421, 430}, {801, 831}, {1020, 1031}}, 4, 12, true, []string{
		"2025-04-03", "2025-04-30", "2025-08-13", "2025-10-30",
		"2026-04-17", "2026-04-25", "2026-08-15", "2026-10-31"}},
	{"sz300750", "宁德时代", [4][2]int{{305, 331}, {410, 430}, {715, 831}, {1010, 1031}}, 4, 12, true, []string{
		"2025-03-15", "2025-04-15", "2025-07-31", "2025-10-21",
		"2026-03-10", "2026-04-16", "2026-07-25", "2026-10-21"}},
	{"sz002594", "比亚迪", [4][2]int{{315, 331}, {420, 430}, {820, 831}, {1020, 1031}}, 4, 12, true, []string{
		"2025-03-25", "2025-04-26", "2025-08-30", "2025-10-31",
		"2026-03-28", "2026-04-29", "2026-08-29", "2026-10-30"}},
}

func schedule(e *Earnings, f flagship, now time.Time) {
	y, m, d := now.In(time.FixedZone("CST", 8*3600)).Date()
	today := time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
	date := func(md int) time.Time { return time.Date(y, time.Month(md/100), md%100, 0, 0, 0, 0, time.UTC) }
	for ; ; y++ {
		for i, w := range f.windows {
			a, b := date(w[0]), date(w[1])
			if b.Before(today) {
				continue
			}
			endYear, endMonth := y, f.firstEndMonth+i*3
			if f.firstEndMonth == 12 {
				if i == 0 {
					endYear = y - 1
				} else {
					endMonth = i * 3
				}
			}
			// Calendar-year issuers start by reporting the prior Q4.
			// NVIDIA closes its fiscal year in January instead.
			fq := (f.firstQ-1+i)%4 + 1
			fy := y + (f.firstQ-1+i)/4
			if f.firstQ == 4 && f.firstEndMonth == 12 {
				fy--
			}
			e.Quarter = fmt.Sprintf("%04d-%02d 期", endYear, endMonth)
			if f.firstEndMonth != 12 || fy != endYear || fq != (endMonth-1)/3+1 {
				e.FiscalQuarter = fmt.Sprintf("%d财年 Q%d", fy, fq)
			} else {
				e.FiscalQuarter = ""
			}
			e.WindowStart, e.WindowEnd = a.Format(time.DateOnly), b.Format(time.DateOnly)
			e.DaysUntil = max(0, int(a.Sub(today).Hours()/24))
			return
		}
	}
}

func volatility(f flagship, b []radar.DailyBar) Earnings {
	e := Earnings{Symbol: f.symbol, Name: f.name}
	if len(b) < 2 {
		return e
	}
	e.BarDate = b[len(b)-1].Date
	last, err := time.Parse(time.DateOnly, e.BarDate)
	if err != nil {
		return e
	}
	cutoff := last.AddDate(-1, 0, 0).Format(time.DateOnly)
	var peak, sum, squares float64
	count := 0
	for i := 1; i < len(b); i++ {
		r := pct(b[i].Close, b[i-1].Close)
		if r == nil {
			continue
		}
		if b[i].Date > cutoff {
			peak = max(peak, math.Abs(*r))
		}
		if i >= len(b)-20 {
			x := math.Log(b[i].Close / b[i-1].Close)
			sum += x
			squares += x * x
			count++
		}
	}
	if b[0].Date <= cutoff {
		e.MaxAbs1y = &peak
	}
	if count == 20 {
		v := math.Sqrt(max(0, (squares-sum*sum/20)/19)*252) * 100
		e.Volatility20d = &v
	}
	var moves float64
	reactions := make(map[int]bool, len(f.events))
	for _, day := range f.events {
		i := sort.Search(len(b), func(i int) bool { return b[i].Date > day || (f.beforeOpen && b[i].Date == day) })
		if i == 0 || i >= len(b) {
			continue
		}
		// Skip gaps around suspensions or incomplete history.
		prev, _ := time.Parse(time.DateOnly, b[i-1].Date)
		next, _ := time.Parse(time.DateOnly, b[i].Date)
		if next.Sub(prev) > 7*24*time.Hour {
			continue
		}
		if r := pct(b[i].Close, b[i-1].Close); r != nil {
			reactions[i] = true
			if *r > 0 {
				e.WinCount++
			}
			moves += math.Abs(*r)
			e.SampleCount++
		}
	}
	if e.SampleCount > 0 {
		moves /= float64(e.SampleCount)
		e.PostEarningsAvgAbs = &moves
		var normal float64
		days := 0
		for i := 1; i < len(b); i++ {
			if reactions[i] {
				continue
			}
			if r := pct(b[i].Close, b[i-1].Close); r != nil {
				normal += math.Abs(*r)
				days++
			}
		}
		if normal > 0 {
			e.JumpRatio = ptr(moves / (normal / float64(days)))
		}
	}
	return e
}
