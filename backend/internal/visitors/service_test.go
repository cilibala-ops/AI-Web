package visitors

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"observatory/internal/db"
)

type stubGeoResolver struct {
	data map[string]GeoInfo
}

func (s *stubGeoResolver) Lookup(_ context.Context, ip string) (GeoInfo, error) {
	if info, ok := s.data[ip]; ok {
		return info, nil
	}
	return GeoInfo{}, nil
}

func TestFormatLocation(t *testing.T) {
	cases := []struct {
		country, region, city, want string
	}{
		{"中国", "广东省", "深圳市", "中国 · 广东省 · 深圳市"},
		{"中国", "北京市", "北京市", "中国 · 北京市"},
		{"中国", "北京市", "北京", "中国 · 北京市"},
		{"United States", "California", "San Jose", "United States · California · San Jose"},
		{"Japan", "", "Tokyo", "Japan · Tokyo"},
		{"", "", "", ""},
	}
	for _, tc := range cases {
		if got := FormatLocation(tc.country, tc.region, tc.city); got != tc.want {
			t.Errorf("FormatLocation(%q,%q,%q) = %q, want %q", tc.country, tc.region, tc.city, got, tc.want)
		}
	}
}

func TestIsLocalIP(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "::1", "10.0.0.5", "192.168.1.20", "172.16.0.1"} {
		if !IsLocalIP(ip) {
			t.Errorf("expected %s to be local", ip)
		}
	}
	for _, ip := range []string{"8.8.8.8", "203.0.113.10", "2606:4700:4700::1111"} {
		if IsLocalIP(ip) {
			t.Errorf("expected %s to be public", ip)
		}
	}
}

func TestServiceRecordQueryGeoAndDelete(t *testing.T) {
	dir := t.TempDir()
	conn, err := db.Open(filepath.Join(dir, "visitors.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()

	stub := &stubGeoResolver{
		data: map[string]GeoInfo{
			"203.0.113.10": {Country: "中国", Region: "广东省", City: "深圳市", Location: "中国 · 广东省 · 深圳市"},
			"198.51.100.2": {Country: "美国", Region: "加利福尼亚", City: "圣何塞", Location: "美国 · 加利福尼亚 · 圣何塞"},
		},
	}
	svc := NewService(conn, stub)
	svc.geoInterval = 0

	baseTime := time.Date(2026, 12, 23, 10, 0, 0, 0, time.Local)
	now := baseTime
	svc.nowFn = func() time.Time { return now }

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	svc.Start(ctx)

	// Record first visit from public IP 1
	rec, err := svc.RecordVisit(ctx, "203.0.113.10:54321", "/", "https://github.com", "Mozilla/5.0 Chrome/120")
	if err != nil || !rec {
		t.Fatalf("first visit failed: rec=%v err=%v", rec, err)
	}

	// Same IP + same path within 30s should be deduplicated
	now = baseTime.Add(10 * time.Second)
	rec, err = svc.RecordVisit(ctx, "203.0.113.10", "/", "", "Mozilla/5.0 Chrome/120")
	if err != nil || rec {
		t.Fatalf("expected deduplication within 30s, got rec=%v err=%v", rec, err)
	}

	// Same IP + different path should be recorded
	rec, err = svc.RecordVisit(ctx, "203.0.113.10", "/funds", "", "Mozilla/5.0 Chrome/120")
	if err != nil || !rec {
		t.Fatalf("different path visit failed: rec=%v err=%v", rec, err)
	}

	// Admin path must be ignored
	rec, err = svc.RecordVisit(ctx, "203.0.113.10", "/admin", "", "Mozilla/5.0")
	if err != nil || rec {
		t.Fatalf("expected /admin to be skipped, got rec=%v err=%v", rec, err)
	}

	// Local IP should immediately get local label
	now = baseTime.Add(2 * time.Minute)
	rec, err = svc.RecordVisit(ctx, "127.0.0.1", "/notes", "", "curl/8.0")
	if err != nil || !rec {
		t.Fatalf("local visit failed: rec=%v err=%v", rec, err)
	}

	// Second public IP
	now = baseTime.Add(3 * time.Minute)
	rec, err = svc.RecordVisit(ctx, "198.51.100.2", "/projects", "", "Safari/17")
	if err != nil || !rec {
		t.Fatalf("second public IP failed: rec=%v err=%v", rec, err)
	}

	// Wait briefly for async GeoIP worker to persist stubbed locations
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		res, err := svc.Query(ctx, QueryParams{View: "ips"})
		if err == nil && len(res.IPs) == 3 {
			resolved := 0
			for _, item := range res.IPs {
				if item.Location != "" {
					resolved++
				}
			}
			if resolved == 3 {
				break
			}
		}
		time.Sleep(20 * time.Millisecond)
	}

	// Verify IP summary & total PV / UV
	res, err := svc.Query(ctx, QueryParams{View: "ips", Sort: "visit_count"})
	if err != nil {
		t.Fatal(err)
	}
	if res.Summary.TotalVisits != 4 || res.Summary.UniqueIPs != 3 {
		t.Fatalf("unexpected summary: %+v", res.Summary)
	}
	if res.Summary.TodayVisits != 4 || res.Summary.TodayUniqueIPs != 3 {
		t.Fatalf("unexpected today summary: %+v", res.Summary)
	}
	if len(res.IPs) != 3 {
		t.Fatalf("expected 3 IPs, got %d", len(res.IPs))
	}
	if res.IPs[0].IP != "203.0.113.10" || res.IPs[0].VisitCount != 2 || res.IPs[0].Location != "中国 · 广东省 · 深圳市" {
		t.Fatalf("unexpected top IP: %+v", res.IPs[0])
	}

	// Search by Chinese city name
	cityRes, err := svc.Query(ctx, QueryParams{View: "ips", Query: "深圳"})
	if err != nil {
		t.Fatal(err)
	}
	if cityRes.Total != 1 || cityRes.IPs[0].IP != "203.0.113.10" {
		t.Fatalf("city search failed: %+v", cityRes)
	}

	// Query logs filtered by IP
	logRes, err := svc.Query(ctx, QueryParams{View: "logs", IP: "203.0.113.10"})
	if err != nil {
		t.Fatal(err)
	}
	if logRes.Total != 2 || len(logRes.Logs) != 2 || logRes.Logs[0].Location != "中国 · 广东省 · 深圳市" {
		t.Fatalf("unexpected IP logs: %+v", logRes)
	}

	// Delete one IP
	affected, err := svc.DeleteByIP(ctx, "127.0.0.1")
	if err != nil || affected != 1 {
		t.Fatalf("delete failed: affected=%d err=%v", affected, err)
	}
	afterDel, err := svc.Query(ctx, QueryParams{View: "ips"})
	if err != nil {
		t.Fatal(err)
	}
	if afterDel.Summary.TotalVisits != 3 || afterDel.Summary.UniqueIPs != 2 {
		t.Fatalf("unexpected summary after delete: %+v", afterDel.Summary)
	}
}

func TestGlobeCacheCoordinatesAndFallback(t *testing.T) {
	ctx := t.Context()
	conn, err := db.Open(filepath.Join(t.TempDir(), "geo.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	ip := "203.0.113.12"
	resolver := &stubGeoResolver{data: map[string]GeoInfo{
		ip: {Country: "日本", City: "东京", Location: "日本 · 东京", Lat: 35.6543, Lon: 139.3456},
	}}
	s := NewService(conn, resolver)
	now := time.Now()
	s.nowFn = func() time.Time { return now }
	if _, err := s.RecordVisit(ctx, ip, "/", "", ""); err != nil {
		t.Fatal(err)
	}
	if got := s.LookupCityByIP(ctx, ip); got != "" {
		t.Fatal("unexpected synchronous lookup", got)
	}
	s.resolveAndSaveGeo(ctx, ip)
	for i := range 3 {
		g, err := s.GlobePoints(ctx)
		if err != nil || len(g.Points) != 1 || g.Points[0].Lat != 35.7 || g.Points[0].Lon != 139.3 {
			t.Fatal(g, err)
		}
		if i == 0 && g.TotalVisits != 1 || i > 0 && g.TotalVisits != 2 {
			t.Fatal(g)
		}
		g.Points[0].Lat = 0
		if i == 0 {
			if _, err := s.RecordVisit(ctx, ip, "/lab", "", ""); err != nil {
				t.Fatal(err)
			}
		}
		now = now.Add(31 * time.Second)
	}
	for _, city := range []string{"深圳市", "上海", "重庆市", "西安", "Xi'an", "江苏省", "香港特别行政区", "Taipei", "San Francisco", "New York", "Frankfurt", "London", "Sydney", "Toronto"} {
		if _, _, ok := FallbackCityCoords("", "", city); !ok {
			t.Error(city)
		}
	}
	for _, bad := range []string{"8.8.8.8", "::1", "https://example.com/path", "/private"} {
		if cityLabel(bad, "", bad) != "" {
			t.Fatal("unsafe label", bad)
		}
	}
}

func TestNegativeGeoCooldownAndLiteralSearch(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "geo.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	ctx := t.Context()
	s := NewService(conn, &stubGeoResolver{})
	now := time.Now()
	s.nowFn = func() time.Time { return now }
	for _, ip := range []string{"100.64.1.1", "10.1.1.1", "::1", "invalid"} {
		s.enqueueGeo(ip)
	}
	const ip = "8.8.8.8"
	s.resolveAndSaveGeo(ctx, ip)
	s.enqueueGeo(ip)
	if len(s.geoQueue) != 0 {
		t.Fatal("invalid or unresolved address queued")
	}
	now = now.Add(6 * time.Hour)
	s.enqueueGeo(ip)
	if len(s.geoQueue) != 1 {
		t.Fatal("failed lookup did not expire")
	}
	for addr, path := range map[string]string{ip: "/with_%", "1.1.1.1": "/without"} {
		if recorded, err := s.RecordVisit(ctx, addr, path, "", ""); err != nil || !recorded {
			t.Fatal(err)
		}
	}
	for _, view := range []string{"ips", "logs"} {
		for _, q := range []string{"%", "_"} {
			res, err := s.Query(ctx, QueryParams{View: view, Query: q})
			if err != nil || res.Total != 1 {
				t.Fatal(view, q, res.Total, err)
			}
		}
	}
}

func TestCityMissAndMutationInvalidation(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "city.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	ctx := t.Context()
	const ip = "8.8.4.4"
	s := NewService(conn, &stubGeoResolver{data: map[string]GeoInfo{ip: {City: "杭州", Location: "浙江 · 杭州"}}})
	if city := s.LookupCityByIP(ctx, ip); city != "" {
		t.Fatal(city)
	}
	if _, ok := s.cities.Get(ip, s.nowFn()); !ok {
		t.Fatal("negative lookup missing")
	}
	if _, err := s.RecordVisit(ctx, ip, "/", "", ""); err != nil {
		t.Fatal(err)
	}
	s.resolveAndSaveGeo(ctx, ip)
	if city := s.LookupCityByIP(ctx, ip); city != "杭州" {
		t.Fatal(city)
	}
	if _, err := s.DeleteByIP(ctx, ip); err != nil {
		t.Fatal(err)
	}
	if city := s.LookupCityByIP(ctx, ip); city != "" {
		t.Fatal(city)
	}
}
