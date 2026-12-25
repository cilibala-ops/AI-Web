package radar

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

type rankTransport func(*http.Request) (*http.Response, error)

func (f rankTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestTencentRankEndpoints(t *testing.T) {
	up := NewHTTPUpstream()
	var wantURL, body string
	up.client.Transport = rankTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() != wantURL {
			t.Fatalf("unexpected request %s", req.URL)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	const base = "https://proxy.finance.qq.com/cgi/cgi-bin/rank/"
	wantURL = base + "pt/getRank?board_type=hy&sort_type=priceRatio&direct=down&offset=0&count=100"
	body = `{"code":0,"data":{"total":1,"rank_list":[{"code":"pt01801790","name":"非银金融","zdf":"0.82","zdf_d5":"0.80","zdf_d20":"-2.99","turnover":"2631291","zsz":"63591.17","zljlr":"54595.90","zgb":"46/78","lzg":{"code":"sh600120","name":"浙江东方","zdf":"9.91"}}]}}`
	industries, err := up.FetchTencentIndustries(t.Context())
	if err != nil || len(industries) != 1 {
		t.Fatalf("industries %v: %v", industries, err)
	}
	item, err := industryItem(industries[0])
	if err != nil || item.TurnoverYi != 263.1291 || item.UpCount != 46 || item.LeaderName != "浙江东方" || *item.Chg5 != 0.8 {
		t.Fatalf("decoded industry %+v: %v", item, err)
	}
	wantURL = base + "hs/getBoardRankList?board_code=aStock&sort_type=priceRatio&direct=down&offset=2302&count=2"
	body = `{"code":0,"data":{"total":4606,"rank_list":[{"code":"sz300340","name":"科恒股份","zdf":"0.02","stock_type":"GP-A-CYB"},{"code":"sh600120","zdf":"0.01"}]}}`
	fetch := func() (TencentRankPage, error) { return up.FetchTencentAStockRank(t.Context(), "down", 2302, 2) }
	page, err := fetch()
	if err != nil || page.Total != 4606 || len(page.Rows) != 2 || page.Rows[0].StockType != "GP-A-CYB" {
		t.Fatalf("rank %+v: %v", page, err)
	}
	for _, bad := range []string{
		body + strings.Repeat(" ", 2<<20),
		strings.Replace(body, `"code":0`, `"code":1`, 1),
		`{"code":0,"data":{"total":4606,"rank_list":[]}}`,
		"<html>",
	} {
		body = bad
		if _, err = fetch(); err == nil {
			t.Fatal("accepted oversized or invalid response")
		}
	}
}

func TestTencentRealtimeStripsUSExchangeSuffix(t *testing.T) {
	up := NewHTTPUpstream()
	var gotURL string
	up.client.Transport = rankTransport(func(req *http.Request) (*http.Response, error) {
		gotURL = req.URL.String()
		pad := strings.Repeat("~0", 26)
		body := `v_usNVDA="200~英伟达~NVDA.OQ~141.83~140.81` + pad + `~2026-12-24 16:00:00";`
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	quotes, err := up.FetchTencentRealtime(t.Context(), []string{"usNVDA.OQ", "usTSM.N"})
	if err != nil {
		t.Fatalf("FetchTencentRealtime error: %v", err)
	}
	if !strings.Contains(gotURL, "/q=usNVDA,usTSM&") {
		t.Fatalf("expected stripped US tickers on wire, got url %q", gotURL)
	}
	if quotes["usNVDA.OQ"].Price != 141.83 || quotes["usNVDA"].Price != 141.83 {
		t.Fatalf("expected quote indexed by both alias and bare ticker, got %+v", quotes)
	}
}
