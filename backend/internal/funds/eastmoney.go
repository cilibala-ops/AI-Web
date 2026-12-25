package funds

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	mathrand "math/rand/v2"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	StatusOpen      = "open"
	StatusLimited   = "limited"
	StatusSuspended = "suspended"
	StatusPending   = "pending" // No snapshot yet.

	// EastMoney uses 100000000000 (1e11) to denote unlimited daily purchase.
	unlimitedThreshold = 1e9

	defaultCatalogURL      = "https://fund.eastmoney.com/js/fundcode_search.js"
	defaultDetailURL       = "https://fundmobapi.eastmoney.com/FundMNewApi/FundMNDetailInformation"
	defaultTsDataURL       = "https://fundf10.eastmoney.com/tsdata_%s.html"
	defaultDirectLimitsURL = "https://anxinletech.com/instrument-qdii.html"

	defaultBatchConcurrency = 3
	minBatchJitter          = 150 * time.Millisecond
	maxBatchJitter          = 350 * time.Millisecond
	circuitBreakerThreshold = 5
)

var (
	// ErrRateLimited indicates EastMoney returned HTTP 403/429 or explicit rate-limiting.
	ErrRateLimited = errors.New("eastmoney rate limited")

	trackingErrorRegex = regexp.MustCompile(`(?s)年化跟踪误差\s*</th>\s*<th[^>]*>\s*同类平均跟踪误差\s*</th>\s*</tr>\s*<tr[^>]*>\s*<td[^>]*>[^<]*</td>\s*<td[^>]*>\s*([0-9]+(?:\.[0-9]+)?)\s*%`)
	htmlTrRegex        = regexp.MustCompile(`(?s)<tr[^>]*>(.*?)</tr>`)
	htmlTdRegex        = regexp.MustCompile(`(?s)<td[^>]*>(.*?)</td>`)
	htmlTagRegex       = regexp.MustCompile(`<[^>]+>`)
	fundCodeParenRegex = regexp.MustCompile(`[（(](\d{6})[）)]`)
	directAmtRegex     = regexp.MustCompile(`直销\s*([0-9,]+(?:\.[0-9]+)?)\s*(万)?元`)
	genericAmtRegex    = regexp.MustCompile(`([0-9,]+(?:\.[0-9]+)?)\s*(万)?元`)

	mobileUserAgents = []string{
		"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
		"Mozilla/5.0 (Linux; Android 13; SM-S9180) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
		"Mozilla/5.0 (Linux; Android 14; 23116PN5BC) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
	}
)

// DiscoveredFund represents an off-exchange US index QDII fund found in EastMoney's full catalog.
type DiscoveredFund struct {
	Code       string
	Name       string
	FundType   string
	IndexType  string
	ShareClass string
}

type eastMoneyResponse struct {
	Datas   *eastMoneyBasicInfo `json:"Datas"`
	ErrCode int                 `json:"ErrCode"`
	Success bool                `json:"Success"`
}

type eastMoneyBasicInfo struct {
	FCode     string `json:"FCODE"`
	ShortName string `json:"SHORTNAME"`
	FType     string `json:"FTYPE"`
	FSRQ      string `json:"FSRQ"`
	RZDF      string `json:"RZDF"`
	DWJZ      string `json:"DWJZ"`
	SYL_Y     string `json:"SYL_Y"`
	SYL_6Y    string `json:"SYL_6Y"`
	SYL_1N    string `json:"SYL_1N"`
	SYL_3N    string `json:"SYL_3N"`
	SYL_JN    string `json:"SYL_JN"`
	SYL_LN    string `json:"SYL_LN"`
	EstabDate string `json:"ESTABDATE"`
	FegmRQ    string `json:"FEGMRQ"`
	SGZT      string `json:"SGZT"`
	SGZTMARK  string `json:"SGZTMARK"`
	SHZT      string `json:"SHZT"`
	DTZT      string `json:"DTZT"`
	Buy       bool   `json:"BUY"`
	Rate      string `json:"RATE"`
	MinSG     string `json:"MINSG"`
	MaxSG     string `json:"MAXSG"`
	EndNAV    string `json:"ENDNAV"`
	JJGS      string `json:"JJGS"`
	JJJL      string `json:"JJJL"`
}

type eastMoneyDetailResponse struct {
	Datas   *eastMoneyDetailInfo `json:"Datas"`
	ErrCode int                  `json:"ErrCode"`
	Success bool                 `json:"Success"`
}

type eastMoneyDetailInfo struct {
	FCode     string `json:"FCODE"`
	MgrExp    string `json:"MGREXP"`
	TrustExp  string `json:"TRUSTEXP"`
	SalesExp  string `json:"SALESEXP"`
	EstabDate string `json:"ESTABDATE"`
	FegmRQ    string `json:"FEGMRQ"`
}

// StaticMeta holds slowly-changing fund metadata (annual fee rates and annualized tracking error)
// cached for 30 days in SQLite to avoid recurring requests to EastMoney.
type StaticMeta struct {
	Code            string
	ManagementFee   string
	CustodyFee      string
	SalesServiceFee string
	TrackingError   *float64
	FetchedAt       string
}

type Snapshot struct {
	Code                string   `json:"code"`
	Name                string   `json:"name"`
	Company             string   `json:"company"`
	Manager             string   `json:"manager"`
	Status              string   `json:"status"`
	RawStatus           string   `json:"rawStatus"`
	StatusRemark        string   `json:"statusRemark"`
	EffectiveDailyLimit *float64 `json:"effectiveDailyLimit"` // nil = unlimited, 0 = suspended, >0 = exact cap in CNY
	DirectDailyLimit    *float64 `json:"directDailyLimit"`    // direct channel daily cap in CNY (nil = unknown)
	MinSubscribe        *float64 `json:"minSubscribe"`
	FeeRate             string   `json:"feeRate"`
	Nav                 *float64 `json:"nav"`
	NavDate             string   `json:"navDate"`
	DailyChange         *float64 `json:"dailyChange"`
	Return1M            *float64 `json:"return1m"`
	Return6M            *float64 `json:"return6m"`
	Return1Y            *float64 `json:"return1y"`
	Return3Y            *float64 `json:"return3y"`
	ReturnYTD           *float64 `json:"returnYtd"`
	ReturnSince         *float64 `json:"returnSince"`
	InceptionDate       string   `json:"inceptionDate"`
	FundSize            *float64 `json:"fundSize"` // in CNY
	FundSizeDate        string   `json:"fundSizeDate"`
	ManagementFee       string   `json:"managementFee"`
	CustodyFee          string   `json:"custodyFee"`
	SalesServiceFee     string   `json:"salesServiceFee"`
	TrackingError       *float64 `json:"trackingError"`
	FetchedAt           string   `json:"fetchedAt"`
}

type EastMoneyClient struct {
	httpClient      *http.Client
	catalogClient   *http.Client
	baseURL         string
	detailURL       string
	tsDataURLFmt    string
	catalogURL      string
	directLimitsURL string
}

func NewEastMoneyClient() *EastMoneyClient {
	transport := &http.Transport{
		MaxIdleConns:          16,
		MaxIdleConnsPerHost:   6,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   8 * time.Second,
		ResponseHeaderTimeout: 10 * time.Second,
		ForceAttemptHTTP2:     true,
	}
	return &EastMoneyClient{
		httpClient:      &http.Client{Timeout: 10 * time.Second, Transport: transport},
		catalogClient:   &http.Client{Timeout: 25 * time.Second, Transport: transport},
		baseURL:         "https://fundmobapi.eastmoney.com/FundMNewApi/FundMNBasicInformation",
		detailURL:       defaultDetailURL,
		tsDataURLFmt:    defaultTsDataURL,
		catalogURL:      defaultCatalogURL,
		directLimitsURL: defaultDirectLimitsURL,
	}
}

// FetchDirectLimits fetches announcement-verified direct-channel daily purchase limits
// from QDII额度日报 (anxinletech.com) in a single lightweight HTTP GET.
func (c *EastMoneyClient) FetchDirectLimits(ctx context.Context) (map[string]*float64, error) {
	url := c.directLimitsURL
	if url == "" {
		url = defaultDirectLimitsURL
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")

	client := c.catalogClient
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch direct limits: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("direct limits status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return nil, fmt.Errorf("read direct limits: %w", err)
	}
	return ParseAnxinDirectLimitsHTML(body), nil
}

// ParseAnxinDirectLimitsHTML extracts per-fund direct-channel daily limits (in CNY)
// from anxinletech.com's instrument-qdii.html table.
func ParseAnxinDirectLimitsHTML(html []byte) map[string]*float64 {
	out := make(map[string]*float64)
	rows := htmlTrRegex.FindAllSubmatch(html, -1)
	for _, row := range rows {
		tds := htmlTdRegex.FindAllSubmatch(row[1], -1)
		if len(tds) < 3 {
			continue
		}
		nameCell := cleanHTMLText(tds[0][1])
		mcode := fundCodeParenRegex.FindStringSubmatch(nameCell)
		if len(mcode) < 2 {
			continue
		}
		code := mcode[1]
		statusTxt := cleanHTMLText(tds[1][1])
		limitTxt := cleanHTMLText(tds[2][1])

		if strings.Contains(statusTxt, "暂停") || strings.Contains(statusTxt, "场内") {
			zero := 0.0
			out[code] = &zero
			continue
		}
		if m := directAmtRegex.FindStringSubmatch(limitTxt); len(m) >= 2 {
			if v, ok := parseAmountUnit(m[1], m[2]); ok {
				out[code] = &v
				continue
			}
		}
		if strings.Contains(strings.ReplaceAll(limitTxt, " ", ""), "直销暂停") {
			zero := 0.0
			out[code] = &zero
			continue
		}
		// A labelled agency amount is not a fallback for a missing direct quote.
		labelled := strings.Contains(limitTxt, "代销") || strings.Contains(limitTxt, "直销")
		if strings.Contains(strings.ReplaceAll(limitTxt, " ", ""), "直销不限") ||
			(!labelled && (strings.Contains(limitTxt, "不限") || strings.Contains(statusTxt, "不限"))) {
			unlim := 1e11
			out[code] = &unlim
			continue
		}
		if labelled {
			continue
		}
		if m := genericAmtRegex.FindStringSubmatch(limitTxt); len(m) >= 2 {
			if v, ok := parseAmountUnit(m[1], m[2]); ok {
				out[code] = &v
				continue
			}
		}
		// Unknown or missing values must retain the last confirmed limit.
	}
	return out
}

func cleanHTMLText(raw []byte) string {
	s := htmlTagRegex.ReplaceAllString(string(raw), " ")
	return strings.Join(strings.Fields(s), " ")
}

func parseAmountUnit(numStr, unit string) (float64, bool) {
	cleaned := strings.ReplaceAll(strings.TrimSpace(numStr), ",", "")
	v, err := strconv.ParseFloat(cleaned, 64)
	if err != nil {
		return 0, false
	}
	if unit == "万" {
		v *= 10000
	}
	return v, true
}

func randomDeviceID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("%016x%016x", mathrand.Uint64(), mathrand.Uint64())
	}
	return hex.EncodeToString(b[:])
}

func pickUserAgent() string {
	return mobileUserAgents[mathrand.IntN(len(mobileUserAgents))]
}

func jitterDuration(minD, maxD time.Duration) time.Duration {
	if maxD <= minD {
		return minD
	}
	return minD + time.Duration(mathrand.Int64N(int64(maxD-minD)))
}

func sleepWithContext(ctx context.Context, d time.Duration) bool {
	if d <= 0 {
		return ctx.Err() == nil
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return true
	case <-ctx.Done():
		return false
	}
}

// HasRateLimitError reports whether any error in a batch result indicates upstream rate-limiting.
func HasRateLimitError(errs map[string]error) bool {
	for _, err := range errs {
		if errors.Is(err, ErrRateLimited) {
			return true
		}
	}
	return false
}

// DiscoverUSIndexFunds scans EastMoney's full fund catalog and returns all off-exchange
// QDII funds tracking NASDAQ-100 (incl. NASDAQ Tech feeder) and S&P 500.
func (c *EastMoneyClient) DiscoverUSIndexFunds(ctx context.Context) ([]DiscoveredFund, error) {
	catalogURL := c.catalogURL
	if catalogURL == "" {
		catalogURL = defaultCatalogURL
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, catalogURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36")
	req.Header.Set("Referer", "https://fund.eastmoney.com/")

	client := c.catalogClient
	if client == nil {
		client = &http.Client{Timeout: 25 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch eastmoney catalog: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusForbidden {
		return nil, fmt.Errorf("%w: eastmoney catalog status %d", ErrRateLimited, resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("eastmoney catalog status %d", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 16*1024*1024))
	if err != nil {
		return nil, fmt.Errorf("read eastmoney catalog: %w", err)
	}

	return ParseUSIndexCatalog(body)
}

// ParseUSIndexCatalog extracts all off-exchange NASDAQ-100 and S&P 500 funds from fundcode_search.js bytes.
func ParseUSIndexCatalog(body []byte) ([]DiscoveredFund, error) {
	start, end := bytes.IndexByte(body, '['), bytes.LastIndexByte(body, ']')
	if start < 0 || end <= start {
		return nil, errors.New("基金目录格式错误")
	}
	dec := json.NewDecoder(bytes.NewReader(body[start : end+1]))
	if _, err := dec.Token(); err != nil {
		return nil, err
	}
	discovered := make([]DiscoveredFund, 0, 128)
	seen := make(map[string]struct{}, 128)
	var row []string
	for dec.More() {
		if err := dec.Decode(&row); err != nil {
			return nil, fmt.Errorf("parse eastmoney catalog json: %w", err)
		}
		if len(row) < 4 {
			continue
		}
		code := strings.TrimSpace(row[0])
		name := strings.TrimSpace(row[2])
		ftype := strings.TrimSpace(row[3])
		if len(code) != 6 || name == "" {
			continue
		}
		indexType, ok := MatchUSIndexCatalogFund(name, ftype)
		if !ok {
			continue
		}
		if _, dup := seen[code]; dup {
			continue
		}
		seen[code] = struct{}{}

		_, shareClass := DetectIndexAndShare(name)
		discovered = append(discovered, DiscoveredFund{
			Code:       code,
			Name:       name,
			FundType:   ftype,
			IndexType:  indexType,
			ShareClass: shareClass,
		})
	}
	if _, err := dec.Token(); err != nil {
		return nil, err
	}
	return discovered, nil
}

// MatchUSIndexCatalogFund determines whether a catalog entry is an off-exchange
// NASDAQ-100 or S&P 500 QDII fund (excluding exchange-traded pure ETFs and backend shares).
func MatchUSIndexCatalogFund(name string, ftype string) (string, bool) {
	// Exclude pure exchange ETFs (keep ETF联接 / feeder funds).
	if strings.Contains(name, "ETF") && !strings.Contains(name, "联接") {
		return "", false
	}
	if strings.Contains(name, "后端") {
		return "", false
	}
	// Exclude exchange-only ETF fund types if name omitted "ETF".
	if strings.Contains(ftype, "场内") && !strings.Contains(name, "LOF") && !strings.Contains(name, "联接") {
		return "", false
	}

	switch {
	case strings.Contains(name, "纳斯达克100") || strings.Contains(name, "纳指100") || strings.Contains(name, "纳斯达克科技"):
		return "nasdaq100", true
	case strings.Contains(name, "标普500"):
		return "sp500", true
	default:
		return "", false
	}
}

func (c *EastMoneyClient) FetchOne(ctx context.Context, code string) (*Snapshot, error) {
	return c.fetchOneWithSession(ctx, code, randomDeviceID(), pickUserAgent())
}

func (c *EastMoneyClient) fetchOneWithSession(ctx context.Context, code, deviceID, userAgent string) (*Snapshot, error) {
	var lastErr error
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			backoff := jitterDuration(600*time.Millisecond, 1100*time.Millisecond)
			if !sleepWithContext(ctx, backoff) {
				return nil, ctx.Err()
			}
		}

		snap, retryable, err := c.doFetchOne(ctx, code, deviceID, userAgent)
		if err == nil {
			return snap, nil
		}
		lastErr = err
		if !retryable || errors.Is(err, ErrRateLimited) || errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return nil, err
		}
	}
	return nil, lastErr
}

func (c *EastMoneyClient) doFetchOne(ctx context.Context, code, deviceID, userAgent string) (*Snapshot, bool, error) {
	url := fmt.Sprintf("%s?FCODE=%s&deviceid=%s&plat=Android&product=EFund&version=6.5.5", c.baseURL, code, deviceID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, false, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Referer", "https://mpservice.com/516939c37bdb4ba2b1138c50cf69a2e1/release/pages/home/index")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, true, fmt.Errorf("request eastmoney %s: %w", code, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusForbidden {
		return nil, false, fmt.Errorf("%w: eastmoney %s status %d", ErrRateLimited, code, resp.StatusCode)
	}
	if resp.StatusCode >= 500 {
		return nil, true, fmt.Errorf("eastmoney %s server status %d", code, resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, false, fmt.Errorf("eastmoney %s status %d", code, resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	if err != nil {
		return nil, true, fmt.Errorf("read eastmoney %s: %w", code, err)
	}

	var parsed eastMoneyResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, false, fmt.Errorf("parse eastmoney %s: %w", code, err)
	}
	if parsed.Datas == nil || parsed.Datas.FCode == "" {
		return nil, false, fmt.Errorf("fund %s not found", code)
	}

	return NormalizeBasicInfo(parsed.Datas, time.Now()), false, nil
}

// FetchBatch fetches multiple fund codes with low bounded concurrency, randomized pacing jitter,
// connection reuse, and an automatic circuit breaker on HTTP 403/429 or consecutive failures.
func (c *EastMoneyClient) FetchBatch(ctx context.Context, codes []string, concurrency int) (map[string]*Snapshot, map[string]error) {
	if concurrency <= 0 {
		concurrency = defaultBatchConcurrency
	}
	results := make(map[string]*Snapshot, len(codes))
	errs := make(map[string]error)
	if len(codes) == 0 {
		return results, errs
	}

	// Shuffle order each batch so upstream traffic does not look like an identical deterministic loop.
	shuffled := make([]string, len(codes))
	copy(shuffled, codes)
	mathrand.Shuffle(len(shuffled), func(i, j int) {
		shuffled[i], shuffled[j] = shuffled[j], shuffled[i]
	})

	batchCtx, batchCancel := context.WithCancel(ctx)
	defer batchCancel()

	deviceID := randomDeviceID()
	userAgent := pickUserAgent()

	jobs := make(chan string, len(shuffled))
	for _, code := range shuffled {
		jobs <- code
	}
	close(jobs)

	var mu sync.Mutex
	consecutiveErrs := 0
	tripped := false

	var wg sync.WaitGroup
	workerCount := concurrency
	if workerCount > len(shuffled) {
		workerCount = len(shuffled)
	}

	for w := 0; w < workerCount; w++ {
		wg.Add(1)
		go func(workerID int) {
			defer wg.Done()
			// Stagger initial worker start slightly to smooth out opening burst.
			if workerID > 0 {
				if !sleepWithContext(batchCtx, jitterDuration(80*time.Millisecond, 220*time.Millisecond)) {
					return
				}
			}

			first := true
			for fc := range jobs {
				if batchCtx.Err() != nil {
					return
				}
				if !first {
					if !sleepWithContext(batchCtx, jitterDuration(minBatchJitter, maxBatchJitter)) {
						return
					}
				}
				first = false

				snap, err := c.fetchOneWithSession(batchCtx, fc, deviceID, userAgent)
				mu.Lock()
				if err != nil {
					errs[fc] = err
					consecutiveErrs++
					if errors.Is(err, ErrRateLimited) {
						if !tripped {
							tripped = true
							log.Printf("[eastmoney] rate limit detected on %s; tripping circuit breaker for this cycle", fc)
							batchCancel()
						}
					} else if consecutiveErrs >= circuitBreakerThreshold && !tripped {
						tripped = true
						log.Printf("[eastmoney] %d consecutive fetch errors (latest %s: %v); tripping circuit breaker", consecutiveErrs, fc, err)
						batchCancel()
					}
				} else {
					results[fc] = snap
					consecutiveErrs = 0
				}
				mu.Unlock()
			}
		}(w)
	}

	wg.Wait()
	return results, errs
}

// NormalizeBasicInfo converts raw EastMoney strings into reliable typed fields.
func NormalizeBasicInfo(raw *eastMoneyBasicInfo, now time.Time) *Snapshot {
	status, effLimit := NormalizePurchaseStatus(raw.SGZT, raw.MaxSG)
	remark := strings.TrimSpace(raw.SGZTMARK)
	if remark == "" || remark == "--" {
		switch status {
		case StatusSuspended:
			if strings.Contains(raw.SGZT, "封闭") {
				remark = "当前处于封闭期，暂停申购"
			} else if strings.TrimSpace(raw.DTZT) == "1" {
				remark = "暂停普通申购（支持定投）"
			} else {
				remark = "当前暂停申购"
			}
		case StatusLimited:
			if effLimit != nil {
				remark = fmt.Sprintf("限大额（单日累计限额 ¥%s）", formatCompactAmount(*effLimit))
			} else {
				remark = "限大额（具体单日限额以基金公司直销/代销渠道为准）"
			}
		case StatusOpen:
			remark = "开放申购，单日不限额"
		}
	}

	return &Snapshot{
		Code:                strings.TrimSpace(raw.FCode),
		Name:                strings.TrimSpace(raw.ShortName),
		Company:             cleanDash(raw.JJGS),
		Manager:             cleanDash(raw.JJJL),
		Status:              status,
		RawStatus:           cleanDash(raw.SGZT),
		StatusRemark:        remark,
		EffectiveDailyLimit: effLimit,
		MinSubscribe:        parseOptionalFloat(raw.MinSG),
		FeeRate:             cleanDash(raw.Rate),
		Nav:                 parseOptionalFloat(raw.DWJZ),
		NavDate:             cleanDash(raw.FSRQ),
		DailyChange:         parseOptionalFloat(raw.RZDF),
		Return1M:            parseOptionalFloat(raw.SYL_Y),
		Return6M:            parseOptionalFloat(raw.SYL_6Y),
		Return1Y:            parseOptionalFloat(raw.SYL_1N),
		Return3Y:            parseOptionalFloat(raw.SYL_3N),
		ReturnYTD:           parseOptionalFloat(raw.SYL_JN),
		ReturnSince:         parseOptionalFloat(raw.SYL_LN),
		InceptionDate:       cleanDash(raw.EstabDate),
		FundSize:            parseOptionalFloat(raw.EndNAV),
		FundSizeDate:        cleanDash(raw.FegmRQ),
		FetchedAt:           now.Format(time.RFC3339),
	}
}

// ParseTrackingErrorHTML extracts the annualized tracking error percentage from fundf10 tsdata HTML.
func ParseTrackingErrorHTML(html []byte) *float64 {
	m := trackingErrorRegex.FindSubmatch(html)
	if len(m) < 2 {
		return nil
	}
	return parseOptionalFloat(string(m[1]))
}

// FetchStaticMetaBatch gently fetches annual fee rates (management/custody/sales) and
// annualized tracking error for funds missing cached static metadata.
func (c *EastMoneyClient) FetchStaticMetaBatch(ctx context.Context, codes []string) (map[string]*StaticMeta, map[string]error) {
	results := make(map[string]*StaticMeta, len(codes))
	errs := make(map[string]error)
	if len(codes) == 0 {
		return results, errs
	}

	shuffled := make([]string, len(codes))
	copy(shuffled, codes)
	mathrand.Shuffle(len(shuffled), func(i, j int) {
		shuffled[i], shuffled[j] = shuffled[j], shuffled[i]
	})

	batchCtx, batchCancel := context.WithCancel(ctx)
	defer batchCancel()

	deviceID := randomDeviceID()
	userAgent := pickUserAgent()

	jobs := make(chan string, len(shuffled))
	for _, code := range shuffled {
		jobs <- code
	}
	close(jobs)

	var mu sync.Mutex
	consecutiveErrs := 0
	tripped := false

	workerCount := 2
	if workerCount > len(shuffled) {
		workerCount = len(shuffled)
	}

	var wg sync.WaitGroup
	for w := 0; w < workerCount; w++ {
		wg.Add(1)
		go func(workerID int) {
			defer wg.Done()
			if workerID > 0 {
				if !sleepWithContext(batchCtx, jitterDuration(180*time.Millisecond, 360*time.Millisecond)) {
					return
				}
			}

			first := true
			for fc := range jobs {
				if batchCtx.Err() != nil {
					return
				}
				if !first {
					if !sleepWithContext(batchCtx, jitterDuration(220*time.Millisecond, 460*time.Millisecond)) {
						return
					}
				}
				first = false

				meta, err := c.fetchStaticMetaOne(batchCtx, fc, deviceID, userAgent)
				mu.Lock()
				if err != nil {
					errs[fc] = err
					consecutiveErrs++
					if errors.Is(err, ErrRateLimited) || consecutiveErrs >= circuitBreakerThreshold {
						if !tripped {
							tripped = true
							log.Printf("[eastmoney-meta] stopping static meta backfill early on %s: %v", fc, err)
							batchCancel()
						}
					}
				} else {
					results[fc] = meta
					consecutiveErrs = 0
				}
				mu.Unlock()
			}
		}(w)
	}

	wg.Wait()
	return results, errs
}

func (c *EastMoneyClient) fetchStaticMetaOne(ctx context.Context, code, deviceID, userAgent string) (*StaticMeta, error) {
	detailBase := c.detailURL
	if detailBase == "" {
		detailBase = defaultDetailURL
	}
	url := fmt.Sprintf("%s?FCODE=%s&deviceid=%s&plat=Android&product=EFund&version=6.5.5", detailBase, code, deviceID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Referer", "https://mpservice.com/516939c37bdb4ba2b1138c50cf69a2e1/release/pages/home/index")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusForbidden {
		return nil, fmt.Errorf("%w: detail %s status %d", ErrRateLimited, code, resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("detail %s status %d", code, resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	if err != nil {
		return nil, err
	}

	var parsed eastMoneyDetailResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}

	meta := &StaticMeta{
		Code:      code,
		FetchedAt: time.Now().Format(time.RFC3339),
	}
	if parsed.Datas != nil {
		meta.ManagementFee = cleanDash(parsed.Datas.MgrExp)
		meta.CustodyFee = cleanDash(parsed.Datas.TrustExp)
		meta.SalesServiceFee = cleanDash(parsed.Datas.SalesExp)
	}

	// Best-effort tracking error scrape from fundf10 tsdata page (non-fatal if absent).
	if sleepWithContext(ctx, jitterDuration(100*time.Millisecond, 220*time.Millisecond)) {
		tsFmt := c.tsDataURLFmt
		if tsFmt == "" {
			tsFmt = defaultTsDataURL
		}
		tsReq, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf(tsFmt, code), nil)
		if err == nil {
			tsReq.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
			tsReq.Header.Set("Referer", "https://fundf10.eastmoney.com/")
			if tsResp, err := c.httpClient.Do(tsReq); err == nil {
				defer tsResp.Body.Close()
				if tsResp.StatusCode == http.StatusTooManyRequests || tsResp.StatusCode == http.StatusForbidden {
					return nil, fmt.Errorf("%w: tsdata %s status %d", ErrRateLimited, code, tsResp.StatusCode)
				}
				if tsResp.StatusCode == http.StatusOK {
					if html, err := io.ReadAll(io.LimitReader(tsResp.Body, 512*1024)); err == nil {
						meta.TrackingError = ParseTrackingErrorHTML(html)
					}
				}
			}
		}
	}

	return meta, nil
}

// NormalizePurchaseStatus handles key EastMoney edge cases:
// 1. Suspended/closed/unlaunched funds often retain stale MAXSG numbers -> force status=suspended, limit=0.
// 2. MAXSG >= 1e9 (e.g. 100000000000) means unlimited when open -> status=open, limit=nil.
// 3. Positive finite MAXSG < 1e9 or SGZT containing "限大额" -> status=limited, limit=MAXSG (or nil if undisclosed).
func NormalizePurchaseStatus(sgzt string, maxSG string) (string, *float64) {
	s := strings.TrimSpace(sgzt)
	maxVal := parseOptionalFloat(maxSG)

	if s == "" || s == "--" ||
		strings.Contains(s, "暂停") ||
		strings.Contains(s, "封闭") ||
		strings.Contains(s, "终止") ||
		strings.Contains(s, "暂未开放") ||
		strings.Contains(s, "场内") {
		zero := 0.0
		return StatusSuspended, &zero
	}

	if strings.Contains(s, "限大额") || strings.Contains(s, "限购") {
		if maxVal != nil && *maxVal > 0 && *maxVal < unlimitedThreshold {
			v := *maxVal
			return StatusLimited, &v
		}
		return StatusLimited, nil
	}

	if maxVal != nil && *maxVal > 0 && *maxVal < unlimitedThreshold {
		v := *maxVal
		return StatusLimited, &v
	}

	return StatusOpen, nil
}

// DetectIndexAndShare infers default indexType & shareClass from a fund name.
func DetectIndexAndShare(name string) (indexType string, shareClass string) {
	upper := strings.ToUpper(strings.TrimSpace(name))
	switch {
	case strings.Contains(name, "纳斯达克") || strings.Contains(name, "纳指") || strings.Contains(upper, "NASDAQ"):
		indexType = "nasdaq100"
	case strings.Contains(name, "标普500") || strings.Contains(name, "标普") || strings.Contains(upper, "S&P"):
		indexType = "sp500"
	default:
		indexType = "other"
	}

	shareClass = detectShareClass(name, upper)
	return indexType, shareClass
}

func detectShareClass(name string, upper string) string {
	// USD / foreign currency shares first (e.g. 美元, 美元现汇, 美元现钞, 美汇, 美钞).
	if strings.Contains(name, "美元") ||
		strings.Contains(name, "美钞") ||
		strings.Contains(name, "美汇") ||
		strings.Contains(name, "现汇") ||
		strings.Contains(name, "现钞") {
		return "USD"
	}

	// Strip trailing currency markers like "(人民币)" or "人民币" so trailing share letter is exposed.
	cleaned := strings.TrimSpace(upper)
	for _, suf := range []string{"(人民币)", "（人民币）", "人民币"} {
		cleaned = strings.TrimSpace(strings.TrimSuffix(cleaned, suf))
	}

	// 1. Check trailing share class letter on cleaned name (most reliable, immune to ETF/QDII/FOF/LOF).
	shareLetters := []string{"A", "C", "D", "E", "F", "I", "T"}
	for _, letter := range shareLetters {
		if strings.HasSuffix(cleaned, letter) {
			// Guard against ending in "ETF", "LOF", "FOF", "QDII" when no share letter exists.
			if strings.HasSuffix(cleaned, "ETF") ||
				strings.HasSuffix(cleaned, "LOF") ||
				strings.HasSuffix(cleaned, "FOF") ||
				strings.HasSuffix(cleaned, "QDII") {
				break
			}
			return letter
		}
	}

	// 2. Check explicit share class markers inside the name (e.g. ")A", "A类", "A人民币", "人民币A").
	for _, letter := range shareLetters {
		if strings.Contains(upper, ")"+letter) ||
			strings.Contains(upper, "）"+letter) ||
			strings.Contains(name, letter+"类") ||
			strings.Contains(name, letter+"人民币") ||
			strings.Contains(name, "人民币"+letter) {
			return letter
		}
	}

	return "OTHER"
}

// ReconcileDirectLimit attaches the announcement-verified direct channel limit to a snapshot.
// If EastMoney reports "限大额" with no disclosed agency limit (typically non-Tiantian share classes
// like D shares) AND the official announcement reports direct limit = 0 (suspended), normalize the
// snapshot to StatusSuspended so it does not appear as falsely purchasable or drop out of the pool.
func ReconcileDirectLimit(snap *Snapshot, direct *float64) {
	if snap == nil || direct == nil {
		return
	}
	v := *direct
	snap.DirectDailyLimit = &v
	if snap.Status == StatusLimited && snap.EffectiveDailyLimit == nil && v == 0 {
		zero := 0.0
		snap.Status = StatusSuspended
		snap.EffectiveDailyLimit = &zero
		snap.StatusRemark = "代销未开放（公告口径暂停申购）"
	}
}

// ClassifyLimitChange compares previous and current purchase limits to emit change events.
func ClassifyLimitChange(prevStatus string, prevLimit *float64, newStatus string, newLimit *float64) (string, bool) {
	if prevStatus == "" {
		return "", false
	}
	if prevStatus == newStatus && equalFloatPtr(prevLimit, newLimit) {
		return "", false
	}

	if newStatus == StatusSuspended && prevStatus != StatusSuspended {
		return "suspended", true
	}
	if prevStatus == StatusSuspended && newStatus != StatusSuspended {
		return "reopened", true
	}
	if newStatus == StatusOpen && prevStatus == StatusLimited {
		return "relaxed", true
	}
	if prevStatus == StatusOpen && newStatus == StatusLimited {
		return "tightened", true
	}
	if prevStatus == StatusLimited && newStatus == StatusLimited && prevLimit != nil && newLimit != nil {
		if *newLimit > *prevLimit {
			return "relaxed", true
		}
		if *newLimit < *prevLimit {
			return "tightened", true
		}
	}
	return "changed", true
}

// ClassifyDirectLimitChange ignores missing announcements and an initial zero quota.
func ClassifyDirectLimitChange(prevDirect, newDirect *float64) (string, bool) {
	if newDirect == nil {
		return "", false
	}
	if prevDirect == nil {
		if *newDirect > 0 {
			return "direct_relaxed", true
		}
		return "", false
	}
	if *newDirect == *prevDirect {
		return "", false
	}
	if *newDirect > *prevDirect {
		return "direct_relaxed", true
	}
	return "direct_tightened", true
}

func equalFloatPtr(a, b *float64) bool {
	if a == nil && b == nil {
		return true
	}
	if a == nil || b == nil {
		return false
	}
	return *a == *b
}

func parseOptionalFloat(s string) *float64 {
	t := strings.TrimSpace(s)
	if t == "" || t == "--" || t == "null" {
		return nil
	}
	t = strings.TrimSuffix(t, "%")
	v, err := strconv.ParseFloat(t, 64)
	if err != nil {
		return nil
	}
	return &v
}

func cleanDash(s string) string {
	t := strings.TrimSpace(s)
	if t == "--" {
		return ""
	}
	return t
}

func formatCompactAmount(v float64) string {
	if v == float64(int64(v)) {
		return strconv.FormatInt(int64(v), 10)
	}
	return strconv.FormatFloat(v, 'f', 2, 64)
}
