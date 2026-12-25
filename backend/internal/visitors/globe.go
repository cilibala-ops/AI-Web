package visitors

import (
	"context"
	"database/sql"
	"math"
	"net/netip"
	"slices"
	"sort"
	"strings"
	"time"
	"unicode"
)

// Approximate city centres, also used for older region-only records.
var centres = func() map[string][2]float64 {
	m := map[string][2]float64{}
	for _, p := range []struct {
		names    string
		lat, lon float64
	}{
		{"上海|shanghai", 31.2304, 121.4737}, {"北京|beijing", 39.90, 116.41},
		{"深圳|shenzhen", 22.54, 114.06}, {"广州|guangzhou|广东|guangdong", 23.13, 113.26},
		{"杭州|hangzhou|浙江|zhejiang", 30.27, 120.15}, {"成都|chengdu|四川|sichuan", 30.57, 104.07},
		{"南京|nanjing|江苏|jiangsu", 32.06, 118.80}, {"武汉|wuhan|湖北|hubei", 30.59, 114.31},
		{"西安|xi'an|xian|陕西|shaanxi", 34.34, 108.94}, {"重庆|chongqing", 29.56, 106.55},
		{"苏州|suzhou", 31.30, 120.59}, {"天津|tianjin", 39.08, 117.20},
		{"香港|香港特别行政区|hong kong", 22.32, 114.17}, {"澳门|macau|macao", 22.20, 113.55},
		{"台北|臺北|taipei|台湾|taiwan", 25.03, 121.57}, {"厦门|xiamen", 24.48, 118.09},
		{"长沙|changsha|湖南|hunan", 28.23, 112.94}, {"青岛|qingdao", 36.07, 120.38},
		{"合肥|hefei|安徽|anhui", 31.82, 117.23}, {"郑州|zhengzhou|河南|henan", 34.75, 113.62},
		{"济南|jinan|山东|shandong", 36.65, 117.12}, {"福州|fuzhou|福建|fujian", 26.07, 119.30},
		{"哈尔滨|harbin|黑龙江|heilongjiang", 45.8, 126.53}, {"沈阳|shenyang|辽宁|liaoning", 41.8, 123.43},
		{"长春|changchun|吉林|jilin", 43.82, 125.32}, {"大连|dalian", 38.91, 121.61},
		{"南昌|nanchang|江西|jiangxi", 28.68, 115.85}, {"昆明|kunming|云南|yunnan", 25.04, 102.71},
		{"石家庄|shijiazhuang|河北|hebei", 38.04, 114.51}, {"太原|taiyuan|山西|shanxi", 37.87, 112.55},
		{"贵阳|guiyang|贵州|guizhou", 26.65, 106.63}, {"海口|haikou|海南|hainan", 20.04, 110.2},
		{"南宁|nanning|广西|广西壮族自治区|guangxi", 22.82, 108.32}, {"兰州|lanzhou|甘肃|gansu", 36.06, 103.83},
		{"宁波|ningbo", 29.87, 121.55}, {"无锡|wuxi", 31.49, 120.31}, {"东莞|dongguan", 23.02, 113.75},
		{"乌鲁木齐|urumqi|新疆|新疆维吾尔自治区|xinjiang", 43.83, 87.62}, {"拉萨|lhasa|西藏|西藏自治区|tibet", 29.65, 91.12},
		{"西宁|xining|青海|qinghai", 36.62, 101.78}, {"银川|yinchuan|宁夏|宁夏回族自治区|ningxia", 38.49, 106.23},
		{"呼和浩特|hohhot|内蒙古|内蒙古自治区|inner mongolia", 40.84, 111.75},
		{"东京|东京都|tokyo", 35.68, 139.69}, {"大阪|osaka", 34.69, 135.5}, {"新加坡|singapore", 1.35, 103.82},
		{"首尔|首尔特别市|seoul", 37.57, 126.98}, {"旧金山|三藩市|san francisco", 37.77, -122.42},
		{"纽约|new york|new york city", 40.71, -74.01}, {"伦敦|london", 51.51, -.13},
		{"法兰克福|frankfurt|frankfurt am main", 50.11, 8.68}, {"悉尼|sydney", -33.87, 151.21},
		{"多伦多|toronto", 43.65, -79.38}, {"温哥华|vancouver", 49.28, -123.12},
		{"洛杉矶|los angeles", 34.05, -118.24}, {"西雅图|seattle", 47.61, -122.33},
		{"圣何塞|san jose", 37.34, -121.89}, {"阿什本|ashburn", 39.04, -77.49},
		{"巴黎|paris", 48.86, 2.35}, {"柏林|berlin", 52.52, 13.4}, {"阿姆斯特丹|amsterdam", 52.37, 4.90},
		{"墨尔本|melbourne", -37.81, 144.96}, {"孟买|mumbai", 19.08, 72.88}, {"莫斯科|moscow", 55.76, 37.62},
		{"曼谷|bangkok", 13.76, 100.5}, {"吉隆坡|kuala lumpur", 3.14, 101.69}, {"圣保罗|são paulo|sao paulo", -23.55, -46.63},
	} {
		for _, name := range strings.Split(p.names, "|") {
			m[name] = [2]float64{p.lat, p.lon}
		}
	}
	return m
}()

func FallbackCityCoords(country, region, city string) (float64, float64, bool) {
	for _, name := range []string{city, region, country} {
		key := strings.ToLower(strings.TrimSpace(name))
		if p, ok := centres[key]; ok {
			return p[0], p[1], true
		}
		if p, ok := centres[strings.TrimSuffix(strings.TrimSuffix(key, "市"), "省")]; ok {
			return p[0], p[1], true
		}
	}
	return 0, 0, false
}

// ResolveHomePoint maps the site's configured location string to a globe home marker.
func ResolveHomePoint(location string) GlobePoint {
	fallback := GlobePoint{City: "上海", Country: "中国", Lat: 31.2304, Lon: 121.4737}
	raw := strings.TrimSpace(location)
	if raw == "" {
		return fallback
	}
	parts := strings.FieldsFunc(raw, func(r rune) bool {
		return r == '·' || r == ',' || r == '，' || r == '/' || r == '|'
	})
	candidates := make([]string, 0, len(parts)+1)
	for i := len(parts) - 1; i >= 0; i-- {
		if s := strings.TrimSpace(parts[i]); s != "" {
			candidates = append(candidates, s)
		}
	}
	candidates = append(candidates, raw)
	for _, candidate := range candidates {
		if lat, lon, ok := FallbackCityCoords("", "", candidate); ok {
			return GlobePoint{City: candidate, Lat: lat, Lon: lon}
		}
	}
	return fallback
}

func publicIP(ip string) bool {
	a, err := netip.ParseAddr(ip)
	if err != nil {
		return false
	}
	a = a.Unmap()
	return a.IsGlobalUnicast() && !a.IsPrivate() && !sharedRange.Contains(a)
}

var sharedRange = netip.MustParsePrefix("100.64.0.0/10")

// Never reflect free-form cached location strings or IP literals.
func place(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) > 96 {
		return ""
	}
	for _, r := range s {
		if !unicode.IsLetter(r) && !unicode.IsMark(r) && !strings.ContainsRune(" .-'’", r) {
			return ""
		}
	}
	return s
}

func cityLabel(city, region, location string) string {
	if label := place(city); label != "" {
		return label
	}
	if label := place(region); label != "" {
		return label
	}
	parts := strings.Split(location, "·")
	return place(parts[len(parts)-1])
}

func (s *Service) LookupCityByIP(ctx context.Context, ip string) string {
	if !publicIP(ip) {
		return ""
	}
	s.cityMu.Lock()
	defer s.cityMu.Unlock()
	if label, ok := s.cities.Get(ip, s.nowFn()); ok {
		return label
	}
	var city, region, location string
	err := s.db.QueryRowContext(ctx, "SELECT city,region,location FROM visitor_ips WHERE ip=?", ip).Scan(&city, &region, &location)
	if err != nil && err != sql.ErrNoRows {
		return ""
	}
	label := cityLabel(city, region, location)
	ttl := 6 * time.Hour
	if label == "" {
		ttl = 5 * time.Minute
	}
	s.cities.Put(ip, label, s.nowFn().Add(ttl))
	return label
}

func (s *Service) invalidateLocations(ip string) {
	s.cityMu.Lock()
	if ip == "" {
		s.cities.Clear()
	} else {
		s.cities.Delete(ip)
		s.unresolved.Delete(ip)
	}
	s.cityMu.Unlock()
	s.invalidateGlobe()
}

func (s *Service) invalidateGlobe() {
	s.globeMu.Lock()
	s.globeGen++
	s.globeUntil = time.Time{}
	s.globeMu.Unlock()
}

func (s *Service) GlobeRevision() uint64 {
	s.globeMu.RLock()
	defer s.globeMu.RUnlock()
	return s.globeGen
}

type GlobePoint struct {
	City      string  `json:"city"`
	Country   string  `json:"country"`
	Lat       float64 `json:"lat"`
	Lon       float64 `json:"lon"`
	Visits    int64   `json:"visits"`
	UniqueIPs int64   `json:"uniqueIps"`
}

type GlobeResponse struct {
	Home        GlobePoint   `json:"home"`
	Points      []GlobePoint `json:"points"`
	TotalVisits int64        `json:"totalVisits"`
	UniqueIPs   int64        `json:"uniqueIps"`
}

func (s *Service) GlobePoints(ctx context.Context) (GlobeResponse, error) {
	s.globeMu.RLock()
	if s.nowFn().Before(s.globeUntil) {
		out := s.globe
		s.globeMu.RUnlock()
		out.Points = slices.Clone(out.Points)
		return out, nil
	}
	s.globeMu.RUnlock()
	s.globeMu.Lock()
	defer s.globeMu.Unlock()
	if s.nowFn().Before(s.globeUntil) {
		out := s.globe
		out.Points = slices.Clone(out.Points)
		return out, nil
	}
	out := GlobeResponse{Home: GlobePoint{City: "上海", Country: "中国", Lat: 31.2304, Lon: 121.4737}, Points: []GlobePoint{}}
	rows, err := s.db.QueryContext(ctx, "SELECT ip,country,region,city,location,lat,lon,visit_count FROM visitor_ips")
	if err != nil {
		return GlobeResponse{}, err
	}
	defer rows.Close()
	groups := make(map[[3]string]*GlobePoint)
	for rows.Next() {
		var ip, country, region, city, location string
		var lat, lon float64
		var visits int64
		if err := rows.Scan(&ip, &country, &region, &city, &location, &lat, &lon, &visits); err != nil {
			return GlobeResponse{}, err
		}
		if !publicIP(ip) {
			continue
		}
		city = cityLabel(city, region, location)
		if city == "" {
			continue
		}
		country = place(country)
		if (lat == 0 && lon == 0) || math.Abs(lat) > 90 || math.Abs(lon) > 180 {
			var ok bool
			lat, lon, ok = FallbackCityCoords(country, region, city)
			if !ok {
				continue
			}
		}
		key := [3]string{country, place(region), city}
		p := groups[key]
		if p == nil {
			p = &GlobePoint{City: city, Country: country}
			groups[key] = p
		}
		p.Lat += lat
		p.Lon += lon
		p.Visits += visits
		p.UniqueIPs++
		out.TotalVisits += visits
		out.UniqueIPs++
	}
	if err := rows.Err(); err != nil {
		return GlobeResponse{}, err
	}
	for _, p := range groups {
		// Coarsen even a singleton to roughly city scale.
		p.Lat = math.Round(p.Lat*10/float64(p.UniqueIPs)) / 10
		p.Lon = math.Round(p.Lon*10/float64(p.UniqueIPs)) / 10
		out.Points = append(out.Points, *p)
	}
	sort.Slice(out.Points, func(i, j int) bool {
		a, b := out.Points[i], out.Points[j]
		if a.Visits == b.Visits {
			return a.City < b.City
		}
		return a.Visits > b.Visits
	})
	s.globe = out
	s.globe.Points = slices.Clone(out.Points)
	s.globeUntil = s.nowFn().Add(time.Minute)
	return out, nil
}
