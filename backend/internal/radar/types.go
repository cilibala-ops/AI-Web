package radar

import "slices"

const (
	ModuleRegime     = "regime"
	ModuleDual       = "dual"
	ModuleRatio      = "ratio"
	ModuleDivChannel = "div_channel"
	ModuleSG         = "sg"
	ModuleFed        = "fed"
	ModuleSentiment  = "sentiment"
)

var AllModuleKeys = []string{
	ModuleRegime,
	ModuleDual,
	ModuleRatio,
	ModuleDivChannel,
	ModuleSG,
	ModuleFed,
	ModuleSentiment,
}

func IsValidModule(key string) bool {
	return slices.Contains(AllModuleKeys, key)
}

// Config holds all admin-editable settings for the Market Radar.
type Config struct {
	Meta       MetaConfig       `json:"meta"`
	Modules    []ModuleConfig   `json:"modules"`
	Regime     RegimeConfig     `json:"regime"`
	Dual       DualConfig       `json:"dual"`
	Fed        FedConfig        `json:"fed"`
	Ratio      RatioConfig      `json:"ratio"`
	DivChannel DivChannelConfig `json:"divChannel"`
	SG         SGConfig         `json:"sg"`
}

type MetaConfig struct {
	Title      string `json:"title"`
	Subtitle   string `json:"subtitle"`
	Disclaimer string `json:"disclaimer"`
}

type ModuleConfig struct {
	Key       string `json:"key"`
	Title     string `json:"title"`
	Subtitle  string `json:"subtitle"`
	Enabled   bool   `json:"enabled"`
	SortOrder int    `json:"sortOrder"`
}

type RegimeMarketConfig struct {
	Key       string `json:"key"`
	Group     string `json:"group"` // A股 / 港股 / 美股 / 商品 / 固收
	Name      string `json:"name"`  // Short display label e.g. 沪深300
	Bench     string `json:"bench"` // Benchmark full name
	Code      string `json:"code"`  // Code e.g. 000300
	Sym       string `json:"sym"`   // Upstream symbol e.g. sh000300 or AU0
	TZ        string `json:"tz"`    // cn / hk / us
	Src       string `json:"src"`   // tencent / sina
	Enabled   bool   `json:"enabled"`
	SortOrder int    `json:"sortOrder"`
}

type RegimeRuleConfig struct {
	MaLong     int     `json:"maLong"`
	MidMa      int     `json:"midMa"`
	SlopeDays  int     `json:"slopeDays"`
	SlopeUp    float64 `json:"slopeUp"`
	SlopeDn    float64 `json:"slopeDn"`
	HiWindow   int     `json:"hiWindow"`
	BullDd     float64 `json:"bullDd"`
	BearDeepDd float64 `json:"bearDeepDd"`
	MomDays    int     `json:"momDays"`
	MomBear    float64 `json:"momBear"`
	DeepDd     float64 `json:"deepDd"`
	VolShort   int     `json:"volShort"`
	VolLong    int     `json:"volLong"`
	VolRatio   float64 `json:"volRatio"`
}

type RegimeConfig struct {
	Rule    RegimeRuleConfig     `json:"rule"`
	Markets []RegimeMarketConfig `json:"markets"`
}

type DualETFConfig struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	Market string `json:"market"` // sh / sz
	QDII   bool   `json:"qdii"`
}

type DualConfig struct {
	Pool        []DualETFConfig `json:"pool"`
	DefenseCode string          `json:"defenseCode"`
	DefenseName string          `json:"defenseName"`
	CashCode    string          `json:"cashCode"`
	CashName    string          `json:"cashName"`
	CashMarket  string          `json:"cashMarket"`
	MaFast      int             `json:"maFast"`
	MaSlow      int             `json:"maSlow"`
	SlopeDays   int             `json:"slopeDays"`
	TopN        int             `json:"topN"`
	VolWin      int             `json:"volWin"`
	SwitchThr   float64         `json:"switchThr"`
	MinHoldBull int             `json:"minHoldBull"`
	MinHoldBear int             `json:"minHoldBear"`
	MinHoldMa   int             `json:"minHoldMa"`
	Cost        float64         `json:"cost"`
	PremLimit   float64         `json:"premLimit"`
	VolTarget   float64         `json:"volTarget"`
	VolWinBlend int             `json:"volWinBlend"`
	VolFloor    float64         `json:"volFloor"`
}

type FedConfig struct {
	MinMoveBp       int      `json:"minMoveBp"`
	PauseDays       int      `json:"pauseDays"`
	WidthBp         int      `json:"widthBp"`
	NoticeFreshDays int      `json:"noticeFreshDays"`
	EffrGraceUntil  string   `json:"effrGraceUntil"`
	FOMCMeetings    []string `json:"fomcMeetings"`
}

type RatioConfig struct {
	LegASym  string  `json:"legASym"`
	LegAName string  `json:"legAName"`
	LegACode string  `json:"legACode"`
	LegBSym  string  `json:"legBSym"`
	LegBName string  `json:"legBName"`
	LegBCode string  `json:"legBCode"`
	Years    int     `json:"years"`
	BuyPct   float64 `json:"buyPct"`
	SellPct  float64 `json:"sellPct"`
}

type DivChannelConfig struct {
	IndexCode string  `json:"indexCode"`
	IndexName string  `json:"indexName"`
	FromDate  string  `json:"fromDate"`
	KSigma    float64 `json:"kSigma"`
}

type SGConfig struct {
	StockCode string  `json:"stockCode"`
	StockName string  `json:"stockName"`
	BondCode  string  `json:"bondCode"`
	BondName  string  `json:"bondName"`
	BuyPct    float64 `json:"buyPct"`
	SellPct   float64 `json:"sellPct"`
}

func DefaultConfig() Config {
	return Config{
		Meta: MetaConfig{
			Title:      "市场雷达",
			Subtitle:   "跨市场牛熊周期 · 双动量低波轮动 · 红利估值与股债温度计 · 美联储利率周期",
			Disclaimer: "所有数据均来自公开市场接口（腾讯财经、新浪期货、中证指数官网、东方财富、美联储圣路易斯分行与纽约联储），由服务端定时计算并缓存，仅供个人研究与观测，不构成任何投资建议。",
		},
		Modules: []ModuleConfig{
			{Key: ModuleRegime, Title: "市场状态矩阵", Subtitle: "跨市场牛熊震荡与价格压力四项体检", Enabled: true, SortOrder: 1},
			{Key: ModuleDual, Title: "双动量低波轮动", Subtitle: "场内基金动量择优 · 跨境溢价过滤 · 波动率目标账户", Enabled: true, SortOrder: 2},
			{Key: ModuleRatio, Title: "风格温度计 · 红利比价", Subtitle: "创业板指与红利指数的历史比价", Enabled: true, SortOrder: 3},
			{Key: ModuleSG, Title: "股债收益差温度计", Subtitle: "沪深300全收益与二级债的年化收益差", Enabled: true, SortOrder: 4},
			{Key: ModuleDivChannel, Title: "红利指数长期通道", Subtitle: "中证红利全收益的长期复利走势与波动范围", Enabled: true, SortOrder: 5},
			{Key: ModuleFed, Title: "美联储利率周期", Subtitle: "近十年加息降息全表与有效利率核验", Enabled: true, SortOrder: 6},
			{Key: ModuleSentiment, Title: "市场情绪与板块热力图", Subtitle: "全市场涨跌中位数 · 均线市场宽度 · 跨市场行业热力图", Enabled: true, SortOrder: 7},
		},
		Regime: RegimeConfig{
			Rule: RegimeRuleConfig{
				MaLong:     250,
				MidMa:      60,
				SlopeDays:  20,
				SlopeUp:    0.3,
				SlopeDn:    -0.3,
				HiWindow:   250,
				BullDd:     -10,
				BearDeepDd: -25,
				MomDays:    60,
				MomBear:    -12,
				DeepDd:     -20,
				VolShort:   20,
				VolLong:    250,
				VolRatio:   1.4,
			},
			Markets: []RegimeMarketConfig{
				{Key: "cn", Group: "A股", Name: "沪深300", Bench: "沪深300", Code: "000300", Sym: "sh000300", TZ: "cn", Src: "tencent", Enabled: true, SortOrder: 1},
				{Key: "cnCy", Group: "A股", Name: "创业板", Bench: "创业板指", Code: "399006", Sym: "sz399006", TZ: "cn", Src: "tencent", Enabled: true, SortOrder: 2},
				{Key: "cnKc", Group: "A股", Name: "科创50", Bench: "科创50", Code: "000688", Sym: "sh000688", TZ: "cn", Src: "tencent", Enabled: true, SortOrder: 3},
				{Key: "cnBk", Group: "A股", Name: "银行板块", Bench: "中证银行指数", Code: "399986", Sym: "sz399986", TZ: "cn", Src: "tencent", Enabled: true, SortOrder: 4},
				{Key: "cnBond30", Group: "固收", Name: "30年国债", Bench: "30年国债期货主力", Code: "TL0", Sym: "TL0", TZ: "cn", Src: "sina", Enabled: true, SortOrder: 5},
				{Key: "hkTech", Group: "港股", Name: "恒生科技", Bench: "恒生科技指数", Code: "HSTECH", Sym: "hkHSTECH", TZ: "hk", Src: "tencent", Enabled: true, SortOrder: 6},
				{Key: "us", Group: "美股", Name: "标普500", Bench: "标普500", Code: "INX", Sym: "usINX", TZ: "us", Src: "tencent", Enabled: true, SortOrder: 7},
				{Key: "usNd", Group: "美股", Name: "纳指100", Bench: "纳斯达克100", Code: "NDX", Sym: "usNDX", TZ: "us", Src: "tencent", Enabled: true, SortOrder: 8},
				{Key: "gold", Group: "商品", Name: "国内金价", Bench: "沪金主力连续", Code: "AU0", Sym: "AU0", TZ: "cn", Src: "sina", Enabled: true, SortOrder: 9},
			},
		},
		Dual: DualConfig{
			Pool: []DualETFConfig{
				{Code: "518880", Name: "黄金ETF", Market: "sh", QDII: false},
				{Code: "159941", Name: "纳指100ETF", Market: "sz", QDII: true},
				{Code: "515450", Name: "红利低波50ETF", Market: "sh", QDII: false},
			},
			DefenseCode: "515450",
			DefenseName: "红利低波50ETF",
			CashCode:    "511010",
			CashName:    "国债ETF",
			CashMarket:  "sh",
			MaFast:      20,
			MaSlow:      60,
			SlopeDays:   5,
			TopN:        2,
			VolWin:      15,
			SwitchThr:   0.15,
			MinHoldBull: 5,
			MinHoldBear: 10,
			MinHoldMa:   60,
			Cost:        0.0005,
			PremLimit:   0.15,
			VolTarget:   0.20,
			VolWinBlend: 20,
			VolFloor:    0.20,
		},
		Fed: FedConfig{
			MinMoveBp:       25,
			PauseDays:       60,
			WidthBp:         25,
			NoticeFreshDays: 21,
			EffrGraceUntil:  "",
			FOMCMeetings: []string{
				"2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17",
				"2026-07-29", "2026-09-16", "2026-10-28", "2026-12-09",
				"2027-01-27", "2027-03-17", "2027-04-28", "2027-06-09",
				"2027-07-28", "2027-09-15", "2027-10-27", "2027-12-08",
			},
		},
		Ratio: RatioConfig{
			LegASym:  "sz399006",
			LegAName: "创业板指",
			LegACode: "399006",
			LegBSym:  "H00922",
			LegBName: "中证红利全收益",
			LegBCode: "H00922",
			Years:    10,
			BuyPct:   70,
			SellPct:  40,
		},
		DivChannel: DivChannelConfig{
			IndexCode: "H00922",
			IndexName: "中证红利全收益指数",
			FromDate:  "2016-01-01",
			KSigma:    1.5,
		},
		SG: SGConfig{
			StockCode: "H00300",
			StockName: "沪深300全收益",
			BondCode:  "930897",
			BondName:  "二级债（非纯债基金）",
			BuyPct:    30,
			SellPct:   70,
		},
	}
}

// ---------- Upstream raw data types ----------

type DailyBar struct {
	Date   string  `json:"d"`
	Open   float64 `json:"o,omitempty"`
	Close  float64 `json:"c"`
	High   float64 `json:"h,omitempty"`
	Low    float64 `json:"l,omitempty"`
	Volume float64 `json:"v,omitempty"`
}

type RealtimeQuote struct {
	Price float64
	Prev  float64
	Date  string
	Time  string
}

type EFFRQuote struct {
	Date       string  `json:"date"`
	Rate       float64 `json:"rate"`
	TargetFrom float64 `json:"targetFrom"`
	TargetTo   float64 `json:"targetTo"`
	State      string  `json:"state"` // in / out
}

type FundNAVPoint struct {
	Date string  `json:"date"`
	NAV  float64 `json:"nav"`
}

// ---------- Computed snapshots ----------

type RegimeMarketItem struct {
	Key         string   `json:"key"`
	Group       string   `json:"group"`
	Name        string   `json:"name"`
	Bench       string   `json:"bench"`
	Code        string   `json:"code"`
	Sym         string   `json:"sym"`
	TZ          string   `json:"tz"`
	Src         string   `json:"src"`
	At          string   `json:"at"`
	From        string   `json:"from"`
	N           int      `json:"n"`
	Prev        float64  `json:"prev"`
	Chg1        *float64 `json:"chg1"`
	Close       float64  `json:"close"`
	Ma250       float64  `json:"ma250"`
	Ma60        float64  `json:"ma60"`
	GapMa250    float64  `json:"gapMa250"`
	Slope       float64  `json:"slope"`
	Dd52        float64  `json:"dd52"`
	Up52        float64  `json:"up52"`
	Hi52        float64  `json:"hi52"`
	Lo52        float64  `json:"lo52"`
	Mom60       float64  `json:"mom60"`
	Vol20       float64  `json:"vol20"`
	Vol250      float64  `json:"vol250"`
	VolRatio    float64  `json:"volRatio"`
	Phase       string   `json:"phase"` // 牛 / 震荡 / 熊
	Verdict     string   `json:"verdict"`
	StressHits  []string `json:"stressHits"`
	StressLevel int      `json:"stressLevel"`
	Realtime    bool     `json:"realtime"`
	RtTime      string   `json:"rtTime,omitempty"`
}

type RegimeSnapshot struct {
	At      string             `json:"at"`
	SnapAt  string             `json:"snapAt"`
	Rule    RegimeRuleConfig   `json:"rule"`
	Markets []RegimeMarketItem `json:"markets"`
	Missing []string           `json:"missing"`
	Bull    int                `json:"bull"`
	Range   int                `json:"range"`
	Bear    int                `json:"bear"`
}

type DualSignalRow struct {
	Code    string   `json:"code"`
	Name    string   `json:"name"`
	QDII    bool     `json:"qdii"`
	Close   float64  `json:"close"`
	Ma20    float64  `json:"ma20"`
	Ma60    float64  `json:"ma60"`
	Slope   float64  `json:"slope"`
	Vol     float64  `json:"vol"`
	Pass    bool     `json:"pass"`
	Rank    *int     `json:"rank"`
	Prem    *float64 `json:"prem"`
	Blocked bool     `json:"blocked"`
}

type DualAdvice struct {
	Type string `json:"type"` // HOLD / BUY / SELL / SWITCH
	To   string `json:"to"`
	Name string `json:"name"`
	Text string `json:"text"`
}

type DualMetrics struct {
	From   string  `json:"from"`
	To     string  `json:"to"`
	Days   int     `json:"days"`
	Total  float64 `json:"total"`
	Ann    float64 `json:"ann"`
	Sharpe float64 `json:"sharpe"`
	Mdd    float64 `json:"mdd"`
	Calmar float64 `json:"calmar"`
	Trades int     `json:"trades"`
	Delays int     `json:"delays"`
}

type DualBlendMetrics struct {
	VolTarget float64       `json:"volTarget"`
	VolWin    int           `json:"volWin"`
	VolFloor  float64       `json:"volFloor"`
	AvgW      float64       `json:"avgW"`
	CurW      float64       `json:"curW"`
	CashCode  string        `json:"cashCode"`
	CashName  string        `json:"cashName"`
	Total     float64       `json:"total"`
	Ann       float64       `json:"ann"`
	Sharpe    float64       `json:"sharpe"`
	Mdd       float64       `json:"mdd"`
	Calmar    float64       `json:"calmar"`
	Nav       []DateValuePt `json:"nav"`
}

type DateValuePt struct {
	Date  string  `json:"d"`
	Value float64 `json:"v"`
}

type DualLegRecord struct {
	Code     string  `json:"code"`
	Name     string  `json:"name"`
	BuyDate  string  `json:"buyDate"`
	SellDate string  `json:"sellDate,omitempty"`
	BuyPx    float64 `json:"buyPx"`
	SellPx   float64 `json:"sellPx"`
	Ret      float64 `json:"ret"`
	DayRet   float64 `json:"dayRet,omitempty"`
	HoldDays int     `json:"holdDays"`
	EndType  string  `json:"endType,omitempty"`
	Open     bool    `json:"open,omitempty"`
}

type DualTradeRecord struct {
	Date     string `json:"date"`
	From     string `json:"from"`
	To       string `json:"to"`
	Type     string `json:"type"`
	HoldDays int    `json:"holdDays"`
}

type DualAccountStats struct {
	NLegs    int     `json:"nLegs"`
	Wins     int     `json:"wins"`
	Losses   int     `json:"losses"`
	WinRate  float64 `json:"winRate"`
	AvgLeg   float64 `json:"avgLeg"`
	BestLeg  float64 `json:"bestLeg"`
	WorstLeg float64 `json:"worstLeg"`
}

type DualSnapshot struct {
	At         string            `json:"at"`
	SnapAt     string            `json:"snapAt"`
	Params     DualConfig        `json:"params"`
	HoldCode   string            `json:"holdCode"`
	HoldName   string            `json:"holdName"`
	HoldSince  string            `json:"holdSince"`
	TargetCode string            `json:"targetCode"`
	TargetName string            `json:"targetName"`
	Advice     DualAdvice        `json:"advice"`
	Rows       []DualSignalRow   `json:"rows"`
	PremDate   string            `json:"premDate,omitempty"`
	PremSpot   *float64          `json:"premSpot,omitempty"`
	PremNAV    *float64          `json:"premNav,omitempty"`
	Backtest   DualMetrics       `json:"backtest"`
	Blend      DualBlendMetrics  `json:"blend"`
	Account    DualAccountStats  `json:"account"`
	LiveLeg    *DualLegRecord    `json:"liveLeg"`
	Legs       []DualLegRecord   `json:"legs"`
	Trades     []DualTradeRecord `json:"trades"`
	Nav        []DateValuePt     `json:"nav"`
}

type RatioSnapshot struct {
	At       string        `json:"at"`
	From     string        `json:"from"`
	N        int           `json:"n"`
	Years    int           `json:"years"`
	LegAName string        `json:"legAName"`
	LegACode string        `json:"legACode"`
	LegAVal  float64       `json:"legAVal"`
	LegBName string        `json:"legBName"`
	LegBCode string        `json:"legBCode"`
	LegBVal  float64       `json:"legBVal"`
	Current  float64       `json:"current"`
	Prev     float64       `json:"prev"`
	Chg      float64       `json:"chg"`
	ChgPct   float64       `json:"chgPct"`
	Pct      float64       `json:"pct"`
	Below    int           `json:"below"`
	Chg20    float64       `json:"chg20"`
	Min250   float64       `json:"min250"`
	Max250   float64       `json:"max250"`
	Low      float64       `json:"low"`
	LowDate  string        `json:"lowDate"`
	High     float64       `json:"high"`
	HighDate string        `json:"highDate"`
	BuyPct   float64       `json:"buyPct"`
	SellPct  float64       `json:"sellPct"`
	BuyLine  float64       `json:"buyLine"`
	SellLine float64       `json:"sellLine"`
	Zone     string        `json:"zone"`
	Verdict  string        `json:"verdict"`
	Series   []DateValuePt `json:"series"`
}

type DivChannelRow struct {
	Date  string  `json:"d"`
	Close float64 `json:"c"`
	Mid   float64 `json:"m"`
	Upper float64 `json:"u"`
	Lower float64 `json:"l"`
}

type DivChannelSnapshot struct {
	Code         string          `json:"code"`
	Name         string          `json:"name"`
	Source       string          `json:"source"`
	From         string          `json:"from"`
	To           string          `json:"to"`
	Days         int             `json:"days"`
	First        float64         `json:"first"`
	Last         float64         `json:"last"`
	Chg          float64         `json:"chg"`
	CAGR         float64         `json:"cagr"`
	ChannelCAGR  float64         `json:"channelCagr"`
	High         float64         `json:"high"`
	HighAt       string          `json:"highAt"`
	Low          float64         `json:"low"`
	LowAt        string          `json:"lowAt"`
	Avg          float64         `json:"avg"`
	MDD          float64         `json:"mdd"`
	InsidePct    float64         `json:"insidePct"`
	Sigma        float64         `json:"sigma"`
	KSigma       float64         `json:"kSigma"`
	DeviationPct float64         `json:"deviationPct"`
	BandWidthPct float64         `json:"bandWidthPct"`
	CurrentZ     float64         `json:"currentZ"`
	Rows         []DivChannelRow `json:"rows"`
}

type SGSeriesPt struct {
	Date  string  `json:"d"`
	Stock float64 `json:"s"`
	Bond  float64 `json:"b"`
}

type SGWindowData struct {
	Years      int          `json:"years"`
	Points     int          `json:"points"`
	From       string       `json:"from"`
	To         string       `json:"to"`
	SampleFrom string       `json:"sampleFrom"`
	SampleSize int          `json:"sampleSize"`
	GainStock  float64      `json:"gainStock"`
	GainBond   float64      `json:"gainBond"`
	AnnStock   float64      `json:"annStock"`
	AnnBond    float64      `json:"annBond"`
	CumSpread  float64      `json:"cumSpread"`
	Spread     float64      `json:"spread"`
	Pct        float64      `json:"pct"`
	BuyLine    float64      `json:"buyLine"`
	SellLine   float64      `json:"sellLine"`
	Zone       string       `json:"zone"`
	Verdict    string       `json:"verdict"`
	NegDays    int          `json:"negDays"`
	NegPct     float64      `json:"negPct"`
	LastNeg    string       `json:"lastNeg"`
	Series     []SGSeriesPt `json:"series"`
}

type SGSnapshot struct {
	At        string        `json:"at"`
	From      string        `json:"from"`
	TotalDays int           `json:"totalDays"`
	StockCode string        `json:"stockCode"`
	StockName string        `json:"stockName"`
	StockLast float64       `json:"stockLast"`
	StockChg  float64       `json:"stockChg"`
	BondCode  string        `json:"bondCode"`
	BondName  string        `json:"bondName"`
	BondLast  float64       `json:"bondLast"`
	BondChg   float64       `json:"bondChg"`
	BuyPct    float64       `json:"buyPct"`
	SellPct   float64       `json:"sellPct"`
	W5        *SGWindowData `json:"w5,omitempty"`
	W10       *SGWindowData `json:"w10,omitempty"`
}

type FedMove struct {
	Date  string  `json:"date"`
	Bp    int     `json:"bp"`
	To    float64 `json:"to"`
	Upper float64 `json:"upper"`
	Peak  bool    `json:"peak,omitempty"`
}

type FedCycle struct {
	Type    string    `json:"type"` // 加息 / 降息
	Status  string    `json:"status,omitempty"`
	Start   string    `json:"start"`
	End     string    `json:"end,omitempty"`
	From    float64   `json:"from"`
	To      float64   `json:"to"`
	Bps     int       `json:"bps"`
	Steps   int       `json:"steps"`
	Days    int       `json:"days"`
	Since   int       `json:"since,omitempty"`
	Current bool      `json:"current"`
	Moves   []FedMove `json:"moves"`
}

type FedNotice struct {
	Kinds      []string `json:"kinds"`
	DetectedAt string   `json:"detectedAt"`
	Summary    string   `json:"summary"`
}

type FedSnapshot struct {
	At              string     `json:"at"`
	From            string     `json:"from"`
	Rate            float64    `json:"rate"`
	Upper           float64    `json:"upper"`
	Range           string     `json:"range"`
	Current         FedCycle   `json:"current"`
	Cycles          []FedCycle `json:"cycles"`
	RecentMoves     []FedMove  `json:"recentMoves"`
	Span            string     `json:"span"`
	HikeCount       int        `json:"hikeCount"`
	HikeBps         int        `json:"hikeBps"`
	CutCount        int        `json:"cutCount"`
	CutBps          int        `json:"cutBps"`
	PeakLower       float64    `json:"peakLower"`
	PeakRange       string     `json:"peakRange"`
	NextMeeting     string     `json:"nextMeeting"`
	NextMeetingDays *int       `json:"nextMeetingDays"`
	EFFR            *EFFRQuote `json:"effr,omitempty"`
	EffrGraceUntil  string     `json:"effrGraceUntil,omitempty"`
	Notice          *FedNotice `json:"notice,omitempty"`
	NoticeFreshDays int        `json:"noticeFreshDays"`
}

// ---------- API payloads ----------

type ModuleHealth struct {
	Key        string `json:"key"`
	Title      string `json:"title"`
	Enabled    bool   `json:"enabled"`
	SortOrder  int    `json:"sortOrder"`
	DataDate   string `json:"dataDate"`
	FetchedAt  string `json:"fetchedAt"`
	Status     string `json:"status"` // ok / error / pending
	ErrorMsg   string `json:"errorMsg,omitempty"`
	DurationMs int64  `json:"durationMs"`
}

type SyncLogEntry struct {
	ID         int64  `json:"id"`
	Module     string `json:"module"`
	Trigger    string `json:"trigger"`
	Status     string `json:"status"`
	Message    string `json:"message"`
	DurationMs int64  `json:"durationMs"`
	CreatedAt  string `json:"createdAt"`
}

type SentimentBreadthPt struct {
	D     string  `json:"d"`
	MA20  float64 `json:"ma20"`
	MA60  float64 `json:"ma60"`
	MA250 float64 `json:"ma250"`
}

type HeatmapItem struct {
	Code        string   `json:"code"`
	Name        string   `json:"name"`
	Group       string   `json:"group"`
	Price       float64  `json:"price,omitempty"`
	Chg         float64  `json:"chg"`
	Chg5        *float64 `json:"chg5,omitempty"`
	Chg20       *float64 `json:"chg20,omitempty"`
	TurnoverYi  float64  `json:"turnoverYi"`
	MktCapYi    float64  `json:"mktCapYi"`
	NetInflowYi *float64 `json:"netInflowYi,omitempty"`
	UpCount     int      `json:"upCount"`
	TotalCount  int      `json:"totalCount"`
	LeaderCode  string   `json:"leaderCode,omitempty"`
	LeaderName  string   `json:"leaderName,omitempty"`
	LeaderChg   *float64 `json:"leaderChg,omitempty"`
	Weight      float64  `json:"weight"`
}

type SentimentOverview struct {
	Score       int     `json:"score"`
	Zone        string  `json:"zone"`
	Verdict     string  `json:"verdict"`
	UpCount     int     `json:"upCount"`
	DownCount   int     `json:"downCount"` // Includes flat stocks (industry feeds only report advances).
	TotalCount  int     `json:"totalCount"`
	UpRatio     float64 `json:"upRatio"`
	LimitUp     int     `json:"limitUp"`
	LimitDown   int     `json:"limitDown"`
	StrongUp    int     `json:"strongUp"`
	DeepDown    int     `json:"deepDown"`
	MedianChg   float64 `json:"medianChg"`
	HS300Chg    float64 `json:"hs300Chg"`
	Divergence  float64 `json:"divergence"`
	TurnoverYi  float64 `json:"turnoverYi"`
	MA20Pct     float64 `json:"ma20Pct"`
	MA60Pct     float64 `json:"ma60Pct"`
	MA250Pct    float64 `json:"ma250Pct"`
	BreadthZone string  `json:"breadthZone"`
}

type SentimentSnapshot struct {
	At             string               `json:"at"`
	SnapAt         string               `json:"snapAt"`
	Overview       SentimentOverview    `json:"overview"`
	Industries     []HeatmapItem        `json:"industries"`
	HKTech         []HeatmapItem        `json:"hkTech"`
	USMega         []HeatmapItem        `json:"usMega"`
	BreadthHistory []SentimentBreadthPt `json:"breadthHistory"`
}

type PublicDashboard struct {
	Sentiment         *SentimentSnapshot      `json:"sentiment,omitempty"`
	Meta              MetaConfig              `json:"meta"`
	Modules           []ModuleConfig          `json:"modules"`
	Health            map[string]ModuleHealth `json:"health"`
	Regime            *RegimeSnapshot         `json:"regime,omitempty"`
	Dual              *DualSnapshot           `json:"dual,omitempty"`
	Ratio             *RatioSnapshot          `json:"ratio,omitempty"`
	DivChannel        *DivChannelSnapshot     `json:"divChannel,omitempty"`
	SG                *SGSnapshot             `json:"sg,omitempty"`
	Fed               *FedSnapshot            `json:"fed,omitempty"`
	LastUpdated       string                  `json:"lastUpdated"`
	CooldownRemaining int                     `json:"cooldownRemaining"`
}

type AdminOverview struct {
	Config Config         `json:"config"`
	Health []ModuleHealth `json:"health"`
	Logs   []SyncLogEntry `json:"logs"`
}
