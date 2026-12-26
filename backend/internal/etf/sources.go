package etf

import (
	"context"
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
	reDigits = regexp.MustCompile(`\D+`)

	tencentKlineHosts = []string{
		"https://web.ifzq.gtimg.cn",
		"https://ifzq.gtimg.cn",
		"https://proxy.finance.qq.com/ifzqgtimg",
	}
)

// Upstream abstracts external market APIs for deterministic unit tests.
type Upstream interface {
	FetchQuotes(ctx context.Context, syms []string) (map[string]Quote, error)
	FetchSina5m(ctx context.Context, sym string, datalen int) ([]MinuteBar, error)
	FetchSinaDaily(ctx context.Context, sym string, datalen int) ([]DailyBar, error)
	FetchTencentDaily(ctx context.Context, sym string, count int) ([]DailyBar, error)
	FetchSSEDailyShares(ctx context.Context, tradeDate string) (map[string]float64, string, error)
}

type HTTPUpstream struct {
	client *http.Client
}

func NewHTTPUpstream() *HTTPUpstream {
	return &HTTPUpstream{
		client: &http.Client{Timeout: 12 * time.Second},
	}
}

func (u *HTTPUpstream) getBytes(ctx context.Context, rawURL, referer string, maxBytes int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", defaultUA)
	if referer != "" {
		req.Header.Set("Referer", referer)
	}
	res, err := u.client.Do(req)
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

// FetchQuotes fetches batch realtime quotes for A-share ETFs from qt.gtimg.cn.
func (u *HTTPUpstream) FetchQuotes(ctx context.Context, syms []string) (map[string]Quote, error) {
	if len(syms) == 0 {
		return map[string]Quote{}, nil
	}
	target := "https://qt.gtimg.cn/q=" + strings.Join(syms, ",") + "&_=" + strconv.FormatInt(time.Now().UnixMilli(), 10)
	body, err := u.getBytes(ctx, target, "https://gu.qq.com/", 1<<20)
	if err != nil {
		return nil, err
	}
	return ParseTencentQuotes(body), nil
}

// ParseTencentQuotes parses qt.gtimg.cn ASCII numeric fields without requiring GBK decoding.
func ParseTencentQuotes(body []byte) map[string]Quote {
	out := make(map[string]Quote)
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
		sym := strings.TrimSpace(strings.TrimPrefix(line[:eq], "v_"))
		if len(sym) < 8 {
			continue
		}
		val := strings.Trim(strings.TrimSpace(line[eq+1:]), `"`)
		fields := strings.Split(val, "~")
		if len(fields) < 46 {
			continue
		}
		price, okP := parseFloat(fields[3])
		prev, okPrev := parseFloat(fields[4])
		if !okP || price <= 0 {
			continue
		}
		if !okPrev || prev <= 0 {
			prev = price
		}
		chgPct, okChg := parseFloat(fields[32])
		if !okChg && prev > 0 {
			chgPct = (price - prev) / prev * 100
		}
		outerVol, _ := parseFloat(fields[7])
		innerVol, _ := parseFloat(fields[8])
		lots, _ := parseFloat(fields[6])
		if lots <= 0 {
			lots = outerVol + innerVol
		}

		// Field 57 carries precise turnover in 万元; fall back to field 37.
		amtWan := 0.0
		if len(fields) > 57 {
			if v, ok := parseFloat(fields[57]); ok && v >= 0 {
				amtWan = v
			}
		}
		if amtWan <= 0 {
			if v, ok := parseFloat(fields[37]); ok && v >= 0 {
				amtWan = v
			}
		}
		turnoverYi := amtWan / 10000.0

		capYi, _ := parseFloat(fields[44])
		if capYi <= 0 {
			capYi, _ = parseFloat(fields[45])
		}

		// Field 72 / 73 carries total exchange-traded shares in 份.
		sharesYi := 0.0
		if len(fields) > 72 {
			if v, ok := parseFloat(fields[72]); ok && v > 0 {
				sharesYi = v / 1e8
			}
		}
		if sharesYi <= 0 && len(fields) > 73 {
			if v, ok := parseFloat(fields[73]); ok && v > 0 {
				sharesYi = v / 1e8
			}
		}
		if sharesYi <= 0 && capYi > 0 && price > 0 {
			sharesYi = capYi / price
		}
		if capYi <= 0 && sharesYi > 0 && price > 0 {
			capYi = sharesYi * price
		}

		tradeDate, quoteTime := parseQtTimestamp(fields[30])
		market := sym[:2]
		code := sym[2:]
		out[sym] = Quote{
			Symbol:      sym,
			Code:        code,
			Market:      market,
			Price:       price,
			PrevClose:   prev,
			ChangePct:   chgPct,
			OuterVol:    outerVol,
			InnerVol:    innerVol,
			VolumeYiFen: lots / 1e6, // 100 units per lot, in hundreds of millions
			TurnoverYi:  turnoverYi,
			MarketCapYi: capYi,
			SharesYi:    sharesYi,
			TradeDate:   tradeDate,
			QuoteTime:   quoteTime,
		}
	}
	return out
}

func parseQtTimestamp(raw string) (string, string) {
	digits := reDigits.ReplaceAllString(raw, "")
	if len(digits) < 14 {
		if len(digits) >= 8 {
			d := digits[0:4] + "-" + digits[4:6] + "-" + digits[6:8]
			return d, d
		}
		return "", ""
	}
	d := digits[0:4] + "-" + digits[4:6] + "-" + digits[6:8]
	t := digits[8:10] + ":" + digits[10:12] + ":" + digits[12:14]
	return d, d + " " + t
}

func parseFloat(s string) (float64, bool) {
	v, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
		return 0, false
	}
	return v, true
}

func extractJSONArray(raw string) (string, error) {
	start := strings.IndexByte(raw, '[')
	end := strings.LastIndexByte(raw, ']')
	if start < 0 || end <= start {
		return "", fmt.Errorf("missing JSON array in upstream payload")
	}
	return raw[start : end+1], nil
}

// FetchSina5m fetches 5-minute intraday K-lines (up to 1023 bars ≈ 21 trading days).
func (u *HTTPUpstream) FetchSina5m(ctx context.Context, sym string, datalen int) ([]MinuteBar, error) {
	if datalen <= 0 || datalen > 1023 {
		datalen = 1023
	}
	target := fmt.Sprintf(
		"https://quotes.sina.cn/cn/api/jsonp_v2.php/var%%20_x=/CN_MarketDataService.getKLineData?symbol=%s&scale=5&ma=no&datalen=%d",
		url.QueryEscape(sym), datalen,
	)
	body, err := u.getBytes(ctx, target, "https://finance.sina.com.cn/", 4<<20)
	if err != nil {
		return nil, err
	}
	return ParseSina5m(body)
}

func ParseSina5m(body []byte) ([]MinuteBar, error) {
	payload, err := extractJSONArray(string(body))
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Day    string `json:"day"`
		Open   string `json:"open"`
		High   string `json:"high"`
		Low    string `json:"low"`
		Close  string `json:"close"`
		Volume string `json:"volume"`
		Amount string `json:"amount"`
	}
	if err := json.Unmarshal([]byte(payload), &rows); err != nil {
		return nil, err
	}
	out := make([]MinuteBar, 0, len(rows))
	for _, r := range rows {
		if len(r.Day) < 16 {
			continue
		}
		o, _ := parseFloat(r.Open)
		h, _ := parseFloat(r.High)
		l, _ := parseFloat(r.Low)
		c, okC := parseFloat(r.Close)
		if !okC || c <= 0 {
			continue
		}
		if o <= 0 {
			o = c
		}
		if h <= 0 {
			h = max(o, c)
		}
		if l <= 0 {
			l = min(o, c)
		}
		vol, _ := parseFloat(r.Volume)
		amt, _ := parseFloat(r.Amount)
		if amt <= 0 && vol > 0 {
			amt = vol * ((o + h + l + c) / 4.0)
		}
		out = append(out, MinuteBar{
			Day:    r.Day,
			Open:   o,
			High:   h,
			Low:    l,
			Close:  c,
			Volume: vol,
			Amount: amt,
		})
	}
	return out, nil
}

// FetchSinaDaily fetches daily K-line bars from Sina (volume is in shares).
func (u *HTTPUpstream) FetchSinaDaily(ctx context.Context, sym string, datalen int) ([]DailyBar, error) {
	if datalen <= 0 {
		datalen = 45
	}
	target := fmt.Sprintf(
		"https://quotes.sina.cn/cn/api/jsonp_v2.php/var%%20_x=/CN_MarketDataService.getKLineData?symbol=%s&scale=240&ma=no&datalen=%d",
		url.QueryEscape(sym), datalen,
	)
	body, err := u.getBytes(ctx, target, "https://finance.sina.com.cn/", 2<<20)
	if err != nil {
		return nil, err
	}
	return ParseSinaDaily(body)
}

func ParseSinaDaily(body []byte) ([]DailyBar, error) {
	payload, err := extractJSONArray(string(body))
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Day    string `json:"day"`
		Open   string `json:"open"`
		High   string `json:"high"`
		Low    string `json:"low"`
		Close  string `json:"close"`
		Volume string `json:"volume"`
		Amount string `json:"amount"`
	}
	if err := json.Unmarshal([]byte(payload), &rows); err != nil {
		return nil, err
	}
	byDate := make(map[string]DailyBar, len(rows))
	for _, r := range rows {
		if len(r.Day) < 10 {
			continue
		}
		d := r.Day[:10]
		o, _ := parseFloat(r.Open)
		h, _ := parseFloat(r.High)
		l, _ := parseFloat(r.Low)
		c, okC := parseFloat(r.Close)
		if !okC || c <= 0 {
			continue
		}
		if o <= 0 {
			o = c
		}
		if h <= 0 {
			h = max(o, c)
		}
		if l <= 0 {
			l = min(o, c)
		}
		vol, _ := parseFloat(r.Volume)
		amt, _ := parseFloat(r.Amount)
		turnYi := amt / 1e8
		if turnYi <= 0 && vol > 0 {
			turnYi = vol * ((o + h + l + c) / 4.0) / 1e8
		}
		byDate[d] = DailyBar{
			Date:       d,
			Open:       o,
			High:       h,
			Low:        l,
			Close:      c,
			Volume:     vol,
			TurnoverYi: turnYi,
		}
	}
	out := make([]DailyBar, 0, len(byDate))
	for _, b := range byDate {
		out = append(out, b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	return out, nil
}

// FetchTencentDaily serves as a backup daily K-line source if Sina daily fails.
func (u *HTTPUpstream) FetchTencentDaily(ctx context.Context, sym string, count int) ([]DailyBar, error) {
	if count <= 0 {
		count = 45
	}
	var lastErr error
	for _, host := range tencentKlineHosts {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		target := fmt.Sprintf("%s/appstock/app/kline/kline?param=%s,day,,,%d&_=%d",
			host, url.QueryEscape(sym), count, time.Now().UnixMilli())
		body, err := u.getBytes(ctx, target, "", 2<<20)
		if err != nil {
			lastErr = err
			continue
		}
		bars, err := parseTencentDaily(body, sym)
		if err == nil && len(bars) > 0 {
			return bars, nil
		}
		lastErr = err
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("empty tencent daily kline for %s", sym)
	}
	return nil, lastErr
}

func parseTencentDaily(body []byte, sym string) ([]DailyBar, error) {
	var root struct {
		Data map[string]map[string]json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(body, &root); err != nil {
		return nil, err
	}
	obj := root.Data[sym]
	if obj == nil {
		for _, v := range root.Data {
			obj = v
			break
		}
	}
	if obj == nil {
		return nil, fmt.Errorf("symbol %s missing", sym)
	}
	var rawArr json.RawMessage
	for _, k := range []string{"day", "qfqday"} {
		if v, ok := obj[k]; ok && len(v) > 2 {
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
		if len(row) < 6 {
			continue
		}
		var d string
		if json.Unmarshal(row[0], &d) != nil || len(d) < 10 {
			continue
		}
		d = d[:10]
		o, _ := parseJSONFloat(row[1])
		c, okC := parseJSONFloat(row[2])
		if !okC || c <= 0 {
			continue
		}
		if o <= 0 {
			o = c
		}
		h, _ := parseJSONFloat(row[3])
		l, _ := parseJSONFloat(row[4])
		if h <= 0 {
			h = max(o, c)
		}
		if l <= 0 {
			l = min(o, c)
		}
		volLots, _ := parseJSONFloat(row[5])
		volShares := volLots * 100.0
		turnYi := volShares * ((o + h + l + c) / 4.0) / 1e8
		byDate[d] = DailyBar{
			Date:       d,
			Open:       o,
			High:       h,
			Low:        l,
			Close:      c,
			Volume:     volShares,
			TurnoverYi: turnYi,
		}
	}
	out := make([]DailyBar, 0, len(byDate))
	for _, b := range byDate {
		out = append(out, b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	return out, nil
}

func parseJSONFloat(raw json.RawMessage) (float64, bool) {
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return parseFloat(s)
	}
	var f float64
	if json.Unmarshal(raw, &f) == nil && !math.IsNaN(f) && !math.IsInf(f, 0) {
		return f, true
	}
	return 0, false
}

// FetchSSEDailyShares fetches official Shanghai Stock Exchange daily ETF shares (in 亿份).
// Passing an empty tradeDate returns the latest published trading day from SSE.
func (u *HTTPUpstream) FetchSSEDailyShares(ctx context.Context, tradeDate string) (map[string]float64, string, error) {
	target := "https://query.sse.com.cn/commonQuery.do?isPagination=true&sqlId=COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L&pageHelp.pageSize=2000"
	if strings.TrimSpace(tradeDate) != "" {
		target += "&STAT_DATE=" + url.QueryEscape(strings.TrimSpace(tradeDate))
	}
	body, err := u.getBytes(ctx, target, "https://www.sse.com.cn/", 4<<20)
	if err != nil {
		return nil, "", err
	}
	return ParseSSEDailyShares(body)
}

func ParseSSEDailyShares(body []byte) (map[string]float64, string, error) {
	var root struct {
		PageHelp struct {
			Data []struct {
				StatDate string `json:"STAT_DATE"`
				SecCode  string `json:"SEC_CODE"`
				TotVol   string `json:"TOT_VOL"` // 万份
			} `json:"data"`
		} `json:"pageHelp"`
	}
	if err := json.Unmarshal(body, &root); err != nil {
		return nil, "", err
	}
	out := make(map[string]float64, len(root.PageHelp.Data))
	statDate := ""
	for _, row := range root.PageHelp.Data {
		code := strings.TrimSpace(row.SecCode)
		if !reCode6.MatchString(code) {
			continue
		}
		// TOT_VOL is in 万份 -> divide by 10000 to get 亿份.
		volWan, ok := parseFloat(strings.ReplaceAll(row.TotVol, ",", ""))
		if !ok || volWan <= 0 {
			continue
		}
		out[code] = volWan / 10000.0
		if statDate == "" && len(row.StatDate) >= 10 {
			statDate = row.StatDate[:10]
		}
	}
	return out, statDate, nil
}
