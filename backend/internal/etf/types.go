package etf

import (
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
)

const (
	GroupCore  = "core"
	GroupWatch = "watch"
)

var (
	ErrRateLimit     = errors.New("刷新过于频繁，请稍后再试")
	ErrInvalidConfig = errors.New("ETF 配置参数不合法")
	ErrInvalidMode   = errors.New("不支持的同步模式")

	reCode6 = regexp.MustCompile(`^\d{6}$`)
)

// ETFConfigItem defines one tracked A-share ETF in the pool.
type ETFConfigItem struct {
	Code           string   `json:"code"`
	Market         string   `json:"market"` // "sh" or "sz"
	Name           string   `json:"name"`
	IndexName      string   `json:"indexName"`
	Group          string   `json:"group"` // "core" or "watch"
	HuijinSharesYi *float64 `json:"huijinSharesYi,omitempty"`
	Enabled        bool     `json:"enabled"`
	SortOrder      int      `json:"sortOrder"`
}

func (it ETFConfigItem) Symbol() string {
	return it.Market + it.Code
}

// Config holds editable thresholds and the tracked ETF universe.
type Config struct {
	StrongRatio float64         `json:"strongRatio"`
	MidRatio    float64         `json:"midRatio"`
	Items       []ETFConfigItem `json:"items"`
}

func fptr(v float64) *float64 {
	return &v
}

// DefaultConfig returns the 24 A-share broad-based ETFs (20 core + 4 watch),
// ordered by Wind 2025 annual report Central Huijin holdings descending.
func DefaultConfig() Config {
	items := []ETFConfigItem{
		{Code: "510300", Market: "sh", Name: "沪深300ETF华泰柏瑞", IndexName: "沪深300", Group: GroupCore, HuijinSharesYi: fptr(735.1), Enabled: true, SortOrder: 1},
		{Code: "510310", Market: "sh", Name: "沪深300ETF易方达", IndexName: "沪深300", Group: GroupCore, HuijinSharesYi: fptr(558.9), Enabled: true, SortOrder: 2},
		{Code: "510050", Market: "sh", Name: "上证50ETF华夏", IndexName: "上证50", Group: GroupCore, HuijinSharesYi: fptr(487.6), Enabled: true, SortOrder: 3},
		{Code: "510330", Market: "sh", Name: "沪深300ETF华夏", IndexName: "沪深300", Group: GroupCore, HuijinSharesYi: fptr(420.3), Enabled: true, SortOrder: 4},
		{Code: "159919", Market: "sz", Name: "沪深300ETF嘉实", IndexName: "沪深300", Group: GroupCore, HuijinSharesYi: fptr(355.0), Enabled: true, SortOrder: 5},
		{Code: "512100", Market: "sh", Name: "中证1000ETF南方", IndexName: "中证1000", Group: GroupCore, HuijinSharesYi: fptr(221.7), Enabled: true, SortOrder: 6},
		{Code: "588080", Market: "sh", Name: "科创50ETF易方达", IndexName: "科创50", Group: GroupCore, HuijinSharesYi: fptr(216.1), Enabled: true, SortOrder: 7},
		{Code: "159915", Market: "sz", Name: "创业板ETF易方达", IndexName: "创业板指", Group: GroupCore, HuijinSharesYi: fptr(170.2), Enabled: true, SortOrder: 8},
		{Code: "510500", Market: "sh", Name: "中证500ETF南方", IndexName: "中证500", Group: GroupCore, HuijinSharesYi: fptr(142.2), Enabled: true, SortOrder: 9},
		{Code: "159845", Market: "sz", Name: "中证1000ETF华夏", IndexName: "中证1000", Group: GroupCore, HuijinSharesYi: fptr(137.3), Enabled: true, SortOrder: 10},
		{Code: "560010", Market: "sh", Name: "中证1000ETF广发", IndexName: "中证1000", Group: GroupCore, HuijinSharesYi: fptr(105.5), Enabled: true, SortOrder: 11},
		{Code: "510180", Market: "sh", Name: "上证180ETF华安", IndexName: "上证180", Group: GroupCore, HuijinSharesYi: fptr(52.3), Enabled: true, SortOrder: 12},
		{Code: "159629", Market: "sz", Name: "中证1000ETF富国", IndexName: "中证1000", Group: GroupCore, HuijinSharesYi: fptr(36.3), Enabled: true, SortOrder: 13},
		{Code: "510230", Market: "sh", Name: "金融ETF国泰", IndexName: "上证180金融", Group: GroupCore, HuijinSharesYi: fptr(25.6), Enabled: true, SortOrder: 14},
		{Code: "159922", Market: "sz", Name: "中证500ETF嘉实", IndexName: "中证500", Group: GroupCore, HuijinSharesYi: fptr(23.1), Enabled: true, SortOrder: 15},
		{Code: "512500", Market: "sh", Name: "中证500ETF华夏", IndexName: "中证500", Group: GroupCore, HuijinSharesYi: fptr(20.5), Enabled: true, SortOrder: 16},
		{Code: "515800", Market: "sh", Name: "中证800ETF汇添富", IndexName: "中证800", Group: GroupCore, HuijinSharesYi: fptr(13.1), Enabled: true, SortOrder: 17},
		{Code: "159952", Market: "sz", Name: "创业板ETF广发", IndexName: "创业板指", Group: GroupCore, HuijinSharesYi: fptr(10.9), Enabled: true, SortOrder: 18},
		{Code: "588050", Market: "sh", Name: "科创50ETF工银", IndexName: "科创50", Group: GroupCore, HuijinSharesYi: fptr(9.7), Enabled: true, SortOrder: 19},
		{Code: "159901", Market: "sz", Name: "深证100ETF易方达", IndexName: "深证100", Group: GroupCore, HuijinSharesYi: fptr(7.2), Enabled: true, SortOrder: 20},
		// Watchlist (4 ETFs, excluded from core verdict totals)
		{Code: "588000", Market: "sh", Name: "科创50ETF华夏", IndexName: "科创50", Group: GroupWatch, Enabled: true, SortOrder: 21},
		{Code: "159338", Market: "sz", Name: "中证A500ETF国泰", IndexName: "中证A500", Group: GroupWatch, Enabled: true, SortOrder: 22},
		{Code: "512050", Market: "sh", Name: "A500ETF华夏", IndexName: "中证A500", Group: GroupWatch, Enabled: true, SortOrder: 23},
		{Code: "159339", Market: "sz", Name: "A500ETF银华", IndexName: "中证A500", Group: GroupWatch, Enabled: true, SortOrder: 24},
	}
	return Config{
		StrongRatio: 1.8,
		MidRatio:    1.3,
		Items:       items,
	}
}

func inferMarket(code, market string) string {
	m := strings.ToLower(strings.TrimSpace(market))
	if m == "sh" || m == "sz" {
		return m
	}
	if strings.HasPrefix(code, "5") {
		return "sh"
	}
	return "sz"
}

func NormalizeConfig(in Config) Config {
	out := Config{
		StrongRatio: in.StrongRatio,
		MidRatio:    in.MidRatio,
	}
	if out.StrongRatio <= 0 {
		out.StrongRatio = 1.8
	}
	if out.MidRatio <= 0 {
		out.MidRatio = 1.3
	}
	seen := make(map[string]bool, len(in.Items))
	out.Items = make([]ETFConfigItem, 0, len(in.Items))
	for i, it := range in.Items {
		code := strings.TrimSpace(it.Code)
		if code == "" || seen[code] {
			continue
		}
		seen[code] = true
		grp := strings.ToLower(strings.TrimSpace(it.Group))
		if grp != GroupCore && grp != GroupWatch {
			grp = GroupWatch
		}
		var hj *float64
		if it.HuijinSharesYi != nil && *it.HuijinSharesYi >= 0 {
			v := *it.HuijinSharesYi
			hj = &v
		}
		order := it.SortOrder
		if order <= 0 {
			order = i + 1
		}
		out.Items = append(out.Items, ETFConfigItem{
			Code:           code,
			Market:         inferMarket(code, it.Market),
			Name:           strings.TrimSpace(it.Name),
			IndexName:      strings.TrimSpace(it.IndexName),
			Group:          grp,
			HuijinSharesYi: hj,
			Enabled:        it.Enabled,
			SortOrder:      order,
		})
	}
	sort.SliceStable(out.Items, func(i, j int) bool {
		if out.Items[i].Group != out.Items[j].Group {
			return out.Items[i].Group == GroupCore
		}
		return out.Items[i].SortOrder < out.Items[j].SortOrder
	})
	return out
}

func ValidateConfig(cfg Config) error {
	if cfg.StrongRatio < 1.1 || cfg.StrongRatio > 5.0 {
		return fmt.Errorf("%w：强信号阈值需在 1.1 至 5.0 之间", ErrInvalidConfig)
	}
	if cfg.MidRatio < 1.05 || cfg.MidRatio >= cfg.StrongRatio {
		return fmt.Errorf("%w：温和放量阈值需大于等于 1.05 且小于强信号阈值", ErrInvalidConfig)
	}
	if len(cfg.Items) == 0 || len(cfg.Items) > 60 {
		return fmt.Errorf("%w：跟踪 ETF 数量需在 1 至 60 之间", ErrInvalidConfig)
	}
	coreEnabled := 0
	for _, it := range cfg.Items {
		if !reCode6.MatchString(it.Code) {
			return fmt.Errorf("%w：无效的 6 位基金代码 %q", ErrInvalidConfig, it.Code)
		}
		if it.Market != "sh" && it.Market != "sz" {
			return fmt.Errorf("%w：市场代码仅支持 sh 或 sz", ErrInvalidConfig)
		}
		if it.Name == "" {
			return fmt.Errorf("%w：基金 %s 缺少名称", ErrInvalidConfig, it.Code)
		}
		if it.Group == GroupCore && it.Enabled {
			coreEnabled++
		}
	}
	if coreEnabled == 0 {
		return fmt.Errorf("%w：至少需要启用 1 只重点关注 ETF", ErrInvalidConfig)
	}
	return nil
}

func CloneConfig(cfg Config) Config {
	out := Config{
		StrongRatio: cfg.StrongRatio,
		MidRatio:    cfg.MidRatio,
		Items:       make([]ETFConfigItem, len(cfg.Items)),
	}
	for i, it := range cfg.Items {
		cp := it
		if it.HuijinSharesYi != nil {
			v := *it.HuijinSharesYi
			cp.HuijinSharesYi = &v
		}
		out.Items[i] = cp
	}
	return out
}

// Quote holds live or latest-close quote fields parsed from qt.gtimg.cn.
type Quote struct {
	Symbol      string  `json:"symbol"`
	Code        string  `json:"code"`
	Market      string  `json:"market"`
	Price       float64 `json:"price"`
	PrevClose   float64 `json:"prevClose"`
	ChangePct   float64 `json:"changePct"`
	OuterVol    float64 `json:"outerVol"`              // lots (100 shares)
	InnerVol    float64 `json:"innerVol"`              // lots (100 shares)
	VolumeYiFen float64 `json:"volumeYiFen,omitempty"` // 成交量（亿份）
	TurnoverYi  float64 `json:"turnoverYi"`            // 亿元
	MarketCapYi float64 `json:"marketCapYi"`           // 亿元
	SharesYi    float64 `json:"sharesYi"`              // 亿份
	TradeDate   string  `json:"tradeDate"`             // YYYY-MM-DD
	QuoteTime   string  `json:"quoteTime"`             // YYYY-MM-DD HH:MM:SS
}

// MinuteBar represents one 5-minute intraday K-line bar from Sina.
type MinuteBar struct {
	Day    string // "YYYY-MM-DD HH:MM:SS"
	Open   float64
	High   float64
	Low    float64
	Close  float64
	Volume float64 // shares
	Amount float64 // RMB yuan
}

// DailyBar represents one daily K-line bar.
type DailyBar struct {
	Date       string // "YYYY-MM-DD"
	Open       float64
	High       float64
	Low        float64
	Close      float64
	Volume     float64 // shares (Sina) or already converted to shares
	TurnoverYi float64 // 亿元 (computed if > 0)
}

// DailyTurnoverPt is a persisted compact daily turnover record for sparklines and 20d avg.
type DailyTurnoverPt struct {
	Date       string  `json:"date"`
	TurnoverYi float64 `json:"turnoverYi"`
	Close      float64 `json:"close"`
}

// Baseline is persisted in etf_baselines per ETF code.
type Baseline struct {
	Code            string            `json:"code"`
	BaselineDate    string            `json:"baselineDate"`
	Avg20TurnoverYi float64           `json:"avg20TurnoverYi"`
	IntradayCurve   []float64         `json:"intradayCurve"` // 48 cumulative buckets (0..1)
	Tail20AvgPct    float64           `json:"tail20AvgPct"`  // 0..100
	LastTailDate    string            `json:"lastTailDate,omitempty"`
	LastTailPct     *float64          `json:"lastTailPct,omitempty"`
	RecentDaily     []DailyTurnoverPt `json:"recentDaily"` // up to 35 trading days asc
	UpdatedAt       string            `json:"updatedAt"`
}

// DailyShareRow represents one persisted record in etf_daily_shares.
type DailyShareRow struct {
	Code       string  `json:"code"`
	TradeDate  string  `json:"tradeDate"`
	SharesYi   float64 `json:"sharesYi"`
	ClosePrice float64 `json:"closePrice"`
	TurnoverYi float64 `json:"turnoverYi"`
	Source     string  `json:"source"` // "sse" or "qt"
	UpdatedAt  string  `json:"updatedAt"`
}

// SyncLog is a persisted operational log entry for Admin view.
type SyncLog struct {
	ID         int64  `json:"id"`
	Mode       string `json:"mode"`
	Trigger    string `json:"trigger"`
	Status     string `json:"status"`
	Message    string `json:"message"`
	DurationMs int64  `json:"durationMs"`
	CreatedAt  string `json:"createdAt"`
}

// ThresholdsDTO exposes signal cutoffs to the frontend.
type ThresholdsDTO struct {
	StrongRatio float64 `json:"strongRatio"`
	MidRatio    float64 `json:"midRatio"`
}

// VerdictDTO is the hero signal summary computed across the enabled core pool.
type VerdictDTO struct {
	Level               string   `json:"level"` // "hot" | "mid" | "cool"
	Title               string   `json:"title"`
	Summary             string   `json:"summary"`
	RatioLabel          string   `json:"ratioLabel"`
	Ratio               float64  `json:"ratio"`
	RawDailyRatio       float64  `json:"rawDailyRatio"`
	ExpectedProgressPct float64  `json:"expectedProgressPct"`
	TotalTurnoverYi     float64  `json:"totalTurnoverYi"`
	Avg20TurnoverYi     float64  `json:"avg20TurnoverYi"`
	TotalNetBuyYi       float64  `json:"totalNetBuyYi"`
	WeightedChangePct   float64  `json:"weightedChangePct"`
	TotalScaleYi        float64  `json:"totalScaleYi"`
	TailPct             *float64 `json:"tailPct,omitempty"`
	Tail20AvgPct        *float64 `json:"tail20AvgPct,omitempty"`
}

// ShareChartPoint is one trading day in the daily share-change & adding-index charts.
type ShareChartPoint struct {
	Date             string  `json:"date"`
	DeltaYiFen       float64 `json:"deltaYiFen"`
	DailyRate        float64 `json:"dailyRate"`
	IndexBase100     float64 `json:"indexBase100"`
	TotalSharesYiFen float64 `json:"totalSharesYiFen"`
	CoveredCoreCount int     `json:"coveredCoreCount"`
	SHStale          bool    `json:"shStale,omitempty"`
	SZStale          bool    `json:"szStale,omitempty"`
}

// ShareChartsDTO wraps the two share-tracking charts and coverage metadata.
type ShareChartsDTO struct {
	StartDate    string            `json:"startDate"`
	EndDate      string            `json:"endDate"`
	TradingDays  int               `json:"tradingDays"`
	SSEDays      int               `json:"sseDays"`
	SZSEDays     int               `json:"szseDays"`
	CoverageNote string            `json:"coverageNote"`
	Daily        []ShareChartPoint `json:"daily"`
}

// SparkPoint is one bar in the 30-day turnover sparkline.
type SparkPoint struct {
	Date       string  `json:"date"`
	TurnoverYi float64 `json:"turnoverYi"`
}

// PublicETFItem is one sanitized row rendered in the main ETF table.
type PublicETFItem struct {
	Code            string       `json:"code"`
	Market          string       `json:"market"`
	Symbol          string       `json:"symbol"`
	Name            string       `json:"name"`
	IndexName       string       `json:"indexName"`
	Group           string       `json:"group"`
	HuijinSharesYi  *float64     `json:"huijinSharesYi,omitempty"`
	Price           float64      `json:"price"`
	PrevClose       float64      `json:"prevClose"`
	ChangePct       float64      `json:"changePct"`
	ScaleYi         float64      `json:"scaleYi"`
	TurnoverYi      float64      `json:"turnoverYi"`
	Avg20TurnoverYi float64      `json:"avg20TurnoverYi"`
	Ratio           float64      `json:"ratio"`
	RawDailyRatio   float64      `json:"rawDailyRatio"`
	ActiveNetBuyYi  float64      `json:"activeNetBuyYi"`
	SharesYi        float64      `json:"sharesYi"`
	PrevShareDate   string       `json:"prevShareDate,omitempty"`
	ShareDeltaYiFen *float64     `json:"shareDeltaYiFen,omitempty"`
	ShareFlowYi     *float64     `json:"shareFlowYi,omitempty"`
	ShareSource     string       `json:"shareSource"`
	ShareStale      bool         `json:"shareStale"`
	Sparkline       []SparkPoint `json:"sparkline"`
}

// CoreSummaryDTO is the aggregate footer row for the core ETF pool.
type CoreSummaryDTO struct {
	Count             int      `json:"count"`
	ScaleYi           float64  `json:"scaleYi"`
	TurnoverYi        float64  `json:"turnoverYi"`
	Avg20TurnoverYi   float64  `json:"avg20TurnoverYi"`
	Ratio             float64  `json:"ratio"`
	RawDailyRatio     float64  `json:"rawDailyRatio"`
	ActiveNetBuyYi    float64  `json:"activeNetBuyYi"`
	WeightedChangePct float64  `json:"weightedChangePct"`
	TotalSharesYi     float64  `json:"totalSharesYi"`
	ShareDeltaYiFen   *float64 `json:"shareDeltaYiFen,omitempty"`
	ShareFlowYi       *float64 `json:"shareFlowYi,omitempty"`
	HuijinTotalYi     float64  `json:"huijinTotalYi"`
}

// SyncHealthDTO exposes non-sensitive freshness metadata.
type SyncHealthDTO struct {
	Status          string `json:"status"` // "ok" | "partial" | "pending"
	BaselineDate    string `json:"baselineDate"`
	BaselineCount   int    `json:"baselineCount"`
	QuoteCount      int    `json:"quoteCount"`
	LastLiveAt      string `json:"lastLiveAt"`
	LastBaselineAt  string `json:"lastBaselineAt"`
	LastShareSyncAt string `json:"lastShareSyncAt"`
	HasWarning      bool   `json:"hasWarning"`
}

// PublicDashboard is the complete read-only response for GET /api/etf.
type PublicDashboard struct {
	MarketState       string          `json:"marketState"` // "live" | "lunch" | "preopen" | "closed"
	MarketLabel       string          `json:"marketLabel"`
	TradeDate         string          `json:"tradeDate"`
	TradeDateLabel    string          `json:"tradeDateLabel"`
	QuoteTime         string          `json:"quoteTime"`
	BaselineUpdatedAt string          `json:"baselineUpdatedAt"`
	LiveUpdatedAt     string          `json:"liveUpdatedAt"`
	CooldownRemaining int             `json:"cooldownRemaining"`
	Thresholds        ThresholdsDTO   `json:"thresholds"`
	Verdict           VerdictDTO      `json:"verdict"`
	ShareCharts       ShareChartsDTO  `json:"shareCharts"`
	Items             []PublicETFItem `json:"items"`
	CoreSummary       CoreSummaryDTO  `json:"coreSummary"`
	SyncHealth        SyncHealthDTO   `json:"syncHealth"`
}

// AdminOverview is returned by GET /api/admin/etf.
type AdminOverview struct {
	Config          Config        `json:"config"`
	SyncHealth      SyncHealthDTO `json:"syncHealth"`
	ShareDatesTotal int           `json:"shareDatesTotal"`
	SSEDatesCount   int           `json:"sseDatesCount"`
	SZSEDatesCount  int           `json:"szseDatesCount"`
	Logs            []SyncLog     `json:"logs"`
}

func cloneFloatPtr(p *float64) *float64 {
	if p == nil {
		return nil
	}
	v := *p
	return &v
}

func clonePublicDashboard(src *PublicDashboard) *PublicDashboard {
	if src == nil {
		return nil
	}
	cp := *src
	cp.Verdict.TailPct = cloneFloatPtr(src.Verdict.TailPct)
	cp.Verdict.Tail20AvgPct = cloneFloatPtr(src.Verdict.Tail20AvgPct)
	cp.CoreSummary.ShareDeltaYiFen = cloneFloatPtr(src.CoreSummary.ShareDeltaYiFen)
	cp.CoreSummary.ShareFlowYi = cloneFloatPtr(src.CoreSummary.ShareFlowYi)
	if len(src.ShareCharts.Daily) > 0 {
		cp.ShareCharts.Daily = make([]ShareChartPoint, len(src.ShareCharts.Daily))
		copy(cp.ShareCharts.Daily, src.ShareCharts.Daily)
	} else {
		cp.ShareCharts.Daily = []ShareChartPoint{}
	}
	if len(src.Items) > 0 {
		cp.Items = make([]PublicETFItem, len(src.Items))
		for i, it := range src.Items {
			row := it
			row.HuijinSharesYi = cloneFloatPtr(it.HuijinSharesYi)
			row.ShareDeltaYiFen = cloneFloatPtr(it.ShareDeltaYiFen)
			row.ShareFlowYi = cloneFloatPtr(it.ShareFlowYi)
			if len(it.Sparkline) > 0 {
				row.Sparkline = make([]SparkPoint, len(it.Sparkline))
				copy(row.Sparkline, it.Sparkline)
			} else {
				row.Sparkline = []SparkPoint{}
			}
			cp.Items[i] = row
		}
	} else {
		cp.Items = []PublicETFItem{}
	}
	return &cp
}
