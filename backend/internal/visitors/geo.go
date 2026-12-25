package visitors

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

type GeoInfo struct {
	Lat, Lon float64
	Country  string
	Region   string
	City     string
	Location string
}

type GeoResolver interface {
	Lookup(ctx context.Context, ip string) (GeoInfo, error)
}

const localLocationLabel = "本地 / 内网"

// IsLocalIP reports whether ip is a loopback, private, link-local, or unspecified address.
func IsLocalIP(ip string) bool {
	addr, err := netip.ParseAddr(strings.TrimSpace(ip))
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	return addr.IsLoopback() ||
		addr.IsPrivate() ||
		addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() ||
		addr.IsUnspecified() ||
		addr.IsInterfaceLocalMulticast()
}

// FormatLocation joins country, region, and city into a clean display label without duplicate segments.
func FormatLocation(country, region, city string) string {
	stripSuffix := func(s string) string {
		s = strings.TrimSuffix(s, "市")
		s = strings.TrimSuffix(s, "省")
		return s
	}
	parts := make([]string, 0, 3)
	appendUnique := func(raw string) {
		val := strings.TrimSpace(raw)
		if val == "" {
			return
		}
		normVal := stripSuffix(val)
		for _, existing := range parts {
			if strings.EqualFold(existing, val) || (normVal != "" && strings.EqualFold(stripSuffix(existing), normVal)) {
				return
			}
		}
		parts = append(parts, val)
	}
	appendUnique(country)
	appendUnique(region)
	appendUnique(city)
	return strings.Join(parts, " · ")
}

type HTTPGeoResolver struct {
	client *http.Client
}

func NewDefaultGeoResolver() *HTTPGeoResolver {
	return &HTTPGeoResolver{
		client: &http.Client{Timeout: 4 * time.Second},
	}
}

func (r *HTTPGeoResolver) Lookup(ctx context.Context, ip string) (GeoInfo, error) {
	if IsLocalIP(ip) {
		return GeoInfo{Location: localLocationLabel}, nil
	}
	if info, err := r.lookupIPAPI(ctx, ip); err == nil && info.Location != "" {
		return info, nil
	}
	return r.lookupIPWhoIs(ctx, ip)
}

func (r *HTTPGeoResolver) lookupIPAPI(ctx context.Context, ip string) (GeoInfo, error) {
	endpoint := fmt.Sprintf("http://ip-api.com/json/%s?lang=zh-CN&fields=status,country,regionName,city,lat,lon", url.PathEscape(ip))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return GeoInfo{}, err
	}
	req.Header.Set("User-Agent", "observatory-visitor-geo/1.0")
	resp, err := r.client.Do(req)
	if err != nil {
		return GeoInfo{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return GeoInfo{}, fmt.Errorf("ip-api status %d", resp.StatusCode)
	}
	var payload struct {
		Lat        float64 `json:"lat"`
		Lon        float64 `json:"lon"`
		Status     string  `json:"status"`
		Country    string  `json:"country"`
		RegionName string  `json:"regionName"`
		City       string  `json:"city"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&payload); err != nil {
		return GeoInfo{}, err
	}
	if payload.Status != "success" {
		return GeoInfo{}, fmt.Errorf("ip-api lookup failed for %s", ip)
	}
	loc := FormatLocation(payload.Country, payload.RegionName, payload.City)
	if loc == "" {
		return GeoInfo{}, fmt.Errorf("ip-api empty location for %s", ip)
	}
	return GeoInfo{
		Country:  strings.TrimSpace(payload.Country),
		Region:   strings.TrimSpace(payload.RegionName),
		City:     strings.TrimSpace(payload.City),
		Location: loc,
		Lat:      payload.Lat,
		Lon:      payload.Lon,
	}, nil
}

func (r *HTTPGeoResolver) lookupIPWhoIs(ctx context.Context, ip string) (GeoInfo, error) {
	endpoint := fmt.Sprintf("https://ipwho.is/%s", url.PathEscape(ip))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return GeoInfo{}, err
	}
	req.Header.Set("User-Agent", "observatory-visitor-geo/1.0")
	resp, err := r.client.Do(req)
	if err != nil {
		return GeoInfo{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return GeoInfo{}, fmt.Errorf("ipwho.is status %d", resp.StatusCode)
	}
	var payload struct {
		Latitude  float64 `json:"latitude"`
		Longitude float64 `json:"longitude"`
		Success   bool    `json:"success"`
		Country   string  `json:"country"`
		Region    string  `json:"region"`
		City      string  `json:"city"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&payload); err != nil {
		return GeoInfo{}, err
	}
	if !payload.Success {
		return GeoInfo{}, fmt.Errorf("ipwho.is lookup failed for %s", ip)
	}
	loc := FormatLocation(payload.Country, payload.Region, payload.City)
	if loc == "" {
		return GeoInfo{}, fmt.Errorf("ipwho.is empty location for %s", ip)
	}
	return GeoInfo{
		Country:  strings.TrimSpace(payload.Country),
		Region:   strings.TrimSpace(payload.Region),
		City:     strings.TrimSpace(payload.City),
		Location: loc,
		Lat:      payload.Latitude,
		Lon:      payload.Longitude,
	}, nil
}
