package api

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

type jsonSnapshot struct {
	raw, gz []byte
	tag     string
	// Header values are immutable just like the encoded payload.
	contentType, etag, vary, varyOrigin []string
}

func weakTag(body []byte) string {
	hash := fnv.New64a()
	_, _ = hash.Write(body)
	return fmt.Sprintf(`W/"%x-%x"`, len(body), hash.Sum64())
}

var gzipWriters = sync.Pool{New: func() any {
	z, _ := gzip.NewWriterLevel(nil, 5)
	return z
}}

func encodeSnapshot(payload any) (*jsonSnapshot, error) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	raw = append(raw, '\n')
	snap := &jsonSnapshot{raw: raw, tag: weakTag(raw), contentType: []string{"application/json; charset=utf-8"}}
	snap.etag = []string{snap.tag}
	if len(raw) >= 512 {
		var buf bytes.Buffer
		z := gzipWriters.Get().(*gzip.Writer)
		z.Reset(&buf)
		_, err = z.Write(raw)
		closeErr := z.Close()
		z.Reset(nil)
		gzipWriters.Put(z)
		if err != nil {
			return nil, err
		}
		if closeErr != nil {
			return nil, closeErr
		}
		snap.gz = buf.Bytes()
		snap.vary = []string{"Accept-Encoding"}
		snap.varyOrigin = []string{"Origin", "Accept-Encoding"}
	}
	return snap, nil
}

func acceptsGzip(h http.Header) bool {
	wildcard := false
	for _, line := range h.Values("Accept-Encoding") {
		for part := range strings.SplitSeq(line, ",") {
			coding, params, _ := strings.Cut(part, ";")
			coding = strings.TrimSpace(coding)
			if !strings.EqualFold(coding, "gzip") && coding != "*" {
				continue
			}
			allowed := true
			for param := range strings.SplitSeq(params, ";") {
				k, v, _ := strings.Cut(param, "=")
				if strings.EqualFold(strings.TrimSpace(k), "q") {
					q, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
					allowed = err == nil && q > 0 && q <= 1
				}
			}
			if coding != "*" {
				return allowed
			}
			wildcard = allowed
		}
	}
	return wildcard
}

func (snap *jsonSnapshot) serve(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h["Content-Type"] = snap.contentType
	h["Etag"] = snap.etag
	if len(snap.gz) > 0 {
		if len(h["Vary"]) == 1 && h["Vary"][0] == "Origin" {
			h["Vary"] = snap.varyOrigin
		} else if h["Vary"] == nil {
			h["Vary"] = snap.vary
		} else {
			h.Add("Vary", "Accept-Encoding")
		}
	}
	if matchesETag(r.Header.Values("If-None-Match"), snap.tag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	body := snap.raw
	if len(snap.gz) > 0 && acceptsGzip(r.Header) {
		h.Set("Content-Encoding", "gzip")
		body = snap.gz
	}
	w.WriteHeader(http.StatusOK)
	if r.Method != http.MethodHead {
		_, _ = w.Write(body)
	}
}

// Only fixed routes and known manager IDs get slots. Revisions replace the
// previous value, so neither frequent mutations nor query strings grow the map.
type snapshotVersion struct {
	data, content, site, metrics, changelog, intel uint64
	bucket                                         int64
	limit                                          int
}
type snapshotSlot struct {
	mu      sync.Mutex
	version snapshotVersion
	snap    *jsonSnapshot
}

func (s *Server) snapshotVersion(r *http.Request) (snapshotVersion, bool) {
	var v snapshotVersion
	path := r.URL.Path
	switch path {
	case "/api/bootstrap", "/api/notes", "/api/projects", "/api/site", "/api/visitors/globe":
		// CMS writes bump revisions immediately. Loaders also check for
		// external disk edits independently of the funds freshness window.
		if path == "/api/bootstrap" || path == "/api/notes" || path == "/api/projects" {
			v.content = s.content.Revision()
			s.metricsMu.RLock()
			v.metrics = s.metricsGen
			s.metricsMu.RUnlock()
		}
		if s.site != nil && (path == "/api/bootstrap" || path == "/api/site" || path == "/api/visitors/globe") {
			v.site = s.site.Revision()
		}
		if path == "/api/bootstrap" {
			if s.fundService == nil {
				return v, false
			}
			v.bucket = time.Now().Unix() / 60
			v.data = s.fundService.Revision()
			if s.intelSvc != nil {
				v.intel = s.intelSvc.Revision()
			}
			if s.changelog != nil {
				v.changelog = s.changelog.Revision()
			}
		}
		if path == "/api/visitors/globe" {
			v.bucket = time.Now().Unix() / 60
			v.data = s.visitors.GlobeRevision()
		}
	case "/api/funds", "/api/funds/events":
		if s.fundService == nil {
			return v, false
		}
		v.data = s.fundService.Revision()
		if path == "/api/funds" {
			v.bucket = time.Now().Unix() / 60
		} else {
			v.limit = fundEventLimit(r)
		}
	case "/api/changelog":
		v.changelog = s.changelog.Revision()
	case "/api/ndx/history":
		if s.ndxSvc == nil {
			return v, false
		}
		v.data = s.ndxSvc.Revision()
		v.bucket = time.Now().Unix() / 60
	case "/api/radar":
		if s.radarSvc == nil {
			return v, false
		}
		rev, ready := s.radarSvc.DashboardRevision()
		v.data = rev
		return v, ready
	case "/api/intel":
		if s.intelSvc == nil || r.URL.RawQuery != "" {
			return v, false
		}
		v.intel = s.intelSvc.Revision()
	case "/api/etf":
		if s.etfSvc == nil {
			return v, false
		}
		v.data = s.etfSvc.Revision()
	case "/api/stocks/13f", "/api/stocks/chains":
		v.data = s.stocksSvc.Revision()
	default:
		cik, ok := strings.CutPrefix(path, "/api/stocks/13f/")
		if !ok {
			return v, false
		}
		if _, ok := s.stocksSvc.Manager(cik); !ok {
			return v, false
		}
		v.data = s.stocksSvc.Revision()
	}
	return v, true
}

// A miss runs the normal handler. Only a successful writeCachedJSON publishes
// bytes. Keep the revision captured BEFORE reading, even across concurrent edits.
type snapshotWriter struct {
	http.ResponseWriter
	slot    *snapshotSlot
	version snapshotVersion
}

func (s *Server) serveSnapshot(w http.ResponseWriter, r *http.Request, next http.Handler, v snapshotVersion) {
	if r.URL.Path == "/api/bootstrap" {
		w.Header().Set("Cache-Control", "public, max-age=15")
	}
	slotKey := r.URL.Path
	if slotKey == "/api/funds/events" {
		slotKey = "/api/funds/events:" + strconv.Itoa(v.limit)
	}
	value, ok := s.snapshots.Load(slotKey)
	if !ok {
		value, _ = s.snapshots.LoadOrStore(strings.Clone(slotKey), new(snapshotSlot))
	}
	slot := value.(*snapshotSlot)
	slot.mu.Lock()
	if slot.snap != nil && slot.version == v {
		snap := slot.snap
		slot.mu.Unlock()
		snap.serve(w, r)
		return
	}
	sw := &snapshotWriter{w, slot, v}
	defer sw.unlock()
	next.ServeHTTP(sw, r)
}

func (w *snapshotWriter) unlock() {
	if w.slot != nil {
		w.slot.mu.Unlock()
		w.slot = nil
	}
}

func (w *snapshotWriter) publish(r *http.Request, payload any) {
	snap, err := encodeSnapshot(payload)
	if err != nil {
		w.unlock()
		writeFailure(w, 500, "响应序列化失败", err)
		return
	}
	w.slot.snap, w.slot.version = snap, w.version
	w.unlock()
	snap.serve(w, r)
}
