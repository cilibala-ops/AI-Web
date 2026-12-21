package funds

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	StatusOpen      = "open"
	StatusLimited   = "limited"
	StatusSuspended = "suspended"

	// EastMoney uses 100000000000 (1e11) to denote unlimited daily purchase.
	unlimitedThreshold = 1e9
)

type eastMoneyResponse struct {
	Datas   *eastMoneyBasicInfo `json:"Datas"`
	ErrCode int                 `json:"ErrCode"`
	Success bool                `json:"Success"`
}

type eastMoneyBasicInfo struct {
	FCode      string `json:"FCODE"`
	ShortName  string `json:"SHORTNAME"`
	FType      string `json:"FTYPE"`
	FSRQ       string `json:"FSRQ"`
	RZDF       string `json:"RZDF"`
	DWJZ       string `json:"DWJZ"`
	SYL_Y      string `json:"SYL_Y"`
	SYL_1N     string `json:"SYL_1N"`
	SYL_JN     string `json:"SYL_JN"`
	SGZT       string `json:"SGZT"`
	SGZTMARK   string `json:"SGZTMARK"`
	SHZT       string `json:"SHZT"`
	Rate       string `json:"RATE"`
	MinSG      string `json:"MINSG"`
	MaxSG      string `json:"MAXSG"`
	EndNAV     string `json:"ENDNAV"`
	JJGS       string `json:"JJGS"`
	JJJL       string `json:"JJJL"`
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
	MinSubscribe        *float64 `json:"minSubscribe"`
	FeeRate             string   `json:"feeRate"`
	Nav                 *float64 `json:"nav"`
	NavDate             string   `json:"navDate"`
	DailyChange         *float64 `json:"dailyChange"`
	Return1M            *float64 `json:"return1m"`
	Return1Y            *float64 `json:"return1y"`
	ReturnYTD           *float64 `json:"returnYtd"`
	FundSize            *float64 `json:"fundSize"` // in CNY
	FetchedAt           string   `json:"fetchedAt"`
}

type EastMoneyClient struct {
	httpClient *http.Client
	baseURL    string
}

func NewEastMoneyClient() *EastMoneyClient {
	return &EastMoneyClient{
		httpClient: &http.Client{Timeout: 6 * time.Second},
		baseURL:    "https://fundmobapi.eastmoney.com/FundMNewApi/FundMNBasicInformation",
	}
}

func (c *EastMoneyClient) FetchOne(ctx context.Context, code string) (*Snapshot, error) {
	url := fmt.Sprintf("%s?FCODE=%s&deviceid=1234567&plat=Android&product=EFund&version=6.5.5", c.baseURL, code)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36")
	req.Header.Set("Referer", "https://mpservice.com/516939c37bdb4ba2b1138c50cf69a2e1/release/pages/home/index")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("request eastmoney %s: %w", code, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("eastmoney %s status %d", code, resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	if err != nil {
		return nil, fmt.Errorf("read eastmoney %s: %w", code, err)
	}

	var parsed eastMoneyResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, fmt.Errorf("parse eastmoney %s: %w", code, err)
	}
	if parsed.Datas == nil || parsed.Datas.FCode == "" {
		return nil, fmt.Errorf("fund %s not found", code)
	}

	return NormalizeBasicInfo(parsed.Datas, time.Now()), nil
}

// FetchBatch fetches multiple fund codes with bounded concurrency (default 5)
// to stay gentle on upstream rate limits and 2vCPU/2GB server resources.
func (c *EastMoneyClient) FetchBatch(ctx context.Context, codes []string, concurrency int) (map[string]*Snapshot, map[string]error) {
	if concurrency <= 0 {
		concurrency = 5
	}
	results := make(map[string]*Snapshot, len(codes))
	errs := make(map[string]error)

	var mu sync.Mutex
	sem := make(chan struct{}, concurrency)
	var wg sync.WaitGroup

	for _, code := range codes {
		wg.Add(1)
		go func(fc string) {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				mu.Lock()
				errs[fc] = ctx.Err()
				mu.Unlock()
				return
			}

			snap, err := c.FetchOne(ctx, fc)
			mu.Lock()
			if err != nil {
				errs[fc] = err
			} else {
				results[fc] = snap
			}
			mu.Unlock()
		}(code)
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
			remark = "当前暂停申购"
		case StatusLimited:
			if effLimit != nil {
				remark = fmt.Sprintf("限大额（单日累计限额 ¥%s）", formatCompactAmount(*effLimit))
			} else {
				remark = "限大额申购"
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
		Return1Y:            parseOptionalFloat(raw.SYL_1N),
		ReturnYTD:           parseOptionalFloat(raw.SYL_JN),
		FundSize:            parseOptionalFloat(raw.EndNAV),
		FetchedAt:           now.Format(time.RFC3339),
	}
}

// NormalizePurchaseStatus handles key EastMoney edge cases:
// 1. Suspended funds often retain stale MAXSG numbers -> force status=suspended, limit=0.
// 2. MAXSG >= 1e9 (e.g. 100000000000) means unlimited when open -> status=open, limit=nil.
// 3. Positive finite MAXSG < 1e9 or SGZT containing "限大额" -> status=limited, limit=MAXSG.
func NormalizePurchaseStatus(sgzt string, maxSG string) (string, *float64) {
	s := strings.TrimSpace(sgzt)
	maxVal := parseOptionalFloat(maxSG)

	if strings.Contains(s, "暂停") || strings.Contains(s, "封闭") || strings.Contains(s, "终止") {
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

// DetectIndexAndShare infers default indexType & shareClass from a fund name when adding a custom code.
func DetectIndexAndShare(name string) (indexType string, shareClass string) {
	upper := strings.ToUpper(name)
	switch {
	case strings.Contains(name, "纳斯达克") || strings.Contains(name, "纳指") || strings.Contains(upper, "NASDAQ"):
		indexType = "nasdaq100"
	case strings.Contains(name, "标普500") || strings.Contains(name, "标普") || strings.Contains(upper, "S&P"):
		indexType = "sp500"
	default:
		indexType = "other"
	}

	switch {
	case strings.Contains(name, "美元"):
		shareClass = "USD"
	case strings.HasSuffix(upper, "C") || strings.Contains(upper, ")C") || strings.Contains(upper, "C(") || strings.Contains(name, "C类") || strings.Contains(name, "C人民币"):
		shareClass = "C"
	case strings.HasSuffix(upper, "A") || strings.Contains(upper, ")A") || strings.Contains(upper, "A(") || strings.Contains(name, "A类") || strings.Contains(name, "A人民币"):
		shareClass = "A"
	default:
		shareClass = "OTHER"
	}
	return indexType, shareClass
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
