package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"observatory/internal/api"
	"observatory/internal/auth"
	"observatory/internal/changelog"
	"observatory/internal/config"
	"observatory/internal/content"
	"observatory/internal/db"
	"observatory/internal/etf"
	"observatory/internal/funds"
	"observatory/internal/intel"
	"observatory/internal/kline"
	"observatory/internal/mailer"
	"observatory/internal/ndx"
	"observatory/internal/presence"
	"observatory/internal/radar"
	"observatory/internal/stocks"
	"observatory/internal/sysmon"
	"observatory/internal/visitors"
)

func main() {
	host := envOrDefault("HOST", "127.0.0.1")
	port := envOrDefault("PORT", "8080")
	dataDir := envOrDefault("DATA_DIR", "../data")
	contentDir := envOrDefault("CONTENT_DIR", "../content")

	pollMinutes := 60
	if raw := os.Getenv("POLL_INTERVAL_MINUTES"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 15 {
			pollMinutes = n
		}
	}

	dbPath := filepath.Join(dataDir, "observatory.db")
	conn, err := db.Open(dbPath)
	if err != nil {
		log.Fatalf("failed to initialize sqlite at %s: %v", dbPath, err)
	}
	defer conn.Close()

	logSvc := changelog.NewService(conn)
	if err := logSvc.SyncEmbedded(); err != nil {
		log.Fatalf("sync embedded changelog: %v", err)
	}

	emClient := funds.NewEastMoneyClient()
	fundSvc := funds.NewService(conn, emClient)
	contentLoader := content.NewLoader(contentDir)
	siteLoader := config.NewSiteLoader(contentDir)

	publicBaseURL := os.Getenv("PUBLIC_BASE_URL")
	mailSender := mailer.NewSMTPSenderFromEnv()
	subSvc := funds.NewSubscriptionService(conn, mailSender, publicBaseURL)
	fundSvc.SetEventNotifier(subSvc.EnqueueLimitEvents)
	authMgr := auth.NewManager(auth.Config{
		GoogleClientID:     os.Getenv("GOOGLE_CLIENT_ID"),
		GoogleClientSecret: os.Getenv("GOOGLE_CLIENT_SECRET"),
		PublicBaseURL:      publicBaseURL,
		AllowedEmails:      auth.ParseCSVEmails(os.Getenv("ALLOWED_GOOGLE_EMAILS")),
		SessionSecret:      os.Getenv("SESSION_SECRET"),
		AdminSecret:        os.Getenv("ADMIN_SECRET"),
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	bandwidthLimitMbps := 200.0
	if raw := os.Getenv("SERVER_BANDWIDTH_LIMIT_MBPS"); raw != "" {
		if v, err := strconv.ParseFloat(raw, 64); err == nil && v > 0 {
			bandwidthLimitMbps = v
		}
	}
	sysMonitor := sysmon.NewMonitor(sysmon.Config{
		DBPath:             dbPath,
		BandwidthLimitMbps: bandwidthLimitMbps,
	})

	visitorSvc := visitors.NewService(conn, nil)

	ndxSvc := ndx.NewService(conn)

	radarSvc := radar.NewService(conn, nil)

	etfSvc := etf.NewService(conn, nil)
	intelSvc := intel.NewService(conn, nil)

	stocksSvc := stocks.NewService(conn, radar.NewHTTPUpstream(), nil)

	klineSvc := kline.NewService(conn, radar.NewHTTPUpstream())

	pollers := []<-chan struct{}{
		sysMonitor.Start(ctx), visitorSvc.Start(ctx), ndxSvc.Start(ctx), radarSvc.Start(ctx),
		etfSvc.Start(ctx), intelSvc.Start(ctx), stocksSvc.Start(ctx), klineSvc.Start(ctx),
		fundSvc.StartPoller(ctx, time.Duration(pollMinutes)*time.Minute),
		subSvc.StartDigestScheduler(ctx),
	}

	srv := api.NewServer(conn, fundSvc, ndxSvc, radarSvc, etfSvc, intelSvc, stocksSvc, klineSvc, subSvc, logSvc, contentLoader, siteLoader, authMgr, sysMonitor, visitorSvc, presence.New(ctx), publicBaseURL)
	httpServer := &http.Server{
		Addr:              host + ":" + port,
		Handler:           srv.Router(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       20 * time.Second,
		WriteTimeout:      150 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		log.Printf("Observatory Go backend listening on %s (db=%s, content=%s, poll=%dm, googleAuth=%v)",
			httpServer.Addr, dbPath, contentDir, pollMinutes, authMgr.GoogleEnabled())
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("http server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	log.Printf("shutting down gracefully...")
	cancel()
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutdownCancel()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		log.Printf("HTTP shutdown: %v", err)
		_ = httpServer.Close()
	}
	// No new handlers or polls should enqueue metadata and mail work after drain.
	drained := make(chan struct{})
	go func() {
		for _, done := range pollers {
			<-done
		}
		fundSvc.WaitWorkers()
		close(drained)
	}()
	select {
	case <-drained:
	case <-time.After(5 * time.Second):
		log.Print("background shutdown timed out")
	}
}

func envOrDefault(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
