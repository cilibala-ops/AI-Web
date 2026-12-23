package mailer

import (
	"context"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode"
)

type Message struct {
	To, Subject, HTMLBody, TextBody string
	Headers                         map[string]string
}

type Sender interface {
	Enabled() bool
	Send(context.Context, Message) error
}

type SMTPConfig struct {
	Host                               string
	Port                               int
	Username, Password, From, FromName string
}

func LoadSMTPConfigFromEnv() SMTPConfig {
	port := 465
	if raw := strings.TrimSpace(os.Getenv("SMTP_PORT")); raw != "" {
		port, _ = strconv.Atoi(raw)
	}
	cfg := SMTPConfig{
		Host: strings.TrimSpace(os.Getenv("SMTP_HOST")), Port: port,
		Username: strings.TrimSpace(os.Getenv("SMTP_USERNAME")), Password: os.Getenv("SMTP_PASSWORD"),
		From: os.Getenv("SMTP_FROM"), FromName: os.Getenv("SMTP_FROM_NAME"),
	}
	if cfg.From == "" {
		cfg.From = cfg.Username
	}
	if cfg.FromName == "" {
		cfg.FromName = "场外美股基金限购监控"
	}
	return cfg
}

const maxConcurrentSMTP = 4

type SMTPSender struct {
	cfg SMTPConfig
	sem chan struct{}
}

func NewSMTPSender(cfg SMTPConfig) *SMTPSender {
	return &SMTPSender{cfg: cfg, sem: make(chan struct{}, maxConcurrentSMTP)}
}
func NewSMTPSenderFromEnv() *SMTPSender { return NewSMTPSender(LoadSMTPConfigFromEnv()) }

func (s *SMTPSender) Enabled() bool {
	c := s.cfg
	return c.Host != "" && c.Port > 0 && c.Port <= 65535 && c.Username != "" && c.Password != "" &&
		validAddress(c.From) && validHeader(c.FromName)
}

func validHeader(s string) bool { return strings.IndexFunc(s, unicode.IsControl) == -1 }

func validAddress(s string) bool {
	a, err := mail.ParseAddress(s)
	return err == nil && a.Address == s && validHeader(s) && !strings.ContainsAny(s, "<>")
}

func (s *SMTPSender) formatMessage(msg Message) (string, error) {
	c := s.cfg
	if !validAddress(c.From) || !validAddress(msg.To) || !validHeader(c.FromName) || !validHeader(msg.Subject) {
		return "", errors.New("invalid mail address or header")
	}
	var b strings.Builder
	from := mail.Address{Name: c.FromName, Address: c.From}
	fmt.Fprintf(&b, "From: %s\r\nTo: %s\r\nSubject: %s\r\nDate: %s\r\n",
		from.String(), msg.To, mime.BEncoding.Encode("UTF-8", msg.Subject), time.Now().Format(time.RFC1123Z))
	for key, value := range msg.Headers {
		if key == "" || strings.IndexFunc(key, func(r rune) bool { return r < 33 || r > 126 || r == ':' }) >= 0 || !validHeader(value) {
			return "", errors.New("invalid custom mail header")
		}
		fmt.Fprintf(&b, "%s: %s\r\n", key, value)
	}
	body, kind := msg.HTMLBody, "html"
	if body == "" {
		body, kind = msg.TextBody, "plain"
	}
	fmt.Fprintf(&b, "MIME-Version: 1.0\r\nContent-Type: text/%s; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n", kind)
	encoded := base64.StdEncoding.EncodeToString([]byte(body))
	for len(encoded) > 0 {
		n := min(len(encoded), 76)
		b.WriteString(encoded[:n])
		b.WriteString("\r\n")
		encoded = encoded[n:]
	}
	return b.String(), nil
}

func (s *SMTPSender) Send(ctx context.Context, msg Message) error {
	if !s.Enabled() {
		return errors.New("SMTP disabled")
	}
	message, err := s.formatMessage(msg)
	if err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if s.sem != nil {
		select {
		case s.sem <- struct{}{}:
			defer func() { <-s.sem }()
		case <-ctx.Done():
			return ctx.Err()
		}
	}

	c := s.cfg
	addr := net.JoinHostPort(c.Host, strconv.Itoa(c.Port))
	deadline := time.Now().Add(15 * time.Second)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	dialCtx, cancelDial := context.WithDeadline(ctx, deadline)
	defer cancelDial()
	dialer := &net.Dialer{Deadline: deadline}
	tlsConfig := &tls.Config{ServerName: c.Host, MinVersion: tls.VersionTLS12}
	var conn net.Conn
	if c.Port == 465 {
		conn, err = (&tls.Dialer{NetDialer: dialer, Config: tlsConfig}).DialContext(dialCtx, "tcp", addr)
	} else {
		conn, err = dialer.DialContext(dialCtx, "tcp", addr)
	}
	if err != nil {
		return err
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	if err := conn.SetDeadline(deadline); err != nil {
		return err
	}
	client, err := smtp.NewClient(conn, c.Host)
	if err != nil {
		return err
	}
	defer client.Close()
	if c.Port != 465 {
		if ok, _ := client.Extension("STARTTLS"); ok {
			if err := client.StartTLS(tlsConfig); err != nil {
				return err
			}
		}
	}
	// PlainAuth refuses to send credentials over unencrypted remote connections.
	if err := client.Auth(smtp.PlainAuth("", c.Username, c.Password, c.Host)); err != nil {
		return err
	}
	if err := client.Mail(c.From); err != nil {
		return err
	}
	if err := client.Rcpt(msg.To); err != nil {
		return err
	}
	w, err := client.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write([]byte(message)); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	// DATA has already been accepted, even if the server disconnects during QUIT.
	_ = client.Quit()
	return nil
}
