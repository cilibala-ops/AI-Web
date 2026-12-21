package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"observatory/internal/funds"
)

func (s *Server) handleGetFunds(w http.ResponseWriter, r *http.Request) {
	payload, err := s.fundService.GetDashboard(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=30")
	writeJSON(w, http.StatusOK, payload)
}

func (s *Server) handleRefreshFunds(w http.ResponseWriter, r *http.Request) {
	payload, skipped, err := s.fundService.AdminRefresh(r.Context())
	if err != nil {
		writeJSON(w, http.StatusTooManyRequests, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"dashboard": payload,
		"skipped":   skipped,
	})
}

func (s *Server) handleGetFundEvents(w http.ResponseWriter, r *http.Request) {
	limit := 30
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	events, err := s.fundService.ListEvents(limit)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": events})
}

func (s *Server) handleAddFund(w http.ResponseWriter, r *http.Request) {
	var in funds.AddFundInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "请求 JSON 格式错误"})
		return
	}

	item, err := s.fundService.AddFund(r.Context(), in)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"fund": item})
}

func (s *Server) handleUpdateFund(w http.ResponseWriter, r *http.Request) {
	code := chi.URLParam(r, "code")
	var in funds.UpdateFundInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "请求 JSON 格式错误"})
		return
	}

	if err := s.fundService.UpdateFund(code, in); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "未找到该基金"})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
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
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
