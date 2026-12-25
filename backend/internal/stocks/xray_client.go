package stocks

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
)

var (
	ErrSymbol = errors.New("请输入有效的沪深、港股或美股代码")
	ErrQuery  = errors.New("请输入 1 至 50 字的股票名称或代码")
	ErrNoData = errors.New("未找到该股票的年度财报或行情")
	mainland  = regexp.MustCompile(`^(sh6|sz[03])[0-9]{5}$`)
	hongKong  = regexp.MustCompile(`^hk[0-9]{5}$`)
	ticker    = regexp.MustCompile(`^([A-Z]{1,6}(?:-[A-Z]|\.[AB])?)(?:\.(OQ|N))?$`)
)

// NormalizeSymbol keeps share classes (BRK.B) in the code, but strips the
// exchange suffix used only for Tencent history. Uppercase US tickers can
// themselves start with US (e.g. USB), so only "us" is a ticker prefix.
func NormalizeSymbol(raw string) (canonical, market, code string, err error) {
	raw = strings.TrimSpace(raw)
	sym := strings.ToLower(raw)
	if len(sym) == 6 && (sym[0] == '6' || sym[0] == '3' || sym[0] == '0') {
		if sym[0] == '6' {
			sym = "sh" + sym
		} else {
			sym = "sz" + sym
		}
	} else if len(sym) == 5 && sym[0] >= '0' && sym[0] <= '9' {
		sym = "hk" + sym
	}
	if mainland.MatchString(sym) || hongKong.MatchString(sym) {
		return sym, sym[:2], sym[2:], nil
	}
	if len(raw) > 16 || strings.HasPrefix(raw, "sh") || strings.HasPrefix(raw, "sz") || strings.HasPrefix(raw, "hk") {
		return "", "", "", ErrSymbol
	}
	raw = strings.ToUpper(strings.TrimPrefix(raw, "us"))
	m := ticker.FindStringSubmatch(raw)
	if m == nil || raw == "US" {
		return "", "", "", ErrSymbol
	}
	return "us" + raw, "us", m[1], nil
}

type StockMatch struct {
	Symbol string `json:"symbol"`
	Market string `json:"market"`
	Name   string `json:"name"`
}

type StockQuote struct {
	Price       float64  `json:"price"`
	PrevClose   *float64 `json:"prevClose"`
	ChangePct   *float64 `json:"changePct"`
	PETTM       *float64 `json:"peTtm"`
	MarketCapYi *float64 `json:"marketCapYi"`
	PB          *float64 `json:"pb"`
}

type AnnualReport struct {
	Date           string   `json:"date"`
	Revenue        *float64 `json:"revenue"`
	RevenueYoY     *float64 `json:"revenueYoY"`
	Profit         *float64 `json:"profit"`
	ProfitYoY      *float64 `json:"profitYoY"`
	AdjustedProfit *float64 `json:"adjustedProfit"`
	ROE            *float64 `json:"roe"`
	GrossMargin    *float64 `json:"grossMargin"`
	NetMargin      *float64 `json:"netMargin"`
	DebtRatio      *float64 `json:"debtRatio"`
	EPS            *float64 `json:"eps"`
	BPS            *float64 `json:"bps"`
	OCF            *float64 `json:"ocf"`
	OCFToProfit    *float64 `json:"ocfToProfit"`
}

type Financials struct {
	Name, SecuCode string
	Reports        []AnnualReport
}

type QuarterlyReport struct {
	Date        string   `json:"date"`
	Label       string   `json:"label"`
	ReportName  string   `json:"reportName"`
	PeriodType  string   `json:"periodType"`
	Revenue     *float64 `json:"revenue"`
	RevenueYoY  *float64 `json:"revenueYoY"`
	Profit      *float64 `json:"profit"`
	ProfitYoY   *float64 `json:"profitYoY"`
	GrossMargin *float64 `json:"grossMargin"`
	NetMargin   *float64 `json:"netMargin"`
}

type QuarterlyData struct {
	Basis   string            `json:"basis"`
	Reports []QuarterlyReport `json:"reports"`
}

type XRayUpstream interface {
	Search(context.Context, string) ([]StockMatch, error)
	FetchQuote(context.Context, string) (StockQuote, error)
	FetchFinancials(context.Context, string, string) (Financials, error)
	FetchQuarterly(context.Context, string, string) (QuarterlyData, error)
}

type HTTPXRayUpstream struct{ client *http.Client }

func NewHTTPXRayUpstream() *HTTPXRayUpstream {
	return &HTTPXRayUpstream{client: &http.Client{Timeout: 8 * time.Second}}
}

func (u *HTTPXRayUpstream) get(ctx context.Context, endpoint string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
	resp, err := u.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("stock upstream: %s", resp.Status)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if int64(len(b)) > limit {
		return nil, errors.New("oversized stock response")
	}
	return b, err
}

func (u *HTTPXRayUpstream) Search(ctx context.Context, q string) ([]StockMatch, error) {
	b, err := u.get(ctx, "https://smartbox.gtimg.cn/s3/?v=2&q="+url.QueryEscape(q)+"&t=all", 128<<10)
	if err != nil {
		return nil, err
	}
	return parseSmartbox(string(b))
}

func parseSmartbox(body string) ([]StockMatch, error) {
	_, quoted, ok := strings.Cut(body, "=")
	var hints string
	if !ok || json.Unmarshal([]byte(strings.TrimSuffix(strings.TrimSpace(quoted), ";")), &hints) != nil {
		return nil, errors.New("invalid smartbox response")
	}
	matches := []StockMatch{}
	seen := map[string]bool{}
	for _, row := range strings.Split(hints, "^") {
		f := strings.Split(row, "~")
		if len(f) < 5 || !strings.HasPrefix(f[4], "GP") {
			continue
		}
		sym, market, _, err := NormalizeSymbol(f[0] + f[1])
		if err != nil || market != f[0] || seen[sym] {
			continue
		}
		matches = append(matches, StockMatch{sym, market, f[2]})
		seen[sym] = true
		if len(matches) == 12 {
			break
		}
	}
	return matches, nil
}

func numeric(s string) *float64 {
	n, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil || math.IsInf(n, 0) || math.IsNaN(n) {
		return nil
	}
	return &n
}

func (u *HTTPXRayUpstream) FetchQuote(ctx context.Context, sym string) (StockQuote, error) {
	_, market, code, err := NormalizeSymbol(sym)
	if err != nil {
		return StockQuote{}, err
	}
	b, err := u.get(ctx, "https://qt.gtimg.cn/q="+market+code, 64<<10)
	if err != nil {
		return StockQuote{}, err
	}
	// The name is GBK. Only parse ASCII numeric fields.
	fields := strings.Split(strings.TrimRight(strings.TrimSpace(string(b)), `";`), "~")
	field := func(i int) *float64 {
		if i >= len(fields) {
			return nil
		}
		return numeric(fields[i])
	}
	price := field(3)
	if price == nil || *price <= 0 {
		return StockQuote{}, ErrNoData
	}
	q := StockQuote{Price: *price, PrevClose: field(4), ChangePct: field(32), PETTM: field(39), MarketCapYi: field(45)}
	if q.ChangePct == nil && q.PrevClose != nil {
		q.ChangePct = pct(q.Price, *q.PrevClose)
	}
	if market == "sh" || market == "sz" {
		q.PB = field(46)
	}
	return q, nil
}

func (u *HTTPXRayUpstream) fetchIndicators(ctx context.Context, market, code string, quarterly bool) ([]byte, error) {
	var endpoint string
	if market == "sh" || market == "sz" {
		kind := "1"
		if quarterly {
			kind = "2"
		}
		endpoint = "https://emweb.securities.eastmoney.com/PC_HSF10/NewFinanceAnalysis/ZYZBAjaxNew?type=" + kind + "&code=" + url.QueryEscape(strings.ToUpper(market)+code)
	} else {
		report, filter, size := "RPT_USF10_FN_GMAININDICATOR", `(SECURITY_CODE="`+code+`")`, "24"
		if market == "hk" {
			report, filter, size = "RPT_HKF10_FN_MAININDICATOR", `(SECUCODE="`+code+`.HK")`, "16"
		}
		if !quarterly {
			filter += `(DATE_TYPE_CODE="001")`
			size = "10"
		}
		endpoint = "https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=" + report + "&columns=ALL&filter=" + url.QueryEscape(filter) + "&pageNumber=1&pageSize=" + size + "&sortTypes=-1&sortColumns=REPORT_DATE"
	}
	return u.get(ctx, endpoint, 4<<20)
}

func (u *HTTPXRayUpstream) FetchFinancials(ctx context.Context, market, code string) (Financials, error) {
	b, err := u.fetchIndicators(ctx, market, code, false)
	if err != nil {
		return Financials{}, err
	}
	return parseFinancials(market, b)
}

type indicatorRow map[string]json.RawMessage

func (row indicatorRow) text(key string) string {
	var s string
	_ = json.Unmarshal(row[key], &s)
	return s
}

func (row indicatorRow) number(keys ...string) *float64 {
	for _, key := range keys {
		if v := numeric(strings.Trim(string(row[key]), `"`)); v != nil {
			return v
		}
	}
	return nil
}

func indicatorRows(market string, b []byte) ([]indicatorRow, error) {
	var data struct {
		Data   []indicatorRow
		Result struct{ Data []indicatorRow }
	}
	if err := json.Unmarshal(b, &data); err != nil {
		return nil, err
	}
	rows := data.Data
	domestic := market == "sh" || market == "sz"
	if !domestic {
		rows = data.Result.Data
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].text("REPORT_DATE") > rows[j].text("REPORT_DATE") })
	return rows, nil
}

func parseFinancials(market string, b []byte) (Financials, error) {
	rows, err := indicatorRows(market, b)
	if err != nil {
		return Financials{}, err
	}
	domestic := market == "sh" || market == "sz"
	var result Financials
	for _, row := range rows {
		date := row.text("REPORT_DATE")
		if len(date) < 10 {
			continue
		}
		date = date[:10]
		if _, err := time.Parse(time.DateOnly, date); err != nil || domestic && !strings.HasSuffix(date, "-12-31") {
			continue
		}
		if n := len(result.Reports); n > 0 && result.Reports[n-1].Date == date {
			continue
		}
		if result.Name == "" {
			result.Name = row.text("SECURITY_NAME_ABBR")
		}
		if result.SecuCode == "" {
			result.SecuCode = row.text("SECUCODE")
		}
		num := row.number
		a := AnnualReport{Date: date, BPS: num("BPS", "BVPS")}
		var cash *float64
		if domestic {
			a.Revenue, a.RevenueYoY = num("TOTALOPERATEREVE"), num("TOTALOPERATEREVETZ")
			a.Profit, a.ProfitYoY = num("PARENTNETPROFIT"), num("PARENTNETPROFITTZ")
			a.AdjustedProfit = num("KCFJCXSYJLR")
			a.ROE, a.GrossMargin, a.NetMargin, a.DebtRatio = num("ROEJQ"), num("XSMLL"), num("XSJLL"), num("ZCFZL")
			a.EPS, cash = num("EPSJB"), num("MGJYXJJE")
		} else {
			a.Revenue, a.RevenueYoY = num("OPERATE_INCOME"), num("OPERATE_INCOME_YOY")
			a.ROE, a.GrossMargin, a.NetMargin, a.DebtRatio = num("ROE_AVG"), num("GROSS_PROFIT_RATIO"), num("NET_PROFIT_RATIO"), num("DEBT_ASSET_RATIO")
			a.EPS = num("BASIC_EPS")
			if market == "hk" {
				a.Profit, a.ProfitYoY, cash = num("HOLDER_PROFIT"), num("HOLDER_PROFIT_YOY"), num("PER_NETCASH_OPERATE")
			} else {
				a.Profit, a.ProfitYoY, cash = num("PARENT_HOLDER_NETPROFIT"), num("PARENT_HOLDER_NETPROFIT_YOY"), num("OPERATE_CASH_FLOW_PER_SHARE")
			}
		}
		if cash != nil && a.EPS != nil && *a.EPS > 0 {
			ratio := *cash / *a.EPS
			a.OCFToProfit = &ratio
			if a.Profit != nil {
				ocf := *a.Profit * ratio
				a.OCF = &ocf
			}
		}
		result.Reports = append(result.Reports, a)
		if len(result.Reports) == 8 {
			break
		}
	}
	if len(result.Reports) == 0 {
		return Financials{}, ErrNoData
	}
	sort.Slice(result.Reports, func(i, j int) bool { return result.Reports[i].Date < result.Reports[j].Date })
	return result, nil
}

var (
	usQuarter    = map[string]string{"003": "Q1", "008": "Q2", "006": "Q3", "007": "Q4"}
	usReportType = regexp.MustCompile(`^([0-9]{4})/(Q[1-4])$`)
	hkPeriod     = map[string]string{"001": "年报", "002": "中报", "003": "一季报", "004": "三季报"}
	hkReportType = regexp.MustCompile(`^([0-9]{4})年?(年报|中报|一季报|三季报)$`)
)

func (u *HTTPXRayUpstream) FetchQuarterly(ctx context.Context, market, code string) (QuarterlyData, error) {
	b, err := u.fetchIndicators(ctx, market, code, true)
	if err != nil {
		return QuarterlyData{}, err
	}
	rows, err := indicatorRows(market, b)
	if err != nil {
		return QuarterlyData{}, err
	}
	data := QuarterlyData{Basis: "single", Reports: make([]QuarterlyReport, 0, 8)}
	if market == "hk" {
		data.Basis = "semiannual"
	}
	// Newest first. Filter before deduplicating: US cumulative and single
	// quarters can share a date. Only the retained rows determine HK basis.
	for _, row := range rows {
		date := row.text("REPORT_DATE")
		if len(date) < 10 {
			continue
		}
		date = date[:10]
		if n := len(data.Reports); n > 0 && data.Reports[n-1].Date == date {
			continue
		}
		end, err := time.Parse(time.DateOnly, date)
		if err != nil {
			continue
		}
		r := QuarterlyReport{Date: date}
		num := row.number
		year, kind, name := date[:4], row.text("DATE_TYPE_CODE"), row.text("REPORT_TYPE")
		if market == "sh" || market == "sz" {
			q := fmt.Sprintf("Q%d", (end.Month()-1)/3+1)
			r.Label, r.ReportName = year[2:]+q, year+" "+q
			r.Revenue, r.RevenueYoY = num("TOTALOPERATEREVE"), num("TOTALOPERATEREVETZ")
			r.Profit, r.ProfitYoY = num("PARENTNETPROFIT"), num("PARENTNETPROFITTZ")
			r.GrossMargin, r.NetMargin = num("GROSS_PROFIT_RATIO", "XSMLL"), num("NET_PROFIT_RATIO", "XSJLL")
		} else {
			r.Revenue, r.RevenueYoY = num("OPERATE_INCOME"), num("OPERATE_INCOME_YOY")
			r.GrossMargin, r.NetMargin = num("GROSS_PROFIT_RATIO"), num("NET_PROFIT_RATIO")
			if market == "hk" {
				period := hkPeriod[kind]
				if period == "" {
					continue
				}
				if kind == "003" || kind == "004" {
					data.Basis = "cumulative"
				}
				r.ReportName = year + "年" + period
				if parts := hkReportType.FindStringSubmatch(name); parts != nil {
					year, period, r.ReportName = parts[1], parts[2], name
				}
				r.Label = year[2:] + strings.Replace(period, "季报", "季", 1)
				r.Profit, r.ProfitYoY = num("HOLDER_PROFIT"), num("HOLDER_PROFIT_YOY")
			} else {
				q := usQuarter[kind]
				if q == "" {
					continue
				}
				if parts := usReportType.FindStringSubmatch(name); parts != nil {
					year, q = parts[1], parts[2]
				}
				r.Label, r.ReportName = year[2:]+q, year+" "+q
				r.Profit, r.ProfitYoY = num("PARENT_HOLDER_NETPROFIT"), num("PARENT_HOLDER_NETPROFIT_YOY")
			}
		}
		data.Reports = append(data.Reports, r)
		if len(data.Reports) == 8 {
			break
		}
	}
	slices.Reverse(data.Reports)
	for i := range data.Reports {
		data.Reports[i].PeriodType = data.Basis
	}
	return data, nil
}
