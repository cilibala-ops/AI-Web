package api

import (
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"observatory/internal/intel"
)

func (s *Server) intelRoutes(r chi.Router) {
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			if s.intelReady(w) {
				next.ServeHTTP(w, r)
			}
		})
	})
	r.Get("/", s.handleAdminGetIntel)
	r.Put("/config", s.handleAdminSaveIntelConfig)
	r.Post("/sync", s.handleAdminSyncIntel)
	r.Post("/test-llm", s.handleAdminTestIntelLLM)
	r.Delete("/cache", s.handleAdminClearIntelCache)
}

func (s *Server) intelReady(w http.ResponseWriter) bool {
	if s.intelSvc == nil {
		writeJSON(w, 503, map[string]string{"error": "早报服务暂时不可用"})
		return false
	}
	return true
}

func (s *Server) handleGetIntel(w http.ResponseWriter, r *http.Request) {
	if !s.intelReady(w) {
		return
	}
	date := r.URL.Query().Get("date")
	if _, err := time.Parse(time.DateOnly, date); date != "" && err != nil {
		writeJSON(w, 400, map[string]string{"error": "日期格式有误，请按年-月-日填写"})
		return
	}
	writeCachedJSON(w, r, 200, s.intelSvc.GetPublicPayload(r.Context(), date))
}

func (s *Server) handleAdminGetIntel(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, s.intelSvc.GetAdminOverview(r.Context()))
}

func (s *Server) handleAdminSaveIntelConfig(w http.ResponseWriter, r *http.Request) {
	body := s.intelSvc.ConfigForUpdate()
	if decodeJSONBody(w, r, &body, 64<<10) != nil {
		return
	}
	saved, err := s.intelSvc.SaveConfig(r.Context(), body)
	if err != nil {
		intelFailure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"config": saved, "overview": s.intelSvc.GetAdminOverview(r.Context())})
}

func intelFailure(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, intel.ErrKeyDestination), errors.Is(err, intel.ErrInvalidConfig), errors.Is(err, intel.ErrInvalidMode):
		writeJSON(w, 400, map[string]string{"error": err.Error()})
	case errors.Is(err, intel.ErrBusy):
		writeJSON(w, 409, map[string]string{"error": err.Error()})
	case errors.Is(err, intel.ErrUnavailable):
		writeJSON(w, 502, map[string]string{"error": err.Error()})
	default:
		writeFailure(w, 500, "早报更新失败，请稍后重试", err)
	}
}

func (s *Server) handleAdminSyncIntel(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Mode string `json:"mode"`
	}
	if decodeJSONBody(w, r, &body, 16<<10) != nil {
		return
	}
	msg, err := s.intelSvc.AdminSync(r.Context(), body.Mode)
	if err != nil {
		intelFailure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"message": msg, "overview": s.intelSvc.GetAdminOverview(r.Context())})
}

func (s *Server) handleAdminTestIntelLLM(w http.ResponseWriter, r *http.Request) {
	var body struct {
		BaseURL string `json:"baseUrl"`
		Model   string `json:"model"`
		APIKey  string `json:"apiKey"`
	}
	if decodeJSONBody(w, r, &body, 16<<10) != nil {
		return
	}
	result, err := s.intelSvc.TestLLM(r.Context(), body.BaseURL, body.Model, body.APIKey)
	if err != nil {
		writeJSON(w, 502, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, 200, result)
}

func (s *Server) handleAdminClearIntelCache(w http.ResponseWriter, r *http.Request) {
	scope := r.URL.Query().Get("scope")
	if scope == "" && r.ContentLength != 0 {
		var body struct {
			Scope string `json:"scope"`
		}
		if decodeJSONBody(w, r, &body, 16<<10) != nil {
			return
		}
		scope = body.Scope
	}
	if scope != "all" && scope != "briefing" {
		writeJSON(w, 400, map[string]string{"error": "请选择要清理的早报缓存范围"})
		return
	}
	if err := s.intelSvc.ClearCache(r.Context(), scope); err != nil {
		intelFailure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"message": "已清理早报缓存", "overview": s.intelSvc.GetAdminOverview(r.Context())})
}
