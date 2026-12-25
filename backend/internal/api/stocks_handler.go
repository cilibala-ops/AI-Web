package api

import (
	"context"
	"errors"
	"net"
	"net/http"
	"strings"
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
		writeFailure(w, http.StatusBadGateway, "个股数据未完全同步，请稍后重试", err)
	default:
		writeJSON(w, http.StatusOK, map[string]string{"scope": req.Scope, "status": "ok"})
	}
}

func stockIP(r *http.Request) string {
	if ip, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return ip
	}
	return r.RemoteAddr
}

func stockResponse(w http.ResponseWriter, r *http.Request, data any, err error) {
	if err == nil {
		writeCachedJSON(w, r, http.StatusOK, data)
		return
	}
	status, msg := http.StatusBadGateway, "股票数据源暂时不可用，请稍后重试"
	switch {
	case errors.Is(err, stocks.ErrRateLimit):
		status, msg = http.StatusTooManyRequests, stocks.ErrRateLimit.Error()
	case errors.Is(err, stocks.ErrNoData):
		status, msg = http.StatusNotFound, stocks.ErrNoData.Error()
	case errors.Is(err, stocks.ErrQuery), errors.Is(err, stocks.ErrCompare), errors.Is(err, stocks.ErrSymbol):
		status, msg = http.StatusBadRequest, "请检查股票代码或查询条件"
	}
	writeJSON(w, status, map[string]string{"error": msg})
}

func (s *Server) handleStocksSearch(w http.ResponseWriter, r *http.Request) {
	data, err := s.stocksSvc.SearchStocks(r.Context(), r.URL.Query().Get("q"))
	stockResponse(w, r, data, err)
}

func (s *Server) handleStocksXRay(w http.ResponseWriter, r *http.Request) {
	data, err := s.stocksSvc.GetXRay(r.Context(), r.URL.Query().Get("symbol"), stockIP(r))
	stockResponse(w, r, data, err)
}

func (s *Server) handleStocksCompare(w http.ResponseWriter, r *http.Request) {
	data, err := s.stocksSvc.CompareStocks(r.Context(), strings.Split(r.URL.Query().Get("symbols"), ","), stockIP(r))
	stockResponse(w, r, data, err)
}

func (s *Server) handleAdminStocksOverview(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	out, err := s.stocksSvc.AdminOverview(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "读取个股管理数据失败"})
		return
	}
	for i, m := range out.Managers {
		if m.ErrorMsg != "" {
			out.Managers[i].ErrorMsg = "持仓数据暂时无法更新"
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleAdminDeleteXRayCache(w http.ResponseWriter, r *http.Request) {
	n, err := s.stocksSvc.DeleteXRayCache(r.Context(), chi.URLParam(r, "symbol"))
	if errors.Is(err, stocks.ErrSymbol) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "清除缓存失败"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]int64{"deleted": n})
}
