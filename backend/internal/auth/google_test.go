package auth

import (
	"testing"
	"time"
)

func TestSessionSignAndWhitelistEnforcement(t *testing.T) {
	mgr := NewManager(Config{
		GoogleClientID:     "client-id",
		GoogleClientSecret: "client-secret",
		AllowedEmails:      []string{"owner@gmail.com", "Admin@Example.com"},
		SessionSecret:      "unit-test-secret",
	})

	if !mgr.GoogleEnabled() || !mgr.IsProtected() {
		t.Fatal("expected google auth enabled and protected")
	}
	if !mgr.IsEmailAllowed("OWNER@gmail.com") || !mgr.IsEmailAllowed("admin@example.com") {
		t.Fatal("expected case-insensitive email whitelist match")
	}
	if mgr.IsEmailAllowed("stranger@gmail.com") {
		t.Fatal("stranger email must be rejected")
	}

	tok, err := mgr.SignSession(SessionUser{
		Email: "owner@gmail.com",
		Name:  "Owner",
		Exp:   time.Now().Add(time.Hour).Unix(),
	})
	if err != nil {
		t.Fatalf("sign session: %v", err)
	}

	parsed, err := mgr.ParseSession(tok)
	if err != nil {
		t.Fatalf("parse session: %v", err)
	}
	if parsed.Email != "owner@gmail.com" {
		t.Fatalf("unexpected email %q", parsed.Email)
	}

	// Tampered token must fail
	if _, err := mgr.ParseSession(tok + "x"); err == nil {
		t.Fatal("expected tampered token rejection")
	}

	// Non-whitelisted email inside signed token must also fail
	badTok, _ := mgr.SignSession(SessionUser{
		Email: "stranger@gmail.com",
		Exp:   time.Now().Add(time.Hour).Unix(),
	})
	if _, err := mgr.ParseSession(badTok); err == nil {
		t.Fatal("expected non-whitelisted email rejection")
	}
}
