package api

import (
	"context"
	"encoding/json"
	"testing"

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
	request(t, h, "GET", "/api/stocks/xray?symbol=600519", "", 200)
	request(t, h, "GET", "/api/stocks/search?q=600519", "", 200)
	for _, path := range []string{"search?q=", "xray?symbol=..", "compare?symbols=A,B,C,D", "compare?symbols=NVDA,usNVDA.OQ"} {
		request(t, h, "GET", "/api/stocks/"+path, "", 400)
	}
}
