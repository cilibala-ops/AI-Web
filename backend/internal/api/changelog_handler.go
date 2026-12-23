package api

import (
	"database/sql"
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"

	"observatory/internal/changelog"
)

func (s *Server) handlePublicChangelog(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	result, err := s.changelog.List()
	changelogResult(w, result, err)
}

func (s *Server) changelogRoutes(r chi.Router) {
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			// requireAdmin allows open development servers. Keep the log private there too.
			if !s.auth.IsProtected() {
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "请先配置管理员登录，再管理改动日志"})
				return
			}
			next.ServeHTTP(w, r)
		})
	})
	r.Get("/", func(w http.ResponseWriter, r *http.Request) {
		result, err := s.changelog.List()
		changelogResult(w, result, err)
	})
	r.Post("/", s.saveChangelog)
	r.Put("/{id}", s.saveChangelog)
	r.Delete("/{id}", func(w http.ResponseWriter, r *http.Request) {
		err := s.changelog.Delete(chi.URLParam(r, "id"))
		changelogResult(w, map[string]bool{"ok": true}, err)
	})
}

func (s *Server) saveChangelog(w http.ResponseWriter, r *http.Request) {
	var in changelog.SaveInput
	if decodeJSONBody(w, r, &in, 256<<10) != nil {
		return
	}
	var entry changelog.Entry
	var err error
	if r.Method == http.MethodPost {
		entry, err = s.changelog.Create(in)
	} else {
		entry, err = s.changelog.Update(chi.URLParam(r, "id"), in)
	}
	changelogResult(w, entry, err)
}

func changelogResult(w http.ResponseWriter, result any, err error) {
	switch {
	case err == nil:
		writeJSON(w, http.StatusOK, result)
	case errors.Is(err, changelog.ErrInvalid):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
	case errors.Is(err, sql.ErrNoRows):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "改动记录不存在"})
	default:
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "改动日志读写失败"})
	}
}
