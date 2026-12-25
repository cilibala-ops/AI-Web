package api

import (
	"net/http"
	"sync"
	"time"

	"observatory/internal/visitors"
)

type authAttempts struct {
	mu     sync.Mutex
	failed map[string][]time.Time
}

// Count secret attempts across all entry points. Missing headers and valid
// sessions never consume the budget. Serialize the check with recording a miss.
func (s *Server) checkSecret(w http.ResponseWriter, r *http.Request, secret string) (valid, limited bool) {
	ip := visitors.NormalizeIP(r.RemoteAddr)
	a := &s.attempts
	a.mu.Lock()
	if a.failed == nil {
		a.failed = make(map[string][]time.Time)
	}
	now := time.Now()
	cutoff := now.Add(-5 * time.Minute)
	hits := a.failed[ip]
	for len(hits) > 0 && !hits[0].After(cutoff) {
		hits = hits[1:]
	}
	if len(hits) == 0 && len(a.failed) >= 4096 {
		for key, history := range a.failed {
			if !history[len(history)-1].After(cutoff) {
				delete(a.failed, key)
			}
		}
	}
	limited = len(hits) >= 10 || (len(hits) == 0 && len(a.failed) >= 4096)
	if !limited {
		valid = s.auth.VerifyAdminSecret(secret)
		if !valid {
			a.failed[ip] = append(hits, now)
		}
	}
	a.mu.Unlock()
	if limited {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "口令尝试次数过多，请稍后再试"})
	}
	return valid, limited
}

func (s *Server) authorized(w http.ResponseWriter, r *http.Request) (valid, limited bool) {
	if !s.auth.IsProtected() {
		return false, false
	}
	if _, ok := s.auth.SessionFromRequest(r); ok {
		return true, false
	}
	secret := r.Header.Get("X-Admin-Secret")
	if secret == "" {
		return false, false
	}
	return s.checkSecret(w, r, secret)
}
