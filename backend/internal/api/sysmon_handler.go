package api

import "net/http"

func (s *Server) handleAdminServerMetrics(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if s.sysmon == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"error": "服务器监控采集器未初始化",
		})
		return
	}
	writeJSON(w, http.StatusOK, s.sysmon.Report())
}
