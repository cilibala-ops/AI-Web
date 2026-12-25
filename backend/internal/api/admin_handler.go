package api

import (
	"crypto/rand"
	"errors"
	"net/http"
	"os"

	"github.com/go-chi/chi/v5"

	"observatory/internal/config"
	"observatory/internal/content"
)

func (s *Server) handleAuthMe(w http.ResponseWriter, r *http.Request) {
	user, hasCookie := s.auth.SessionFromRequest(r)
	authed := s.auth.IsAuthorized(r)
	writeJSON(w, http.StatusOK, map[string]any{
		"authenticated": authed,
		"protected":     s.auth.IsProtected(),
		"googleEnabled": s.auth.GoogleEnabled(),
		"secretEnabled": s.auth.SecretEnabled(),
		"user":          user,
		"viaCookie":     hasCookie,
	})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	s.auth.ClearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAdminSaveNote(w http.ResponseWriter, r *http.Request) {
	var in content.SaveNoteInput
	if err := decodeJSONBody(w, r, &in, 2<<20); err != nil {
		return
	}
	s.saveContent(w, r, "note", in.Slug, s.content.DeleteNote, func(slug, metricID string, createOnly bool) (any, error) {
		in.Slug, in.MetricID, in.CreateOnly = slug, metricID, createOnly
		return s.content.SaveNote(in)
	})
}

func (s *Server) handleAdminDeleteNote(w http.ResponseWriter, r *http.Request) {
	s.deleteContent(w, r, "note", s.content.DeleteNote)
}

func (s *Server) handleAdminSaveProject(w http.ResponseWriter, r *http.Request) {
	var in content.SaveProjectInput
	if err := decodeJSONBody(w, r, &in, 2<<20); err != nil {
		return
	}
	s.saveContent(w, r, "project", in.Slug, s.content.DeleteProject, func(slug, metricID string, createOnly bool) (any, error) {
		in.Slug, in.MetricID, in.CreateOnly = slug, metricID, createOnly
		return s.content.SaveProject(in)
	})
}

func (s *Server) handleAdminDeleteProject(w http.ResponseWriter, r *http.Request) {
	s.deleteContent(w, r, "project", s.content.DeleteProject)
}

func (s *Server) handleAdminSaveSite(w http.ResponseWriter, r *http.Request) {
	var cfg config.SiteConfig
	if err := decodeJSONBody(w, r, &cfg, 64<<10); err != nil {
		return
	}
	if err := s.site.Save(cfg); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"site": s.site.Get()})
}

func (s *Server) contentMetricID(kind, slug string) (string, error) {
	if kind == "note" {
		n, _, err := s.content.GetNote(slug)
		if err != nil {
			return "", err
		}
		return n.MetricID, nil
	}
	p, err := s.content.GetProject(slug)
	if err != nil {
		return "", err
	}
	return p.MetricID, nil
}

// A POST or rename must never replace another document. Keep the check,
// file change and metric migration in one critical section.
func (s *Server) saveContent(w http.ResponseWriter, r *http.Request, kind, raw string,
	remove func(string) error, save func(string, string, bool) (any, error)) {
	s.contentMu.Lock()
	defer s.contentMu.Unlock()
	old := chi.URLParam(r, "slug")
	if raw == "" {
		raw = old
	}
	slug, err := content.SanitizeSlug(raw)
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	var metricID string
	if old != "" {
		old, err = content.SanitizeSlug(old)
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		metricID, err = s.contentMetricID(kind, old)
		if err != nil {
			contentError(w, err)
			return
		}
	} else {
		// A reused slug must not inherit another document's browser likes or views.
		metricID = rand.Text()
	}
	if old != slug {
		_, err = s.contentMetricID(kind, slug)
		if err == nil {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "该 slug 已被占用，请更换后再保存"})
			return
		}
		if !errors.Is(err, os.ErrNotExist) {
			contentError(w, err)
			return
		}
	}

	detail, err := save(slug, metricID, old != slug)
	if errors.Is(err, os.ErrExist) {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "该 slug 已被占用，请更换后再保存"})
		return
	}
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	if old != slug {
		// The destination may have orphaned counts left by older releases.
		if err := s.moveMetrics(kind, old, slug, remove); err != nil {
			writeJSON(w, 500, map[string]string{"error": "新文件已保存，旧文件或统计同步失败，请刷新列表核对"})
			return
		}
	}
	writeJSON(w, 200, map[string]any{kind: detail})
}

func (s *Server) deleteContent(w http.ResponseWriter, r *http.Request, kind string, remove func(string) error) {
	s.contentMu.Lock()
	defer s.contentMu.Unlock()
	slug, err := content.SanitizeSlug(chi.URLParam(r, "slug"))
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	if err := s.moveMetrics(kind, slug, "", remove); err != nil {
		contentError(w, err)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func contentError(w http.ResponseWriter, err error) {
	if errors.Is(err, os.ErrNotExist) {
		writeJSON(w, 404, map[string]string{"error": "内容不存在，请刷新列表"})
		return
	}
	writeJSON(w, 500, map[string]string{"error": "内容读写失败"})
}

// Empty old means creation, empty next means deletion.
func (s *Server) moveMetrics(kind, old, next string, remove func(string) error) error {
	s.invalidateMetricsCache()
	defer s.invalidateMetricsCache()
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	clearSlug := next
	if next == "" {
		clearSlug = old
	}
	if _, err := tx.Exec("DELETE FROM content_metrics WHERE content_type = ? AND slug = ?", kind, clearSlug); err != nil {
		return err
	}
	if old != "" {
		if next != "" {
			if _, err := tx.Exec("UPDATE content_metrics SET slug = ? WHERE content_type = ? AND slug = ?", next, kind, old); err != nil {
				return err
			}
		}
		if err := remove(old); err != nil {
			return err
		}
	}
	return tx.Commit()
}
