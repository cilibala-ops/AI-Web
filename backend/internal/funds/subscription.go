package funds

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math/big"
	"net/mail"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"observatory/internal/mailer"
)

var (
	ErrMailDisabled     = errors.New("发信服务暂未启用")
	ErrMailDelivery     = errors.New("邮件发送失败，请稍后重试")
	ErrInvalidEmail     = errors.New("请输入有效的邮箱地址")
	ErrCodeRateLimit    = errors.New("验证码发送过于频繁，请稍后重试")
	ErrInvalidCode      = errors.New("验证码错误或已失效，请检查或重新获取")
	ErrInvalidScope     = errors.New("请选择有效的订阅范围")
	ErrInvalidFundCodes   = errors.New("请提供 1 至 200 个六位数字基金代码")
	ErrInvalidToken       = errors.New("退订链接无效")
	ErrSubscriberInactive = errors.New("该订阅已停用，请先启用后再发送测试邮件")
)

type SubscriptionService struct {
	db            *sql.DB
	sender        mailer.Sender
	publicBaseURL string
	now           func() time.Time

	digestMu    sync.Mutex
	mu          sync.Mutex
	ipRequests  map[string][]time.Time
	nextCleanup time.Time
}

func NewSubscriptionService(conn *sql.DB, sender mailer.Sender, publicBaseURL string) *SubscriptionService {
	base := strings.TrimRight(strings.TrimSpace(publicBaseURL), "/")
	if base == "" {
		base = "https://kaopu.yellven.top"
	}
	return &SubscriptionService{db: conn, sender: sender, publicBaseURL: base, now: time.Now, ipRequests: make(map[string][]time.Time)}
}

func (s *SubscriptionService) Enabled() bool { return s.sender != nil && s.sender.Enabled() }

func normalizeEmail(raw string) (string, error) {
	if strings.IndexFunc(raw, unicode.IsControl) >= 0 || strings.ContainsAny(raw, "<>") {
		return "", ErrInvalidEmail
	}
	email := strings.ToLower(strings.TrimSpace(raw))
	if len(email) > 254 {
		return "", ErrInvalidEmail
	}
	addr, err := mail.ParseAddress(email)
	if err != nil || addr.Address != email {
		return "", ErrInvalidEmail
	}
	return email, nil
}

func normalizeScope(scope string, codes []string) ([]string, error) {
	switch scope {
	case "all", "nasdaq100", "sp500":
		return []string{}, nil
	case "watched":
		if len(codes) == 0 {
			return nil, ErrInvalidFundCodes
		}
		for _, code := range codes {
			if !fundCodeRegex.MatchString(code) {
				return nil, ErrInvalidFundCodes
			}
		}
		sorted := slices.Clone(codes)
		slices.Sort(sorted)
		sorted = slices.Compact(sorted)
		if len(sorted) > 200 {
			return nil, ErrInvalidFundCodes
		}
		return sorted, nil
	default:
		return nil, ErrInvalidScope
	}
}

// Prune idle IPs on demand so no timer or background worker is required.
func (s *SubscriptionService) allowIP(ip string, now time.Time) (allowed, cleanup bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cutoff := now.Add(-10 * time.Minute)
	if !now.Before(s.nextCleanup) {
		for addr, times := range s.ipRequests {
			if !times[len(times)-1].After(cutoff) {
				delete(s.ipRequests, addr)
			}
		}
		s.nextCleanup = now.Add(10 * time.Minute)
		cleanup = true
	}
	times := s.ipRequests[ip]
	for len(times) > 0 && !times[0].After(cutoff) {
		times = times[1:]
	}
	if len(times) >= 10 || (len(times) == 0 && len(s.ipRequests) >= 10000) {
		return false, cleanup
	}
	s.ipRequests[ip] = append(times, now)
	return true, cleanup
}

func codeHash(code string) string {
	sum := sha256.Sum256([]byte(code))
	return hex.EncodeToString(sum[:])
}

func timestamp(t time.Time) string { return t.UTC().Format(time.RFC3339) }

func (s *SubscriptionService) RequestVerificationCode(ctx context.Context, email, clientIP string) error {
	email, err := normalizeEmail(email)
	if err != nil {
		return err
	}
	if !s.Enabled() {
		return ErrMailDisabled
	}
	now := s.now()
	allowed, cleanup := s.allowIP(clientIP, now)
	if !allowed {
		return ErrCodeRateLimit
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return err
	}
	code := fmt.Sprintf("%06d", n)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	hourAgo := timestamp(now.Add(-time.Hour))
	if cleanup {
		if _, err := tx.Exec("DELETE FROM email_verification_codes WHERE created_at <= ?", hourAgo); err != nil {
			return err
		}
	}
	var count int
	var latest string
	err = tx.QueryRow(`SELECT COUNT(*), COALESCE(MAX(created_at),'') FROM email_verification_codes
		WHERE email=? AND created_at>?`, email, hourAgo).Scan(&count, &latest)
	if err != nil {
		return err
	}
	if count >= 5 || latest > timestamp(now.Add(-time.Minute)) {
		return ErrCodeRateLimit
	}

	res, err := tx.Exec(`INSERT INTO email_verification_codes(email,code_hash,expires_at,created_at)
		VALUES(?,?,?,?)`, email, codeHash(code), timestamp(now.Add(10*time.Minute)), timestamp(now))
	if err != nil {
		return err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}

	if err := s.sender.Send(ctx, verificationMessage(email, code)); err != nil {
		log.Printf("[subscriptions] verification delivery failed: %v", err)
		// Keep the request in the hourly count, invalidate only the undelivered code, and preserve any previously delivered code.
		if _, e := s.db.Exec("UPDATE email_verification_codes SET used_at=? WHERE id=?", timestamp(s.now()), id); e != nil {
			return e
		}
		return ErrMailDelivery
	}
	// Supersede older codes only after the new code has been delivered.
	if _, err := s.db.Exec("UPDATE email_verification_codes SET used_at=? WHERE email=? AND used_at='' AND id<?", timestamp(s.now()), email, id); err != nil {
		log.Printf("[subscriptions] supersede prior verification codes failed: %v", err)
	}
	return nil
}

func (s *SubscriptionService) VerifyAndSubscribe(email, code, scope string, fundCodes []string) error {
	email, err := normalizeEmail(email)
	if err != nil {
		return err
	}
	codes, err := normalizeScope(scope, fundCodes)
	if err != nil {
		return err
	}
	if !fundCodeRegex.MatchString(code) {
		return ErrInvalidCode
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := timestamp(s.now())
	var id int64
	var hash string
	var attempts int
	err = tx.QueryRow(`SELECT id,code_hash,attempts FROM email_verification_codes
		WHERE email=? AND used_at='' AND expires_at>? ORDER BY created_at DESC,id DESC LIMIT 1`, email, now).Scan(&id, &hash, &attempts)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrInvalidCode
	}
	if err != nil {
		return err
	}
	if attempts >= 5 {
		return ErrInvalidCode
	}
	if subtle.ConstantTimeCompare([]byte(hash), []byte(codeHash(code))) != 1 {
		if _, err := tx.Exec("UPDATE email_verification_codes SET attempts=attempts+1 WHERE id=?", id); err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		return ErrInvalidCode
	}
	if _, err := tx.Exec("UPDATE email_verification_codes SET used_at=? WHERE id=?", now, id); err != nil {
		return err
	}
	var token [32]byte
	if _, err := rand.Read(token[:]); err != nil {
		return err
	}
	data, err := json.Marshal(codes)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`INSERT INTO fund_subscribers(email,scope,fund_codes,unsubscribe_token,created_at,updated_at)
		VALUES(?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET scope=excluded.scope,fund_codes=excluded.fund_codes,
		unsubscribe_token=excluded.unsubscribe_token,active=1,updated_at=excluded.updated_at`, email, scope, string(data), hex.EncodeToString(token[:]), now, now)
	if err != nil {
		return err
	}
	return tx.Commit()
}

func (s *SubscriptionService) UnsubscribeByToken(token string) error {
	if strings.TrimSpace(token) == "" {
		return ErrInvalidToken
	}
	return checkFundUpdate(s.db.Exec("UPDATE fund_subscribers SET active=0,updated_at=? WHERE unsubscribe_token=?", timestamp(s.now()), token))
}

type Subscriber struct {
	ID             int64    `json:"id"`
	Email          string   `json:"email"`
	Scope          string   `json:"scope"`
	FundCodes      []string `json:"fundCodes"`
	Active         bool     `json:"active"`
	CreatedAt      string   `json:"createdAt"`
	UpdatedAt      string   `json:"updatedAt"`
	LastNotifiedAt string   `json:"lastNotifiedAt"`
	token          string
}

type AdminSubscribersPayload struct {
	Subscribers        []Subscriber `json:"subscribers"`
	Total              int          `json:"total"`
	ActiveCount        int          `json:"activeCount"`
	InactiveCount      int          `json:"inactiveCount"`
	SMTPEnabled        bool         `json:"smtpEnabled"`
	PendingDigestCount int          `json:"pendingDigestCount"`
	PendingRetryCount  int          `json:"pendingRetryCount"`
	NextDigestAt       string       `json:"nextDigestAt"`
}

type AdminUpdateSubscriberInput struct {
	Active    *bool    `json:"active"`
	Scope     *string  `json:"scope"`
	FundCodes []string `json:"fundCodes"`
}

const subscriberQuery = `SELECT id,email,scope,fund_codes,active,created_at,updated_at,last_notified_at,unsubscribe_token FROM fund_subscribers`

func scanSubscriber(row interface{ Scan(...any) error }) (Subscriber, error) {
	var sub Subscriber
	var raw string
	err := row.Scan(&sub.ID, &sub.Email, &sub.Scope, &raw, &sub.Active, &sub.CreatedAt, &sub.UpdatedAt, &sub.LastNotifiedAt, &sub.token)
	if err != nil {
		return sub, err
	}
	err = json.Unmarshal([]byte(raw), &sub.FundCodes)
	return sub, err
}

type subscriptionQueryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

// Close the cursor before any delivery or update on the sole connection.
func loadSubscribers(ctx context.Context, q subscriptionQueryer, query string, args ...any) ([]Subscriber, error) {
	rows, err := q.QueryContext(ctx, subscriberQuery+query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	subs := []Subscriber{}
	for rows.Next() {
		sub, err := scanSubscriber(rows)
		if err != nil {
			return nil, err
		}
		subs = append(subs, sub)
	}
	return subs, rows.Err()
}

func (s *SubscriptionService) ListSubscribers() (*AdminSubscribersPayload, error) {
	ctx := context.Background()
	subs, err := loadSubscribers(ctx, s.db, " ORDER BY active DESC, updated_at DESC, id DESC")
	if err != nil {
		return nil, err
	}
	p := &AdminSubscribersPayload{
		Subscribers:        subs,
		Total:              len(subs),
		SMTPEnabled:        s.Enabled(),
		PendingDigestCount: s.PendingDigestCount(ctx),
		PendingRetryCount:  s.PendingRetryCount(ctx),
		NextDigestAt:       timestamp(NextDigestTime(s.now())),
	}
	for _, sub := range subs {
		if sub.Active {
			p.ActiveCount++
		}
	}
	p.InactiveCount = p.Total - p.ActiveCount
	return p, nil
}

func (s *SubscriptionService) AdminUpdateSubscriber(id int64, in AdminUpdateSubscriberInput) (*Subscriber, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	sub, err := scanSubscriber(tx.QueryRow(subscriberQuery+" WHERE id=?", id))
	if err != nil {
		return nil, err
	}
	if in.Active != nil {
		sub.Active = *in.Active
	}
	if in.Scope != nil {
		sub.Scope = *in.Scope
	}
	if in.FundCodes != nil {
		sub.FundCodes = in.FundCodes
	}
	sub.FundCodes, err = normalizeScope(sub.Scope, sub.FundCodes)
	if err != nil {
		return nil, err
	}
	data, err := json.Marshal(sub.FundCodes)
	if err != nil {
		return nil, err
	}
	sub.UpdatedAt = timestamp(s.now())
	_, err = tx.Exec("UPDATE fund_subscribers SET active=?,scope=?,fund_codes=?,updated_at=? WHERE id=?", sub.Active, sub.Scope, string(data), sub.UpdatedAt, id)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &sub, nil
}

func (s *SubscriptionService) AdminDeleteSubscriber(id int64) error {
	return checkFundUpdate(s.db.Exec("DELETE FROM fund_subscribers WHERE id=?", id))
}

func (s *SubscriptionService) AdminSendTestEmail(ctx context.Context, id int64) error {
	if !s.Enabled() {
		return ErrMailDisabled
	}
	sub, err := scanSubscriber(s.db.QueryRowContext(ctx, subscriberQuery+" WHERE id=?", id))
	if err != nil {
		return err
	}
	if !sub.Active {
		return ErrSubscriberInactive
	}
	if err := s.sender.Send(ctx, s.alertMessage(sub, nil)); err != nil {
		log.Printf("[subscriptions] test delivery %d failed: %v", id, err)
		return ErrMailDelivery
	}
	return nil
}

type DetectedLimitEvent struct {
	LimitEvent
	IndexType, ShareClass, RawStatus string
}

func (s *SubscriptionService) NotifyLimitEvents(ctx context.Context, events []DetectedLimitEvent) {
	if !s.Enabled() {
		return
	}
	eligible := CollapseLimitEvents(events)
	if len(eligible) == 0 {
		return
	}
	s.deliverLimitEvents(ctx, eligible)
}

func matchSubscriberEvents(sub Subscriber, events []DetectedLimitEvent) []DetectedLimitEvent {
	var matched []DetectedLimitEvent
	for _, ev := range events {
		if sub.Scope == "all" || sub.Scope == ev.IndexType || (sub.Scope == "watched" && slices.Contains(sub.FundCodes, ev.Code)) {
			matched = append(matched, ev)
		}
	}
	return matched
}

func (s *SubscriptionService) deliverLimitEvents(ctx context.Context, eligible []DetectedLimitEvent) {
	if !s.Enabled() || len(eligible) == 0 {
		return
	}
	// Page through active recipients in small batches to bound memory use.
	var after int64
	for ctx.Err() == nil {
		subs, err := loadSubscribers(ctx, s.db, " WHERE active=1 AND id>? ORDER BY id LIMIT 50", after)
		if err != nil {
			log.Printf("[subscriptions] load recipients: %v", err)
			return
		}
		if len(subs) == 0 {
			return
		}
		for _, sub := range subs {
			if ctx.Err() != nil {
				return
			}
			after = sub.ID
			// Re-verify latest active status & scope right before SMTP I/O in case the user unsubscribed mid-batch.
			fresh, err := scanSubscriber(s.db.QueryRowContext(ctx, subscriberQuery+" WHERE id=?", sub.ID))
			if err != nil || !fresh.Active {
				continue
			}
			matched := matchSubscriberEvents(fresh, eligible)
			if len(matched) == 0 {
				continue
			}
			if err := s.sender.Send(ctx, s.alertMessage(fresh, matched)); err != nil {
				log.Printf("[subscriptions] delivery %d failed: %v", fresh.ID, err)
				continue
			}
			if _, err := s.db.ExecContext(ctx, "UPDATE fund_subscribers SET last_notified_at=? WHERE id=?", timestamp(s.now()), fresh.ID); err != nil {
				log.Printf("[subscriptions] update notification %d: %v", fresh.ID, err)
			}
		}
	}
}
