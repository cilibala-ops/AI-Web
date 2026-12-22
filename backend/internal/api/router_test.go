package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"observatory/internal/auth"
	"observatory/internal/config"
	"observatory/internal/content"
	"observatory/internal/db"
	"observatory/internal/funds"
	"observatory/internal/sysmon"
)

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
	return NewServer(conn, nil, content.NewLoader(dir), config.NewSiteLoader(dir), auth.NewManager(auth.Config{AdminSecret: "test"}), mon, "https://Public.Example:443/sub/path")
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
		{"POST", "/api/auth/logout"}, {"POST", "/api/funds"}, {"PATCH", "/api/funds/123456"}, {"DELETE", "/api/admin/notes/test"}, {"PUT", "/api/admin/site"},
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
		request(t, h, "PUT", path+"/other", `{"slug":"new","title":"Conflict"}`, 200)
		if got := s.loadMetricsMap(kind); len(got) != 1 || got["new"] != (metricPair{1, 1}) {
			t.Fatalf("conflict: %+v", got)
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
