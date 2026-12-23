package api

import (
	"net/http"
	"strconv"
	"strings"

	"observatory/internal/visitors"
)

func (s *Server) handleRecordVisit(w http.ResponseWriter, r *http.Request) {
	if s.visitors == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	var body struct {
		Path     string `json:"path"`
		Referrer string `json:"referrer"`
	}
	if err := decodeJSONBody(w, r, &body, 4<<10); err != nil {
		return
	}
	if _, err := s.visitors.RecordVisit(r.Context(), r.RemoteAddr, body.Path, body.Referrer, r.UserAgent()); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "访客记录写入失败"})
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleAdminVisitors(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if s.visitors == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "访客统计服务未初始化"})
		return
	}
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	pageSize, _ := strconv.Atoi(q.Get("pageSize"))
	res, err := s.visitors.Query(r.Context(), visitors.QueryParams{
		View:     strings.TrimSpace(q.Get("view")),
		IP:       strings.TrimSpace(q.Get("ip")),
		Query:    strings.TrimSpace(q.Get("q")),
		Range:    strings.TrimSpace(q.Get("range")),
		Sort:     strings.TrimSpace(q.Get("sort")),
		Page:     page,
		PageSize: pageSize,
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "读取访客记录失败"})
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleAdminDeleteVisitors(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if s.visitors == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "访客统计服务未初始化"})
		return
	}
	q := r.URL.Query()
	if ip := strings.TrimSpace(q.Get("ip")); ip != "" {
		deleted, err := s.visitors.DeleteByIP(r.Context(), ip)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "无效的 IP 地址"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": deleted})
		return
	}
	if rawDays := strings.TrimSpace(q.Get("olderThanDays")); rawDays != "" {
		days, err := strconv.Atoi(rawDays)
		if err != nil || days < 1 {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "olderThanDays 必须为正整数"})
			return
		}
		deleted, err := s.visitors.PruneOlderThan(r.Context(), days)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "清理访客明细失败"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": deleted})
		return
	}
	writeJSON(w, http.StatusBadRequest, map[string]any{"error": "请指定 ip 或 olderThanDays 参数"})
}
