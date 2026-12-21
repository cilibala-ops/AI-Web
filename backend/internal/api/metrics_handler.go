package api

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
)

type metricPair struct {
	views int64
	likes int64
}

func (s *Server) loadMetricsMap(contentType string) map[string]metricPair {
	out := make(map[string]metricPair)
	rows, err := s.db.Query(`SELECT slug, views, likes FROM content_metrics WHERE content_type = ?`, contentType)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var slug string
		var views, likes int64
		if err := rows.Scan(&slug, &views, &likes); err == nil {
			out[slug] = metricPair{views: views, likes: likes}
		}
	}
	return out
}

func (s *Server) handleIncrementView(w http.ResponseWriter, r *http.Request) {
	s.bumpMetric(w, r, "views")
}

func (s *Server) handleIncrementLike(w http.ResponseWriter, r *http.Request) {
	s.bumpMetric(w, r, "likes")
}

func (s *Server) bumpMetric(w http.ResponseWriter, r *http.Request, field string) {
	cType := chi.URLParam(r, "type")
	slug := chi.URLParam(r, "slug")
	if (cType != "note" && cType != "project") || slug == "" || len(slug) > 120 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "无效统计目标"})
		return
	}

	now := time.Now().Format(time.RFC3339)
	var query string
	if field == "views" {
		query = `
			INSERT INTO content_metrics (content_type, slug, views, likes, updated_at)
			VALUES (?, ?, 1, 0, ?)
			ON CONFLICT(content_type, slug) DO UPDATE SET views = views + 1, updated_at = excluded.updated_at
		`
	} else {
		query = `
			INSERT INTO content_metrics (content_type, slug, views, likes, updated_at)
			VALUES (?, ?, 0, 1, ?)
			ON CONFLICT(content_type, slug) DO UPDATE SET likes = likes + 1, updated_at = excluded.updated_at
		`
	}

	if _, err := s.db.Exec(query, cType, slug, now); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}

	var views, likes int64
	_ = s.db.QueryRow(`SELECT views, likes FROM content_metrics WHERE content_type = ? AND slug = ?`, cType, slug).Scan(&views, &likes)
	writeJSON(w, http.StatusOK, map[string]any{
		"views": views,
		"likes": likes,
	})
}
