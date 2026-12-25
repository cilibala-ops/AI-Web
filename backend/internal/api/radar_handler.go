package api

import (
	"context"
	"net/http"
	"strings"
	"time"

	"observatory/internal/radar"
)

func (s *Server) handleGetRadar(w http.ResponseWriter, r *http.Request) {
	if s.radarSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "市场雷达服务未初始化"})
		return
	}
	writeCachedJSON(w, r, http.StatusOK, s.radarSvc.GetPublicDashboard())
}

func (s *Server) handleRadarLiveRefresh(w http.ResponseWriter, r *http.Request) {
	if s.radarSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "市场雷达服务未初始化"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()

	dash, executed, err := s.radarSvc.RefreshLive(ctx)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"dashboard": dash,
			"executed":  executed,
			"warning":   "部分实时数据源暂不可用，已回退至最近有效快照",
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"dashboard": dash,
		"executed":  executed,
	})
}

func (s *Server) handleAdminGetRadar(w http.ResponseWriter, r *http.Request) {
	if s.radarSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "市场雷达服务未初始化"})
		return
	}
	writeJSON(w, http.StatusOK, s.radarSvc.GetAdminOverview(r.Context()))
}

func (s *Server) handleAdminSaveRadarConfig(w http.ResponseWriter, r *http.Request) {
	if s.radarSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "市场雷达服务未初始化"})
		return
	}
	var body struct {
		Config      radar.Config `json:"config"`
		SyncModules []string     `json:"syncModules"`
	}
	if err := decodeJSONBody(w, r, &body, 256<<10); err != nil {
		return
	}
	saved, err := s.radarSvc.SaveConfig(r.Context(), body.Config)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}

	syncResults := map[string]string{}
	if len(body.SyncModules) > 0 {
		ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
		defer cancel()
		for _, mod := range body.SyncModules {
			mod = strings.TrimSpace(mod)
			if mod == "all" {
				syncResults = s.radarSvc.SyncAll(ctx, "admin_config")
				break
			}
			if radar.IsValidModule(mod) {
				if err := s.radarSvc.SyncModule(ctx, mod, "admin_config"); err != nil {
					syncResults[mod] = err.Error()
				} else {
					syncResults[mod] = "ok"
				}
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"config":      saved,
		"syncResults": syncResults,
		"overview":    s.radarSvc.GetAdminOverview(r.Context()),
	})
}

func (s *Server) handleAdminSyncRadar(w http.ResponseWriter, r *http.Request) {
	if s.radarSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "市场雷达服务未初始化"})
		return
	}
	var body struct {
		Module string `json:"module"`
	}
	if err := decodeJSONBody(w, r, &body, 16<<10); err != nil {
		return
	}
	mod := strings.TrimSpace(body.Module)
	if mod == "" {
		mod = "all"
	}

	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()

	results := map[string]string{}
	if mod == "all" {
		results = s.radarSvc.SyncAll(ctx, "admin_manual")
	} else {
		if !radar.IsValidModule(mod) {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "未知的雷达模块：" + mod})
			return
		}
		if err := s.radarSvc.SyncModule(ctx, mod, "admin_manual"); err != nil {
			results[mod] = err.Error()
		} else {
			results[mod] = "ok"
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"results":  results,
		"overview": s.radarSvc.GetAdminOverview(r.Context()),
	})
}

func (s *Server) handleAdminResetRadar(w http.ResponseWriter, r *http.Request) {
	if s.radarSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "市场雷达服务未初始化"})
		return
	}
	var body struct {
		Section string `json:"section"`
	}
	if err := decodeJSONBody(w, r, &body, 16<<10); err != nil {
		return
	}
	saved, err := s.radarSvc.ResetConfig(r.Context(), strings.TrimSpace(body.Section))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"config":   saved,
		"overview": s.radarSvc.GetAdminOverview(r.Context()),
	})
}
