package stocks

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Filing struct {
	Accession, ReportDate, FilingDate string
}

type Position struct {
	Issuer  string `xml:"nameOfIssuer"`
	Class   string `xml:"titleOfClass"`
	CUSIP   string `xml:"cusip"`
	Value   int64  `xml:"value"`
	Shares  int64  `xml:"shrsOrPrnAmt>sshPrnamt"`
	PutCall string `xml:"putCall"`
}

type SECUpstream interface {
	Filings(context.Context, string) ([]Filing, error)
	Positions(context.Context, string, Filing) ([]Position, error)
	Tickers(context.Context) (map[string]string, error)
}

type HTTPSECUpstream struct {
	client *http.Client
	mu     sync.Mutex
	next   time.Time
}

func NewHTTPSECUpstream() *HTTPSECUpstream {
	return &HTTPSECUpstream{client: &http.Client{Timeout: 25 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

func pause(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return ctx.Err()
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

func (u *HTTPSECUpstream) get(ctx context.Context, target string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "ObservatoryApp research@kaopu.yellven.top")
	u.mu.Lock()
	defer u.mu.Unlock()
	if err = pause(ctx, time.Until(u.next)); err != nil {
		return nil, err
	}
	u.next = time.Now().Add(260 * time.Millisecond)
	resp, err := u.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("SEC HTTP %d", resp.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if int64(len(b)) > limit {
		return nil, fmt.Errorf("SEC payload exceeds %d bytes", limit)
	}
	return b, err
}

func (u *HTTPSECUpstream) Filings(ctx context.Context, cik string) ([]Filing, error) {
	b, err := u.get(ctx, "https://data.sec.gov/submissions/CIK"+cik+".json", 8<<20)
	if err != nil {
		return nil, err
	}
	var data struct {
		Filings struct {
			Recent struct{ Form, AccessionNumber, ReportDate, FilingDate []string }
		}
	}
	if err = json.Unmarshal(b, &data); err != nil {
		return nil, err
	}
	r := data.Filings.Recent
	var out []Filing
	for i, f := range r.Form {
		if f != "13F-HR" || i >= len(r.AccessionNumber) || i >= len(r.ReportDate) || i >= len(r.FilingDate) {
			continue
		}
		if r.ReportDate[i] == "" || (len(out) > 0 && r.ReportDate[i] >= out[0].ReportDate) {
			continue
		}
		out = append(out, Filing{r.AccessionNumber[i], r.ReportDate[i], r.FilingDate[i]})
		if len(out) == 2 {
			return out, nil
		}
	}
	return nil, fmt.Errorf("SEC missing quarterly comparison")
}

func (u *HTTPSECUpstream) Positions(ctx context.Context, cik string, f Filing) ([]Position, error) {
	acc := strings.ReplaceAll(f.Accession, "-", "")
	if _, err := strconv.ParseUint(acc, 10, 64); err != nil {
		return nil, err
	}
	base := "https://www.sec.gov/Archives/edgar/data/" + strings.TrimLeft(cik, "0") + "/" + acc + "/"
	b, err := u.get(ctx, base+"index.json", 2<<20)
	if err != nil {
		return nil, err
	}
	var index struct {
		Directory struct{ Item []struct{ Name string } }
	}
	if err = json.Unmarshal(b, &index); err != nil {
		return nil, err
	}
	var lastErr error
	for _, item := range index.Directory.Item {
		name := strings.ToLower(item.Name)
		if strings.HasSuffix(name, ".xml") && !strings.Contains(name, "primary") && path.Base(name) == name {
			b, err = u.get(ctx, base+url.PathEscape(item.Name), 32<<20)
			if err != nil {
				lastErr = err
				continue
			}
			rows, err := parsePositions(b)
			if err == nil {
				return rows, nil
			}
			lastErr = err
		}
	}
	if lastErr != nil {
		return nil, lastErr
	}
	return nil, fmt.Errorf("SEC information table missing")
}

func parseSECInt(raw string) (int64, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0, nil
	}
	if v, err := strconv.ParseInt(s, 10, 64); err == nil {
		return v, nil
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return 0, err
	}
	if f < 0 {
		return -1, nil
	}
	return int64(f + 0.5), nil
}

func parsePositions(b []byte) ([]Position, error) {
	// encoding/xml matches unqualified tags by local name even with mixed prefixes.
	var table struct {
		Rows []struct {
			Issuer  string `xml:"nameOfIssuer"`
			Class   string `xml:"titleOfClass"`
			CUSIP   string `xml:"cusip"`
			Value   string `xml:"value"`
			Shares  string `xml:"shrsOrPrnAmt>sshPrnamt"`
			PutCall string `xml:"putCall"`
		} `xml:"infoTable"`
	}
	if err := xml.Unmarshal(b, &table); err != nil {
		return nil, err
	}
	if len(table.Rows) == 0 {
		return nil, fmt.Errorf("empty SEC information table")
	}
	out := make([]Position, 0, len(table.Rows))
	for _, raw := range table.Rows {
		val, err1 := parseSECInt(raw.Value)
		shs, err2 := parseSECInt(raw.Shares)
		if strings.TrimSpace(raw.CUSIP) == "" || err1 != nil || err2 != nil || val < 0 || shs < 0 {
			return nil, fmt.Errorf("invalid SEC position")
		}
		out = append(out, Position{
			Issuer:  raw.Issuer,
			Class:   raw.Class,
			CUSIP:   raw.CUSIP,
			Value:   val,
			Shares:  shs,
			PutCall: raw.PutCall,
		})
	}
	return out, nil
}

func (u *HTTPSECUpstream) Tickers(ctx context.Context) (map[string]string, error) {
	b, err := u.get(ctx, "https://www.sec.gov/files/company_tickers.json", 8<<20)
	if err != nil {
		return nil, err
	}
	var rows map[string]struct{ Ticker, Title string }
	if err = json.Unmarshal(b, &rows); err != nil {
		return nil, err
	}
	names := map[string]string{}
	for _, r := range rows {
		key := normalizeIssuer(r.Title)
		if key == "" || r.Ticker == "" {
			continue
		}
		// Ambiguous share classes require an exact CUSIP.
		if prev, ok := names[key]; ok && prev != r.Ticker {
			names[key] = ""
		} else {
			names[key] = r.Ticker
		}
	}
	if len(names) == 0 {
		return nil, fmt.Errorf("empty SEC ticker list")
	}
	return names, nil
}
