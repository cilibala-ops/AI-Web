package api

import (
	"errors"
	"maps"
	"net"
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"

	"observatory/internal/content"
)

type metricPair struct {
	views int64
	likes int64
}

func (s *Server) invalidateMetricsCache() {
	s.metricsMu.Lock()
	s.metricsGen++
	s.metricsCache = nil
	s.metricsMu.Unlock()
}

func (s *Server) loadMetricsMap(contentType string) map[string]metricPair {
	s.metricsMu.RLock()
	cached, gen := s.metricsCache[contentType], s.metricsGen
	s.metricsMu.RUnlock()
	if cached != nil {
		return maps.Clone(cached)
	}

	out := make(map[string]metricPair)
	rows, err := s.db.Query(`SELECT slug, views, likes FROM content_metrics WHERE content_type = ?`, contentType)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var slug string
		var views, likes int64
		if err := rows.Scan(&slug, &views, &likes); err != nil {
			return out
		}
		out[slug] = metricPair{views: views, likes: likes}
	}
	if rows.Err() != nil {
		return out
	}
	s.metricsMu.Lock()
	if s.metricsGen == gen {
		if s.metricsCache == nil {
			s.metricsCache = make(map[string]map[string]metricPair)
		}
		s.metricsCache[contentType] = out
	}
	s.metricsMu.Unlock()
	return maps.Clone(out)
}

func (s *Server) handleIncrementView(w http.ResponseWriter, r *http.Request) {
	s.bumpMetric(w, r, "views")
}

func (s *Server) handleIncrementLike(w http.ResponseWriter, r *http.Request) {
	s.bumpMetric(w, r, "likes")
}

func (s *Server) bumpMetric(w http.ResponseWriter, r *http.Request, field string) {
	cType := chi.URLParam(r, "type")
	slug, err := content.SanitizeSlug(chi.URLParam(r, "slug"))
	if err != nil || (cType != "note" && cType != "project") {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "无效统计目标"})
		return
	}
	s.contentMu.RLock()
	defer s.contentMu.RUnlock()
	metricID, err := s.contentMetricID(cType, slug)
	if errors.Is(err, os.ErrNotExist) {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "内容不存在"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "无法读取内容"})
		return
	}

	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr // RealIP may already have removed the port.
	}
	identity := slug
	if metricID != "" {
		identity = "id:" + metricID
	}
	key := ip + "|" + cType + "|" + identity + "|" + field
	cooldown := 10 * time.Minute
	views, likes := 1, 0
	if field == "likes" {
		cooldown = time.Hour
		views, likes = 0, 1
	}
	var counts metricPair
	wrote := false
	err = s.metrics.increment(key, time.Now(), cooldown, func() error {
		wrote = true
		err := s.db.QueryRowContext(r.Context(), `
			INSERT INTO content_metrics (content_type, slug, views, likes, updated_at)
			VALUES (?, ?, ?, ?, ?)
			ON CONFLICT(content_type, slug) DO UPDATE SET
				views = views + excluded.views,
				likes = likes + excluded.likes,
				updated_at = excluded.updated_at
 RETURNING views,likes
		`, cType, slug, views, likes, time.Now().Format(time.RFC3339)).Scan(&counts.views, &counts.likes)
		if err == nil {
			s.invalidateMetricsCache()
		}
		return err
	})
	if err == nil && !wrote {
		var ok bool
		counts, ok = s.loadMetricsMap(cType)[slug]
		if !ok {
			err = s.db.QueryRowContext(r.Context(), "SELECT views, likes FROM content_metrics WHERE content_type = ? AND slug = ?", cType, slug).Scan(&counts.views, &counts.likes)
		}
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "统计更新失败"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"views": counts.views, "likes": counts.likes})
}

const maxCooldownEntries = 4096

type metricCooldown struct {
	mu      sync.Mutex
	expires map[string]time.Time
}

// Serialize the write with the check so concurrent hits see the committed count.
// Failed writes do not start a cooldown.
func (c *metricCooldown) increment(key string, now time.Time, ttl time.Duration, write func() error) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if now.Before(c.expires[key]) {
		return nil
	}
	if err := write(); err != nil {
		return err
	}
	if c.expires == nil {
		c.expires = make(map[string]time.Time)
	}
	if len(c.expires) >= maxCooldownEntries {
		var earliest string
		for k, until := range c.expires {
			if !now.Before(until) {
				delete(c.expires, k)
			} else if earliest == "" || until.Before(c.expires[earliest]) {
				earliest = k
			}
		}
		if len(c.expires) >= maxCooldownEntries {
			delete(c.expires, earliest)
		}
	}
	c.expires[key] = now.Add(ttl)
	return nil
}
