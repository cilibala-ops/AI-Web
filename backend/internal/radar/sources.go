package radar

import (
	"context"
	"crypto/tls"
	"encoding/csv"
	"encoding/json"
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

const (
	defaultUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

var (
	tencentHosts = []string{
		"https://web.ifzq.gtimg.cn",
		"https://ifzq.gtimg.cn",
		"https://proxy.finance.qq.com/ifzqgtimg",
	}
	reDigits = regexp.MustCompile(`\D+`)
)

// Upstream abstracts all external market data APIs so tests can inject fixtures.
type Upstream interface {
	FetchTencentIndustries(ctx context.Context) ([]TencentIndustryRow, error)
	FetchTencentAStockRank(ctx context.Context, direct string, offset, count int) (TencentRankPage, error)
	FetchTencentKline(ctx context.Context, sym string, count int, fq string) ([]DailyBar, error)
	FetchTencentRealtime(ctx context.Context, syms []string) (map[string]RealtimeQuote, error)
	FetchSinaFuturesDaily(ctx context.Context, sym string) ([]DailyBar, error)
	FetchSinaFuturesMin(ctx context.Context, sym string) (*RealtimeQuote, error)
	FetchCSIndexPerf(ctx context.Context, indexCode, startDate, endDate string) ([]DailyBar, error)
	FetchEastMoneyNAV(ctx context.Context, fundCode string, pageSize int) ([]FundNAVPoint, error)
	FetchFredSeries(ctx context.Context, seriesID, cosd string) ([]DailyBar, error)
	FetchNYFedEFFR(ctx context.Context) (*EFFRQuote, error)
}

type HTTPUpstream struct {
	client   *http.Client
	h1Client *http.Client
}

func NewHTTPUpstream() *HTTPUpstream {
	h1Transport := http.DefaultTransport.(*http.Transport).Clone()
	h1Transport.ForceAttemptHTTP2 = false
	h1Transport.TLSNextProto = make(map[string]func(authority string, c *tls.Conn) http.RoundTripper)
	h1Transport.TLSClientConfig = &tls.Config{
		MinVersion: tls.VersionTLS12,
		NextProtos: []string{"http/1.1"},
	}
	return &HTTPUpstream{
		client:   &http.Client{Timeout: 18 * time.Second},
		h1Client: &http.Client{Timeout: 20 * time.Second, Transport: h1Transport},
	}
}

func (u *HTTPUpstream) getBytesWith(ctx context.Context, client *http.Client, rawURL string, referer string, maxBytes int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", defaultUA)
	if referer != "" {
		req.Header.Set("Referer", referer)
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s: HTTP %d", req.URL.Host, res.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(body)) > maxBytes {
		return nil, fmt.Errorf("%s: response exceeds %d bytes", req.URL.Host, maxBytes)
	}
	return body, nil
}

func (u *HTTPUpstream) getBytes(ctx context.Context, rawURL string, referer string, maxBytes int64) ([]byte, error) {
	return u.getBytesWith(ctx, u.client, rawURL, referer, maxBytes)
}

// FetchTencentKline fetches daily bars. fq can be "", "qfq", or "hfq".
// When count > 1000, it chunks requests across date windows because Tencent caps single-call counts.
func (u *HTTPUpstream) FetchTencentKline(ctx context.Context, sym string, count int, fq string) ([]DailyBar, error) {
	if count <= 0 {
		count = 1200
	}
	if count <= 1000 {
		return u.fetchTencentChunk(ctx, sym, "", "", count, fq)
	}

	// Estimate years needed (243 trading days/year + buffer) and query in 4-year chunks.
	yearsNeeded := int(math.Ceil(float64(count)/235.0)) + 1
	nowBJ := bjNow(time.Now())
	startYear := nowBJ.Year() - yearsNeeded
	endYear := nowBJ.Year()

	byDate := make(map[string]DailyBar, count)
	for y := startYear; y <= endYear; y += 4 {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		yEnd := y + 3
		fromStr := fmt.Sprintf("%04d-01-01", y)
		toStr := fmt.Sprintf("%04d-12-31", yEnd)
		if yEnd >= endYear {
			toStr = ""
		}
		bars, err := u.fetchTencentChunk(ctx, sym, fromStr, toStr, 1000, fq)
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if err != nil {
			continue
		}
		for _, b := range bars {
			byDate[b.Date] = b
		}
	}
	if len(byDate) == 0 {
		return u.fetchTencentChunk(ctx, sym, "", "", 1000, fq)
	}
	out := make([]DailyBar, 0, len(byDate))
	for _, b := range byDate {
		out = append(out, b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	if len(out) > count {
		out = out[len(out)-count:]
	}
	return out, nil
}

func tencentKlinePath(sym, fq string) (string, string) {
	if fq == "hfq" || fq == "qfq" {
		switch {
		case strings.HasPrefix(sym, "us"):
			return "/appstock/app/usfqkline/get", "," + fq
		case strings.HasPrefix(sym, "hk"):
			return "/appstock/app/hkfqkline/get", "," + fq
		default:
			return "/appstock/app/fqkline/get", "," + fq
		}
	}
	if sym == "usNDX" {
		// Tencent kline/kline returns only 1 bar for usNDX; newfqkline/get returns full history.
		return "/appstock/app/newfqkline/get", ",qfq"
	}
	return "/appstock/app/kline/kline", ""
}

func (u *HTTPUpstream) fetchTencentChunk(ctx context.Context, sym, startDate, endDate string, count int, fq string) ([]DailyBar, error) {
	path, tail := tencentKlinePath(sym, fq)

	var lastErr error
	for _, host := range tencentHosts {
		for attempt := 0; attempt < 2; attempt++ {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			target := fmt.Sprintf("%s%s?param=%s,day,%s,%s,%d%s&_=%d",
				host, path, url.QueryEscape(sym), startDate, endDate, count, tail, time.Now().UnixMilli())
			body, err := u.getBytes(ctx, target, "", 8<<20)
			if err != nil {
				lastErr = err
				continue
			}
			bars, err := parseTencentKline(body, sym, fq)
			if err == nil && len(bars) > 0 {
				return bars, nil
			}
			lastErr = err
		}
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("empty kline for %s", sym)
	}
	return nil, lastErr
}

func parseTencentKline(body []byte, sym, fq string) ([]DailyBar, error) {
	trimmed := strings.TrimSpace(string(body))
	if strings.HasPrefix(trimmed, "<") {
		return nil, fmt.Errorf("non-JSON response from tencent for %s", sym)
	}
	var root struct {
		Data json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(body, &root); err != nil {
		return nil, err
	}
	dataMap := map[string]map[string]json.RawMessage{}
	if err := json.Unmarshal(root.Data, &dataMap); err != nil {
		return nil, fmt.Errorf("tencent data not object for %s", sym)
	}
	symObj := dataMap[sym]
	if symObj == nil {
		for _, v := range dataMap {
			symObj = v
			break
		}
	}
	if symObj == nil {
		return nil, fmt.Errorf("symbol %s missing in tencent response", sym)
	}
	var rawArr json.RawMessage
	for _, k := range []string{"hfqday", "qfqday", "day"} {
		if v, ok := symObj[k]; ok && len(v) > 2 {
			rawArr = v
			break
		}
	}
	if len(rawArr) == 0 {
		return nil, fmt.Errorf("no day array for %s", sym)
	}
	var rows [][]json.RawMessage
	if err := json.Unmarshal(rawArr, &rows); err != nil {
		return nil, err
	}
	byDate := make(map[string]DailyBar, len(rows))
	for _, row := range rows {
		if len(row) < 3 {
			continue
		}
		var dateStr string
		if err := json.Unmarshal(row[0], &dateStr); err != nil || len(dateStr) < 10 {
			continue
		}
		dateStr = dateStr[:10]
		openVal, okO := parseJSONFloat(row[1])
		closeVal, okC := parseJSONFloat(row[2])
		if !okC || closeVal <= 0 || math.IsNaN(closeVal) || math.IsInf(closeVal, 0) {
			continue
		}
		if !okO || openVal <= 0 || math.IsNaN(openVal) || math.IsInf(openVal, 0) {
			openVal = closeVal
		}
		field := func(i int, fallback float64) float64 {
			if i < len(row) {
				if v, ok := parseJSONFloat(row[i]); ok && v > 0 && !math.IsInf(v, 0) {
					return v
				}
			}
			return fallback
		}
		byDate[dateStr] = DailyBar{Date: dateStr, Open: openVal, Close: closeVal,
			High: max(openVal, closeVal, field(3, 0)), Low: min(openVal, closeVal, field(4, closeVal)), Volume: field(5, 0)}
	}
	out := make([]DailyBar, 0, len(byDate))
	for _, b := range byDate {
		out = append(out, b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })

	// Tencent's hfqday appends today's unadjusted spot bar before end-of-day batch settlement.
	// Use embedded qt[sym] (field 3 = spot price, field 4 = prev unadjusted close, field 30 = stamp)
	// to rescale today's unadjusted bar smoothly into HFQ coordinates.
	if fq == "hfq" && len(out) >= 2 {
		if rawQT, ok := symObj["qt"]; ok && len(rawQT) > 2 {
			var qtMap map[string][]string
			if json.Unmarshal(rawQT, &qtMap) == nil {
				fields := qtMap[sym]
				if len(fields) > 30 {
					qtPrice, err1 := strconv.ParseFloat(fields[3], 64)
					qtPrev, err2 := strconv.ParseFloat(fields[4], 64)
					qtDate, _ := parseQtStamp(fields[30])
					last := &out[len(out)-1]
					prev := out[len(out)-2]
					if err1 == nil && err2 == nil && qtPrice > 0 && qtPrev > 0 && qtDate == last.Date {
						factor := prev.Close / qtPrev
						nearSpot := math.Abs(last.Close-qtPrice)/qtPrice < 0.03
						hasAdjFactor := math.Abs(factor-1.0) > 0.03
						if nearSpot && hasAdjFactor {
							last.Open = last.Open * factor
							last.Close = last.Close * factor
							last.High *= factor
							last.Low *= factor
						}
					}
				}
			}
		}
	}

	return out, nil
}

func parseJSONFloat(raw json.RawMessage) (float64, bool) {
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		v, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
		return v, err == nil
	}
	var f float64
	if err := json.Unmarshal(raw, &f); err == nil {
		return f, true
	}
	return 0, false
}

// FetchTencentRealtime fetches batch realtime quotes from qt.gtimg.cn.
// For US symbols with exchange suffixes (e.g. usNVDA.OQ, usTSM.N), qt.gtimg.cn
// only recognizes the bare ticker (usNVDA, usTSM), so we strip the suffix on the
// wire and populate both the bare key and every originally requested alias.
func (u *HTTPUpstream) FetchTencentRealtime(ctx context.Context, syms []string) (map[string]RealtimeQuote, error) {
	if len(syms) == 0 {
		return map[string]RealtimeQuote{}, nil
	}
	wireSyms := make([]string, 0, len(syms))
	seenWire := make(map[string]bool, len(syms))
	aliases := make(map[string][]string)
	for _, s := range syms {
		wire := s
		if strings.HasPrefix(s, "us") {
			if bare, _, ok := strings.Cut(s, "."); ok {
				wire = bare
			}
		}
		if wire != s {
			aliases[wire] = append(aliases[wire], s)
		}
		if !seenWire[wire] {
			seenWire[wire] = true
			wireSyms = append(wireSyms, wire)
		}
	}
	target := "https://qt.gtimg.cn/q=" + strings.Join(wireSyms, ",") + "&_=" + strconv.FormatInt(time.Now().UnixMilli(), 10)
	body, err := u.getBytes(ctx, target, "", 1<<20)
	if err != nil {
		return nil, err
	}
	out := make(map[string]RealtimeQuote, len(syms))
	lines := strings.Split(string(body), ";")
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "v_") {
			continue
		}
		eq := strings.IndexByte(line, '=')
		if eq <= 2 {
			continue
		}
		sym := strings.TrimPrefix(line[:eq], "v_")
		val := strings.Trim(line[eq+1:], `"`)
		fields := strings.Split(val, "~")
		if len(fields) < 31 {
			continue
		}
		price, err1 := strconv.ParseFloat(fields[3], 64)
		prev, err2 := strconv.ParseFloat(fields[4], 64)
		if err1 != nil || err2 != nil || price <= 0 || prev <= 0 {
			continue
		}
		d, tm := parseQtStamp(fields[30])
		q := RealtimeQuote{Price: price, Prev: prev, Date: d, Time: tm}
		out[sym] = q
		for _, alias := range aliases[sym] {
			out[alias] = q
		}
	}
	return out, nil
}

func parseQtStamp(stamp string) (string, string) {
	digits := reDigits.ReplaceAllString(stamp, "")
	if len(digits) < 12 {
		return "", ""
	}
	return digits[0:4] + "-" + digits[4:6] + "-" + digits[6:8], digits[8:10] + ":" + digits[10:12]
}

// FetchSinaFuturesDaily fetches daily futures klines (e.g. AU0, TL0) from Sina JSONP.
func (u *HTTPUpstream) FetchSinaFuturesDaily(ctx context.Context, sym string) ([]DailyBar, error) {
	target := "https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20x=/InnerFuturesNewService.getDailyKline?symbol=" + url.QueryEscape(sym)
	body, err := u.getBytes(ctx, target, "https://finance.sina.com.cn/", 8<<20)
	if err != nil {
		return nil, err
	}
	jsonPayload, err := extractJSONArray(string(body))
	if err != nil {
		return nil, fmt.Errorf("sina daily %s: %w", sym, err)
	}
	var raw []struct {
		D string `json:"d"`
		O string `json:"o"`
		C string `json:"c"`
	}
	if err := json.Unmarshal([]byte(jsonPayload), &raw); err != nil {
		return nil, err
	}
	byDate := make(map[string]DailyBar, len(raw))
	for _, it := range raw {
		if len(it.D) < 10 {
			continue
		}
		c, err := strconv.ParseFloat(it.C, 64)
		if err != nil || c <= 0 {
			continue
		}
		o, err := strconv.ParseFloat(it.O, 64)
		if err != nil || o <= 0 {
			o = c
		}
		d := it.D[:10]
		byDate[d] = DailyBar{Date: d, Open: o, Close: c}
	}
	out := make([]DailyBar, 0, len(byDate))
	for _, b := range byDate {
		out = append(out, b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	return out, nil
}

// FetchSinaFuturesMin fetches intraday minline to get latest futures price & trading date.
func (u *HTTPUpstream) FetchSinaFuturesMin(ctx context.Context, sym string) (*RealtimeQuote, error) {
	target := "https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20x=/InnerFuturesNewService.getMinLine?symbol=" + url.QueryEscape(sym)
	body, err := u.getBytes(ctx, target, "https://finance.sina.com.cn/", 2<<20)
	if err != nil {
		return nil, err
	}
	jsonPayload, err := extractJSONArray(string(body))
	if err != nil {
		return nil, fmt.Errorf("sina min %s: %w", sym, err)
	}
	var raw [][]json.RawMessage
	if err := json.Unmarshal([]byte(jsonPayload), &raw); err != nil || len(raw) == 0 {
		return nil, fmt.Errorf("sina min %s empty", sym)
	}
	var tradeDate string
	if len(raw[0]) > 6 {
		_ = json.Unmarshal(raw[0][6], &tradeDate)
	}
	last := raw[len(raw)-1]
	if len(last) < 2 {
		return nil, fmt.Errorf("sina min %s malformed", sym)
	}
	var hhmm string
	_ = json.Unmarshal(last[0], &hhmm)
	px, ok := parseJSONFloat(last[1])
	if !ok || px <= 0 || len(hhmm) != 5 {
		return nil, fmt.Errorf("sina min %s invalid last point", sym)
	}
	if len(tradeDate) != 10 {
		tradeDate = ""
	}
	return &RealtimeQuote{Price: px, Date: tradeDate, Time: hhmm}, nil
}

func extractJSONArray(s string) (string, error) {
	start := strings.IndexByte(s, '[')
	end := strings.LastIndexByte(s, ']')
	if start < 0 || end <= start {
		return "", fmt.Errorf("json array not found")
	}
	return s[start : end+1], nil
}

// FetchCSIndexPerf fetches historical daily closes from csindex.com.cn.
func (u *HTTPUpstream) FetchCSIndexPerf(ctx context.Context, indexCode, startDate, endDate string) ([]DailyBar, error) {
	sd := strings.ReplaceAll(startDate, "-", "")
	ed := strings.ReplaceAll(endDate, "-", "")
	target := fmt.Sprintf("https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=%s&startDate=%s&endDate=%s",
		url.QueryEscape(indexCode), url.QueryEscape(sd), url.QueryEscape(ed))
	body, err := u.getBytes(ctx, target, "https://www.csindex.com.cn/", 12<<20)
	if err != nil {
		return nil, err
	}
	var resp struct {
		Code string `json:"code"`
		Data []struct {
			TradeDate string   `json:"tradeDate"`
			Close     *float64 `json:"close"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &resp); err != nil {
		return nil, err
	}
	byDate := make(map[string]DailyBar, len(resp.Data))
	for _, it := range resp.Data {
		if it.Close == nil || *it.Close <= 0 || len(it.TradeDate) != 8 {
			continue
		}
		d := it.TradeDate[0:4] + "-" + it.TradeDate[4:6] + "-" + it.TradeDate[6:8]
		byDate[d] = DailyBar{Date: d, Open: *it.Close, Close: *it.Close}
	}
	out := make([]DailyBar, 0, len(byDate))
	for _, b := range byDate {
		out = append(out, b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	if len(out) == 0 {
		return nil, fmt.Errorf("csindex %s returned empty series", indexCode)
	}
	return out, nil
}

// FetchEastMoneyNAV fetches latest official NAV list for a fund (e.g. QDII ETF 159941).
func (u *HTTPUpstream) FetchEastMoneyNAV(ctx context.Context, fundCode string, pageSize int) ([]FundNAVPoint, error) {
	if pageSize <= 0 {
		pageSize = 20
	}
	target := fmt.Sprintf("https://api.fund.eastmoney.com/f10/lsjz?fundCode=%s&pageIndex=1&pageSize=%d",
		url.QueryEscape(fundCode), pageSize)
	body, err := u.getBytes(ctx, target, "https://fundf10.eastmoney.com/", 1<<20)
	if err != nil {
		return nil, err
	}
	var resp struct {
		Data struct {
			LSJZList []struct {
				FSRQ string `json:"FSRQ"`
				DWJZ string `json:"DWJZ"`
			} `json:"LSJZList"`
		} `json:"Data"`
	}
	if err := json.Unmarshal(body, &resp); err != nil {
		return nil, err
	}
	out := make([]FundNAVPoint, 0, len(resp.Data.LSJZList))
	for _, item := range resp.Data.LSJZList {
		v, err := strconv.ParseFloat(strings.TrimSpace(item.DWJZ), 64)
		if err != nil || v <= 0 || len(item.FSRQ) < 10 {
			continue
		}
		out = append(out, FundNAVPoint{Date: item.FSRQ[:10], NAV: v})
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("eastmoney nav %s empty", fundCode)
	}
	return out, nil
}

// FetchFredSeries fetches daily Federal Funds target rate lower-bound observations.
// It prefers the official Federal Reserve Bank of New York Markets API (fast, reliable JSON)
// and falls back to FRED CSV if needed.
func (u *HTTPUpstream) FetchFredSeries(ctx context.Context, seriesID, cosd string) ([]DailyBar, error) {
	if seriesID == "DFEDTARL" {
		if bars, err := u.fetchNYFedTargetHistory(ctx, "2015-01-01"); err == nil && len(bars) > 0 {
			return bars, nil
		}
	}

	target := fmt.Sprintf("https://fred.stlouisfed.org/graph/fredgraph.csv?id=%s&cosd=%s",
		url.QueryEscape(seriesID), url.QueryEscape(cosd))
	var body []byte
	var err error
	for attempt := 0; attempt < 2; attempt++ {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		body, err = u.getBytesWith(ctx, u.h1Client, target, "", 4<<20)
		if err == nil {
			break
		}
		if attempt == 0 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(300 * time.Millisecond):
			}
		}
	}
	if err != nil {
		return nil, err
	}
	r := csv.NewReader(strings.NewReader(string(body)))
	rows, err := r.ReadAll()
	if err != nil {
		return nil, err
	}
	out := make([]DailyBar, 0, len(rows))
	for i, row := range rows {
		if i == 0 || len(row) < 2 {
			continue
		}
		d := strings.TrimSpace(row[0])
		raw := strings.TrimSpace(row[1])
		if len(d) != 10 || raw == "" || raw == "." {
			continue
		}
		v, err := strconv.ParseFloat(raw, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
			continue
		}
		out = append(out, DailyBar{Date: d, Open: v, Close: v})
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("fred %s returned no observations", seriesID)
	}
	return out, nil
}

func (u *HTTPUpstream) fetchNYFedTargetHistory(ctx context.Context, startDate string) ([]DailyBar, error) {
	target := "https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=" + url.QueryEscape(startDate)
	body, err := u.getBytes(ctx, target, "", 8<<20)
	if err != nil {
		return nil, err
	}
	var resp struct {
		RefRates []struct {
			EffectiveDate  string   `json:"effectiveDate"`
			TargetRateFrom *float64 `json:"targetRateFrom"`
		} `json:"refRates"`
	}
	if err := json.Unmarshal(body, &resp); err != nil {
		return nil, err
	}
	byDate := make(map[string]DailyBar, len(resp.RefRates))
	for _, item := range resp.RefRates {
		if item.TargetRateFrom == nil || len(item.EffectiveDate) < 10 {
			continue
		}
		d := item.EffectiveDate[:10]
		v := *item.TargetRateFrom
		if math.IsNaN(v) || math.IsInf(v, 0) {
			continue
		}
		byDate[d] = DailyBar{Date: d, Open: v, Close: v}
	}
	out := make([]DailyBar, 0, len(byDate))
	for _, b := range byDate {
		out = append(out, b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	if len(out) == 0 {
		return nil, fmt.Errorf("nyfed target rate history empty")
	}
	return out, nil
}

// FetchNYFedEFFR fetches latest Effective Federal Funds Rate from NY Fed Markets API.
func (u *HTTPUpstream) FetchNYFedEFFR(ctx context.Context) (*EFFRQuote, error) {
	body, err := u.getBytes(ctx, "https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json", "", 256<<10)
	if err != nil {
		return nil, err
	}
	var resp struct {
		RefRates []struct {
			EffectiveDate  string  `json:"effectiveDate"`
			PercentRate    float64 `json:"percentRate"`
			TargetRateFrom float64 `json:"targetRateFrom"`
			TargetRateTo   float64 `json:"targetRateTo"`
		} `json:"refRates"`
	}
	if err := json.Unmarshal(body, &resp); err != nil {
		return nil, err
	}
	if len(resp.RefRates) == 0 {
		return nil, fmt.Errorf("nyfed effr empty")
	}
	first := resp.RefRates[0]
	return &EFFRQuote{
		Date:       first.EffectiveDate,
		Rate:       first.PercentRate,
		TargetFrom: first.TargetRateFrom,
		TargetTo:   first.TargetRateTo,
	}, nil
}

type TencentRankRow struct {
	Code      string `json:"code"`
	Name      string `json:"name"`
	ZDF       string `json:"zdf"`
	StockType string `json:"stock_type"`
}

type TencentIndustryRow struct {
	TencentRankRow
	ZDF5      string         `json:"zdf_d5"`
	ZDF20     string         `json:"zdf_d20"`
	Turnover  string         `json:"turnover"`
	MarketCap string         `json:"zsz"`
	NetInflow string         `json:"zljlr"`
	Advances  string         `json:"zgb"`
	Leader    TencentRankRow `json:"lzg"`
}

type tencentPage[T any] struct {
	Total int `json:"total"`
	Rows  []T `json:"rank_list"`
}

type TencentRankPage = tencentPage[TencentRankRow]

func fetchTencentPage[T any](ctx context.Context, u *HTTPUpstream, path string, offset, count int) (tencentPage[T], error) {
	var root struct {
		Code *int           `json:"code"`
		Data tencentPage[T] `json:"data"`
	}
	target := fmt.Sprintf("https://proxy.finance.qq.com/cgi/cgi-bin/rank/%s&offset=%d&count=%d", path, offset, count)
	body, err := u.getBytes(ctx, target, "https://finance.qq.com/", 2<<20)
	if err != nil {
		return tencentPage[T]{}, err
	}
	if err := json.Unmarshal(body, &root); err != nil {
		return tencentPage[T]{}, fmt.Errorf("腾讯排行解析失败：%w", err)
	}
	if root.Code == nil || *root.Code != 0 || root.Data.Total <= offset || len(root.Data.Rows) != min(count, root.Data.Total-offset) {
		return tencentPage[T]{}, fmt.Errorf("腾讯排行返回异常或数据不完整")
	}
	return root.Data, nil
}

func (u *HTTPUpstream) FetchTencentIndustries(ctx context.Context) ([]TencentIndustryRow, error) {
	page, err := fetchTencentPage[TencentIndustryRow](ctx, u, "pt/getRank?board_type=hy&sort_type=priceRatio&direct=down", 0, 100)
	return page.Rows, err
}

func (u *HTTPUpstream) FetchTencentAStockRank(ctx context.Context, direct string, offset, count int) (TencentRankPage, error) {
	if (direct != "up" && direct != "down") || offset < 0 || count < 1 || count > 200 {
		return TencentRankPage{}, fmt.Errorf("腾讯排行查询参数无效")
	}
	return fetchTencentPage[TencentRankRow](ctx, u, "hs/getBoardRankList?board_code=aStock&sort_type=priceRatio&direct="+direct, offset, count)
}
