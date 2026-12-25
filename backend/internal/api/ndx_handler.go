package api

import (
	"net/http"

	"observatory/internal/ndx"
)

func (s *Server) handleNdxHistory(w http.ResponseWriter, r *http.Request) {
	if s.ndxSvc == nil {
		writeCachedJSON(w, r, http.StatusOK, ndx.Response{Points: []ndx.Point{}})
		return
	}
	history, err := s.ndxSvc.History(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "读取纳指历史数据失败"})
		return
	}
	writeCachedJSON(w, r, http.StatusOK, history)
}
