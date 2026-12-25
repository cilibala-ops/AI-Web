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

type XRayUpstream interface {
	Search(context.Context, string) ([]StockMatch, error)
	FetchQuote(context.Context, string) (StockQuote, error)
	FetchFinancials(context.Context, string, string) (Financials, error)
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

func (u *HTTPXRayUpstream) FetchFinancials(ctx context.Context, market, code string) (Financials, error) {
	var endpoint string
	if market == "sh" || market == "sz" {
		endpoint = "https://emweb.securities.eastmoney.com/PC_HSF10/NewFinanceAnalysis/ZYZBAjaxNew?type=1&code=" + url.QueryEscape(strings.ToUpper(market)+code)
	} else {
		report, filter := "RPT_USF10_FN_GMAININDICATOR", `(SECURITY_CODE="`+code+`")`
		if market == "hk" {
			report, filter = "RPT_HKF10_FN_MAININDICATOR", `(SECUCODE="`+code+`.HK")`
		}
		endpoint = "https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=" + report + "&columns=ALL&filter=" + url.QueryEscape(filter+`(DATE_TYPE_CODE="001")`) + "&pageNumber=1&pageSize=10&sortTypes=-1&sortColumns=REPORT_DATE"
	}
	b, err := u.get(ctx, endpoint, 4<<20)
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

func parseFinancials(market string, b []byte) (Financials, error) {
	var data struct {
		Data   []indicatorRow
		Result struct{ Data []indicatorRow }
	}
	if err := json.Unmarshal(b, &data); err != nil {
		return Financials{}, err
	}
	rows := data.Data
	domestic := market == "sh" || market == "sz"
	if !domestic {
		rows = data.Result.Data
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].text("REPORT_DATE") > rows[j].text("REPORT_DATE") })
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
