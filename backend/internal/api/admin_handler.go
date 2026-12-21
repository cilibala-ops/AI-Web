package api

import (
	"encoding/json"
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
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "请求 JSON 格式错误"})
		return
	}
	if slugParam := chi.URLParam(r, "slug"); slugParam != "" && in.Slug == "" {
		in.Slug = slugParam
	}

	detail, err := s.content.SaveNote(in)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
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
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "请求 JSON 格式错误"})
		return
	}
	if slugParam := chi.URLParam(r, "slug"); slugParam != "" && in.Slug == "" {
		in.Slug = slugParam
	}

	detail, err := s.content.SaveProject(in)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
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
	if err := json.NewDecoder(r.Body).Decode(&cfg); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "站点配置 JSON 格式错误"})
		return
	}
	if err := s.site.Save(cfg); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"site": s.site.Get()})
}
