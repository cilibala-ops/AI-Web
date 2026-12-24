package auth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	SessionCookieName = "observatory_session"
	stateCookieName   = "observatory_oauth_state"
	sessionTTL        = 7 * 24 * time.Hour
)

type Config struct {
	GoogleClientID     string
	GoogleClientSecret string
	PublicBaseURL      string
	AllowedEmails      []string
	SessionSecret      string
	AdminSecret        string
}

type SessionUser struct {
	Email   string `json:"email"`
	Name    string `json:"name"`
	Picture string `json:"picture"`
	Exp     int64  `json:"exp"`
}

type Manager struct {
	cfg        Config
	allowedMap map[string]bool
	signingKey []byte
	httpClient *http.Client
}

func NewManager(cfg Config) *Manager {
	allowed := make(map[string]bool)
	for _, raw := range cfg.AllowedEmails {
		e := strings.ToLower(strings.TrimSpace(raw))
		if e != "" {
			allowed[e] = true
		}
	}

	secret := strings.TrimSpace(cfg.SessionSecret)
	if secret == "" {
		// Derive deterministic fallback from configured secrets or ephemeral random bytes.
		if cfg.GoogleClientSecret != "" {
			h := sha256.Sum256([]byte("observatory-session:" + cfg.GoogleClientSecret))
			secret = hex.EncodeToString(h[:])
		} else if cfg.AdminSecret != "" {
			h := sha256.Sum256([]byte("observatory-session:" + cfg.AdminSecret))
			secret = hex.EncodeToString(h[:])
		} else {
			buf := make([]byte, 32)
			_, _ = rand.Read(buf)
			secret = hex.EncodeToString(buf)
		}
	}

	return &Manager{
		cfg:        cfg,
		allowedMap: allowed,
		signingKey: []byte(secret),
		httpClient: &http.Client{Timeout: 10 * time.Second},
	}
}

func (m *Manager) GoogleEnabled() bool {
	return strings.TrimSpace(m.cfg.GoogleClientID) != "" &&
		strings.TrimSpace(m.cfg.GoogleClientSecret) != "" &&
		len(m.allowedMap) > 0
}

func (m *Manager) SecretEnabled() bool {
	return strings.TrimSpace(m.cfg.AdminSecret) != ""
}

func (m *Manager) IsProtected() bool {
	return m.GoogleEnabled() || m.SecretEnabled()
}

func (m *Manager) IsEmailAllowed(email string) bool {
	if len(m.allowedMap) == 0 {
		return false
	}
	return m.allowedMap[strings.ToLower(strings.TrimSpace(email))]
}

func (m *Manager) VerifyAdminSecret(provided string) bool {
	if !m.SecretEnabled() {
		return false
	}
	a := []byte(strings.TrimSpace(provided))
	b := []byte(strings.TrimSpace(m.cfg.AdminSecret))
	return len(a) > 0 && hmac.Equal(a, b)
}

func (m *Manager) SignSession(user SessionUser) (string, error) {
	if user.Exp == 0 {
		user.Exp = time.Now().Add(sessionTTL).Unix()
	}
	payload, err := json.Marshal(user)
	if err != nil {
		return "", err
	}
	encoded := base64.RawURLEncoding.EncodeToString(payload)
	sig := m.computeMAC(encoded)
	return encoded + "." + sig, nil
}

func (m *Manager) ParseSession(token string) (*SessionUser, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return nil, errors.New("malformed session token")
	}
	expected := m.computeMAC(parts[0])
	if !hmac.Equal([]byte(parts[1]), []byte(expected)) {
		return nil, errors.New("invalid session signature")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil, err
	}
	var user SessionUser
	if err := json.Unmarshal(raw, &user); err != nil {
		return nil, err
	}
	if time.Now().Unix() > user.Exp {
		return nil, errors.New("session expired")
	}
	// Re-check whitelist on every request so revoking an email takes effect immediately.
	if !m.GoogleEnabled() || !m.IsEmailAllowed(user.Email) {
		return nil, errors.New("email no longer whitelisted")
	}
	return &user, nil
}

func (m *Manager) SessionFromRequest(r *http.Request) (*SessionUser, bool) {
	c, err := r.Cookie(SessionCookieName)
	if err != nil || c.Value == "" {
		return nil, false
	}
	u, err := m.ParseSession(c.Value)
	if err != nil {
		return nil, false
	}
	return u, true
}

func (m *Manager) IsAuthorized(r *http.Request) bool {
	if !m.IsProtected() {
		return false
	}
	if _, ok := m.SessionFromRequest(r); ok {
		return true
	}
	if m.SecretEnabled() && m.VerifyAdminSecret(r.Header.Get("X-Admin-Secret")) {
		return true
	}
	return false
}

func (m *Manager) RedirectURI(r *http.Request) string {
	base := strings.TrimRight(strings.TrimSpace(m.cfg.PublicBaseURL), "/")
	if base == "" {
		scheme := "http"
		if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
			scheme = "https"
		}
		base = scheme + "://" + r.Host
	}
	return base + "/api/auth/google/callback"
}

func (m *Manager) HandleGoogleLogin(w http.ResponseWriter, r *http.Request) {
	if !m.GoogleEnabled() {
		http.Redirect(w, r, "/admin?error=google_not_configured", http.StatusFound)
		return
	}

	stateBytes := make([]byte, 20)
	_, _ = rand.Read(stateBytes)
	state := hex.EncodeToString(stateBytes)

	http.SetCookie(w, &http.Cookie{
		Name:     stateCookieName,
		Value:    state,
		Path:     "/api/auth/google",
		HttpOnly: true,
		Secure:   isHTTPS(r),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   600,
	})

	q := url.Values{}
	q.Set("client_id", strings.TrimSpace(m.cfg.GoogleClientID))
	q.Set("redirect_uri", m.RedirectURI(r))
	q.Set("response_type", "code")
	q.Set("scope", "openid email profile")
	q.Set("state", state)
	q.Set("prompt", "select_account")

	http.Redirect(w, r, "https://accounts.google.com/o/oauth2/v2/auth?"+q.Encode(), http.StatusFound)
}

func (m *Manager) HandleGoogleCallback(w http.ResponseWriter, r *http.Request) {
	if !m.GoogleEnabled() {
		http.Redirect(w, r, "/admin?error=google_not_configured", http.StatusFound)
		return
	}

	if errParam := r.URL.Query().Get("error"); errParam != "" {
		http.Redirect(w, r, "/admin?error="+url.QueryEscape(errParam), http.StatusFound)
		return
	}

	stateCookie, err := r.Cookie(stateCookieName)
	stateParam := r.URL.Query().Get("state")
	if err != nil || stateCookie.Value == "" || stateParam == "" || !hmac.Equal([]byte(stateCookie.Value), []byte(stateParam)) {
		http.Redirect(w, r, "/admin?error=invalid_state", http.StatusFound)
		return
	}
	// Clear state cookie
	http.SetCookie(w, &http.Cookie{
		Name:     stateCookieName,
		Value:    "",
		Path:     "/api/auth/google",
		HttpOnly: true,
		Secure:   isHTTPS(r),
		MaxAge:   -1,
	})

	code := r.URL.Query().Get("code")
	if code == "" {
		http.Redirect(w, r, "/admin?error=missing_code", http.StatusFound)
		return
	}

	accessToken, err := m.exchangeCode(r.Context(), code, m.RedirectURI(r))
	if err != nil {
		http.Redirect(w, r, "/admin?error=token_exchange_failed", http.StatusFound)
		return
	}

	info, err := m.fetchGoogleUser(r.Context(), accessToken)
	if err != nil {
		http.Redirect(w, r, "/admin?error=userinfo_failed", http.StatusFound)
		return
	}

	if !info.EmailVerified || !m.IsEmailAllowed(info.Email) {
		http.Redirect(w, r, "/admin?error=forbidden&email="+url.QueryEscape(info.Email), http.StatusFound)
		return
	}

	token, err := m.SignSession(SessionUser{
		Email:   strings.ToLower(strings.TrimSpace(info.Email)),
		Name:    info.Name,
		Picture: info.Picture,
		Exp:     time.Now().Add(sessionTTL).Unix(),
	})
	if err != nil {
		http.Redirect(w, r, "/admin?error=session_failed", http.StatusFound)
		return
	}

	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   isHTTPS(r),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   int(sessionTTL.Seconds()),
	})

	http.Redirect(w, r, "/admin", http.StatusFound)
}

func (m *Manager) ClearSessionCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   isHTTPS(r),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
}

func (m *Manager) exchangeCode(ctx context.Context, code string, redirectURI string) (string, error) {
	form := url.Values{}
	form.Set("code", code)
	form.Set("client_id", strings.TrimSpace(m.cfg.GoogleClientID))
	form.Set("client_secret", strings.TrimSpace(m.cfg.GoogleClientSecret))
	form.Set("redirect_uri", redirectURI)
	form.Set("grant_type", "authorization_code")

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://oauth2.googleapis.com/token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := m.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("google token status %d: %s", resp.StatusCode, string(body))
	}

	var parsed struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil || parsed.AccessToken == "" {
		return "", errors.New("empty google access_token")
	}
	return parsed.AccessToken, nil
}

type googleUserInfo struct {
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
}

func (m *Manager) fetchGoogleUser(ctx context.Context, accessToken string) (*googleUserInfo, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://openidconnect.googleapis.com/v1/userinfo", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)

	resp, err := m.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("google userinfo status %d", resp.StatusCode)
	}

	var info googleUserInfo
	if err := json.Unmarshal(body, &info); err != nil {
		return nil, err
	}
	return &info, nil
}

func (m *Manager) computeMAC(data string) string {
	mac := hmac.New(sha256.New, m.signingKey)
	mac.Write([]byte(data))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func isHTTPS(r *http.Request) bool {
	return r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

func ParseCSVEmails(raw string) []string {
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		t := strings.ToLower(strings.TrimSpace(p))
		if t != "" {
			out = append(out, t)
		}
	}
	return out
}
