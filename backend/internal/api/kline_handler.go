package api

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"observatory/internal/kline"
	"observatory/internal/visitors"
)

func writeKline(w http.ResponseWriter, value any, err error) {
	w.Header().Set("Cache-Control", "no-store")
	if err == nil {
		writeJSON(w, http.StatusOK, value)
		return
	}
	status := http.StatusInternalServerError
	switch {
	case errors.Is(err, kline.ErrInvalid):
		status = http.StatusBadRequest
	case errors.Is(err, kline.ErrExpired):
		status = http.StatusGone
	case errors.Is(err, kline.ErrConflict):
		status = http.StatusConflict
	case errors.Is(err, kline.ErrLimited):
		status = http.StatusTooManyRequests
	default:
		err = errors.New("训练服务暂不可用，请稍后重试")
	}
	writeJSON(w, status, map[string]string{"error": err.Error()})
}

func (s *Server) createKline(w http.ResponseWriter, r *http.Request) {
	var req struct {
		MarketFilter string `json:"marketFilter"`
		Rounds       int    `json:"rounds"`
	}
	if decodeJSONBody(w, r, &req, 1024) != nil {
		return
	}
	res, err := s.klineSvc.CreateSession(r.Context(), req.MarketFilter, req.Rounds)
	writeKline(w, res, err)
}

func (s *Server) stepKline(w http.ResponseWriter, r *http.Request) {
	var req kline.StepRequest
	if decodeJSONBody(w, r, &req, 1024) != nil {
		return
	}
	bars, err := s.klineSvc.Step(chi.URLParam(r, "id"), req)
	writeKline(w, map[string]any{"bars": bars}, err)
}

func (s *Server) revealKline(w http.ResponseWriter, r *http.Request) {
	var req kline.RevealRequest
	if decodeJSONBody(w, r, &req, 16<<10) != nil {
		return
	}
	result, err := s.klineSvc.RevealSession(r.Context(), chi.URLParam(r, "id"), req, visitors.NormalizeIP(r.RemoteAddr))
	writeKline(w, result, err)
}

func (s *Server) klineBoard(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	limit, _ := strconv.Atoi(query.Get("limit"))
	entries, err := s.klineSvc.Leaderboard(r.Context(), query.Get("marketFilter"), limit)
	writeKline(w, map[string]any{"entries": entries}, err)
}

func (s *Server) klineStats(w http.ResponseWriter, r *http.Request) {
	stats, err := s.klineSvc.Stats(r.Context())
	writeKline(w, stats, err)
}
