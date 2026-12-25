package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"observatory/internal/kline"
	"observatory/internal/radar"
	"observatory/internal/stocks"
)

type stockSource struct{ radar.Upstream }

func (stockSource) Search(context.Context, string) ([]stocks.StockMatch, error) {
	return []stocks.StockMatch{{Symbol: "sh600519", Market: "sh", Name: "贵州茅台"}}, nil
}

func (stockSource) FetchQuote(context.Context, string) (stocks.StockQuote, error) {
	return stocks.StockQuote{Price: 100}, nil
}

func (stockSource) FetchFinancials(_ context.Context, market, code string) (stocks.Financials, error) {
	return stocks.Financials{Name: code, Reports: []stocks.AnnualReport{{Date: "2025-12-31"}}}, nil
}

func (stockSource) FetchQuarterly(context.Context, string, string) (stocks.QuarterlyData, error) {
	return stocks.QuarterlyData{}, nil
}

func (stockSource) FetchTencentKline(context.Context, string, int, string) ([]radar.DailyBar, error) {
	return nil, nil
}

func TestStockLookupRoutes(t *testing.T) {
	s := testServer(t)
	source := stockSource{}
	s.stocksSvc = stocks.NewService(s.db, source, nil)
	s.stocksSvc.SetXRayUpstream(source)
	h := s.Router()
	var results []stocks.XRay
	body := request(t, h, "GET", "/api/stocks/compare?symbols=NVDA%2C00700%2C600519", "", 200)
	if err := json.Unmarshal([]byte(body), &results); err != nil || len(results) != 3 || results[0].Symbol != "usNVDA" || results[1].Symbol != "hk00700" || results[2].Symbol != "sh600519" {
		t.Fatal(body, err)
	}
	for _, x := range results {
		if x.Quarterly == nil || x.Quarterly.Cards == nil || x.Quarterly.Reports == nil {
			t.Fatal(body)
		}
	}
	request(t, h, "GET", "/api/stocks/xray?symbol=600519", "", 200)
	request(t, h, "GET", "/api/stocks/search?q=600519", "", 200)
	for _, path := range []string{"search?q=", "xray?symbol=..", "compare?symbols=A,B,C,D", "compare?symbols=NVDA,usNVDA.OQ"} {
		request(t, h, "GET", "/api/stocks/"+path, "", 400)
	}
}

func TestAdminStocksAndKlineRequireAuth(t *testing.T) {
	h := testServer(t).Router()
	for _, route := range []string{
		"GET /stocks", "POST /stocks/sync", "DELETE /stocks/xray-cache", "DELETE /stocks/xray-cache/usNVDA",
		"GET /kline", "POST /kline/sync", "DELETE /kline/leaderboard", "DELETE /kline/leaderboard/1",
	} {
		method, path, _ := strings.Cut(route, " ")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, "/api/admin"+path, nil))
		if w.Code != 401 {
			t.Errorf("%s: %d", route, w.Code)
		}
	}
}

type adminSEC struct{}

func (adminSEC) Tickers(context.Context) (map[string]string, error) {
	return map[string]string{"TEST": "TEST"}, nil
}
func (adminSEC) Filings(context.Context, string) ([]stocks.Filing, error) {
	return []stocks.Filing{{ReportDate: "2026-09-30"}, {ReportDate: "2026-06-30"}}, nil
}
func (adminSEC) Positions(context.Context, string, stocks.Filing) ([]stocks.Position, error) {
	return []stocks.Position{{Issuer: "TEST", CUSIP: "1", Value: 100, Shares: 2}}, nil
}

func TestAdminStocksRoutes(t *testing.T) {
	t.Parallel()
	s := testServer(t)
	source := stockSource{}
	s.stocksSvc = stocks.NewService(s.db, source, adminSEC{})
	s.stocksSvc.SetXRayUpstream(source)
	h := s.Router()
	request(t, h, "POST", "/api/admin/stocks/sync", `{"scope":"13f"}`, 200)
	request(t, h, "GET", "/api/stocks/compare?symbols=NVDA%2C00700%2C600519", "", 200)
	read := func() stocks.AdminStocksOverview {
		body := request(t, h, "GET", "/api/admin/stocks", "", 200)
		var out stocks.AdminStocksOverview
		if err := json.Unmarshal([]byte(body), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	out := read()
	if len(out.Managers) != 10 || out.Managers[0].Status != "ok" || out.XRayCache.Count != 3 {
		t.Fatal(out)
	}
	const cache = "/api/admin/stocks/xray-cache"
	request(t, h, "DELETE", cache+"/bad!", "", 400)
	for _, key := range []string{"/usNVDA.OQ", "/sh600519", ""} {
		body := request(t, h, "DELETE", cache+key, "", 200)
		if !strings.Contains(body, `"deleted":1`) {
			t.Fatal(body)
		}
	}
	if left := read().XRayCache; left.Count != 0 || len(left.Items) != 0 {
		t.Fatal(left)
	}
}

type corpusSource struct {
	radar.Upstream
	started chan struct{}
}

func (source corpusSource) FetchTencentKline(ctx context.Context, _ string, _ int, _ string) ([]radar.DailyBar, error) {
	if source.started != nil {
		select {
		case source.started <- struct{}{}:
		default:
		}
		<-ctx.Done()
		return nil, ctx.Err()
	}
	bars := make([]radar.DailyBar, 180)
	for i := range bars {
		bars[i] = radar.DailyBar{Date: time.Date(2026, 1, 1+i, 0, 0, 0, 0, time.UTC).Format(time.DateOnly), Open: 1, High: 1, Low: 1, Close: 1}
	}
	return bars, nil
}

func TestAdminKlineRoutes(t *testing.T) {
	t.Parallel()
	s := testServer(t)
	s.klineSvc = kline.NewService(s.db, corpusSource{})
	h := s.Router()
	const root = "/api/admin/kline"
	request(t, h, "POST", root+"/sync", "", 200)
	request(t, h, "GET", root+"?market=bad", "", 400)
	for _, market := range []string{"hk", "us"} {
		game, err := s.klineSvc.CreateSession(t.Context(), market, 60, "test")
		if err != nil {
			t.Fatal(err)
		}
		for _, idx := range []int{59, 64} {
			if _, err := s.klineSvc.Step(game.SessionID, kline.StepRequest{BarIdx: idx, Days: 5}); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := s.klineSvc.RevealSession(t.Context(), game.SessionID, kline.RevealRequest{Nickname: "玩家", SubmitLeaderboard: true}, "ip"); err != nil {
			t.Fatal(err)
		}
	}
	body := request(t, h, "GET", root+"?market=us&limit=100", "", 200)
	var out kline.AdminKlineOverview
	if err := json.Unmarshal([]byte(body), &out); err != nil || out.Stats.Synced != 36 || len(out.Entries) != 1 || out.Entries[0].Market != "us" || out.EntryCount != 2 {
		t.Fatal(body, err)
	}
	path := fmt.Sprintf("%s/leaderboard/%d", root, out.Entries[0].ID)
	request(t, h, "DELETE", root+"/leaderboard/0", "", 400)
	request(t, h, "DELETE", root+"/leaderboard/oops", "", 400)
	request(t, h, "DELETE", path, "", 200)
	request(t, h, "DELETE", path, "", 404)
	body = request(t, h, "GET", "/api/kline/leaderboard", "", 200)
	if !strings.Contains(body, `"market":"hk"`) || strings.Contains(body, `"market":"us"`) || strings.Contains(body, `"createdAt"`) || strings.Contains(body, `"id"`) {
		t.Fatal(body)
	}
	if body = request(t, h, "DELETE", root+"/leaderboard", "", 200); !strings.Contains(body, `"deleted":1`) {
		t.Fatal(body)
	}
	if body = request(t, h, "GET", root, "", 200); !strings.Contains(body, `"entries":[]`) {
		t.Fatal(body)
	}
}

func TestAdminKlineBusy(t *testing.T) {
	s := testServer(t)
	started := make(chan struct{}, 1)
	s.klineSvc = kline.NewService(s.db, corpusSource{started: started})
	h := s.Router()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	done := make(chan error, 1)
	go func() { done <- s.klineSvc.AdminSync(ctx) }()
	defer func() { cancel(); <-done }()
	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("sync did not start")
	}
	if body := request(t, h, "GET", "/api/admin/kline", "", 200); !strings.Contains(body, `"syncing":true`) {
		t.Fatal(body)
	}
	request(t, h, "POST", "/api/admin/kline/sync", "", 409)
}
