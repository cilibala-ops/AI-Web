package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"observatory/internal/auth"
	"observatory/internal/changelog"
	"observatory/internal/config"
	"observatory/internal/content"
	"observatory/internal/etf"
	"observatory/internal/funds"
	"observatory/internal/intel"
	"observatory/internal/kline"
	"observatory/internal/ndx"
	"observatory/internal/presence"
	"observatory/internal/radar"
	"observatory/internal/stocks"
	"observatory/internal/sysmon"
	"observatory/internal/visitors"
)

type Server struct {
	snapshots      sync.Map
	attempts       authAttempts
	hub            *presence.Hub
	neoMu          sync.Mutex
	neoUntil       time.Time
	neo            map[string]any
	db             *sql.DB
	fundService    *funds.Service
	ndxSvc         *ndx.Service
	stocksSvc      *stocks.Service
	radarSvc       *radar.Service
	etfSvc         *etf.Service
	intelSvc       *intel.Service
	klineSvc       *kline.Service
	subSvc         *funds.SubscriptionService
	changelog      *changelog.Service
	content        *content.Loader
	site           *config.SiteLoader
	auth           *auth.Manager
	sysmon         *sysmon.Monitor
	visitors       *visitors.Service
	startedAt      time.Time
	allowedOrigins map[string]bool
	contentMu      sync.RWMutex // Serialize CMS mutations against each other and metric writes.
	metrics        metricCooldown
	metricsMu      sync.RWMutex
	metricsGen     uint64
	metricsCache   map[string]map[string]metricPair
}

func NewServer(
	conn *sql.DB,
	fundSvc *funds.Service,
	ndxSvc *ndx.Service,
	radarSvc *radar.Service,
	etfSvc *etf.Service,
	intelSvc *intel.Service,
	stocksSvc *stocks.Service,
	klineSvc *kline.Service,
	subSvc *funds.SubscriptionService,
	logSvc *changelog.Service,
	contentLoader *content.Loader,
	siteLoader *config.SiteLoader,
	authMgr *auth.Manager,
	sysMonitor *sysmon.Monitor,
	visitorSvc *visitors.Service,
	hub *presence.Hub,
	publicBaseURL string,
) *Server {
	return &Server{
		hub:            hub,
		db:             conn,
		fundService:    fundSvc,
		ndxSvc:         ndxSvc,
		radarSvc:       radarSvc,
		etfSvc:         etfSvc,
		intelSvc:       intelSvc,
		stocksSvc:      stocksSvc,
		klineSvc:       klineSvc,
		subSvc:         subSvc,
		changelog:      logSvc,
		content:        contentLoader,
		site:           siteLoader,
		auth:           authMgr,
		sysmon:         sysMonitor,
		visitors:       visitorSvc,
		startedAt:      time.Now(),
		allowedOrigins: allowedOrigins(publicBaseURL),
	}
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RealIP)
	// Keep bearer tokens out of chi's request log. The handlers use r.URL.
	r.Use(func(next http.Handler) http.Handler {
		logged := middleware.Logger(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/api/funds/subscriptions/unsubscribe" {
				r.RequestURI = r.URL.Path
			}
			logged.ServeHTTP(w, r)
		})
	})
	r.Use(middleware.Recoverer)
	r.Use(s.corsMiddleware)
	r.Use(func(next http.Handler) http.Handler {
		compressed := middleware.Compress(5)(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodHead {
				w = headWriter{w}
			}
			if r.Method == http.MethodGet || r.Method == http.MethodHead {
				if strings.HasPrefix(r.URL.Path, "/api/admin/") || strings.HasPrefix(r.URL.Path, "/api/auth/") {
					w.Header().Set("Cache-Control", "no-store")
				} else {
					w.Header().Set("Cache-Control", "no-cache")
				}
				if version, ok := s.snapshotVersion(r); ok {
					s.serveSnapshot(w, r, next, version)
					return
				}
			}
			if r.URL.Path == "/api/presence/stream" || r.Method == http.MethodHead || !acceptsGzip(r.Header) {
				next.ServeHTTP(w, r)
				return
			}
			if r.Method == http.MethodGet && r.Header.Values("If-None-Match") != nil && r.Header.Get("Accept-Encoding") != "" {
				w = &conditionalWriter{ResponseWriter: w}
			}
			compressed.ServeHTTP(w, r)
		})
	})
	r.NotFound(func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, 404, map[string]string{"error": "请求的资源不存在"})
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, 405, map[string]string{"error": "不支持该请求方式"})
	})
	r.Route("/api", func(r chi.Router) {
		read := func(path string, handler http.HandlerFunc) {
			r.Get(path, handler)
			r.Head(path, handler)
		}
		r.Get("/health", s.handleHealth)
		read("/ndx/history", s.handleNdxHistory)
		r.Post("/kline/sessions", s.createKline)
		r.Post("/kline/sessions/{id}/step", s.stepKline)
		r.Post("/kline/sessions/{id}/reveal", s.revealKline)
		read("/kline/leaderboard", s.klineBoard)
		read("/kline/stats", s.klineStats)
		read("/stocks/search", s.handleStocksSearch)
		read("/stocks/xray", s.handleStocksXRay)
		read("/stocks/compare", s.handleStocksCompare)
		read("/stocks/13f", s.handleStocksOverview)
		read("/stocks/13f/{cik}", s.handleStocksManager)
		read("/stocks/chains", s.handleStocksChains)
		read("/stocks/earnings", s.handleStocksEarnings)
		r.Post("/stocks/chains/refresh", s.handleStocksLive)
		read("/radar", s.handleGetRadar)
		r.Post("/radar/live-refresh", s.handleRadarLiveRefresh)
		read("/intel", s.handleGetIntel)
		read("/etf", s.handleGetETF)
		r.Post("/etf/live-refresh", s.handleETFLiveRefresh)
		r.Get("/presence/stream", s.handleStream)
		r.Post("/presence/ping", s.handlePing)
		read("/visitors/globe", s.handleGlobe)
		r.Get("/system/neofetch", s.handleNeofetch)
		read("/site", s.handleSite)
		read("/bootstrap", s.handleBootstrap)
		read("/changelog", s.handlePublicChangelog)

		// Auth & Google OAuth 2.0
		r.Get("/auth/status", s.handleAuthStatus)
		r.Get("/auth/me", s.handleAuthMe)
		r.Post("/auth/verify", s.handleAuthVerify)
		r.Post("/auth/logout", s.handleLogout)
		r.Get("/auth/google/login", s.auth.HandleGoogleLogin)
		r.Get("/auth/google/callback", s.auth.HandleGoogleCallback)

		// QDII Funds Monitor (manual sync and watchlist changes are admin-only)
		read("/funds", s.handleGetFunds)
		read("/funds/events", s.handleGetFundEvents)
		r.Route("/funds/subscriptions", func(r chi.Router) {
			r.Get("/config", s.handleSubscriptionConfig)
			r.Post("/send-code", s.handleSendCode)
			r.Post("/verify", s.handleVerifySubscription)
			r.Get("/unsubscribe", s.handleUnsubscribe)
			r.Post("/unsubscribe", s.handleUnsubscribe)
		})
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
			r.Get("/funds", s.handleAdminFunds)
			r.Get("/stocks", s.handleAdminStocksOverview)
			r.Post("/stocks/sync", s.handleStocksSync)
			r.Delete("/stocks/xray-cache", s.handleAdminDeleteXRayCache)
			r.Delete("/stocks/xray-cache/{symbol}", s.handleAdminDeleteXRayCache)
			r.Get("/kline", s.handleAdminKlineOverview)
			r.Post("/kline/sync", s.handleAdminKlineSync)
			r.Delete("/kline/leaderboard", s.handleAdminKlineClearBoard)
			r.Delete("/kline/leaderboard/{id}", s.handleAdminKlineDeleteEntry)
			r.Route("/radar", func(r chi.Router) {
				r.Get("/", s.handleAdminGetRadar)
				r.Put("/config", s.handleAdminSaveRadarConfig)
				r.Post("/sync", s.handleAdminSyncRadar)
				r.Post("/reset", s.handleAdminResetRadar)
			})
			r.Route("/intel", s.intelRoutes)
			r.Route("/etf", func(r chi.Router) {
				r.Get("/", s.handleAdminGetETF)
				r.Put("/config", s.handleAdminSaveETFConfig)
				r.Post("/sync", s.handleAdminSyncETF)
				r.Post("/reset", s.handleAdminResetETF)
				r.Delete("/cache", s.handleAdminClearETFCache)
			})
			r.Get("/server-metrics", s.handleAdminServerMetrics)
			r.Get("/visitors", s.handleAdminVisitors)
			r.Delete("/visitors", s.handleAdminDeleteVisitors)
			r.Route("/changelog", s.changelogRoutes)
			r.Route("/subscribers", func(r chi.Router) {
				r.Use(s.requireSubscriberAuth)
				r.Get("/", s.handleSubscribers)
				r.Patch("/{id}", subscriberAction(s.handleUpdateSubscriber))
				r.Delete("/{id}", subscriberAction(s.handleDeleteSubscriber))
				r.Post("/{id}/test-email", subscriberAction(s.handleSubscriberTest))
			})
		})

		// Knowledge Vault & Projects
		read("/notes", s.handleListNotes)
		read("/notes/{slug}", s.handleGetNote)
		read("/projects", s.handleListProjects)
		read("/projects/{slug}", s.handleGetProject)

		// Metrics (views, likes & visitor logs)
		r.Post("/metrics/visit", s.handleRecordVisit)
		r.Post("/metrics/{type}/{slug}/view", s.handleIncrementView)
		r.Post("/metrics/{type}/{slug}/like", s.handleIncrementLike)
	})

	return r
}

func (s *Server) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authed, limited := s.authorized(w, r)
		if limited {
			return
		}
		if !authed {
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
	writeCachedJSON(w, r, http.StatusOK, s.site.Get())
}

func (s *Server) handleAuthStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"protected":     s.auth.IsProtected(),
		"googleEnabled": s.auth.GoogleEnabled(),
		"secretEnabled": s.auth.SecretEnabled(),
	})
}

func (s *Server) handleAuthVerify(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Secret string `json:"secret"`
	}
	if err := decodeJSONBody(w, r, &body, 64<<10); err != nil {
		return
	}
	valid, limited := s.checkSecret(w, r, body.Secret)
	if limited {
		return
	}
	if !valid {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "管理员口令不正确"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func allowedOrigins(publicBaseURL string) map[string]bool {
	origins := map[string]bool{
		"http://localhost:5173": true,
		"http://127.0.0.1:5173": true,
		"http://localhost:8080": true,
		"http://127.0.0.1:8080": true,
	}
	u, err := url.Parse(strings.TrimSpace(publicBaseURL))
	if err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Hostname() != "" {
		origins[originFor(u.Scheme, u.Host)] = true
	}
	return origins
}

func originFor(scheme, host string) string {
	if scheme == "https" {
		host = strings.TrimSuffix(host, ":443")
	} else {
		host = strings.TrimSuffix(host, ":80")
	}
	return scheme + "://" + strings.ToLower(host)
}

func needsOriginCheck(r *http.Request) bool {
	switch r.Method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		path := r.URL.Path
		return strings.HasPrefix(path, "/api/metrics/") || path == "/api/auth/verify" || strings.HasPrefix(path, "/api/presence/") || strings.HasPrefix(path, "/api/admin/") || strings.HasPrefix(path, "/api/funds") || strings.HasPrefix(path, "/api/stocks") || strings.HasPrefix(path, "/api/radar") || strings.HasPrefix(path, "/api/etf") || strings.HasPrefix(path, "/api/kline") || path == "/api/auth/logout"
	}
	return false
}

func (s *Server) corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origins := r.Header.Values("Origin")
		origin := r.Header.Get("Origin")
		if len(origins) == 1 && s.allowedOrigins[strings.ToLower(origin)] {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Add("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Admin-Secret")
		} else if len(origins) > 0 && needsOriginCheck(r) {
			scheme := "http"
			if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
				scheme = "https"
			}
			if len(origins) != 1 || !strings.EqualFold(origin, originFor(scheme, r.Host)) {
				writeJSON(w, http.StatusForbidden, map[string]any{"error": "非法跨域请求"})
				return
			}
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// Read through EOF so trailing data counts towards the limit too.
func decodeJSONBody(w http.ResponseWriter, r *http.Request, dst any, maxBytes int64) error {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBytes))
	if err == nil {
		err = json.Unmarshal(body, dst)
	}
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]any{"error": "请求体超过大小限制"})
		} else {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "请求 JSON 格式错误"})
		}
	}
	return err
}

type headWriter struct{ http.ResponseWriter }

func (w headWriter) Write(p []byte) (int, error) { return len(p), nil }

func writeFailure(w http.ResponseWriter, status int, msg string, err error) {
	log.Printf("%s: %v", msg, err)
	writeJSON(w, status, map[string]string{"error": msg})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// chi closes its compressor even for 304 responses. Discard the empty gzip
// stream so it never reaches the underlying response writer.
type conditionalWriter struct {
	http.ResponseWriter
	notModified bool
}

func (w *conditionalWriter) WriteHeader(status int) {
	w.notModified = status == http.StatusNotModified
	w.ResponseWriter.WriteHeader(status)
}

func (w *conditionalWriter) Write(p []byte) (int, error) {
	if w.notModified {
		return len(p), nil
	}
	return w.ResponseWriter.Write(p)
}

func matchesETag(values []string, tag string) bool {
	opaque := strings.TrimPrefix(tag, "W/")
	for _, value := range values {
		// An opaque tag can itself contain commas, including a literal ",*,".
		start, quoted := 0, false
		for i := 0; i <= len(value); i++ {
			if i < len(value) {
				if value[i] == '"' {
					quoted = !quoted
				}
				if quoted || value[i] != ',' {
					continue
				}
			}
			candidate := strings.TrimSpace(value[start:i])
			if candidate == "*" || strings.TrimPrefix(candidate, "W/") == opaque {
				return true
			}
			start = i + 1
		}
	}
	return false
}

func writeCachedJSON(w http.ResponseWriter, r *http.Request, status int, payload any) {
	if sw, ok := w.(*snapshotWriter); ok && status == http.StatusOK {
		sw.publish(r, payload)
		return
	}
	body, err := json.Marshal(payload)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "响应序列化失败"})
		return
	}
	body = append(body, '\n')
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if status == http.StatusOK && (r.Method == http.MethodGet || r.Method == http.MethodHead) {
		tag := weakTag(body)
		w.Header().Set("ETag", tag)
		if matchesETag(r.Header.Values("If-None-Match"), tag) {
			w.WriteHeader(http.StatusNotModified)
			return
		}
	}
	w.WriteHeader(status)
	if r.Method != http.MethodHead {
		_, _ = w.Write(body)
	}
}
