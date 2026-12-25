package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"observatory/internal/funds"
)

func (s *Server) handleGetFunds(w http.ResponseWriter, r *http.Request) {
	payload, err := s.fundService.GetDashboard(r.Context())
	if err != nil {
		writeFailure(w, http.StatusInternalServerError, "读取基金数据失败", err)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	writeCachedJSON(w, r, http.StatusOK, payload)
}

func (s *Server) handleAdminFunds(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	payload, err := s.fundService.AdminDashboard(r.Context())
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取基金失败"})
		return
	}
	writeJSON(w, 200, payload)
}

func refreshErrorStatus(err error) int {
	if errors.Is(err, funds.ErrRateLimited) {
		return http.StatusTooManyRequests
	}
	return http.StatusInternalServerError
}

func (s *Server) handleRefreshFunds(w http.ResponseWriter, r *http.Request) {
	payload, skipped, err := s.fundService.AdminRefresh(r.Context())
	if err != nil {
		if errors.Is(err, funds.ErrRateLimited) {
			writeJSON(w, refreshErrorStatus(err), map[string]string{"error": "基金数据源暂时限流，请稍后重试"})
		} else {
			writeFailure(w, refreshErrorStatus(err), "刷新基金数据失败，请稍后重试", err)
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"dashboard": payload,
		"skipped":   skipped,
	})
}

func fundEventLimit(r *http.Request) int {
	limit := 30
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	if limit < 1 || limit > 100 {
		return 30
	}
	return limit
}

func (s *Server) handleGetFundEvents(w http.ResponseWriter, r *http.Request) {
	events, err := s.fundService.ListEvents(fundEventLimit(r))
	if err != nil {
		writeFailure(w, http.StatusInternalServerError, "读取限购记录失败", err)
		return
	}
	writeCachedJSON(w, r, http.StatusOK, map[string]any{"events": events})
}

func (s *Server) handleAddFund(w http.ResponseWriter, r *http.Request) {
	var in funds.AddFundInput
	if err := decodeJSONBody(w, r, &in, 64<<10); err != nil {
		return
	}

	item, err := s.fundService.AddFund(r.Context(), in)
	if err != nil {
		writeFailure(w, http.StatusBadRequest, "添加基金失败，请核对基金代码", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"fund": item})
}

func (s *Server) handleUpdateFund(w http.ResponseWriter, r *http.Request) {
	code := chi.URLParam(r, "code")
	var in funds.UpdateFundInput
	if err := decodeJSONBody(w, r, &in, 64<<10); err != nil {
		return
	}

	if err := s.fundService.UpdateFund(code, in); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "未找到该基金"})
			return
		}
		writeFailure(w, http.StatusBadRequest, "更新基金失败，请检查填写内容", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleDeleteFund(w http.ResponseWriter, r *http.Request) {
	code := chi.URLParam(r, "code")
	if err := s.fundService.DeleteFund(code); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "未找到该基金"})
			return
		}
		writeFailure(w, http.StatusInternalServerError, "删除基金失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
