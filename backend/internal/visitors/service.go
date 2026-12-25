package visitors

import (
	"context"
	"database/sql"
	"errors"
	"net"
	"net/netip"
	"strings"
	"sync"
	"time"

	"observatory/internal/cache"
)

const (
	defaultVisitCooldown = 30 * time.Second
	maxCooldownEntries   = 4096
	defaultRetainDays    = 90
	maxRetainedLogs      = 50000
	geoQueueSize         = 128
	geoRequestInterval   = 1500 * time.Millisecond
)

type Summary struct {
	TotalVisits    int64 `json:"totalVisits"`
	UniqueIPs      int64 `json:"uniqueIps"`
	TodayVisits    int64 `json:"todayVisits"`
	TodayUniqueIPs int64 `json:"todayUniqueIps"`
	Last7dVisits   int64 `json:"last7dVisits"`
}

type IPItem struct {
	IP            string `json:"ip"`
	VisitCount    int64  `json:"visitCount"`
	Country       string `json:"country"`
	Region        string `json:"region"`
	City          string `json:"city"`
	Location      string `json:"location"`
	FirstSeenAt   string `json:"firstSeenAt"`
	LastSeenAt    string `json:"lastSeenAt"`
	LastPath      string `json:"lastPath"`
	LastReferrer  string `json:"lastReferrer"`
	LastUserAgent string `json:"lastUserAgent"`
}

type LogItem struct {
	ID        int64  `json:"id"`
	IP        string `json:"ip"`
	Location  string `json:"location"`
	Path      string `json:"path"`
	Referrer  string `json:"referrer"`
	UserAgent string `json:"userAgent"`
	VisitedAt string `json:"visitedAt"`
}

type QueryParams struct {
	View     string // "ips" | "logs"
	IP       string
	Query    string
	Range    string // "24h" | "7d" | "30d" | "all"
	Sort     string // "last_seen" | "visit_count"
	Page     int
	PageSize int
}

type QueryResult struct {
	Summary  Summary   `json:"summary"`
	View     string    `json:"view"`
	Total    int64     `json:"total"`
	Page     int       `json:"page"`
	PageSize int       `json:"pageSize"`
	IPs      []IPItem  `json:"ips"`
	Logs     []LogItem `json:"logs"`
}

type Service struct {
	globeMu     sync.RWMutex
	globeGen    uint64
	cityMu      sync.Mutex
	cities      *cache.LRU[string]
	unresolved  *cache.LRU[bool]
	globe       GlobeResponse
	globeUntil  time.Time
	db          *sql.DB
	resolver    GeoResolver
	cooldownTTL time.Duration
	nowFn       func() time.Time

	cooldownMu sync.Mutex
	cooldowns  map[string]time.Time

	geoMu       sync.Mutex
	geoPending  map[string]bool
	geoQueue    chan string
	geoInterval time.Duration
}

func NewService(conn *sql.DB, resolver GeoResolver) *Service {
	if resolver == nil {
		resolver = NewDefaultGeoResolver()
	}
	return &Service{
		db: conn, cities: cache.New[string](1024), unresolved: cache.New[bool](2048),
		resolver:    resolver,
		cooldownTTL: defaultVisitCooldown,
		nowFn:       time.Now,
		cooldowns:   make(map[string]time.Time),
		geoPending:  make(map[string]bool),
		geoQueue:    make(chan string, geoQueueSize),
		geoInterval: geoRequestInterval,
	}
}

// Start runs the background GeoIP lookup worker and daily log retention pruner.
func (s *Service) Start(ctx context.Context) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)
		var wg sync.WaitGroup
		wg.Add(1)
		go func() { defer wg.Done(); s.pruneWorker(ctx) }()
		s.geoWorker(ctx)
		wg.Wait()
	}()
	s.enqueueUnresolvedIPs(ctx)
	return done
}

func (s *Service) enqueueUnresolvedIPs(ctx context.Context) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT ip FROM visitor_ips
		WHERE location = ''
		ORDER BY last_seen_at DESC
		LIMIT ?
	`, geoQueueSize)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var ip string
		if err := rows.Scan(&ip); err == nil && ip != "" {
			s.enqueueGeo(ip)
		}
	}
}

func (s *Service) enqueueGeo(ip string) {
	if !publicIP(ip) {
		return
	}
	s.geoMu.Lock()
	if _, blocked := s.unresolved.Get(ip, s.nowFn()); blocked || s.geoPending[ip] {
		s.geoMu.Unlock()
		return
	}
	s.geoPending[ip] = true
	s.geoMu.Unlock()

	select {
	case s.geoQueue <- ip:
	default:
		s.geoMu.Lock()
		delete(s.geoPending, ip)
		s.geoMu.Unlock()
	}
}

func (s *Service) geoWorker(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case ip := <-s.geoQueue:
			s.resolveAndSaveGeo(ctx, ip)
			s.geoMu.Lock()
			delete(s.geoPending, ip)
			s.geoMu.Unlock()

			if s.geoInterval > 0 {
				timer := time.NewTimer(s.geoInterval)
				select {
				case <-ctx.Done():
					timer.Stop()
					return
				case <-timer.C:
				}
			}
		}
	}
}

func (s *Service) resolveAndSaveGeo(ctx context.Context, ip string) {
	if s.resolver == nil {
		return
	}
	lookupCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	info, err := s.resolver.Lookup(lookupCtx, ip)
	if err != nil || strings.TrimSpace(info.Location) == "" {
		if ctx.Err() == nil {
			s.unresolved.Put(ip, true, s.nowFn().Add(6*time.Hour))
		}
		return
	}
	res, err := s.db.ExecContext(ctx, `
		UPDATE visitor_ips
		SET country = ?, region = ?, city = ?, location = ?, lat = ?, lon = ?
		WHERE ip = ?
	`, info.Country, info.Region, info.City, info.Location, info.Lat, info.Lon, ip)
	if err == nil {
		if n, _ := res.RowsAffected(); n > 0 {
			s.invalidateLocations(ip)
		}
	}
}

func (s *Service) pruneWorker(ctx context.Context) {
	_, _ = s.PruneOlderThan(ctx, defaultRetainDays)
	ticker := time.NewTicker(12 * time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			_, _ = s.PruneOlderThan(ctx, defaultRetainDays)
		}
	}
}

// NormalizeIP extracts and canonicalizes a client IP from RemoteAddr or a bare IP string.
func NormalizeIP(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if host, _, err := net.SplitHostPort(s); err == nil {
		s = host
	}
	s = strings.Trim(s, "[]")
	if addr, err := netip.ParseAddr(s); err == nil {
		return addr.Unmap().String()
	}
	return truncateString(s, 64)
}

// NormalizePath validates and cleans a visited SPA route path.
func NormalizePath(raw string) (string, bool) {
	p := strings.TrimSpace(raw)
	if p == "" {
		p = "/"
	}
	if !strings.HasPrefix(p, "/") || strings.HasPrefix(p, "//") {
		return "", false
	}
	if idx := strings.IndexAny(p, "?#\r\n"); idx >= 0 {
		p = p[:idx]
	}
	if p == "" {
		p = "/"
	}
	if p == "/admin" || strings.HasPrefix(p, "/admin/") || p == "/api" || strings.HasPrefix(p, "/api/") {
		return "", false
	}
	return truncateString(p, 256), true
}

func truncateString(s string, maxRunes int) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	return string(runes[:maxRunes])
}

// RecordVisit records a single frontend page visit with short-window deduplication.
// Returns recorded=true when a new visit row was persisted.
func (s *Service) RecordVisit(ctx context.Context, rawIP, rawPath, referrer, userAgent string) (bool, error) {
	ip := NormalizeIP(rawIP)
	if ip == "" {
		return false, nil
	}
	path, ok := NormalizePath(rawPath)
	if !ok {
		return false, nil
	}
	ref := truncateString(referrer, 512)
	ua := truncateString(userAgent, 512)
	now := s.nowFn()
	nowStr := now.Format(time.RFC3339)

	key := ip + "|" + path
	if !s.allowVisit(key, now) {
		return false, nil
	}

	initLocation := ""
	if IsLocalIP(ip) {
		initLocation = localLocationLabel
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO visitor_logs (ip, path, referrer, user_agent, visited_at)
		VALUES (?, ?, ?, ?, ?)
	`, ip, path, ref, ua, nowStr); err != nil {
		return false, err
	}

	var storedLoc string
	if err := tx.QueryRowContext(ctx, `
		INSERT INTO visitor_ips (
			ip, visit_count, country, region, city, location,
			first_seen_at, last_seen_at, last_path, last_referrer, last_user_agent
		) VALUES (?, 1, '', '', '', ?, ?, ?, ?, ?, ?)
		ON CONFLICT(ip) DO UPDATE SET
			visit_count = visit_count + 1,
			location = CASE WHEN visitor_ips.location = '' THEN excluded.location ELSE visitor_ips.location END,
			last_seen_at = excluded.last_seen_at,
			last_path = excluded.last_path,
			last_referrer = CASE WHEN excluded.last_referrer <> '' THEN excluded.last_referrer ELSE visitor_ips.last_referrer END,
			last_user_agent = CASE WHEN excluded.last_user_agent <> '' THEN excluded.last_user_agent ELSE visitor_ips.last_user_agent END
 RETURNING location
 `, ip, initLocation, nowStr, nowStr, path, ref, ua).Scan(&storedLoc); err != nil {
		return false, err
	}

	if err := tx.Commit(); err != nil {
		return false, err
	}

	s.invalidateGlobe()
	if storedLoc == "" {
		s.enqueueGeo(ip)
	}
	return true, nil
}

func (s *Service) allowVisit(key string, now time.Time) bool {
	if s.cooldownTTL <= 0 {
		return true
	}
	s.cooldownMu.Lock()
	defer s.cooldownMu.Unlock()
	if until, ok := s.cooldowns[key]; ok && now.Before(until) {
		return false
	}
	if len(s.cooldowns) >= maxCooldownEntries {
		var earliest string
		for k, until := range s.cooldowns {
			if !now.Before(until) {
				delete(s.cooldowns, k)
			} else if earliest == "" || until.Before(s.cooldowns[earliest]) {
				earliest = k
			}
		}
		if len(s.cooldowns) >= maxCooldownEntries && earliest != "" {
			delete(s.cooldowns, earliest)
		}
	}
	s.cooldowns[key] = now.Add(s.cooldownTTL)
	return true
}

func (s *Service) Query(ctx context.Context, params QueryParams) (QueryResult, error) {
	view := params.View
	if view != "logs" {
		view = "ips"
	}
	page := params.Page
	if page < 1 {
		page = 1
	}
	pageSize := params.PageSize
	if pageSize < 1 {
		pageSize = 50
	}
	if pageSize > 100 {
		pageSize = 100
	}
	offset := (page - 1) * pageSize

	summary, err := s.loadSummary(ctx)
	if err != nil {
		return QueryResult{}, err
	}

	cutoff := s.rangeCutoff(params.Range)
	q := strings.NewReplacer("\\", "\\\\", "%", "\\%", "_", "\\_").Replace(strings.TrimSpace(params.Query))
	ipFilter := NormalizeIP(params.IP)

	res := QueryResult{
		Summary:  summary,
		View:     view,
		Page:     page,
		PageSize: pageSize,
		IPs:      []IPItem{},
		Logs:     []LogItem{},
	}

	if view == "ips" {
		var where []string
		var args []any
		if ipFilter != "" {
			where = append(where, "ip = ?")
			args = append(args, ipFilter)
		}
		if cutoff != "" {
			where = append(where, "last_seen_at >= ?")
			args = append(args, cutoff)
		}
		if q != "" {
			like := "%" + q + "%"
			where = append(where, "(ip LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\' OR last_path LIKE ? ESCAPE '\\')")
			args = append(args, like, like, like)
		}
		whereSQL := ""
		if len(where) > 0 {
			whereSQL = " WHERE " + strings.Join(where, " AND ")
		}

		if err := s.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM visitor_ips"+whereSQL, args...).Scan(&res.Total); err != nil {
			return QueryResult{}, err
		}

		orderSQL := " ORDER BY last_seen_at DESC, visit_count DESC"
		if params.Sort == "visit_count" {
			orderSQL = " ORDER BY visit_count DESC, last_seen_at DESC"
		}

		queryArgs := append(append([]any{}, args...), pageSize, offset)
		rows, err := s.db.QueryContext(ctx, `
			SELECT ip, visit_count, country, region, city, location,
			       first_seen_at, last_seen_at, last_path, last_referrer, last_user_agent
			FROM visitor_ips`+whereSQL+orderSQL+` LIMIT ? OFFSET ?`, queryArgs...)
		if err != nil {
			return QueryResult{}, err
		}
		defer rows.Close()
		for rows.Next() {
			var item IPItem
			if err := rows.Scan(
				&item.IP, &item.VisitCount, &item.Country, &item.Region, &item.City, &item.Location,
				&item.FirstSeenAt, &item.LastSeenAt, &item.LastPath, &item.LastReferrer, &item.LastUserAgent,
			); err != nil {
				return QueryResult{}, err
			}
			res.IPs = append(res.IPs, item)
		}
		return res, rows.Err()
	}

	// view == "logs"
	var where []string
	var args []any
	if ipFilter != "" {
		where = append(where, "l.ip = ?")
		args = append(args, ipFilter)
	}
	if cutoff != "" {
		where = append(where, "l.visited_at >= ?")
		args = append(args, cutoff)
	}
	if q != "" {
		like := "%" + q + "%"
		where = append(where, "(l.ip LIKE ? ESCAPE '\\' OR COALESCE(v.location, '') LIKE ? ESCAPE '\\' OR l.path LIKE ? ESCAPE '\\')")
		args = append(args, like, like, like)
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}

	if err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*)
		FROM visitor_logs l
		LEFT JOIN visitor_ips v ON l.ip = v.ip`+whereSQL, args...).Scan(&res.Total); err != nil {
		return QueryResult{}, err
	}

	queryArgs := append(append([]any{}, args...), pageSize, offset)
	rows, err := s.db.QueryContext(ctx, `
		SELECT l.id, l.ip, COALESCE(v.location, ''), l.path, l.referrer, l.user_agent, l.visited_at
		FROM visitor_logs l
		LEFT JOIN visitor_ips v ON l.ip = v.ip`+whereSQL+`
		ORDER BY l.visited_at DESC, l.id DESC
		LIMIT ? OFFSET ?`, queryArgs...)
	if err != nil {
		return QueryResult{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var item LogItem
		if err := rows.Scan(
			&item.ID, &item.IP, &item.Location, &item.Path, &item.Referrer, &item.UserAgent, &item.VisitedAt,
		); err != nil {
			return QueryResult{}, err
		}
		res.Logs = append(res.Logs, item)
	}
	return res, rows.Err()
}

func (s *Service) loadSummary(ctx context.Context) (Summary, error) {
	var out Summary
	if err := s.db.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(visit_count), 0), COUNT(*) FROM visitor_ips
	`).Scan(&out.TotalVisits, &out.UniqueIPs); err != nil {
		return Summary{}, err
	}

	now := s.nowFn()
	startOfToday := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).Format(time.RFC3339)
	if err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*), COUNT(DISTINCT ip) FROM visitor_logs WHERE visited_at >= ?
	`, startOfToday).Scan(&out.TodayVisits, &out.TodayUniqueIPs); err != nil {
		return Summary{}, err
	}

	last7d := now.Add(-7 * 24 * time.Hour).Format(time.RFC3339)
	if err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM visitor_logs WHERE visited_at >= ?
	`, last7d).Scan(&out.Last7dVisits); err != nil {
		return Summary{}, err
	}
	return out, nil
}

func (s *Service) rangeCutoff(r string) string {
	now := s.nowFn()
	switch r {
	case "24h":
		return now.Add(-24 * time.Hour).Format(time.RFC3339)
	case "7d":
		return now.Add(-7 * 24 * time.Hour).Format(time.RFC3339)
	case "30d":
		return now.Add(-30 * 24 * time.Hour).Format(time.RFC3339)
	default:
		return ""
	}
}

func (s *Service) DeleteByIP(ctx context.Context, rawIP string) (int64, error) {
	ip := NormalizeIP(rawIP)
	if ip == "" {
		return 0, errors.New("invalid ip")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, `DELETE FROM visitor_logs WHERE ip = ?`, ip); err != nil {
		return 0, err
	}
	res, err := tx.ExecContext(ctx, `DELETE FROM visitor_ips WHERE ip = ?`, ip)
	if err != nil {
		return 0, err
	}
	affected, _ := res.RowsAffected()
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	s.invalidateLocations(ip)
	return affected, nil
}

func (s *Service) PruneOlderThan(ctx context.Context, days int) (int64, error) {
	if days < 1 {
		return 0, errors.New("days must be >= 1")
	}
	cutoff := s.nowFn().Add(-time.Duration(days) * 24 * time.Hour).Format(time.RFC3339)
	res, err := s.db.ExecContext(ctx, `DELETE FROM visitor_logs WHERE visited_at < ?`, cutoff)
	if err != nil {
		return 0, err
	}
	deleted, _ := res.RowsAffected()

	// Also enforce a hard cap on visitor_logs row count to keep SQLite compact on 2C2G hosts.
	var total int64
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM visitor_logs`).Scan(&total); err == nil && total > maxRetainedLogs {
		excess := total - maxRetainedLogs
		res2, err := s.db.ExecContext(ctx, `
			DELETE FROM visitor_logs WHERE id IN (
				SELECT id FROM visitor_logs ORDER BY visited_at ASC, id ASC LIMIT ?
			)
		`, excess)
		if err == nil {
			n2, _ := res2.RowsAffected()
			deleted += n2
		}
	}
	s.invalidateLocations("")
	return deleted, nil
}
