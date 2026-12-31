package api

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"observatory/internal/auth"
	"observatory/internal/changelog"
	"observatory/internal/config"
	"observatory/internal/content"
	"observatory/internal/db"
	"observatory/internal/etf"
	"observatory/internal/funds"
	"observatory/internal/intel"
	"observatory/internal/kline"
	"observatory/internal/mailer"
	"observatory/internal/ndx"
	"observatory/internal/presence"
	"observatory/internal/radar"
	"observatory/internal/stocks"
	"observatory/internal/sysmon"
	"observatory/internal/visitors"
)

type noopGeoResolver struct{}

func (noopGeoResolver) Lookup(_ context.Context, ip string) (visitors.GeoInfo, error) {
	return visitors.GeoInfo{Country: "中国", Region: "浙江省", City: "杭州市", Location: "中国 · 浙江省 · 杭州市"}, nil
}

func testServer(t *testing.T) *Server {
	t.Helper()
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "test.db")
	conn, err := db.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	mon := sysmon.NewMonitor(sysmon.Config{DBPath: dbPath, BandwidthLimitMbps: 200})
	vis := visitors.NewService(conn, noopGeoResolver{})
	return NewServer(conn, nil, ndx.NewService(conn), radar.NewService(conn, nil), etf.NewService(conn, nil), intel.NewService(conn, nil), stocks.NewService(conn, nil, nil), kline.NewService(conn, nil), funds.NewSubscriptionService(conn, nil, ""), changelog.NewService(conn), content.NewLoader(dir), config.NewSiteLoader(dir), auth.NewManager(auth.Config{AdminSecret: "test"}), mon, vis, presence.New(t.Context()), "https://Public.Example:443/sub/path")
}

func request(t *testing.T, h http.Handler, method, path, body string, status int) string {
	t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("X-Admin-Secret", "test")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != status {
		t.Fatalf("%s %s: got %d, want %d: %s", method, path, w.Code, status, w.Body.String())
	}
	return w.Body.String()
}

func TestOriginPolicy(t *testing.T) {
	h := testServer(t).Router()
	for _, origin := range []string{"https://public.example", "http://localhost:5173", "http://127.0.0.1:8080", "https://evil.example", "null", ""} {
		r := httptest.NewRequest("OPTIONS", "/api/admin/site", nil)
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		headers := w.Header()
		allowed := origin != "" && origin != "null" && origin != "https://evil.example"
		if allowed {
			if headers.Get("Access-Control-Allow-Origin") != origin || headers.Get("Access-Control-Allow-Credentials") != "true" || !strings.Contains(strings.Join(headers.Values("Vary"), ","), "Origin") {
				t.Errorf("%q: %v", origin, headers)
			}
		} else if headers.Get("Access-Control-Allow-Origin") != "" || headers.Get("Access-Control-Allow-Credentials") != "" {
			t.Errorf("%q: %v", origin, headers)
		}
	}
	for _, tc := range []struct{ method, path string }{
		{"POST", "/api/kline/sessions"}, {"POST", "/api/etf/live-refresh"}, {"POST", "/api/presence/ping"}, {"POST", "/api/auth/logout"}, {"POST", "/api/funds"}, {"PATCH", "/api/funds/123456"}, {"DELETE", "/api/admin/notes/test"}, {"PUT", "/api/admin/site"}, {"POST", "/api/admin/intel/sync"},
	} {
		r := httptest.NewRequest(tc.method, tc.path, nil)
		r.Header.Set("Origin", "https://public.example.evil.example")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 403 || !strings.Contains(w.Body.String(), "非法跨域请求") {
			t.Errorf("%s: %d %s", tc.path, w.Code, w.Body.String())
		}
	}
	for _, tc := range []struct {
		base, origin, proto string
		status              int
	}{
		{"http://local.test:81", "http://local.test:81", "", 200},
		{"https://local.test", "https://local.test", "", 200},
		{"http://local.test", "https://local.test", "https", 200},
		{"http://local.test", "https://local.test", "", 403},
		{"http://local.test", "https://public.example", "", 200},
		{"http://local.test", "http://127.0.0.1:5173", "", 200},
	} {
		r := httptest.NewRequest("POST", tc.base+"/api/auth/logout", nil)
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("X-Forwarded-Proto", tc.proto)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Errorf("%+v: status %d", tc, w.Code)
		}
	}
}

func TestJSONLimits(t *testing.T) {
	h := testServer(t).Router()
	for _, tc := range []struct {
		method, path string
		limit        int
	}{
		{"POST", "/api/auth/verify", 64 << 10}, {"POST", "/api/funds", 64 << 10}, {"PATCH", "/api/funds/123456", 64 << 10},
		{"PUT", "/api/admin/site", 64 << 10}, {"POST", "/api/admin/notes", 2 << 20}, {"PUT", "/api/admin/projects/demo", 2 << 20},
		{"PUT", "/api/admin/intel/config", 64 << 10}, {"POST", "/api/admin/intel/sync", 16 << 10}, {"POST", "/api/admin/intel/test-llm", 16 << 10},
	} {
		body := "{}" + strings.Repeat(" ", tc.limit-1)
		if got := request(t, h, tc.method, tc.path, body, 413); !strings.Contains(got, "请求体") {
			t.Errorf("%s: %s", tc.path, got)
		}
	}
	request(t, h, "POST", "/api/auth/verify", `{"secret":"test"}{}`, 400)
	valid := `{"secret":"test"}`
	request(t, h, "POST", "/api/auth/verify", valid+strings.Repeat(" ", (64<<10)-len(valid)), 200)
}

func TestRenameAndMetrics(t *testing.T) {
	s := testServer(t)
	h := s.Router()
	for _, kind := range []string{"note", "project"} {
		path := "/api/admin/" + kind + "s"
		metrics := "/api/metrics/" + kind + "/"
		request(t, h, "POST", metrics+"bad_slug/view", "", 400)
		request(t, h, "POST", metrics+"missing/like", "", 404)
		if len(s.loadMetricsMap(kind)) != 0 {
			t.Fatal("phantom metrics")
		}
		request(t, h, "POST", path, `{"slug":"old","title":"First"}`, 200)
		request(t, h, "PUT", path+"/old", `{"title":"Edited"}`, 200)
		for range 2 {
			request(t, h, "POST", metrics+"old/view", "", 200)
			body := request(t, h, "POST", metrics+"old/like", "", 200)
			var counts map[string]int
			if err := json.Unmarshal([]byte(body), &counts); err != nil || counts["views"] != 1 || counts["likes"] != 1 {
				t.Fatalf("unexpected counts: %s", body)
			}
		}
		request(t, h, "PUT", path+"/old", `{"slug":"new","title":"Renamed"}`, 200)
		var err error
		if kind == "note" {
			_, _, err = s.content.GetNote("old")
		} else {
			_, err = s.content.GetProject("old")
		}
		if !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("old %s: %v", kind, err)
		}
		if got := s.loadMetricsMap(kind); len(got) != 1 || got["new"] != (metricPair{1, 1}) {
			t.Fatalf("rename: %+v", got)
		}
		request(t, h, "POST", path, `{"slug":"other","title":"Other"}`, 200)
		request(t, h, "POST", metrics+"other/view", "", 200)
		request(t, h, "PUT", path+"/other", `{"slug":"new","title":"Conflict"}`, 409)
		request(t, h, "POST", path, `{"slug":" NEW ","title":"Duplicate"}`, 409)
		request(t, h, "PUT", path+"/missing", `{"slug":"new","title":"Missing"}`, 404)
		if got := s.loadMetricsMap(kind); len(got) != 2 || got["new"] != (metricPair{1, 1}) || got["other"].views != 1 {
			t.Fatalf("conflict: %+v", got)
		}
		pub := "/api/" + kind + "s/"
		for slug, title := range map[string]string{"new": "Renamed", "other": "Other"} {
			if got := request(t, h, "GET", pub+slug, "", 200); !strings.Contains(got, `"title":"`+title+`"`) {
				t.Fatal(got)
			}
		}
		before, err := s.contentMetricID(kind, "new")
		if err != nil || before == "" {
			t.Fatal("missing content identity", err)
		}
		request(t, h, "DELETE", path+"/new", "", 200)
		if _, exists := s.loadMetricsMap(kind)["new"]; exists {
			t.Fatal("orphaned metrics")
		}
		request(t, h, "POST", path, `{"slug":"new","title":"Fresh"}`, 200)
		after, err := s.contentMetricID(kind, "new")
		if err != nil || after == before {
			t.Fatal("reused content identity", err)
		}
		if got := request(t, h, "GET", pub+"new", "", 200); !strings.Contains(got, `"views":0,"likes":0`) {
			t.Fatal(got)
		}
		request(t, h, "POST", metrics+"new/like", "", 200)
		request(t, h, "DELETE", path+"/new", "", 200)
		request(t, h, "POST", path, `{"slug":"new","title":"Recreated"}`, 200)
		if got := request(t, h, "POST", metrics+"new/like", "", 200); !strings.Contains(got, `"likes":1`) {
			t.Fatal(got)
		}
	}
}

func TestMetricCooldown(t *testing.T) {
	var c metricCooldown
	now := time.Now()
	writes := 0
	write := func() error { writes++; return nil }
	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() { defer wg.Done(); c.increment("same", now, time.Minute, write) }()
	}
	wg.Wait()
	c.increment("same", now.Add(time.Minute), time.Minute, write)
	if writes != 2 {
		t.Fatalf("got %d writes", writes)
	}
	for i := range maxCooldownEntries + 1 {
		c.increment(strconv.Itoa(i), now, time.Hour, write)
	}
	if len(c.expires) > maxCooldownEntries {
		t.Fatalf("unbounded: %d", len(c.expires))
	}
}

func TestRefreshErrorStatus(t *testing.T) {
	if got := refreshErrorStatus(fmt.Errorf("cooldown: %w", funds.ErrRateLimited)); got != http.StatusTooManyRequests {
		t.Fatalf("cooldown returned %d", got)
	}
	if got := refreshErrorStatus(errors.New("database unavailable")); got != http.StatusInternalServerError {
		t.Fatalf("DB error returned %d", got)
	}
}

func TestAdminServerMetrics(t *testing.T) {
	h := testServer(t).Router()

	// Unauthorized requests must be rejected
	r := httptest.NewRequest("GET", "/api/admin/server-metrics", nil)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("unauth /api/admin/server-metrics: got %d, want 401", w.Code)
	}

	// Authorized request returns current snapshot and history
	body := request(t, h, "GET", "/api/admin/server-metrics", "", http.StatusOK)
	var rep sysmon.Report
	if err := json.Unmarshal([]byte(body), &rep); err != nil {
		t.Fatalf("decode report: %v", err)
	}
	if rep.Current.CPU.Cores <= 0 {
		t.Fatalf("expected positive cpu cores, got %+v", rep.Current.CPU)
	}
	if rep.Current.Network.BandwidthLimitMbps != 200 {
		t.Fatalf("expected 200 Mbps limit, got %v", rep.Current.Network.BandwidthLimitMbps)
	}
	if len(rep.History) == 0 {
		t.Fatalf("expected non-empty history")
	}
}

type routeSender struct{ messages []mailer.Message }

func (*routeSender) Enabled() bool { return true }
func (m *routeSender) Send(_ context.Context, msg mailer.Message) error {
	m.messages = append(m.messages, msg)
	return nil
}

func TestSubscriptionRoutes(t *testing.T) {
	const root = "/api/funds/subscriptions"
	const email = `{"email":"reader@example.org"}`
	s := testServer(t)
	h := s.Router()
	if !strings.Contains(request(t, h, "GET", root+"/config", "", 200), `"enabled":false`) {
		t.Fatal("expected disabled config")
	}
	request(t, h, "POST", root+"/send-code", email, 503)
	m := &routeSender{}
	s.subSvc = funds.NewSubscriptionService(s.db, m, "")
	public := func(method, path, body, contentType string, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, root+path, strings.NewReader(body))
		r.Header.Set("Content-Type", contentType)
		if method == "POST" {
			r.Header.Set("Origin", "https://public.example")
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if method == "GET" && strings.HasPrefix(path, "/unsubscribe") && w.Header().Get("Referrer-Policy") != "strict-origin" {
			t.Fatal("confirmation must preserve origin without including the token in the referrer")
		}
		if w.Code != status {
			t.Fatalf("%s: got %d, want %d: %s", path, w.Code, status, w.Body.String())
		}
		return w.Body.String()
	}
	if !strings.Contains(public("GET", "/config", "", "", 200), `"enabled":true`) {
		t.Fatal("expected enabled config")
	}
	public("POST", "/send-code", `{"email":"bad"}`, "application/json", 400)
	public("POST", "/send-code", email, "application/json", 200)
	public("POST", "/send-code", email, "application/json", 429)
	if len(m.messages) != 1 {
		t.Fatal("expected one verification email")
	}
	match := regexp.MustCompile(`>([0-9]{6})<`).FindStringSubmatch(m.messages[0].HTMLBody)
	if len(match) != 2 {
		t.Fatal("no code")
	}
	body := fmt.Sprintf(`{"email":"reader@example.org","code":"%s","scope":"watched","fundCodes":["100002","100001"]}`, match[1])
	public("POST", "/verify", body, "application/json", 200)
	public("POST", "/verify", body, "application/json", 400)
	var token string
	if err := s.db.QueryRow("SELECT unsubscribe_token FROM fund_subscribers").Scan(&token); err != nil {
		t.Fatal(err)
	}
	page := public("GET", "/unsubscribe?token="+token, "", "", 200)
	if !strings.Contains(page, `<form method="POST" action="/api/funds/subscriptions/unsubscribe">`) || !strings.Contains(page, token) {
		t.Fatal(page)
	}
	if page := public("GET", "/unsubscribe?token=%22%3E%3Cscript%3E", "", "", 200); strings.Contains(page, "<script>") {
		t.Fatal("unescaped form")
	}
	p, err := s.subSvc.ListSubscribers()
	if err != nil || p.ActiveCount != 1 {
		t.Fatal("GET unsubscribed", err)
	}
	page = public("POST", "/unsubscribe", "token="+token, "application/x-www-form-urlencoded; charset=utf-8", 200)
	if !strings.Contains(page, "已退订") {
		t.Fatal(page)
	}
	p, err = s.subSvc.ListSubscribers()
	if err != nil || p.InactiveCount != 1 {
		t.Fatal("form did not unsubscribe", err)
	}
	public("POST", "/unsubscribe", `{"token":"missing"}`, "application/json", 404)
	request(t, h, "PATCH", "/api/admin/subscribers/1", `{"active":true}`, 200)
	if !strings.Contains(public("POST", "/unsubscribe", `{"token":"`+token+`"}`, "application/json", 200), `"ok":true`) {
		t.Fatal("json unsubscribe")
	}
	p, err = s.subSvc.ListSubscribers()
	if err != nil || p.ActiveCount != 0 {
		t.Fatal(p, err)
	}
}

func TestSubscriberAdminRoutes(t *testing.T) {
	const path = "/api/admin/subscribers"
	s := testServer(t)
	m := &routeSender{}
	s.subSvc = funds.NewSubscriptionService(s.db, m, "")
	h := s.Router()
	for _, tc := range []struct{ method, suffix string }{{"GET", ""}, {"PATCH", "/1"}, {"DELETE", "/1"}, {"POST", "/1/test-email"}} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(tc.method, path+tc.suffix, nil))
		if w.Code != 401 {
			t.Fatalf("%v: %d", tc, w.Code)
		}
	}
	if _, err := s.db.Exec(`INSERT INTO fund_subscribers(email,unsubscribe_token,created_at,updated_at) VALUES('test@example.org','private-token','','')`); err != nil {
		t.Fatal(err)
	}
	body := request(t, h, "GET", path, "", 200)
	var p funds.AdminSubscribersPayload
	if err := json.Unmarshal([]byte(body), &p); err != nil || p.Total != 1 || p.ActiveCount != 1 || !p.SMTPEnabled || strings.Contains(body, "private-token") {
		t.Fatal(body, err)
	}
	request(t, h, "PATCH", path+"/1", `{"scope":"watched"}`, 400)
	body = request(t, h, "PATCH", path+"/1", `{"active":false,"scope":"watched","fundCodes":["123456","000002","123456"]}`, 200)
	if strings.Contains(body, "private-token") || !strings.Contains(body, `"active":false`) || !strings.Contains(body, `"fundCodes":["000002","123456"]`) {
		t.Fatal(body)
	}
	request(t, h, "PATCH", path+"/1", `{"active":true}`, 200)
	request(t, h, "POST", path+"/1/test-email", "", 200)
	if len(m.messages) != 1 || m.messages[0].To != "test@example.org" || !strings.Contains(m.messages[0].HTMLBody, "https://kaopu.yellven.top/funds") || !strings.Contains(m.messages[0].Subject, "测试") {
		t.Fatal("missing test email")
	}
	request(t, h, "DELETE", path+"/bad", "", 400)
	request(t, h, "DELETE", path+"/1", "", 200)
	request(t, h, "DELETE", path+"/1", "", 404)
	request(t, h, "POST", path+"/1/test-email", "", 404)
	if body := request(t, h, "GET", path, "", 200); !strings.Contains(body, `"subscribers":[]`) {
		t.Fatal(body)
	}
	s.auth = auth.NewManager(auth.Config{})
	request(t, h, "GET", path, "", 401)
}

func TestAdminChangelog(t *testing.T) {
	const path = "/api/admin/changelog"
	s := testServer(t)
	h := s.Router()
	for _, method := range []string{"GET", "POST", "PUT", "DELETE"} {
		url := path
		if method == "PUT" || method == "DELETE" {
			url += "/some-id"
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, url, nil))
		if w.Code != 401 {
			t.Errorf("%s unauthorized: %d", method, w.Code)
		}
	}
	request(t, h, "POST", path, `{"title":"bad"}`, 400)
	body := request(t, h, "POST", path, `{"date":"2026-12-21","title":"first","level":"major","source":"release","id":"spoof"}`, 200)
	var entry changelog.Entry
	if err := json.Unmarshal([]byte(body), &entry); err != nil || entry.Source != "manual" || entry.ID == "" || entry.ID == "spoof" {
		t.Fatal(body, err)
	}
	url := path + "/" + entry.ID
	request(t, h, "PUT", url, `{"date":"2026-02-30","level":"minor","title":"edited"}`, 400)
	request(t, h, "PUT", url, `{"date":"2026-12-22","level":"minor","title":"edited"}`, 200)
	var result changelog.ListResult
	body = request(t, h, "GET", path, "", 200)
	if err := json.Unmarshal([]byte(body), &result); err != nil || result.Summary.MinorCount != 1 || len(result.Entries) != 1 || result.Entries[0].Title != "edited" {
		t.Fatal(body, err)
	}
	// Public read-only endpoint exposes entries without admin auth.
	pubW := httptest.NewRecorder()
	h.ServeHTTP(pubW, httptest.NewRequest("GET", "/api/changelog", nil))
	if pubW.Code != 200 || !strings.Contains(pubW.Body.String(), `"title":"edited"`) {
		t.Fatalf("GET /api/changelog: %d %s", pubW.Code, pubW.Body.String())
	}
	request(t, h, "DELETE", url, "", 200)
	request(t, h, "DELETE", url, "", 404)
	if body := request(t, h, "GET", path, "", 200); !strings.Contains(body, `"entries":[]`) {
		t.Fatal(body)
	}
	s.auth = auth.NewManager(auth.Config{})
	request(t, h, "GET", path, "", 401)
}

func TestVisitorsEndpoints(t *testing.T) {
	s := testServer(t)
	h := s.Router()

	// Admin endpoints require auth
	for _, method := range []string{"GET", "DELETE"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, "/api/admin/visitors", nil))
		if w.Code != 401 {
			t.Fatalf("%s /api/admin/visitors unauthorized: got %d", method, w.Code)
		}
	}

	// Record visits via public endpoint with X-Real-IP
	postVisit := func(ip, path string) int {
		r := httptest.NewRequest("POST", "/api/metrics/visit", strings.NewReader(`{"path":"`+path+`","referrer":"https://example.com"}`))
		r.Header.Set("X-Real-IP", ip)
		r.Header.Set("User-Agent", "Mozilla/5.0 Chrome/120")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	if code := postVisit("127.0.0.1", "/"); code != 204 {
		t.Fatalf("visit / got %d", code)
	}
	if code := postVisit("127.0.0.1", "/funds"); code != 204 {
		t.Fatalf("visit /funds got %d", code)
	}
	if code := postVisit("127.0.0.1", "/admin"); code != 204 {
		t.Fatalf("visit /admin got %d", code)
	}

	body := request(t, h, "GET", "/api/admin/visitors?view=ips", "", 200)
	var res visitors.QueryResult
	if err := json.Unmarshal([]byte(body), &res); err != nil {
		t.Fatal(err)
	}
	if res.Summary.TotalVisits != 2 || res.Summary.UniqueIPs != 1 || len(res.IPs) != 1 || res.IPs[0].Location != "本地 / 内网" {
		t.Fatalf("unexpected visitors result: %+v", res)
	}

	logBody := request(t, h, "GET", "/api/admin/visitors?view=logs&ip=127.0.0.1", "", 200)
	var logRes visitors.QueryResult
	if err := json.Unmarshal([]byte(logBody), &logRes); err != nil {
		t.Fatal(err)
	}
	if logRes.Total != 2 || len(logRes.Logs) != 2 {
		t.Fatalf("unexpected logs result: %+v", logRes)
	}

	request(t, h, "DELETE", "/api/admin/visitors?ip=127.0.0.1", "", 200)
	afterBody := request(t, h, "GET", "/api/admin/visitors?view=ips", "", 200)
	var afterRes visitors.QueryResult
	if err := json.Unmarshal([]byte(afterBody), &afterRes); err != nil {
		t.Fatal(err)
	}
	if afterRes.Summary.TotalVisits != 0 || afterRes.Summary.UniqueIPs != 0 {
		t.Fatalf("expected empty after delete: %+v", afterRes.Summary)
	}
}

func TestUnconfiguredAdminIsDisabled(t *testing.T) {
	s := testServer(t)
	s.auth = auth.NewManager(auth.Config{})
	h := s.Router()
	request(t, h, "POST", "/api/auth/verify", "{}", 401)
	request(t, h, "POST", "/api/admin/notes", "{}", 401)
	request(t, h, "GET", "/api/admin/funds", "", 401)
	request(t, h, "POST", "/api/funds/refresh", "", 401)
	if body := request(t, h, "GET", "/api/auth/me", "", 200); !strings.Contains(body, `"authenticated":false`) {
		t.Fatal(body)
	}
}

func TestPersonalFundNotesStayPrivate(t *testing.T) {
	s := testServer(t)
	s.fundService = funds.NewService(s.db, nil)
	h := s.Router()
	if _, err := s.db.Exec("UPDATE watchlist_funds SET note='private-marker'"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`INSERT INTO fund_snapshots(code,name,status,fetched_at) VALUES ('096001','Sample','open','2026-12-24T12:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/api/bootstrap", "/api/funds"} {
		body := request(t, h, "GET", path, "", 200)
		if !strings.Contains(body, "Sample") || strings.Contains(body, "private-marker") || strings.Contains(body, `"note":`) {
			t.Fatal(path, " public response contained private data or lacked preview")
		}
		if path == "/api/bootstrap" && strings.Contains(body, `"status":"pending"`) {
			t.Fatal("pending fund in purchasable preview")
		}
	}
	if !strings.Contains(request(t, h, "GET", "/api/admin/funds", "", 200), "private-marker") {
		t.Fatal("admin lost private note")
	}
	before := conditionalRequest(h, "GET", "/api/funds")
	request(t, h, "PATCH", "/api/funds/096001", `{"note":"edited-private-marker","starred":true,"shareClass":"C"}`, 200)
	if !strings.Contains(request(t, h, "GET", "/api/admin/funds", "", 200), "edited-private-marker") {
		t.Fatal("admin did not see the updated note")
	}
	after := conditionalRequest(h, "GET", "/api/funds", before.Header().Get("ETag"))
	if after.Code != 200 || after.Header().Get("ETag") == before.Header().Get("ETag") ||
		strings.Contains(after.Body.String(), "private-marker") || strings.Contains(after.Body.String(), `"note":`) {
		t.Fatal("public revalidation after an admin cache fill returned stale or private data")
	}
}

func TestConcurrentContentCreation(t *testing.T) {
	h := testServer(t).Router()
	results := make(chan int, 2)
	for range 2 {
		go func() {
			r := httptest.NewRequest("POST", "/api/admin/notes", strings.NewReader(`{"slug":"same","title":"Test"}`))
			r.Header.Set("X-Admin-Secret", "test")
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			results <- w.Code
		}()
	}
	a, b := <-results, <-results
	if !((a == 200 && b == 409) || (b == 200 && a == 409)) {
		t.Fatal(a, b)
	}
}

func TestPublicObservatory(t *testing.T) {
	s := testServer(t)
	h := s.Router()
	for _, ip := range []string{"8.8.8.8", "8.8.4.4", "127.0.0.1", "10.0.0.1", "::1"} {
		if _, err := s.db.Exec("INSERT INTO visitor_ips(ip,visit_count,country,city,first_seen_at,last_seen_at,last_path,last_user_agent) VALUES (?,2,'中国','上海市','','','/private','secret-agent')", ip); err != nil {
			t.Fatal(err)
		}
	}
	if s.visitors.LookupCityByIP(t.Context(), "8.8.4.4") != "上海市" || s.visitors.LookupCityByIP(t.Context(), "::1") != "" {
		t.Fatal("city label")
	}
	body := request(t, h, "GET", "/api/visitors/globe", "", 200)
	var globe visitors.GlobeResponse
	if json.Unmarshal([]byte(body), &globe) != nil || len(globe.Points) != 1 || globe.TotalVisits != 4 || globe.UniqueIPs != 2 || globe.Points[0].Lat != 31.2 || globe.Home.Lon != 121.4737 {
		t.Fatal(body)
	}
	neo := request(t, h, "GET", "/api/system/neofetch", "", 200)
	var fields map[string]any
	if json.Unmarshal([]byte(neo), &fields) != nil || len(fields) != 13 {
		t.Fatal(neo)
	}
	for _, key := range strings.Fields("os arch goVersion uptimeSeconds memAllocMB memSysMB dbSizeMB goroutines notesCount projectsCount fundsCount totalVisits onlineCount") {
		if fields[key] == nil {
			t.Fatal(key)
		}
	}
	for _, secret := range []string{"8.8.8.8", "8.8.4.4", "127.0.0.1", "/private", "secret-agent", "hostname", "pid", "192.0.2.1"} {
		if strings.Contains(strings.ToLower(body+neo), secret) {
			t.Fatal(secret)
		}
	}
	ping := request(t, h, "POST", "/api/presence/ping", `{"x":-5,"y":2}`, 200)
	if !strings.Contains(ping, `"x":0.05`) || !strings.Contains(ping, `"y":0.95`) {
		t.Fatal(ping)
	}
	request(t, h, "POST", "/api/presence/ping", "", 429)
}
func TestStreamShutdown(t *testing.T) {
	s := testServer(t)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	s.hub = presence.New(ctx)
	req := httptest.NewRequest("GET", "/api/presence/stream", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	w := httptest.NewRecorder()
	done := make(chan struct{})
	go func() { defer close(done); s.Router().ServeHTTP(w, req) }()
	deadline := time.Now().Add(2 * time.Second)
	for s.hub.Count() == 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	cancel()
	select {
	case <-done:
		if !w.Flushed || w.Header().Get("Content-Encoding") != "" || w.Header().Get("Content-Type") != "text/event-stream" || !strings.Contains(w.Body.String(), "clientId") || s.hub.Count() != 0 {
			t.Fatal(w.Body.String())
		}
	case <-time.After(time.Second):
		t.Fatal("stream blocked shutdown")
	}
}

type streamRecorder struct {
	*httptest.ResponseRecorder
	frames  chan string
	cleared bool
}

func (w *streamRecorder) SetWriteDeadline(d time.Time) error {
	if d.IsZero() {
		w.cleared = true
	}
	return nil
}
func (w *streamRecorder) Flush() {
	w.ResponseRecorder.Flush()
	w.frames <- w.Body.String()
	w.Body.Reset()
}
func TestPresenceStreamEvents(t *testing.T) {
	s := testServer(t)
	h := s.Router()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	r := httptest.NewRequestWithContext(ctx, "GET", "/api/presence/stream", nil)
	r.Header.Set("Accept-Encoding", "gzip")
	w := &streamRecorder{ResponseRecorder: httptest.NewRecorder(), frames: make(chan string, 8)}
	done := make(chan struct{})
	go func() { defer close(done); h.ServeHTTP(w, r) }()
	for _, event := range []string{"hello", "presence", "ping"} {
		if event == "ping" {
			request(t, h, "POST", "/api/presence/ping", "", 200)
		}
		select {
		case frame := <-w.frames:
			if !strings.HasPrefix(frame, "event: "+event+"\ndata: ") || !strings.HasSuffix(frame, "\n\n") || strings.Contains(frame, "192.0.2.1") {
				t.Fatal(frame)
			}
			if event == "presence" && !strings.Contains(frame, `"onlineCount":1`) {
				t.Fatal(frame)
			}
		case <-time.After(2 * time.Second):
			t.Fatal(event)
		}
	}
	cancel()
	<-done
	if !w.cleared || w.Header().Get("X-Accel-Buffering") != "no" || w.Header().Get("Cache-Control") != "no-cache" {
		t.Fatal("SSE configuration")
	}
}

func TestNdxHistoryPublicReadOnly(t *testing.T) {
	s := testServer(t)
	_, err := s.db.Exec(`INSERT INTO ndx_monthly_points (month, close, rate, as_of_date, source, updated_at)
		VALUES ('2027-01', 28000, 6.8, '2027-01-04', 'EastMoney', '2027-01-05T00:00:00Z')`)
	if err != nil {
		t.Fatal(err)
	}
	h := s.Router()
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/ndx/history", nil))
	if w.Code != 200 || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") {
		t.Fatalf("response: %d %s", w.Code, w.Body.String())
	}
	var got ndx.Response
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	want := ndx.Point{Month: "2027-01", Close: 28000, Rate: 6.8, AsOfDate: "2027-01-04"}
	if len(got.Points) != 1 || got.Points[0] != want || got.LatestDate != want.AsOfDate ||
		got.UpdatedAt != "2027-01-05T00:00:00Z" || got.Source != "EastMoney" {
		t.Fatalf("unexpected history: %+v", got)
	}
	request(t, h, "POST", "/api/ndx/history", "", http.StatusMethodNotAllowed)
	s.ndxSvc = nil
	if body := request(t, h, "GET", "/api/ndx/history", "", 200); !strings.Contains(body, `"points":[]`) {
		t.Fatalf("nil service: %s", body)
	}
}

func TestRadarEndpointsAndAuth(t *testing.T) {
	s := testServer(t)
	h := s.Router()

	// Public GET /api/radar succeeds without auth
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/radar", nil))
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"modules"`) {
		t.Fatalf("GET /api/radar: %d %s", w.Code, w.Body.String())
	}

	// Admin endpoints reject unauthenticated requests
	w2 := httptest.NewRecorder()
	h.ServeHTTP(w2, httptest.NewRequest(http.MethodGet, "/api/admin/radar", nil))
	if w2.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET /api/admin/radar: got %d", w2.Code)
	}

	// Admin GET returns default config and 6 health entries
	admBody := request(t, h, http.MethodGet, "/api/admin/radar", "", http.StatusOK)
	if !strings.Contains(admBody, `"div_channel"`) || !strings.Contains(admBody, `"regime"`) {
		t.Fatalf("admin overview missing modules: %s", admBody)
	}

	// Admin config update persists and reflects in public GET
	cfg := radar.DefaultConfig()
	cfg.Meta.Title = "自定义市场雷达"
	cfg.Modules[0].Enabled = false
	payload, _ := json.Marshal(map[string]any{"config": cfg})
	request(t, h, http.MethodPut, "/api/admin/radar/config", string(payload), http.StatusOK)

	pubBody := request(t, h, http.MethodGet, "/api/radar", "", http.StatusOK)
	if !strings.Contains(pubBody, "自定义市场雷达") {
		t.Fatalf("public radar did not reflect saved title: %s", pubBody)
	}
	if strings.Contains(pubBody, `"key":"regime"`) {
		t.Fatalf("disabled module regime should not appear in public modules: %s", pubBody)
	}

	// Admin reset restores defaults
	request(t, h, http.MethodPost, "/api/admin/radar/reset", `{"section":"all"}`, http.StatusOK)
	pubAfterReset := request(t, h, http.MethodGet, "/api/radar", "", http.StatusOK)
	if !strings.Contains(pubAfterReset, `"key":"regime"`) {
		t.Fatalf("reset did not restore regime module")
	}
}

func conditionalRequest(h http.Handler, method, path string, tags ...string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, nil)
	for _, tag := range tags {
		r.Header.Add("If-None-Match", tag)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestPublicReadETags(t *testing.T) {
	s := testServer(t)
	s.fundService = funds.NewService(s.db, nil)
	h := s.Router()
	for _, kind := range []string{"notes", "projects"} {
		request(t, h, "POST", "/api/admin/"+kind, `{"slug":"sample","title":"Sample"}`, 200)
	}
	for _, path := range []string{"/api/bootstrap", "/api/funds", "/api/funds/events", "/api/site",
		"/api/notes", "/api/notes/sample", "/api/projects", "/api/projects/sample",
		"/api/radar", "/api/visitors/globe", "/api/ndx/history", "/api/changelog"} {
		t.Run(path, func(t *testing.T) {
			w := conditionalRequest(h, "GET", path)
			hash := fnv.New64a()
			_, _ = hash.Write(w.Body.Bytes())
			tag := fmt.Sprintf(`W/"%x-%x"`, w.Body.Len(), hash.Sum64())
			if w.Code != 200 || w.Header().Get("ETag") != tag || !strings.HasSuffix(w.Body.String(), "\n") ||
				w.Header().Get("Content-Type") != "application/json; charset=utf-8" {
				t.Fatalf("unexpected response: %d, %v", w.Code, w.Header())
			}
			for _, tags := range [][]string{{tag}, {"*"}, {`"other"`, `W/"a,b", ` + strings.TrimPrefix(tag, "W/") + `, "last"`}} {
				got := conditionalRequest(h, "GET", path, tags...)
				if got.Code != 304 || got.Body.Len() != 0 || got.Header().Get("ETag") != tag {
					t.Fatalf("If-None-Match %v: %d, %d bytes, %v", tags, got.Code, got.Body.Len(), got.Header())
				}
			}
			other := conditionalRequest(h, "GET", path, `"a,*,b"`)
			if other.Code != 200 || other.Body.String() != w.Body.String() {
				t.Fatal("mismatched opaque tag changed response")
			}
		})
	}
}

func TestConditionalGzipAndHead(t *testing.T) {
	h := testServer(t).Router()
	const path = "/api/site"
	tag := conditionalRequest(h, "GET", path).Header().Get("ETag")
	for _, method := range []string{"GET", "HEAD"} {
		r := httptest.NewRequest(method, path, nil)
		r.Header.Set("If-None-Match", tag)
		r.Header.Set("Accept-Encoding", "gzip")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 304 || w.Body.Len() != 0 || w.Header().Get("ETag") != tag {
			t.Fatalf("%s: %d, %d bytes, %v", method, w.Code, w.Body.Len(), w.Header())
		}
	}
	w := conditionalRequest(h, "HEAD", path)
	if w.Code != 200 || w.Body.Len() != 0 || w.Header().Get("ETag") != tag {
		t.Fatalf("HEAD: %d, %d bytes, %v", w.Code, w.Body.Len(), w.Header())
	}
}

func TestContentETagInvalidation(t *testing.T) {
	s := testServer(t)
	s.fundService = funds.NewService(s.db, nil)
	h := s.Router()
	for _, kind := range []string{"note", "project"} {
		admin := "/api/admin/" + kind + "s"
		request(t, h, "POST", admin, `{"slug":"old","title":"Sample"}`, 200)
		previous := make(map[string]string)
		check := func(want string) {
			t.Helper()
			for _, path := range []string{"/api/bootstrap", "/api/" + kind + "s"} {
				w := conditionalRequest(h, "GET", path, previous[path])
				tag := w.Header().Get("ETag")
				if w.Code != 200 || tag == "" || tag == previous[path] || !strings.Contains(w.Body.String(), want) {
					t.Fatalf("%s: expected new ETag and %s, got %d %q %s", path, want, w.Code, tag, w.Body.String())
				}
				previous[path] = tag
			}
		}
		check(`"views":0`)
		request(t, h, "POST", "/api/metrics/"+kind+"/old/view", "", 200)
		check(`"views":1`)
		delete(s.loadMetricsMap(kind), "old")
		if s.loadMetricsMap(kind)["old"].views != 1 {
			t.Fatal("caller modified cached metrics")
		}
		request(t, h, "PUT", admin+"/old", `{"slug":"new","title":"Sample"}`, 200)
		check(`"slug":"new"`)
		if got := s.loadMetricsMap(kind); len(got) != 1 || got["new"].views != 1 {
			t.Fatalf("metrics lost on rename: %+v", got)
		}
		request(t, h, "DELETE", admin+"/new", "", 200)
		check(`"` + kind + `s":[]`)
		if got := s.loadMetricsMap(kind); len(got) != 0 {
			t.Fatalf("metrics survived deletion: %+v", got)
		}
	}
}

func TestETagsExcludedFromOtherRoutes(t *testing.T) {
	s := testServer(t)
	s.fundService = funds.NewService(s.db, nil)
	h := s.Router()
	for _, path := range []string{"/api/admin/funds", "/api/admin/changelog", "/api/health", "/api/auth/status"} {
		r := httptest.NewRequest("GET", path, nil)
		r.Header.Set("X-Admin-Secret", "test")
		r.Header.Set("If-None-Match", "*")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 200 || w.Header().Get("ETag") != "" {
			t.Fatalf("%s: %d %v", path, w.Code, w.Header())
		}
	}
}

func TestKlinePublicRoutes(t *testing.T) {
	h := testServer(t).Router()
	public := func(method, path, body string, status int) string {
		t.Helper()
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		if w.Code != status {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, w.Code, status, w.Body.String())
		}
		return w.Body.String()
	}
	public("GET", "/api/kline/stats", "", 200)
	public("POST", "/api/kline/sessions", `{"rounds":5}`, 400)
	body := public("POST", "/api/kline/sessions", `{"marketFilter":"hk"}`, 200)
	var game kline.Session
	if json.Unmarshal([]byte(body), &game) != nil || len(game.Bars) != 60 {
		t.Fatal(body)
	}
	path := "/api/kline/sessions/" + game.SessionID
	public("POST", path+"/reveal", "{}", 400)
	public("POST", path+"/step", `{"barIdx":59,"days":5}`, 200)
	public("POST", path+"/step", `{"barIdx":64,"days":5}`, 200)
	public("POST", path+"/reveal", `{"actions":[{"barIdx":60,"type":"buy","ratio":1}]}`, 409)
	public("POST", path+"/reveal", `{"nickname":"玩家","submitLeaderboard":true,"alpha":999}`, 200)
	board := public("GET", "/api/kline/leaderboard?marketFilter=hk", "", 200)
	if !strings.Contains(board, "玩家") || strings.Contains(board, `"alpha":999`) {
		t.Fatal(board)
	}
	public("POST", "/api/kline/sessions/missing/reveal", "{}", 410)
}

func TestStocksRoutes(t *testing.T) {
	h := testServer(t).Router()
	for _, path := range []string{"13f", "13f/0001067983", "chains", "earnings"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", "/api/stocks/"+path, nil))
		if w.Code != 200 || !json.Valid(w.Body.Bytes()) {
			t.Fatal(path, w.Code)
		}
	}
	request(t, h, "GET", "/api/stocks/13f/unknown", "", 404)
	request(t, h, "POST", "/api/admin/stocks/sync", `{"scope":"invalid"}`, 400)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("POST", "/api/admin/stocks/sync", nil))
	if w.Code != 401 {
		t.Fatal(w.Code)
	}
	r := httptest.NewRequest("POST", "/api/stocks/chains/refresh", nil)
	r.Header.Set("Origin", "https://evil.example")
	w = httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal(w.Code)
	}
}

func TestSnapshotWireFormatAndInvalidation(t *testing.T) {
	s := testServer(t)
	s.fundService = funds.NewService(s.db, nil)
	h := s.Router()
	call := func(method, path, encoding, tag string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, nil)
		r.Header.Set("Accept-Encoding", encoding)
		r.Header.Set("If-None-Match", tag)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	for _, path := range []string{"/api/site", "/api/bootstrap", "/api/funds", "/api/stocks/chains", "/api/intel"} {
		raw := call("GET", path, "", "")
		tag := raw.Header().Get("ETag")
		if raw.Code != 200 || raw.Body.Len() < 512 || tag != weakTag(raw.Body.Bytes()) || !strings.HasSuffix(raw.Body.String(), "\n") {
			t.Fatal(path, raw.Code, raw.Body.Len(), tag)
		}
		gz := call("GET", path, "br, GZip;q=0.5", "")
		if gz.Header().Get("Content-Encoding") != "gzip" || gz.Header().Get("ETag") != tag || gz.Header().Get("Vary") != "Accept-Encoding" {
			t.Fatal(path, gz.Header())
		}
		reader, err := gzip.NewReader(gz.Body)
		if err != nil {
			t.Fatal(err)
		}
		decoded, err := io.ReadAll(reader)
		if err != nil || reader.Close() != nil || !bytes.Equal(decoded, raw.Body.Bytes()) {
			t.Fatal(path, "gzip payload differs", err)
		}
		identity := call("GET", path, "*;q=1, gzip;q=0.00", "")
		if !bytes.Equal(identity.Body.Bytes(), raw.Body.Bytes()) || identity.Header().Get("Content-Encoding") != "" {
			t.Fatal("gzip explicitly disabled")
		}
		for _, method := range []string{"GET", "HEAD"} {
			w := call(method, path, "gzip", tag)
			if w.Code != 304 || w.Body.Len() != 0 || w.Header().Get("ETag") != tag {
				t.Fatal(path, method, w.Code, w.Header())
			}
		}
		head := call("HEAD", path, "gzip", "")
		if head.Code != 200 || head.Body.Len() != 0 || head.Header().Get("ETag") != tag {
			t.Fatal(path, head.Code)
		}
	}
	path := "/api/bootstrap"
	tag := call("GET", path, "", "").Header().Get("ETag")
	request(t, h, "PUT", "/api/admin/site", `{"brand":"新站名"}`, 200)
	after := call("GET", path, "", tag)
	if after.Code != 200 || !strings.Contains(after.Body.String(), "新站名") || after.Header().Get("ETag") == tag {
		t.Fatal("stale bootstrap", after.Code)
	}
}

func TestOriginAndFailedSecretLimits(t *testing.T) {
	h := testServer(t).Router()
	for _, path := range []string{"/api/metrics/visit", "/api/metrics/note/test/view", "/api/metrics/project/test/like", "/api/auth/verify"} {
		r := httptest.NewRequest("POST", path, strings.NewReader("{}"))
		r.Header.Set("Origin", "https://untrusted.example")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 403 {
			t.Fatal(path, w.Code)
		}
	}
	for _, header := range []bool{false, true} {
		for i := range 12 {
			r := httptest.NewRequest("POST", "/api/auth/verify", strings.NewReader(`{"secret":"bad"}`))
			if header {
				r = httptest.NewRequest("GET", "/api/admin/stocks", nil)
				r.RemoteAddr = "198.51.100.1:3000"
				r.Header.Set("X-Admin-Secret", "bad")
			}
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			want := 401
			if i >= 10 {
				want = 429
			}
			if w.Code != want || !json.Valid(w.Body.Bytes()) {
				t.Fatalf("header=%v attempt=%d got %d", header, i, w.Code)
			}
		}
	}
	r := httptest.NewRequest("POST", "/api/auth/verify", strings.NewReader(`{"secret":"test"}`))
	r.RemoteAddr = "198.51.100.2:1234"
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal("unrelated client blocked", w.Code)
	}
}

func TestDynamicReadConditionalHead(t *testing.T) {
	s := testServer(t)
	source := stockSource{}
	s.stocksSvc = stocks.NewService(s.db, source, nil)
	s.stocksSvc.SetXRayUpstream(source)
	h := s.Router()
	for _, path := range []string{"/api/stocks/xray?symbol=NVDA", "/api/stocks/compare?symbols=NVDA,00700", "/api/kline/stats", "/api/kline/leaderboard"} {
		get := conditionalRequest(h, "GET", path)
		tag := get.Header().Get("ETag")
		head := conditionalRequest(h, "HEAD", path)
		match := conditionalRequest(h, "GET", path, tag)
		if get.Code != 200 || tag == "" || get.Header().Get("Cache-Control") != "no-cache" || head.Code != 200 || head.Body.Len() != 0 || head.Header().Get("ETag") != tag || match.Code != 304 || match.Body.Len() != 0 {
			t.Fatal(path, get.Code, get.Header(), head.Code, match.Code)
		}
	}
}

type snapshotProbe struct {
	header http.Header
	status int
}

func (p *snapshotProbe) Header() http.Header     { return p.header }
func (p *snapshotProbe) WriteHeader(status int)  { p.status = status }
func (*snapshotProbe) Write([]byte) (int, error) { panic("unexpected body on 304") }

func TestSnapshotRevalidationAllocations(t *testing.T) {
	snap, err := encodeSnapshot(strings.Repeat("测试", 150))
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("GET", "/api/site", nil)
	r.Header.Set("Accept-Encoding", "gzip")
	r.Header.Set("If-None-Match", snap.tag)
	w := &snapshotProbe{header: make(http.Header)}
	allocs := testing.AllocsPerRun(100, func() {
		clear(w.header)
		snap.serve(w, r)
	})
	if w.status != 304 || allocs != 0 {
		t.Fatalf("304 status=%d allocations=%.2f", w.status, allocs)
	}
}

type intelStub struct{}

func (intelStub) Fetch(_ context.Context, id string) ([]intel.Item, error) {
	return []intel.Item{{Title: "早报样例" + id, URL: "https://example.org/" + id}}, nil
}

func TestIntelRoutes(t *testing.T) {
	s := testServer(t)
	s.fundService = funds.NewService(s.db, nil)
	s.intelSvc = intel.NewService(s.db, intelStub{})
	h := s.Router()
	for _, tc := range []struct{ method, suffix string }{
		{"GET", ""}, {"POST", "/sync"}, {"POST", "/test-llm"}, {"PUT", "/config"}, {"DELETE", "/cache"},
	} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(tc.method, "/api/admin/intel"+tc.suffix, nil))
		if w.Code != 401 {
			t.Fatalf("%s: %d", tc.suffix, w.Code)
		}
	}
	const secret = "mock-intel-key-1234"
	saved := request(t, h, "PUT", "/api/admin/intel/config", `{"llmApiKey":"mock-intel-key-1234","llmModel":"mock-model","llmBaseUrl":"https://mock.example/v1","showOnHome":true}`, 200)
	admin := request(t, h, "GET", "/api/admin/intel", "", 200)
	for _, body := range []string{saved, admin} {
		if strings.Contains(body, secret) || !strings.Contains(body, intel.MaskAPIKey(secret)) || !strings.Contains(body, `"llmKeySource":"db"`) {
			t.Fatal("admin mask")
		}
	}
	before := httptest.NewRecorder()
	h.ServeHTTP(before, httptest.NewRequest("GET", "/api/bootstrap", nil))
	if !strings.Contains(before.Body.String(), `"intelPreview":null`) {
		t.Fatal("empty preview")
	}
	request(t, h, "POST", "/api/admin/intel/sync", `{"mode":"sources"}`, 200)
	req := httptest.NewRequest("GET", "/api/bootstrap", nil)
	req.Header.Set("If-None-Match", before.Header().Get("ETag"))
	after := httptest.NewRecorder()
	h.ServeHTTP(after, req)
	var boot struct {
		Preview *intel.HomePreview `json:"intelPreview"`
	}
	if after.Code != 200 || json.Unmarshal(after.Body.Bytes(), &boot) != nil || boot.Preview == nil || boot.Preview.TotalCount != 4 {
		t.Fatal("stale bootstrap preview")
	}
	pub := request(t, h, "GET", "/api/intel", "", 200)
	for _, body := range []string{pub, after.Body.String()} {
		for _, marker := range []string{secret, "llmApiKey", "mock.example", "lastError", "mock-model"} {
			if strings.Contains(body, marker) {
				t.Fatal("public data leak")
			}
		}
	}
	past := request(t, h, "GET", "/api/intel?date=2000-01-01", "", 200)
	if !strings.Contains(past, `"items":[]`) || !strings.Contains(past, "2000-01-01") {
		t.Fatal("date query served latest")
	}
	request(t, h, "GET", "/api/intel?date=2026-02-30", "", 400)
	request(t, h, "POST", "/api/admin/intel/sync", `{"mode":"unknown"}`, 400)
	request(t, h, "DELETE", "/api/admin/intel/cache?scope=all", "", 200)
	if s.intelSvc.GetHomePreview() != nil {
		t.Fatal("cache not cleared")
	}
}
