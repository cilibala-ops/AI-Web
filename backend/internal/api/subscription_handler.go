package api

import (
	"database/sql"
	"errors"
	"html/template"
	"mime"
	"net"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"observatory/internal/funds"
)

func subscriptionError(err error) (int, string) {
	switch err {
	case funds.ErrInvalidEmail, funds.ErrInvalidScope, funds.ErrInvalidFundCodes, funds.ErrInvalidCode, funds.ErrInvalidToken, funds.ErrSubscriberInactive:
		return http.StatusBadRequest, err.Error()
	case funds.ErrMailDisabled:
		return http.StatusServiceUnavailable, err.Error()
	case funds.ErrMailDelivery:
		return http.StatusBadGateway, err.Error()
	case funds.ErrCodeRateLimit:
		return http.StatusTooManyRequests, err.Error()
	}
	if errors.Is(err, sql.ErrNoRows) {
		return http.StatusNotFound, "未找到该订阅"
	}
	return http.StatusInternalServerError, "订阅服务暂时不可用，请稍后重试"
}

func subscriptionResult(w http.ResponseWriter, payload any, err error) {
	if err != nil {
		status, msg := subscriptionError(err)
		writeJSON(w, status, map[string]string{"error": msg})
		return
	}
	if payload == nil {
		payload = map[string]bool{"ok": true}
	}
	writeJSON(w, http.StatusOK, payload)
}

func (s *Server) handleSubscriptionConfig(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]bool{"enabled": s.subSvc.Enabled()})
}

func (s *Server) handleSendCode(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email string `json:"email"`
	}
	if decodeJSONBody(w, r, &in, 4096) != nil {
		return
	}
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	subscriptionResult(w, nil, s.subSvc.RequestVerificationCode(r.Context(), in.Email, ip))
}

func (s *Server) handleVerifySubscription(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email     string   `json:"email"`
		Code      string   `json:"code"`
		Scope     string   `json:"scope"`
		FundCodes []string `json:"fundCodes"`
	}
	if decodeJSONBody(w, r, &in, 16<<10) != nil {
		return
	}
	subscriptionResult(w, nil, s.subSvc.VerifyAndSubscribe(in.Email, in.Code, in.Scope, in.FundCodes))
}

var unsubscribePage = template.Must(template.New("unsubscribe").Parse(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>退订提醒 · 场外美股基金限购监控</title><style>
body{margin:0;padding:24px;background:#f6f6f2;color:#262b27;font:15px/1.7 system-ui,sans-serif}
main{max-width:420px;margin:12vh auto;padding:32px;background:white;border:1px solid #dedfd9;border-radius:18px}
small,a{color:#18634e}h1{font-size:23px}button{cursor:pointer;background:#18634e;color:white;border:0;border-radius:32px;padding:12px 22px;font:inherit}
form{margin:22px 0}</style></head><body><main><small>场外美股基金限购监控</small><h1>{{.Title}}</h1>
{{if .Token}}<p>确认后，您将不再收到基金限购异动邮件。您可以随时重新验证邮箱并订阅。</p>
<form method="POST" action="/api/funds/subscriptions/unsubscribe"><input type="hidden" name="token" value="{{.Token}}"><button type="submit">确认退订</button></form>{{end}}
<a href="/funds">返回基金监控</a></main></body></html>`))

func renderUnsubscribe(w http.ResponseWriter, status int, title, token string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	// Preserve the same-origin POST's Origin header without forwarding the token.
	w.Header().Set("Referrer-Policy", "strict-origin")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
	w.WriteHeader(status)
	_ = unsubscribePage.Execute(w, struct{ Title, Token string }{title, token})
}

func (s *Server) handleUnsubscribe(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		token := strings.TrimSpace(r.URL.Query().Get("token"))
		if token == "" {
			renderUnsubscribe(w, 400, funds.ErrInvalidToken.Error(), "")
			return
		}
		renderUnsubscribe(w, 200, "退订限购异动提醒？", token)
		return
	}
	contentType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if contentType == "application/x-www-form-urlencoded" {
		r.Body = http.MaxBytesReader(w, r.Body, 4096)
		if err := r.ParseForm(); err != nil {
			renderUnsubscribe(w, 400, funds.ErrInvalidToken.Error(), "")
			return
		}
		if err := s.subSvc.UnsubscribeByToken(r.PostForm.Get("token")); err != nil {
			status, msg := subscriptionError(err)
			renderUnsubscribe(w, status, msg, "")
			return
		}
		renderUnsubscribe(w, 200, "已退订限购异动提醒", "")
		return
	}
	var in struct {
		Token string `json:"token"`
	}
	if decodeJSONBody(w, r, &in, 4096) != nil {
		return
	}
	subscriptionResult(w, nil, s.subSvc.UnsubscribeByToken(in.Token))
}

// Unlike local CMS editing, subscriber data must never be exposed in open mode.
func (s *Server) requireSubscriberAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if !s.auth.IsProtected() {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "请先配置管理员登录，再管理订阅"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) handleSubscribers(w http.ResponseWriter, r *http.Request) {
	p, err := s.subSvc.ListSubscribers()
	subscriptionResult(w, p, err)
}

func subscriberAction(fn func(http.ResponseWriter, *http.Request, int64)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
		if err != nil || id <= 0 {
			writeJSON(w, 400, map[string]string{"error": "订阅编号无效"})
			return
		}
		fn(w, r, id)
	}
}

func (s *Server) handleUpdateSubscriber(w http.ResponseWriter, r *http.Request, id int64) {
	var in funds.AdminUpdateSubscriberInput
	if decodeJSONBody(w, r, &in, 16<<10) != nil {
		return
	}
	sub, err := s.subSvc.AdminUpdateSubscriber(id, in)
	subscriptionResult(w, sub, err)
}

func (s *Server) handleDeleteSubscriber(w http.ResponseWriter, r *http.Request, id int64) {
	subscriptionResult(w, nil, s.subSvc.AdminDeleteSubscriber(id))
}

func (s *Server) handleSubscriberTest(w http.ResponseWriter, r *http.Request, id int64) {
	subscriptionResult(w, nil, s.subSvc.AdminSendTestEmail(r.Context(), id))
}
