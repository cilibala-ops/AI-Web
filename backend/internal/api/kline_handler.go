package api

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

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
	case errors.Is(err, kline.ErrConflict), errors.Is(err, kline.ErrBusy):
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
	res, err := s.klineSvc.CreateSession(r.Context(), req.MarketFilter, req.Rounds, visitors.NormalizeIP(r.RemoteAddr))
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
	if err != nil {
		writeKline(w, nil, err)
		return
	}
	writeCachedJSON(w, r, http.StatusOK, map[string]any{"entries": entries})
}

func (s *Server) klineStats(w http.ResponseWriter, r *http.Request) {
	stats, err := s.klineSvc.Stats(r.Context())
	if err != nil {
		writeKline(w, nil, err)
		return
	}
	writeCachedJSON(w, r, http.StatusOK, stats)
}

func (s *Server) handleAdminKlineOverview(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	market := q.Get("market")
	if market == "" {
		market = q.Get("marketFilter")
	}
	data, err := s.klineSvc.AdminOverview(r.Context(), market, limit)
	writeKline(w, data, err)
}

func (s *Server) handleAdminKlineSync(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 140*time.Second)
	defer cancel()
	err := s.klineSvc.AdminSync(ctx)
	if err != nil && !errors.Is(err, kline.ErrBusy) {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "题库未完全同步，请稍后重试"})
		return
	}
	writeKline(w, map[string]string{"status": "ok"}, err)
}

func (s *Server) handleAdminKlineClearBoard(w http.ResponseWriter, r *http.Request) {
	n, err := s.klineSvc.ClearLeaderboard(r.Context())
	writeKline(w, map[string]int64{"deleted": n}, err)
}

func (s *Server) handleAdminKlineDeleteEntry(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		writeKline(w, nil, kline.ErrInvalid)
		return
	}
	deleted, err := s.klineSvc.DeleteLeaderboardEntry(r.Context(), id)
	if err == nil && !deleted {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "战绩不存在或已删除"})
		return
	}
	writeKline(w, map[string]bool{"deleted": deleted}, err)
}
