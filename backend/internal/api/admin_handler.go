package api

import (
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
	urlSlug := chi.URLParam(r, "slug")
	if in.Slug == "" {
		in.Slug = urlSlug
	}

	detail, err := s.content.SaveNote(in)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	if err := s.finishRename("note", urlSlug, detail.Slug, s.content.DeleteNote); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "已保存新文件，但清理旧文件或迁移统计失败"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"note": detail})
}

func (s *Server) handleAdminDeleteNote(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	if err := s.content.DeleteNote(slug); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "文章不存在"})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAdminSaveProject(w http.ResponseWriter, r *http.Request) {
	var in content.SaveProjectInput
	if err := decodeJSONBody(w, r, &in, 2<<20); err != nil {
		return
	}
	urlSlug := chi.URLParam(r, "slug")
	if in.Slug == "" {
		in.Slug = urlSlug
	}

	detail, err := s.content.SaveProject(in)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	if err := s.finishRename("project", urlSlug, detail.Slug, s.content.DeleteProject); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "已保存新文件，但清理旧文件或迁移统计失败"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"project": detail})
}

func (s *Server) handleAdminDeleteProject(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	if err := s.content.DeleteProject(slug); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "作品不存在"})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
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

func (s *Server) finishRename(kind, urlSlug, newSlug string, remove func(string) error) error {
	if urlSlug == "" {
		return nil
	}
	oldSlug, err := content.SanitizeSlug(urlSlug)
	if err != nil || oldSlug == newSlug {
		return nil
	}
	if err := remove(oldSlug); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec("UPDATE OR IGNORE content_metrics SET slug = ? WHERE content_type = ? AND slug = ?", newSlug, kind, oldSlug); err != nil {
		return err
	}
	if _, err = tx.Exec("DELETE FROM content_metrics WHERE content_type = ? AND slug = ?", kind, oldSlug); err != nil {
		return err
	}
	return tx.Commit()
}
