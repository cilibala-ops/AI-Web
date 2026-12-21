package api

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"observatory/internal/auth"
	"observatory/internal/config"
	"observatory/internal/content"
	"observatory/internal/funds"
)

type Server struct {
	db          *sql.DB
	fundService *funds.Service
	content     *content.Loader
	site        *config.SiteLoader
	auth        *auth.Manager
	startedAt   time.Time
}

func NewServer(
	conn *sql.DB,
	fundSvc *funds.Service,
	contentLoader *content.Loader,
	siteLoader *config.SiteLoader,
	authMgr *auth.Manager,
) *Server {
	return &Server{
		db:          conn,
		fundService: fundSvc,
		content:     contentLoader,
		site:        siteLoader,
		auth:        authMgr,
		startedAt:   time.Now(),
	}
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RealIP)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(middleware.Compress(5))
	r.Use(corsMiddleware)

	r.Route("/api", func(r chi.Router) {
		r.Get("/health", s.handleHealth)
		r.Get("/site", s.handleSite)
		r.Get("/bootstrap", s.handleBootstrap)

		// Auth & Google OAuth 2.0
		r.Get("/auth/status", s.handleAuthStatus)
		r.Get("/auth/me", s.handleAuthMe)
		r.Post("/auth/verify", s.handleAuthVerify)
		r.Post("/auth/logout", s.handleLogout)
		r.Get("/auth/google/login", s.auth.HandleGoogleLogin)
		r.Get("/auth/google/callback", s.auth.HandleGoogleCallback)

		// QDII Funds Monitor (public endpoints read SQLite snapshots only; manual sync is admin-only)
		r.Get("/funds", s.handleGetFunds)
		r.Get("/funds/events", s.handleGetFundEvents)
		r.Group(func(r chi.Router) {
			r.Use(s.requireAdmin)
			r.Post("/funds", s.handleAddFund)
			r.Post("/funds/refresh", s.handleRefreshFunds)
			r.Patch("/funds/{code}", s.handleUpdateFund)
			r.Delete("/funds/{code}", s.handleDeleteFund)
		})

		// Admin CMS APIs (protected by Google OAuth whitelist session or ADMIN_SECRET)
		r.Route("/admin", func(r chi.Router) {
			r.Use(s.requireAdmin)
			r.Post("/notes", s.handleAdminSaveNote)
			r.Put("/notes/{slug}", s.handleAdminSaveNote)
			r.Delete("/notes/{slug}", s.handleAdminDeleteNote)

			r.Post("/projects", s.handleAdminSaveProject)
			r.Put("/projects/{slug}", s.handleAdminSaveProject)
			r.Delete("/projects/{slug}", s.handleAdminDeleteProject)

			r.Put("/site", s.handleAdminSaveSite)
		})

		// Knowledge Vault & Projects
		r.Get("/notes", s.handleListNotes)
		r.Get("/notes/{slug}", s.handleGetNote)
		r.Get("/projects", s.handleListProjects)
		r.Get("/projects/{slug}", s.handleGetProject)

		// Metrics (views & likes)
		r.Post("/metrics/{type}/{slug}/view", s.handleIncrementView)
		r.Post("/metrics/{type}/{slug}/like", s.handleIncrementLike)
	})

	return r
}

func (s *Server) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.auth.IsAuthorized(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{
				"error":         "需要管理员登录（请使用授权的 Google 账号登录后台）",
				"needAuth":      true,
				"googleEnabled": s.auth.GoogleEnabled(),
			})
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":        "ok",
		"uptimeSeconds": int(time.Since(s.startedAt).Seconds()),
		"time":          time.Now().Format(time.RFC3339),
		"pid":           os.Getpid(),
	})
}

func (s *Server) handleSite(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.site.Get())
}

func (s *Server) handleAuthStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"protected":     s.auth.IsProtected(),
		"googleEnabled": s.auth.GoogleEnabled(),
		"secretEnabled": s.auth.SecretEnabled(),
	})
}

func (s *Server) handleAuthVerify(w http.ResponseWriter, r *http.Request) {
	if !s.auth.IsProtected() {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	}
	var body struct {
		Secret string `json:"secret"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "请求格式无效"})
		return
	}
	if !s.auth.VerifyAdminSecret(strings.TrimSpace(body.Secret)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "管理员口令不正确"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Vary", "Origin")
		} else {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Admin-Secret")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
