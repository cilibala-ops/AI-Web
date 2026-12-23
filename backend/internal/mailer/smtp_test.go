package mailer

import (
	"encoding/base64"
	"io"
	"mime"
	"net/mail"
	"strings"
	"testing"
)

func TestSMTPConfig(t *testing.T) {
	for _, name := range []string{"HOST", "PORT", "USERNAME", "PASSWORD", "FROM", "FROM_NAME"} {
		t.Setenv("SMTP_"+name, "")
	}
	if NewSMTPSenderFromEnv().Enabled() {
		t.Fatal("enabled without config")
	}
	t.Setenv("SMTP_HOST", "smtp.example.org")
	t.Setenv("SMTP_USERNAME", "alerts@example.org")
	t.Setenv("SMTP_PASSWORD", "test")
	c := LoadSMTPConfigFromEnv()
	if c.Port != 465 || c.From != c.Username || c.FromName != "场外美股基金限购监控" || !NewSMTPSender(c).Enabled() {
		t.Fatal("bad SMTP defaults")
	}
	t.Setenv("SMTP_PORT", "587")
	t.Setenv("SMTP_FROM", "news@example.org")
	t.Setenv("SMTP_FROM_NAME", "资讯")
	c = LoadSMTPConfigFromEnv()
	if c.Port != 587 || c.From != "news@example.org" || c.FromName != "资讯" || !NewSMTPSender(c).Enabled() {
		t.Fatal("bad SMTP overrides")
	}
	for _, port := range []string{"0", "65536", "bad"} {
		t.Setenv("SMTP_PORT", port)
		if NewSMTPSenderFromEnv().Enabled() {
			t.Fatalf("accepted port %q", port)
		}
	}
}

func TestMIME(t *testing.T) {
	cfg := SMTPConfig{From: "news@example.org", FromName: "限购监控"}
	msg := Message{To: "user@example.org", Subject: "限购变更 · 通知", HTMLBody: strings.Repeat("<p>异动</p>", 40), Headers: map[string]string{"X-Test": "ok"}}
	raw, err := NewSMTPSender(cfg).formatMessage(msg)
	if err != nil {
		t.Fatal(err)
	}
	m, err := mail.ReadMessage(strings.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	from, err := mail.ParseAddress(m.Header.Get("From"))
	if err != nil || from.Name != cfg.FromName || from.Address != cfg.From {
		t.Fatalf("from: %+v, %v", from, err)
	}
	subject, err := new(mime.WordDecoder).DecodeHeader(m.Header.Get("Subject"))
	if err != nil || subject != msg.Subject || m.Header.Get("To") != msg.To || m.Header.Get("X-Test") != "ok" ||
		m.Header.Get("Content-Type") != "text/html; charset=UTF-8" || m.Header.Get("Content-Transfer-Encoding") != "base64" {
		t.Fatalf("headers: %v", m.Header)
	}
	body, err := io.ReadAll(base64.NewDecoder(base64.StdEncoding, m.Body))
	if err != nil || string(body) != msg.HTMLBody {
		t.Fatal("invalid body")
	}
	_, encoded, _ := strings.Cut(raw, "\r\n\r\n")
	for _, line := range strings.Split(encoded, "\r\n") {
		if len(line) > 76 {
			t.Fatal("long MIME line")
		}
	}
}

func TestRejectHeaderInjection(t *testing.T) {
	const bad = "\r\nBcc: x@example.org"
	const addr = "a@example.org"
	for _, msg := range []Message{
		{To: addr + bad}, {To: addr, Subject: "test\nBcc: x"}, {To: addr, Headers: map[string]string{"X" + bad: "ok"}},
		{To: addr, Headers: map[string]string{"X": bad}}, {To: addr, Headers: map[string]string{"X: Bcc": "bad"}},
	} {
		if _, err := NewSMTPSender(SMTPConfig{From: addr}).formatMessage(msg); err == nil {
			t.Errorf("accepted %+v", msg)
		}
	}
	for _, cfg := range []SMTPConfig{{From: addr + bad}, {From: addr, FromName: bad}} {
		if _, err := NewSMTPSender(cfg).formatMessage(Message{To: addr}); err == nil {
			t.Fatal("unsafe From")
		}
	}
}
