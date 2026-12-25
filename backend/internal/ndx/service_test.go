package ndx

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"observatory/internal/db"
)

// Serve requests in process, including unexpected URLs, without opening sockets.
type mockServer http.HandlerFunc

func (serve mockServer) RoundTrip(req *http.Request) (*http.Response, error) {
	rec := httptest.NewRecorder()
	serve(rec, req)
	return rec.Result(), nil
}

func testService(t *testing.T, serve mockServer) *Service {
	t.Helper()
	conn, err := db.Open(filepath.Join(t.TempDir(), "ndx.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	s := NewService(conn)
	s.client.Transport = serve
	return s
}

func readHistory(t *testing.T, s *Service) Response {
	t.Helper()
	resp, err := s.History(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	return resp
}

func TestEastMoneySyncAndPersistence(t *testing.T) {
	closes := `{"data":{"klines":["2026-12-24,28000.25","2026-12-01,27500","2026-11-30,27000","bad","2026-12-32,1","2025-12-31,1000","2026-12-25,NaN"]}}`
	rates := `{"data":{"klines":["2026-11-30,6.72","2026-12-23,6.71","2026-12-24,0"]}}`
	calls := 0
	s := testService(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Method != "GET" || r.URL.Scheme != "https" || r.URL.Host != "push2his.eastmoney.com" ||
			r.URL.Path != "/api/qt/stock/kline/get" || !strings.HasPrefix(r.UserAgent(), "Mozilla/5.0") {
			t.Fatalf("unexpected request: %v %s %q", r.Method, r.URL, r.UserAgent())
		}
		q := r.URL.Query()
		for k, v := range map[string]string{
			"fields1": "f1,f2,f3,f4,f5,f6", "fields2": "f51,f53", "klt": "103",
			"fqt": "0", "beg": "20260101", "end": "20500101",
		} {
			if q.Get(k) != v {
				t.Errorf("%s: got %q, want %q", k, q.Get(k), v)
			}
		}
		switch q.Get("secid") {
		case "100.NDX100":
			fmt.Fprint(w, closes)
		case "133.USDCNH":
			fmt.Fprint(w, rates)
		default:
			t.Fatalf("unexpected security: %s", r.URL)
		}
	})
	ctx := t.Context()
	if resp := readHistory(t, s); resp.Points == nil || len(resp.Points) != 0 || calls != 0 {
		t.Fatalf("empty history: %+v, calls %d", resp, calls)
	}
	if err := s.sync(ctx); err != nil {
		t.Fatal(err)
	}
	want := []Point{
		{"2026-11", 27000, 6.72, "2026-11-30"},
		{"2026-12", 28000.25, 6.71, "2026-12-24"},
	}
	got := readHistory(t, s)
	if calls != 2 || !slices.Equal(got.Points, want) || got.LatestDate != "2026-12-24" || got.Source != "EastMoney" {
		t.Fatalf("got %+v, calls %d", got, calls)
	}
	if _, err := time.Parse(time.RFC3339, got.UpdatedAt); err != nil {
		t.Fatal(err)
	}

	// An in-month revision and the first observation of a new year.
	closes = `{"data":{"klines":["2026-12-31,28100","2027-01-04,28200"]}}`
	rates = `{"data":{"klines":["2026-12-31,6.75"]}}`
	if err := s.sync(ctx); err != nil {
		t.Fatal(err)
	}
	want[1] = Point{"2026-12", 28100, 6.75, "2026-12-31"}
	want = append(want, Point{"2027-01", 28200, 6.75, "2027-01-04"})
	for _, svc := range []*Service{s, NewService(s.db)} {
		got := readHistory(t, svc)
		if !slices.Equal(got.Points, want) || got.LatestDate != "2027-01-04" {
			t.Fatalf("after upsert: %+v", got)
		}
	}

	// A delayed FX release must refresh the same close without duplicating it.
	rates = `{"data":{"klines":["2026-12-31,6.75","2027-01-04,6.81"]}}`
	if err := s.sync(ctx); err != nil {
		t.Fatal(err)
	}
	want[2].Rate = 6.81
	if got := readHistory(t, s); !slices.Equal(got.Points, want) {
		t.Fatalf("after FX publication: %+v", got)
	}
}

func TestFREDFallback(t *testing.T) {
	for _, failure := range []string{"unavailable", "empty FX", "malformed"} {
		t.Run(failure, func(t *testing.T) {
			s := testService(t, func(w http.ResponseWriter, r *http.Request) {
				q := r.URL.Query()
				if r.URL.Host == "push2his.eastmoney.com" {
					switch failure {
					case "unavailable":
						http.Error(w, "unavailable", http.StatusServiceUnavailable)
					case "empty FX":
						if q.Get("secid") == "100.NDX100" {
							fmt.Fprint(w, `{"data":{"klines":["2026-12-31,123"]}}`)
						} else {
							fmt.Fprint(w, `{"data":null}`)
						}
					case "malformed":
						fmt.Fprint(w, "not JSON")
					}
					return
				}
				if r.URL.Host != "fred.stlouisfed.org" || r.URL.Path != "/graph/fredgraph.csv" || q.Get("cosd") != "2026-01-01" {
					t.Fatalf("unexpected request: %s", r.URL)
				}
				switch q.Get("id") {
				case "NASDAQ100":
					fmt.Fprint(w, `observation_date,NASDAQ100
2026-11-30,27000
2026-12-30,28100
2026-12-29,28000
2026-12-31,.
2027-02-01,28500
2027-02-02,bad
2027-02-03,-10
2027-02-04,+Inf
2027-02-05,NaN
malformed
`)
				case "DEXCHUS":
					fmt.Fprint(w, `DATE,DEXCHUS
2026-12-29,6.72
2026-12-30,6.73
2026-12-31,
2027-01-29,6.74
2027-02-01,.
2027-03-01,6.8
`)
				default:
					t.Fatalf("unknown series: %s", r.URL)
				}
			})
			if err := s.sync(t.Context()); err != nil {
				t.Fatal(err)
			}
			got := readHistory(t, s)
			want := []Point{
				{"2026-12", 28100, 6.73, "2026-12-30"},
				{"2027-02", 28500, 6.74, "2027-02-01"},
			}
			if !slices.Equal(got.Points, want) || got.Source != "FRED" || got.LatestDate != "2027-02-01" {
				t.Fatalf("unexpected fallback: %+v", got)
			}
		})
	}
}

func TestStaleAndFailedSyncPreserveHistory(t *testing.T) {
	s := testService(t, func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"data":{"klines":["2026-12-22,145"]}}`)
	})
	ctx := t.Context()
	if _, err := s.db.Exec(`INSERT INTO ndx_monthly_points VALUES ('2026-12', 28000, 6.7, '2026-12-24', 'EastMoney', '2026-12-25T00:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	if err := s.sync(ctx); err != nil {
		t.Fatal(err)
	}
	s.client.Transport = mockServer(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "offline", 503)
	})
	if err := s.sync(ctx); err == nil {
		t.Fatal("expected both providers to fail")
	}
	if got := readHistory(t, s); len(got.Points) != 1 || got.Points[0].Close != 28000 || got.LatestDate != "2026-12-24" {
		t.Fatalf("lost last successful sync: %+v", got)
	}
}

func TestStartupDelayAndHistoryCache(t *testing.T) {
	s := testService(t, func(http.ResponseWriter, *http.Request) { t.Fatal("unexpected network request") })
	ctx := t.Context()
	if s.firstDelay(ctx) != startupDelay {
		t.Fatal("empty database should sync on startup")
	}
	updated := time.Now().UTC().Add(-time.Hour).Format(time.RFC3339)
	if _, err := s.db.Exec(`INSERT INTO ndx_monthly_points VALUES ('2026-12', 28000, 6.7, '2026-12-24', 'EastMoney', ?)`, updated); err != nil {
		t.Fatal(err)
	}
	if delay := s.firstDelay(ctx); delay < 5*time.Hour-time.Minute || delay > 5*time.Hour {
		t.Fatalf("fresh database: unexpected delay %v", delay)
	}
	got := readHistory(t, s)
	got.Points[0].Close = 1
	if ttl := time.Until(s.expires); ttl < 4*time.Minute || ttl > 5*time.Minute {
		t.Fatalf("unexpected cache TTL: %v", ttl)
	}
	updated = time.Now().UTC().Add(-7 * time.Hour).Format(time.RFC3339)
	if _, err := s.db.Exec(`UPDATE ndx_monthly_points SET close=28500, updated_at=?`, updated); err != nil {
		t.Fatal(err)
	}
	if s.firstDelay(ctx) != startupDelay {
		t.Fatal("stale database should sync on startup")
	}
	if got := readHistory(t, s); got.Points[0].Close != 28000 {
		t.Fatalf("cached data changed: %+v", got)
	}
	s.expires = time.Now().Add(-time.Second)
	if got := readHistory(t, s); got.Points[0].Close != 28500 {
		t.Fatalf("expired cache: %+v", got)
	}
}
