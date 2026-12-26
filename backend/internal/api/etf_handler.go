package api

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"observatory/internal/etf"
)

func (s *Server) handleGetETF(w http.ResponseWriter, r *http.Request) {
	if s.etfSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "汪汪队 ETF 服务未初始化"})
		return
	}
	writeCachedJSON(w, r, http.StatusOK, s.etfSvc.GetPublicDashboard())
}

func (s *Server) handleETFLiveRefresh(w http.ResponseWriter, r *http.Request) {
	if s.etfSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "汪汪队 ETF 服务未初始化"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()

	dash, executed, err := s.etfSvc.RefreshLive(ctx, stockIP(r))
	if errors.Is(err, etf.ErrRateLimit) {
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"error":     etf.ErrRateLimit.Error(),
			"dashboard": dash,
			"executed":  false,
		})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"dashboard": dash,
			"executed":  executed,
			"warning":   "实时行情暂时波动，已回退至最近有效快照",
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"dashboard": dash,
		"executed":  executed,
	})
}

func (s *Server) handleAdminGetETF(w http.ResponseWriter, r *http.Request) {
	if s.etfSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "汪汪队 ETF 服务未初始化"})
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, s.etfSvc.GetAdminOverview(r.Context()))
}

func (s *Server) handleAdminSaveETFConfig(w http.ResponseWriter, r *http.Request) {
	if s.etfSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "汪汪队 ETF 服务未初始化"})
		return
	}
	var body struct {
		Config   etf.Config `json:"config"`
		SyncMode string     `json:"syncMode"`
	}
	if err := decodeJSONBody(w, r, &body, 256<<10); err != nil {
		return
	}
	saved, err := s.etfSvc.SaveConfig(r.Context(), body.Config)
	if err != nil {
		if errors.Is(err, etf.ErrInvalidConfig) {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		}
		writeFailure(w, http.StatusInternalServerError, "保存 ETF 配置失败", err)
		return
	}

	syncMessage := ""
	if mode := strings.TrimSpace(body.SyncMode); mode != "" {
		ctx, cancel := context.WithTimeout(r.Context(), 110*time.Second)
		defer cancel()
		msg, syncErr := s.etfSvc.AdminSync(ctx, mode)
		if syncErr != nil {
			syncMessage = "配置已保存，但触发同步失败，请稍后重试"
		} else {
			syncMessage = msg
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"config":      saved,
		"syncMessage": syncMessage,
		"overview":    s.etfSvc.GetAdminOverview(r.Context()),
	})
}

func (s *Server) handleAdminSyncETF(w http.ResponseWriter, r *http.Request) {
	if s.etfSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "汪汪队 ETF 服务未初始化"})
		return
	}
	var body struct {
		Mode string `json:"mode"`
	}
	if err := decodeJSONBody(w, r, &body, 16<<10); err != nil {
		return
	}
	mode := strings.TrimSpace(body.Mode)
	if mode == "" {
		mode = "full"
	}

	ctx, cancel := context.WithTimeout(r.Context(), 110*time.Second)
	defer cancel()

	msg, err := s.etfSvc.AdminSync(ctx, mode)
	if errors.Is(err, etf.ErrInvalidMode) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	if err != nil {
		writeFailure(w, http.StatusBadGateway, "ETF 数据同步失败，请稍后重试", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"message":  msg,
		"overview": s.etfSvc.GetAdminOverview(r.Context()),
	})
}

func (s *Server) handleAdminResetETF(w http.ResponseWriter, r *http.Request) {
	if s.etfSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "汪汪队 ETF 服务未初始化"})
		return
	}
	saved, err := s.etfSvc.ResetConfig(r.Context())
	if err != nil {
		writeFailure(w, http.StatusInternalServerError, "恢复 ETF 默认配置失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"config":   saved,
		"overview": s.etfSvc.GetAdminOverview(r.Context()),
	})
}

func (s *Server) handleAdminClearETFCache(w http.ResponseWriter, r *http.Request) {
	if s.etfSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "汪汪队 ETF 服务未初始化"})
		return
	}
	if err := s.etfSvc.ClearCache(r.Context()); err != nil {
		writeFailure(w, http.StatusInternalServerError, "清理 ETF 基线缓存失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"message":  "已清理 ETF 基线缓存（历史份额记录已保留），可手动触发重新同步",
		"overview": s.etfSvc.GetAdminOverview(r.Context()),
	})
}
