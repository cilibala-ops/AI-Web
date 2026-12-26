package stocks

import (
	"math"
	"sort"
	"strings"
	"unicode"
)

var managers = []Manager{
	{"0001067983", "巴菲特", "Berkshire Hathaway", "价值投资"},
	{"0001759760", "段永平", "H&H International", "大道价值"},
	{"0001709323", "李录", "Himalaya Capital", "亚洲价值"},
	{"0001762304", "高瓴", "HHLR Advisors", "中概与科技"},
	{"0001350694", "桥水", "Bridgewater Associates", "宏观全天候"},
	{"0001088875", "柏基", "Baillie Gifford", "长期成长"},
	{"0001697748", "木头姐", "ARK Invest", "颠覆创新"},
	{"0001656456", "大卫·泰珀", "Appaloosa", "逆向科技"},
	{"0001336528", "阿克曼", "Pershing Square", "集中持股"},
	{"0000949509", "霍华德·马克斯", "Oaktree Capital", "周期困境"},
}

var securities = map[string]Security{
	"037833100": {"AAPL", "苹果"}, "67066G104": {"NVDA", "英伟达"}, "594918104": {"MSFT", "微软"},
	"023135106": {"AMZN", "亚马逊"}, "02079K107": {"GOOG", "谷歌 C"}, "02079K305": {"GOOGL", "谷歌 A"},
	"30303M102": {"META", "Meta 平台"}, "88160R101": {"TSLA", "特斯拉"}, "060505104": {"BAC", "美国银行"},
	"025816109": {"AXP", "美国运通"}, "191216100": {"KO", "可口可乐"}, "166764100": {"CVX", "雪佛龙"},
	"674599105": {"OXY", "西方石油"}, "H1467J104": {"CB", "安达保险"}, "615369105": {"MCO", "穆迪"},
	"500754106": {"KHC", "卡夫亨氏"}, "874039100": {"TSM", "台积电"}, "11135F101": {"AVGO", "博通"},
	"01609W102": {"BABA", "阿里巴巴"}, "722304102": {"PDD", "拼多多"}, "47215P106": {"JD", "京东"},
	"056752108": {"BIDU", "百度"}, "64110W102": {"NTES", "网易"}, "482497104": {"BEKE", "贝壳"},
	"36118L106": {"FUTU", "富途控股"}, "62914V106": {"NIO", "蔚来"}, "50202M102": {"LI", "理想汽车"},
	"98422D105": {"XPEV", "小鹏汽车"}, "007903107": {"AMD", "超威半导体"}, "64110L106": {"NFLX", "奈飞"},
	"68389X105": {"ORCL", "甲骨文"}, "79466L302": {"CRM", "赛富时"}, "69608A108": {"PLTR", "帕兰提尔"},
	"595112103": {"MU", "美光科技"}, "747525103": {"QCOM", "高通"}, "458140100": {"INTC", "英特尔"},
	"19260Q107": {"COIN", "Coinbase"}, "770700102": {"HOOD", "罗宾汉"}, "90353T100": {"UBER", "优步"},
	"009066101": {"ABNB", "爱彼迎"}, "L8681T102": {"SPOT", "声田"}, "82509L107": {"SHOP", "Shopify"},
	"58733R102": {"MELI", "美客多"}, "G6683N103": {"NU", "Nu 银行"}, "81141R100": {"SE", "冬海集团"},
	"91324P102": {"UNH", "联合健康"}, "46625H100": {"JPM", "摩根大通"}, "92826C839": {"V", "维萨"},
	"57636Q104": {"MA", "万事达"}, "22160K105": {"COST", "好市多"}, "931142103": {"WMT", "沃尔玛"},
	"78462F103": {"SPY", "标普 500 ETF"}, "46090E103": {"QQQ", "纳指 100 ETF"}, "464287655": {"IWM", "罗素 2000 ETF"},
	"084670702": {"BRK.B", "伯克希尔 B"}, "084670108": {"BRK.A", "伯克希尔 A"}, "00287Y109": {"ABBV", "艾伯维"},
	"002824100": {"ABT", "雅培"}, "00724F101": {"ADBE", "奥多比"}, "038222105": {"AMAT", "应用材料"},
	"N07059210": {"ASML", "阿斯麦"}, "09857L108": {"BKNG", "缤客"}, "097023105": {"BA", "波音"},
	"149123101": {"CAT", "卡特彼勒"}, "172967424": {"C", "花旗集团"}, "17275R102": {"CSCO", "思科"},
	"244199105": {"DE", "迪尔"}, "254687106": {"DIS", "迪士尼"}, "30231G102": {"XOM", "埃克森美孚"},
	"37045V100": {"GM", "通用汽车"}, "38141G104": {"GS", "高盛"}, "437076102": {"HD", "家得宝"},
	"459200101": {"IBM", "国际商业机器"}, "478160104": {"JNJ", "强生"}, "532457108": {"LLY", "礼来"},
	"580135101": {"MCD", "麦当劳"}, "58933Y105": {"MRK", "默沙东"}, "617446448": {"MS", "摩根士丹利"},
	"654106103": {"NKE", "耐克"}, "670100205": {"NVO", "诺和诺德"}, "70450Y103": {"PYPL", "贝宝"},
	"713448108": {"PEP", "百事公司"}, "717081103": {"PFE", "辉瑞"}, "742718109": {"PG", "宝洁"},
	"78409V104": {"SPGI", "标普全球"}, "855244109": {"SBUX", "星巴克"}, "882508104": {"TXN", "德州仪器"},
	"949746101": {"WFC", "富国银行"}, "98980L101": {"ZM", "Zoom 视频"}, "V7780T103": {"RCL", "皇家加勒比"},
	"09075V102": {"BILI", "哔哩哔哩"}, "89677Q107": {"TCOM", "携程"}, "88032Q109": {"TME", "腾讯音乐"},
	"98980A105": {"ZTO", "中通快递"}, "500767306": {"KWEB", "中国互联网 ETF"}, "78463V107": {"GLD", "黄金 ETF"},
	"922908363": {"VOO", "先锋标普 500 ETF"}, "922908769": {"VTI", "美国全市场 ETF"}, "464287200": {"IVV", "安硕标普 500 ETF"},
	"78464A714": {"XBI", "生物科技 ETF"}, "81369Y803": {"XLK", "科技精选 ETF"}, "81369Y605": {"XLF", "金融精选 ETF"},
	"651639106": {"NEM", "纽蒙特"}, "84265V105": {"SCCO", "南方铜业"}, "679295105": {"OKLO", "奥克洛"},
	"852234103": {"XYZ", "Block"},
}

func normalizeIssuer(name string) string {
	name, _, _ = strings.Cut(name, "/")
	words := strings.FieldsFunc(strings.ToUpper(name), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
	for len(words) > 1 {
		switch words[len(words)-1] {
		case "INC", "INCORPORATED", "CORPORATION", "CORP", "CO", "COMPANY", "LTD", "LIMITED", "PLC", "LLC", "DE", "NEW":
			words = words[:len(words)-1]
		default:
			return strings.Join(words, "")
		}
	}
	return strings.Join(words, "")
}

type key struct{ cusip, option string }

func aggregate(rows []Position, names map[string]string) (map[key]Holding, int64) {
	m := make(map[key]Holding)
	var total int64
	for _, r := range rows {
		k := key{strings.ToUpper(strings.TrimSpace(r.CUSIP)), strings.ToUpper(strings.TrimSpace(r.PutCall))}
		h, ok := m[k]
		if !ok {
			sec, found := securities[k.cusip]
			if !found {
				sec = Security{names[normalizeIssuer(r.Issuer)], strings.TrimSpace(r.Issuer)}
			}
			h = Holding{Security: sec, CUSIP: k.cusip, Issuer: r.Issuer, Class: r.Class, PutCall: k.option}
		}
		// Modern XML reports exact dollars, including sub-manager rows.
		h.ValueUSD += r.Value
		h.Shares += r.Shares
		total += r.Value
		m[k] = h
	}
	for k, h := range m {
		if total > 0 {
			h.WeightPct = 100 * float64(h.ValueUSD) / float64(total)
		}
		if h.Shares > 0 {
			p := float64(h.ValueUSD) / float64(h.Shares)
			h.AvgEstPrice = &p
		}
		m[k] = h
	}
	return m, total
}

// Both share count and implied unit price must corroborate a split.
func splitFactor(h, prev Holding) float64 {
	if prev.Shares <= 0 || h.Shares <= 0 || prev.AvgEstPrice == nil || h.AvgEstPrice == nil || *h.AvgEstPrice <= 0 {
		return 1
	}
	shares := float64(h.Shares) / float64(prev.Shares)
	price := *prev.AvgEstPrice / *h.AvgEstPrice
	factor, best := 1.0, math.Inf(1)
	for _, k := range []float64{2, 3, 4, 5, 10, 15, 20, 25, 50, .5, .25, .2, .1, .05} {
		a, b := math.Abs(shares/k-1), math.Abs(price/k-1)
		if a <= .22 && b <= .28 && a*a+b*b < best {
			factor, best = k, a*a+b*b
		}
	}
	return factor
}

func compare(s Summary, now, prior []Position, names map[string]string) Detail {
	cur, total := aggregate(now, names)
	old, priorTotal := aggregate(prior, names)
	s.TotalValueUSD = total
	s.HoldingCount = len(cur)
	d := Detail{Summary: s, PriorTotalValueUSD: priorTotal, Holdings: []Holding{}, Exited: []Holding{}}
	for k, h := range cur {
		h.Action = "NEW"
		if prev, ok := old[k]; ok {
			delete(old, k)
			h.WeightDeltaPct = ptr(h.WeightPct - prev.WeightPct)
			factor := splitFactor(h, prev)
			h.SplitAdjusted = factor != 1
			base := float64(prev.Shares) * factor
			delta := float64(h.Shares) - base
			if base > 0 {
				pct := 100 * delta / base
				h.ShareChangePct = &pct
			}
			switch {
			case delta > base/100:
				h.Action = "ADD"
			case -delta > base/100:
				h.Action = "TRIM"
			default:
				h.Action = "HOLD"
			}
		}
		d.Holdings = append(d.Holdings, h)
	}
	for _, h := range old {
		h.Action = "EXIT"
		pct := -100.0
		h.ShareChangePct = &pct
		d.Exited = append(d.Exited, h)
	}
	for _, list := range [][]Holding{d.Holdings, d.Exited} {
		sort.Slice(list, func(i, j int) bool {
			a, b := list[i], list[j]
			if a.ValueUSD != b.ValueUSD {
				return a.ValueUSD > b.ValueUSD
			}
			return a.CUSIP+a.PutCall < b.CUSIP+b.PutCall
		})
	}
	return d
}

func issuerGroup(h Holding) (string, Security) {
	switch h.Ticker {
	case "GOOG", "GOOGL":
		return "GOOGL", Security{"GOOGL", "谷歌 A/C"}
	case "BRK.A", "BRK.B":
		return "BRK.B", Security{"BRK.B", "伯克希尔 A/B"}
	case "":
		return "cusip:" + h.CUSIP, h.Security
	default:
		return h.Ticker, h.Security
	}
}

// Holdings arrive in descending value order. Prefer the largest position's
// action unless a purchase increased the combined portfolio weight or dollar value.
type issuerVote struct {
	primary          string
	weight, delta    float64
	value            int64
	count            int
	bought, existing bool
}

func (v *issuerVote) include(h Holding) {
	if v.count == 0 {
		v.primary = h.Action
	}
	v.count++
	v.weight += h.WeightPct
	v.value += h.ValueUSD
	v.bought = v.bought || h.Action == "ADD" || h.Action == "NEW"
	if h.Action == "NEW" {
		v.delta += h.WeightPct
	} else {
		v.existing = true
		if h.WeightDeltaPct != nil {
			v.delta += *h.WeightDeltaPct
		}
	}
}

func (v issuerVote) action(priorTotal int64) string {
	// Recover the combined prior dollar amount from the two weight changes.
	priorValue := math.Round((v.weight - v.delta) * float64(priorTotal) / 100)
	grew := v.delta > 1e-9 || priorTotal > 0 && float64(v.value) > priorValue
	if v.count > 1 && v.bought && grew && v.existing {
		return "ADD"
	}
	return v.primary
}

func overview(details map[string]Detail) Overview {
	out := Overview{Consensus: []ConsensusItem{}}
	// Issuer spellings can differ across managers. A resolved CUSIP also
	// identifies that security in filings where name matching failed.
	resolved := map[string]Security{}
	for _, m := range managers {
		for _, h := range details[m.CIK].Holdings {
			if h.PutCall == "" && h.Ticker != "" {
				resolved[h.CUSIP] = h.Security
			}
		}
	}
	groups := map[string]*ConsensusItem{}
	for _, m := range managers {
		d := details[m.CIK]
		out.Managers = append(out.Managers, d.Summary)
		if d.ReportDate == "" {
			continue
		}
		out.Synced++
		// Combine aliases per manager first so one fund never votes twice.
		seen := map[string]*issuerVote{}
		for _, h := range d.Holdings {
			if h.PutCall != "" {
				continue
			}
			if sec, ok := resolved[h.CUSIP]; ok {
				h.Security = sec
			}
			id, sec := issuerGroup(h)
			c := groups[id]
			if c == nil {
				c = &ConsensusItem{Security: sec, CUSIP: h.CUSIP}
				groups[id] = c
			}
			c.TotalValueUSD += h.ValueUSD
			if seen[id] == nil {
				seen[id] = &issuerVote{}
			}
			seen[id].include(h)
		}
		for id, vote := range seen {
			c := groups[id]
			action := vote.action(d.PriorTotalValueUSD)
			c.Holders = append(c.Holders, Holder{m.CIK, m.Name, vote.weight, action})
			c.HolderCount++
			c.AvgWeightPct += vote.weight
			if action == "NEW" || action == "ADD" {
				c.BuyCount++
			}
		}
	}
	for _, c := range groups {
		if c.HolderCount >= 2 {
			c.AvgWeightPct /= float64(c.HolderCount)
			c.ConvictionScore = math.Round(10*(float64(c.HolderCount)*12+c.AvgWeightPct*2.5+float64(c.BuyCount)*4)) / 10
			out.Consensus = append(out.Consensus, *c)
		}
	}
	sort.Slice(out.Consensus, func(i, j int) bool {
		a, b := out.Consensus[i], out.Consensus[j]
		if a.HolderCount != b.HolderCount {
			return a.HolderCount > b.HolderCount
		}
		if a.TotalValueUSD != b.TotalValueUSD {
			return a.TotalValueUSD > b.TotalValueUSD
		}
		return a.CUSIP < b.CUSIP
	})
	return out
}
