package api

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"observatory/internal/stocks"
)

func (s *Server) handleStocksOverview(w http.ResponseWriter, r *http.Request) {
	writeCachedJSON(w, r, http.StatusOK, s.stocksSvc.Overview())
}
func (s *Server) handleStocksManager(w http.ResponseWriter, r *http.Request) {
	d, ok := s.stocksSvc.Manager(chi.URLParam(r, "cik"))
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "未收录该机构"})
		return
	}
	writeCachedJSON(w, r, http.StatusOK, d)
}
func (s *Server) handleStocksChains(w http.ResponseWriter, r *http.Request) {
	writeCachedJSON(w, r, http.StatusOK, s.stocksSvc.Chains())
}
func (s *Server) handleStocksEarnings(w http.ResponseWriter, r *http.Request) {
	writeCachedJSON(w, r, http.StatusOK, s.stocksSvc.Earnings())
}
func (s *Server) handleStocksLive(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	c, ran, err := s.stocksSvc.RefreshChainsLive(ctx)
	result := map[string]any{"dashboard": c, "executed": ran}
	if err != nil {
		result["warning"] = "行情未完全更新，缺失项沿用最近快照"
	}
	writeJSON(w, http.StatusOK, result)
}
func (s *Server) handleStocksSync(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Scope string `json:"scope"`
	}
	if err := decodeJSONBody(w, r, &req, 1024); err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 140*time.Second)
	defer cancel()
	err := s.stocksSvc.AdminSync(ctx, req.Scope)
	switch {
	case errors.Is(err, stocks.ErrScope):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
	case errors.Is(err, stocks.ErrBusy):
		writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error()})
	case err != nil:
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
	default:
		writeJSON(w, http.StatusOK, map[string]string{"scope": req.Scope, "status": "ok"})
	}
}
