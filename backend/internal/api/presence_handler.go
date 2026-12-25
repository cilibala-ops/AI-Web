package api

import (
	"fmt"
	"io"
	"net/http"
	"runtime"
	"time"

	"observatory/internal/sysmon"
	"observatory/internal/visitors"
)

func (s *Server) handleStream(w http.ResponseWriter, r *http.Request) {
	if s.hub == nil {
		writeJSON(w, 503, map[string]string{"error": "在线服务暂不可用"})
		return
	}
	ip := visitors.NormalizeIP(r.RemoteAddr)
	label := s.visitors.LookupCityByIP(r.Context(), ip)
	client := s.hub.Subscribe(ip, label)
	if client == nil {
		writeJSON(w, 429, map[string]string{"error": "在线连接过多，请稍后重试"})
		return
	}
	defer s.hub.Unsubscribe(client)

	rc := http.NewResponseController(w)
	_ = rc.SetWriteDeadline(time.Time{})
	// A peer that stopped reading can otherwise block Flush past shutdown.
	stopped := make(chan struct{})
	stop := s.hub.OnShutdown(func() {
		_ = rc.SetWriteDeadline(time.Now())
		close(stopped)
	})
	defer func() {
		if !stop() {
			<-stopped
		}
	}()
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Accel-Buffering", "no")
	if _, err := fmt.Fprintf(w, "event: hello\ndata: {\"clientId\":\"%s\"}\n\n", client.ID); err != nil || rc.Flush() != nil {
		return
	}
	heartbeat := time.NewTicker(25 * time.Second)
	defer heartbeat.Stop()
	lookupsLeft := 8 // Cover the bounded GeoIP queue without polling indefinitely.
	for {
		var err error
		select {
		case <-s.hub.Done():
			return
		case <-r.Context().Done():
			return
		case <-heartbeat.C:
			if label == "" && lookupsLeft > 0 {
				lookupsLeft--
				label = s.visitors.LookupCityByIP(r.Context(), ip)
				s.hub.Locate(client, label)
			}
			_, err = io.WriteString(w, ": keepalive\n\n")
		case data := <-client.Snapshots():
			_, err = fmt.Fprintf(w, "event: presence\ndata: %s\n\n", data)
		case data := <-client.Pings():
			_, err = fmt.Fprintf(w, "event: ping\ndata: %s\n\n", data)
		}
		if err != nil || rc.Flush() != nil {
			return
		}
	}
}

func (s *Server) handlePing(w http.ResponseWriter, r *http.Request) {
	if s.hub == nil {
		writeJSON(w, 503, map[string]string{"error": "在线服务暂不可用"})
		return
	}
	body := struct{ X, Y float64 }{.5, .5}
	if r.ContentLength != 0 && decodeJSONBody(w, r, &body, 1024) != nil {
		return
	}
	ip := visitors.NormalizeIP(r.RemoteAddr)
	ping, ok := s.hub.BroadcastPing(ip, s.visitors.LookupCityByIP(r.Context(), ip), body.X, body.Y)
	if !ok {
		w.Header().Set("Retry-After", "2")
		writeJSON(w, 429, map[string]string{"error": "请稍等两秒再发送脉冲"})
		return
	}
	writeJSON(w, 200, ping)
}

func (s *Server) handleGlobe(w http.ResponseWriter, r *http.Request) {
	globe, err := s.visitors.GlobePoints(r.Context())
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取访客分布失败"})
		return
	}
	if s.site != nil {
		globe.Home = visitors.ResolveHomePoint(s.site.Get().Location)
	}
	writeCachedJSON(w, r, http.StatusOK, globe)
}

func (s *Server) handleNeofetch(w http.ResponseWriter, r *http.Request) {
	s.neoMu.Lock()
	if time.Now().After(s.neoUntil) {
		var size float64
		var visits, funds int64
		err := s.db.QueryRowContext(r.Context(), `
			SELECT page_count * page_size / 1048576.0,
			       (SELECT COALESCE(SUM(visit_count), 0) FROM visitor_ips),
			       (SELECT COUNT(*) FROM watchlist_funds WHERE hidden = 0)
			FROM pragma_page_count(), pragma_page_size()`).Scan(&size, &visits, &funds)
		if err != nil {
			s.neoMu.Unlock()
			writeJSON(w, 500, map[string]string{"error": "统计暂不可用"})
			return
		}
		notes, projects, err := s.content.Counts()
		if err != nil {
			s.neoMu.Unlock()
			writeJSON(w, 500, map[string]string{"error": "内容统计暂不可用"})
			return
		}
		online := 0
		if s.hub != nil {
			online = s.hub.Count()
		}
		heap, total := sysmon.RuntimeMemory()
		// Explicit public allowlist. Do not embed the admin metrics snapshot.
		s.neo = map[string]any{
			"os":            runtime.GOOS,
			"arch":          runtime.GOARCH,
			"goVersion":     runtime.Version(),
			"uptimeSeconds": int64(time.Since(s.startedAt).Seconds()),
			"memAllocMB":    float64(heap) / 1048576,
			"memSysMB":      float64(total) / 1048576,
			"dbSizeMB":      size,
			"goroutines":    runtime.NumGoroutine(),
			"notesCount":    notes,
			"projectsCount": projects,
			"fundsCount":    funds,
			"totalVisits":   visits,
			"onlineCount":   online,
		}
		s.neoUntil = time.Now().Add(5 * time.Second)
	}
	data := s.neo
	s.neoMu.Unlock()
	writeJSON(w, 200, data)
}
