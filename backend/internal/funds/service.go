package funds

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	mathrand "math/rand/v2"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"
)

var (
	fundCodeRegex = regexp.MustCompile(`^\d{6}$`)
	beijingTZ     = time.FixedZone("CST", 8*3600)
)

type WatchlistEntry struct {
	Code       string `json:"code"`
	IndexType  string `json:"indexType"`
	ShareClass string `json:"shareClass"`
	Note       string `json:"note,omitempty"`
	Starred    bool   `json:"starred"`
	CreatedAt  string `json:"createdAt"`
	UpdatedAt  string `json:"updatedAt"`
}

type FundItem struct {
	WatchlistEntry
	Name                string       `json:"name"`
	Company             string       `json:"company"`
	Manager             string       `json:"manager"`
	Status              string       `json:"status"`
	RawStatus           string       `json:"rawStatus"`
	StatusRemark        string       `json:"statusRemark"`
	EffectiveDailyLimit *float64     `json:"effectiveDailyLimit"`
	DirectDailyLimit    *float64     `json:"directDailyLimit"`
	MinSubscribe        *float64     `json:"minSubscribe"`
	FeeRate             string       `json:"feeRate"`
	Nav                 *float64     `json:"nav"`
	NavDate             string       `json:"navDate"`
	DailyChange         *float64     `json:"dailyChange"`
	Return1M            *float64     `json:"return1m"`
	Return6M            *float64     `json:"return6m"`
	Return1Y            *float64     `json:"return1y"`
	Return3Y            *float64     `json:"return3y"`
	ReturnYTD           *float64     `json:"returnYtd"`
	ReturnSince         *float64     `json:"returnSince"`
	InceptionDate       string       `json:"inceptionDate"`
	FundSize            *float64     `json:"fundSize"`
	FundSizeDate        string       `json:"fundSizeDate"`
	ManagementFee       string       `json:"managementFee"`
	CustodyFee          string       `json:"custodyFee"`
	SalesServiceFee     string       `json:"salesServiceFee"`
	TrackingError       *float64     `json:"trackingError"`
	History             []LimitEvent `json:"history"`
	FetchedAt           string       `json:"fetchedAt"`
	Stale               bool         `json:"stale"`
}

type LimitEvent struct {
	ID           int64    `json:"id"`
	Code         string   `json:"code"`
	FundName     string   `json:"fundName"`
	PrevStatus   string   `json:"prevStatus"`
	NewStatus    string   `json:"newStatus"`
	PrevLimit    *float64 `json:"prevLimit"`
	NewLimit     *float64 `json:"newLimit"`
	ChangeType   string   `json:"changeType"`
	LimitChannel string   `json:"limitChannel,omitempty"`
	DetectedAt   string   `json:"detectedAt"`
}

type SummaryStats struct {
	TotalFunds        int     `json:"totalFunds"`
	PurchasableCount  int     `json:"purchasableCount"`
	OpenCount         int     `json:"openCount"`
	LimitedCount      int     `json:"limitedCount"`
	SuspendedCount    int     `json:"suspendedCount"`
	PendingCount      int     `json:"pendingCount"`
	TotalDailyQuota   float64 `json:"totalDailyQuota"`
	TotalDirectQuota  float64 `json:"totalDirectQuota"`
	HasUnlimited      bool    `json:"hasUnlimited"`
	NasdaqTotal       int     `json:"nasdaqTotal"`
	NasdaqPurchasable int     `json:"nasdaqPurchasable"`
	SP500Total        int     `json:"sp500Total"`
	SP500Purchasable  int     `json:"sp500Purchasable"`
	LastUpdated       string  `json:"lastUpdated"`
	CacheTTLSeconds   int     `json:"cacheTtlSeconds"`
}

type DashboardPayload struct {
	Funds   []FundItem   `json:"funds"`
	Summary SummaryStats `json:"summary"`
	Events  []LimitEvent `json:"events"`
}

type Service struct {
	db             *sql.DB
	client         *EastMoneyClient
	cacheTTL       time.Duration
	refreshCool    time.Duration
	catalogSyncTTL time.Duration
	rateLimitCool  time.Duration

	mu              sync.RWMutex
	lastRefresh     time.Time
	lastCatalogSync time.Time
	backoffUntil    time.Time
	sf              singleflight.Group
	notifier        func(context.Context, []DetectedLimitEvent)
	baseCtx         context.Context
}

func NewService(conn *sql.DB, client *EastMoneyClient) *Service {
	return &Service{
		db:             conn,
		client:         client,
		cacheTTL:       60 * time.Minute,
		refreshCool:    2 * time.Minute,
		catalogSyncTTL: 24 * time.Hour,
		rateLimitCool:  30 * time.Minute,
	}
}

func (s *Service) SetEventNotifier(fn func(context.Context, []DetectedLimitEvent)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.notifier = fn
}

func (s *Service) notifyBatch(events []DetectedLimitEvent) {
	if len(events) == 0 {
		return
	}
	s.mu.RLock()
	notify := s.notifier
	parent := s.baseCtx
	s.mu.RUnlock()
	if parent == nil {
		parent = context.Background()
	}
	if notify != nil {
		go func() {
			ctx, cancel := context.WithTimeout(parent, 10*time.Minute)
			defer cancel()
			notify(ctx, events)
		}()
	}
}

// NextPollInterval returns a Beijing-time (UTC+8) aware polling interval:
// - Trading window (Mon-Fri, 08:00-16:00 CST): tradingInterval (default 60m)
// - Off-hours and weekends: 3 hours (or tradingInterval if larger)
func NextPollInterval(now time.Time, tradingInterval time.Duration) time.Duration {
	if tradingInterval <= 0 {
		tradingInterval = 60 * time.Minute
	}
	cst := now.In(beijingTZ)
	wd := cst.Weekday()
	hour := cst.Hour()
	isTradingWindow := wd >= time.Monday && wd <= time.Friday && hour >= 8 && hour < 16
	if isTradingWindow {
		return tradingInterval
	}
	offHours := 3 * time.Hour
	if tradingInterval > offHours {
		return tradingInterval
	}
	return offHours
}

func jitterPollInterval(base time.Duration) time.Duration {
	if base <= 0 {
		return 60 * time.Minute
	}
	// +/-10% jitter so polls never land on robotic exact clock ticks.
	spread := base / 5
	if spread <= 0 {
		return base
	}
	delta := time.Duration(mathrand.Int64N(int64(spread))) - spread/2
	return base + delta
}

func (s *Service) needsCatalogSync(maxAge time.Duration) bool {
	s.mu.RLock()
	last := s.lastCatalogSync
	s.mu.RUnlock()
	return last.IsZero() || time.Since(last) >= maxAge
}

func (s *Service) rateLimitRemaining() time.Duration {
	s.mu.RLock()
	until := s.backoffUntil
	s.mu.RUnlock()
	if until.IsZero() {
		return 0
	}
	rem := time.Until(until)
	if rem < 0 {
		return 0
	}
	return rem
}

// SyncCatalog scans EastMoney's full fund directory and inserts any missing off-exchange
// NASDAQ-100 / S&P 500 QDII funds into watchlist_funds while preserving user notes and stars.
func (s *Service) SyncCatalog(ctx context.Context) (int, error) {
	val, err, _ := s.sf.Do("sync_catalog", func() (any, error) {
		scanCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
		defer cancel()

		discovered, err := s.client.DiscoverUSIndexFunds(scanCtx)
		if err != nil {
			if errors.Is(err, ErrRateLimited) {
				s.mu.Lock()
				s.backoffUntil = time.Now().Add(s.rateLimitCool)
				s.mu.Unlock()
			}
			return 0, err
		}
		if len(discovered) == 0 {
			return 0, nil
		}

		tx, err := s.db.Begin()
		if err != nil {
			return 0, err
		}
		defer func() { _ = tx.Rollback() }()

		stmt, err := tx.Prepare(`
			INSERT INTO watchlist_funds (code, index_type, share_class, note, starred, created_at, updated_at)
			VALUES (?, ?, ?, '', 0, ?, ?)
			ON CONFLICT(code) DO UPDATE SET
				share_class = CASE
					WHEN watchlist_funds.share_class = '' OR watchlist_funds.share_class = 'OTHER' THEN excluded.share_class
					ELSE watchlist_funds.share_class
				END
		`)
		if err != nil {
			return 0, err
		}
		defer stmt.Close()

		now := time.Now().Format(time.RFC3339)
		inserted := 0
		for _, f := range discovered {
			res, err := stmt.Exec(f.Code, f.IndexType, f.ShareClass, now, now)
			if err != nil {
				return 0, err
			}
			if aff, _ := res.RowsAffected(); aff > 0 {
				inserted++
			}
		}

		if err := tx.Commit(); err != nil {
			return 0, err
		}

		s.mu.Lock()
		s.lastCatalogSync = time.Now()
		s.mu.Unlock()

		log.Printf("[funds-catalog] scanned %d NASDAQ-100/S&P 500 QDII funds (upserted=%d)", len(discovered), inserted)
		return len(discovered), nil
	})
	if err != nil {
		return 0, err
	}
	return val.(int), nil
}

func (s *Service) StartPoller(ctx context.Context, tradingInterval time.Duration) {
	if tradingInterval <= 0 {
		tradingInterval = 60 * time.Minute
	}
	s.mu.Lock()
	s.cacheTTL = tradingInterval
	s.baseCtx = ctx
	s.mu.Unlock()

	// Initial full-market discovery + gentle warm-up shortly after server boot.
	go func() {
		select {
		case <-time.After(2 * time.Second):
			if _, err := s.SyncCatalog(ctx); err != nil {
				log.Printf("[funds-poller] initial catalog sync warning: %v", err)
			}
			if _, err := s.RefreshAll(ctx, false); err != nil {
				log.Printf("[funds-poller] initial refresh warning: %v", err)
			} else {
				log.Printf("[funds-poller] initial QDII snapshot sync complete")
			}
			// Backfill static fees & tracking error only for funds missing cached metadata (30-day TTL).
			if _, err := s.BackfillStaticMeta(ctx); err != nil {
				log.Printf("[funds-poller] static meta backfill warning: %v", err)
			}
		case <-ctx.Done():
			return
		}

		for {
			wait := jitterPollInterval(NextPollInterval(time.Now(), tradingInterval))
			if rem := s.rateLimitRemaining(); rem > wait {
				wait = rem
			}
			log.Printf("[funds-poller] next scheduled QDII poll in %s", wait.Round(time.Second))

			timer := time.NewTimer(wait)
			select {
			case <-timer.C:
				didCatalog := false
				if s.needsCatalogSync(s.catalogSyncTTL) {
					if _, err := s.SyncCatalog(ctx); err != nil {
						log.Printf("[funds-poller] daily catalog sync warning: %v", err)
					} else {
						didCatalog = true
					}
				}
				if _, err := s.RefreshAll(ctx, false); err != nil {
					log.Printf("[funds-poller] periodic refresh warning: %v", err)
				}
				if didCatalog {
					if _, err := s.BackfillStaticMeta(ctx); err != nil {
						log.Printf("[funds-poller] static meta backfill warning: %v", err)
					}
				}
			case <-ctx.Done():
				timer.Stop()
				return
			}
		}
	}()
}

// GetDashboard always serves cached snapshots directly from SQLite and never triggers
// upstream scraping on public visitor requests.
func (s *Service) GetDashboard(ctx context.Context) (*DashboardPayload, error) {
	payload, err := s.buildDashboardFromDB()
	if err != nil {
		return nil, err
	}
	for i := range payload.Funds {
		payload.Funds[i].Note = ""
	}
	return payload, nil
}

func (s *Service) AdminDashboard(ctx context.Context) (*DashboardPayload, error) {
	return s.buildDashboardFromDB()
}

// AdminRefresh triggers an explicit catalog + snapshot sync for authenticated admins,
// enforcing rate-limit backoff and a server-side cooldown.
func (s *Service) AdminRefresh(ctx context.Context) (*DashboardPayload, bool, error) {
	if rem := s.rateLimitRemaining(); rem > 0 {
		return nil, false, fmt.Errorf("上游接口当前处于限流冷却期，请 %d 分钟后再试: %w", int(rem.Minutes())+1, ErrRateLimited)
	}

	s.mu.RLock()
	last := s.lastRefresh
	s.mu.RUnlock()

	if !last.IsZero() && time.Since(last) < s.refreshCool {
		payload, err := s.buildDashboardFromDB()
		return payload, true, err
	}

	if _, err := s.RefreshAll(ctx, true); err != nil {
		if errors.Is(err, ErrRateLimited) {
			return nil, false, fmt.Errorf("东方财富接口触发临时限流，已自动熔断保护并保留现有数据，请稍后再试: %w", ErrRateLimited)
		}
		return nil, false, err
	}

	payload, err := s.buildDashboardFromDB()
	return payload, false, err
}

func (s *Service) RefreshAll(ctx context.Context, syncCatalogIfStale bool) (int, error) {
	if rem := s.rateLimitRemaining(); rem > 0 {
		return 0, fmt.Errorf("%w: backoff active for %s", ErrRateLimited, rem.Round(time.Second))
	}

	if syncCatalogIfStale && s.needsCatalogSync(6*time.Hour) {
		if _, err := s.SyncCatalog(ctx); err != nil {
			if errors.Is(err, ErrRateLimited) || ctx.Err() != nil {
				return 0, err
			}
			log.Printf("[funds] on-demand catalog sync warning: %v", err)
		}
	}
	val, err, _ := s.sf.Do("refresh_all", func() (any, error) {
		entries, err := s.listWatchlist()
		if err != nil {
			return 0, err
		}
		if len(entries) == 0 {
			s.mu.Lock()
			s.lastRefresh = time.Now()
			s.mu.Unlock()
			return 0, nil
		}

		codes := make([]string, len(entries))
		byCode := make(map[string]WatchlistEntry, len(entries))
		for i, e := range entries {
			byCode[e.Code] = e
			codes[i] = e.Code
		}

		fetchCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
		defer cancel()

		snaps, errs := s.client.FetchBatch(fetchCtx, codes, defaultBatchConcurrency)

		// Fetch announcement-verified direct-channel limits BEFORE saving snapshots so
		// undisclosed non-Tiantian shares (e.g. D class) reconcile atomically without event jitter.
		directCtx, directCancel := context.WithTimeout(ctx, 15*time.Second)
		directLimits, dErr := s.client.FetchDirectLimits(directCtx)
		directCancel()
		if dErr != nil {
			log.Printf("[funds] direct limits sync warning (keeping cached values): %v", dErr)
		} else if len(directLimits) > 0 {
			log.Printf("[funds] synced %d direct-channel limits from anxinletech", len(directLimits))
		}

		// Decide once for the whole batch so bootstrap stays quiet after the first insert.
		var count int
		if err := s.db.QueryRow("SELECT COUNT(*) FROM fund_snapshots").Scan(&count); err != nil {
			return 0, fmt.Errorf("count fund snapshots: %w", err)
		}
		hadExistingSnapshots := count > 0
		var detected []DetectedLimitEvent
		// A later failure must not discard events already committed by this refresh.
		defer func() { s.notifyBatch(detected) }()
		updated := 0
		for _, snap := range snaps {
			if dLim, ok := directLimits[snap.Code]; ok {
				ReconcileDirectLimit(snap, dLim)
			}
			ev, err := s.saveSnapshotAndDetectEventWithOptions(snap, hadExistingSnapshots)
			if err != nil {
				return updated, fmt.Errorf("save snapshot %s: %w", snap.Code, err)
			}
			if ev != nil {
				e := byCode[snap.Code]
				detected = append(detected, DetectedLimitEvent{LimitEvent: *ev, IndexType: e.IndexType, ShareClass: e.ShareClass, RawStatus: snap.RawStatus})
			}
			updated++
		}

		if HasRateLimitError(errs) {
			s.mu.Lock()
			s.backoffUntil = time.Now().Add(s.rateLimitCool)
			s.mu.Unlock()
			log.Printf("[funds] rate-limit encountered (updated=%d/%d); entering %s backoff", updated, len(codes), s.rateLimitCool)
			return updated, ErrRateLimited
		}

		if updated > 0 || len(errs) == 0 {
			s.mu.Lock()
			s.lastRefresh = time.Now()
			s.mu.Unlock()
		}

		if len(errs) > 0 && updated == 0 {
			return 0, fmt.Errorf("failed fetching %d funds", len(errs))
		}
		return updated, nil
	})
	if err != nil {
		return 0, err
	}
	return val.(int), nil
}

// BackfillStaticMeta fetches management/custody/sales fee rates and annualized tracking error
// ONLY for funds whose cached metadata is missing or older than 30 days.
func (s *Service) BackfillStaticMeta(ctx context.Context) (int, error) {
	if rem := s.rateLimitRemaining(); rem > 0 {
		return 0, fmt.Errorf("%w: backoff active", ErrRateLimited)
	}

	val, err, _ := s.sf.Do("backfill_meta", func() (any, error) {
		cutoff := time.Now().Add(-30 * 24 * time.Hour).Format(time.RFC3339)
		rows, err := s.db.Query(`
			SELECT s.code
			FROM fund_snapshots s
			INNER JOIN watchlist_funds w ON w.code = s.code
			WHERE w.hidden = 0 AND (s.meta_fetched_at = '' OR s.meta_fetched_at < ?)
		`, cutoff)
		if err != nil {
			return 0, err
		}
		defer rows.Close()

		var codes []string
		for rows.Next() {
			var c string
			if err := rows.Scan(&c); err == nil {
				codes = append(codes, c)
			}
		}
		if err := rows.Close(); err != nil {
			return 0, err
		}
		if len(codes) == 0 {
			return 0, nil
		}

		metaCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
		defer cancel()

		metas, errs := s.client.FetchStaticMetaBatch(metaCtx, codes)
		updated := 0
		for _, m := range metas {
			_, err := s.db.Exec(`
				UPDATE fund_snapshots
				SET management_fee = ?, custody_fee = ?, sales_service_fee = ?, tracking_error = ?, meta_fetched_at = ?
				WHERE code = ?
			`, m.ManagementFee, m.CustodyFee, m.SalesServiceFee, nullFloat(m.TrackingError), m.FetchedAt, m.Code)
			if err != nil {
				log.Printf("[funds-meta] update %s error: %v", m.Code, err)
				continue
			}
			updated++
		}

		if HasRateLimitError(errs) {
			s.mu.Lock()
			s.backoffUntil = time.Now().Add(s.rateLimitCool)
			s.mu.Unlock()
			log.Printf("[funds-meta] rate-limit hit during backfill (updated=%d/%d); entering cooldown", updated, len(codes))
			return updated, ErrRateLimited
		}

		log.Printf("[funds-meta] static metadata backfill finished (updated=%d/%d)", updated, len(codes))
		return updated, nil
	})
	if err != nil {
		return 0, err
	}
	return val.(int), nil
}

type AddFundInput struct {
	Code       string `json:"code"`
	IndexType  string `json:"indexType"`
	ShareClass string `json:"shareClass"`
	Note       string `json:"note"`
	Starred    bool   `json:"starred"`
}

func (s *Service) AddFund(ctx context.Context, in AddFundInput) (*FundItem, error) {
	code := strings.TrimSpace(in.Code)
	if !fundCodeRegex.MatchString(code) {
		return nil, errors.New("基金代码必须为 6 位数字")
	}

	snap, err := s.client.FetchOne(ctx, code)
	if err != nil {
		return nil, fmt.Errorf("未能从天天基金查询到代码 %s 的信息: %w", code, err)
	}

	autoIndex, autoShare := DetectIndexAndShare(snap.Name)
	indexType := strings.TrimSpace(in.IndexType)
	if indexType == "" || indexType == "auto" {
		indexType = autoIndex
	}
	shareClass := strings.TrimSpace(in.ShareClass)
	if shareClass == "" || shareClass == "auto" {
		shareClass = autoShare
	}

	now := time.Now().Format(time.RFC3339)
	starredInt := 0
	if in.Starred {
		starredInt = 1
	}

	_, err = s.db.Exec(`
		INSERT INTO watchlist_funds (code, index_type, share_class, note, starred, created_at, updated_at, hidden)
		VALUES (?, ?, ?, ?, ?, ?, ?, 0)
		ON CONFLICT(code) DO UPDATE SET
			hidden = 0,
			index_type = excluded.index_type,
			share_class = excluded.share_class,
			note = excluded.note,
			starred = excluded.starred,
			updated_at = excluded.updated_at
	`, code, indexType, shareClass, strings.TrimSpace(in.Note), starredInt, now, now)
	if err != nil {
		return nil, err
	}

	if _, err := s.saveSnapshotAndDetectEventWithOptions(snap, true); err != nil {
		return nil, err
	}
	go func() {
		_, _ = s.BackfillStaticMeta(context.Background())
	}()

	return &FundItem{
		WatchlistEntry: WatchlistEntry{
			Code:       code,
			IndexType:  indexType,
			ShareClass: shareClass,
			Note:       strings.TrimSpace(in.Note),
			Starred:    in.Starred,
			CreatedAt:  now,
			UpdatedAt:  now,
		},
		Name:                snap.Name,
		Company:             snap.Company,
		Manager:             snap.Manager,
		Status:              snap.Status,
		RawStatus:           snap.RawStatus,
		StatusRemark:        snap.StatusRemark,
		EffectiveDailyLimit: snap.EffectiveDailyLimit,
		MinSubscribe:        snap.MinSubscribe,
		FeeRate:             snap.FeeRate,
		Nav:                 snap.Nav,
		NavDate:             snap.NavDate,
		DailyChange:         snap.DailyChange,
		Return1M:            snap.Return1M,
		Return6M:            snap.Return6M,
		Return1Y:            snap.Return1Y,
		Return3Y:            snap.Return3Y,
		ReturnYTD:           snap.ReturnYTD,
		ReturnSince:         snap.ReturnSince,
		InceptionDate:       snap.InceptionDate,
		FundSize:            snap.FundSize,
		FundSizeDate:        snap.FundSizeDate,
		History:             []LimitEvent{},
		FetchedAt:           snap.FetchedAt,
	}, nil
}

type UpdateFundInput struct {
	IndexType  *string `json:"indexType"`
	ShareClass *string `json:"shareClass"`
	Note       *string `json:"note"`
	Starred    *bool   `json:"starred"`
}

func (s *Service) UpdateFund(code string, in UpdateFundInput) error {
	if !fundCodeRegex.MatchString(code) {
		return errors.New("无效基金代码")
	}

	var cur WatchlistEntry
	var starredInt int
	err := s.db.QueryRow(`
		SELECT code, index_type, share_class, note, starred FROM watchlist_funds WHERE code = ? AND hidden = 0
	`, code).Scan(&cur.Code, &cur.IndexType, &cur.ShareClass, &cur.Note, &starredInt)
	if errors.Is(err, sql.ErrNoRows) {
		return sql.ErrNoRows
	}
	if err != nil {
		return err
	}
	cur.Starred = starredInt == 1

	if in.IndexType != nil && *in.IndexType != "" {
		cur.IndexType = *in.IndexType
	}
	if in.ShareClass != nil && *in.ShareClass != "" {
		cur.ShareClass = *in.ShareClass
	}
	if in.Note != nil {
		cur.Note = strings.TrimSpace(*in.Note)
	}
	if in.Starred != nil {
		cur.Starred = *in.Starred
	}

	newStarred := 0
	if cur.Starred {
		newStarred = 1
	}

	res, err := s.db.Exec(`
		UPDATE watchlist_funds
		SET index_type = ?, share_class = ?, note = ?, starred = ?, updated_at = ?
		WHERE code = ? AND hidden = 0
	`, cur.IndexType, cur.ShareClass, cur.Note, newStarred, time.Now().Format(time.RFC3339), code)
	return checkFundUpdate(res, err)
}

func (s *Service) DeleteFund(code string) error {
	if !fundCodeRegex.MatchString(code) {
		return sql.ErrNoRows
	}
	return checkFundUpdate(s.db.Exec(`
		UPDATE watchlist_funds SET hidden = 1, updated_at = ? WHERE code = ? AND hidden = 0
	`, time.Now().Format(time.RFC3339), code))
}

func checkFundUpdate(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	aff, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if aff == 0 {
		return sql.ErrNoRows
	}
	return nil
}

func (s *Service) ListEvents(limit int) ([]LimitEvent, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	rows, err := s.db.Query(`
		SELECT id, code, fund_name, prev_status, new_status, prev_limit, new_limit, change_type, detected_at, limit_channel
		FROM fund_limit_events
		WHERE code IN (SELECT code FROM watchlist_funds WHERE hidden = 0)
		ORDER BY id DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	events := make([]LimitEvent, 0)
	for rows.Next() {
		var ev LimitEvent
		var prevLimit, newLimit sql.NullFloat64
		if err := rows.Scan(
			&ev.ID, &ev.Code, &ev.FundName, &ev.PrevStatus, &ev.NewStatus,
			&prevLimit, &newLimit, &ev.ChangeType, &ev.DetectedAt, &ev.LimitChannel,
		); err != nil {
			return nil, err
		}
		if prevLimit.Valid {
			v := prevLimit.Float64
			ev.PrevLimit = &v
		}
		if newLimit.Valid {
			v := newLimit.Float64
			ev.NewLimit = &v
		}
		events = append(events, ev)
	}
	return events, rows.Err()
}

func (s *Service) listWatchlist() ([]WatchlistEntry, error) {
	rows, err := s.db.Query(`
		SELECT code, index_type, share_class, note, starred, created_at, updated_at
		FROM watchlist_funds WHERE hidden = 0
		ORDER BY starred DESC, created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []WatchlistEntry
	for rows.Next() {
		var e WatchlistEntry
		var st int
		if err := rows.Scan(&e.Code, &e.IndexType, &e.ShareClass, &e.Note, &st, &e.CreatedAt, &e.UpdatedAt); err != nil {
			return nil, err
		}
		e.Starred = st == 1
		list = append(list, e)
	}
	return list, rows.Err()
}

func (s *Service) saveSnapshotAndDetectEvent(snap *Snapshot) error {
	_, err := s.saveSnapshotAndDetectEventWithOptions(snap, false)
	return err
}

func (s *Service) saveSnapshotAndDetectEventWithOptions(snap *Snapshot, recordAdded bool) (*LimitEvent, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var prevStatus string
	var prevLimit, prevDirect *float64
	err = tx.QueryRow(`
		SELECT status, effective_daily_limit, direct_daily_limit FROM fund_snapshots WHERE code = ?
	`, snap.Code).Scan(&prevStatus, &prevLimit, &prevDirect)

	var changeType, channel string
	var changed bool
	// If this refresh missed direct-channel limits (e.g. upstream timeout),
	// still reconcile against the cached direct limit so undisclosed shares do not flap.
	if err == nil && snap.DirectDailyLimit == nil && prevDirect != nil {
		ReconcileDirectLimit(snap, prevDirect)
	}
	newLimit := snap.EffectiveDailyLimit
	switch {
	case err == nil:
		// Record at most one event per snapshot, prioritizing agency changes.
		changeType, changed = ClassifyLimitChange(prevStatus, prevLimit, snap.Status, newLimit)
		if !changed {
			prevLimit, newLimit = prevDirect, snap.DirectDailyLimit
			changeType, changed = ClassifyDirectLimitChange(prevLimit, newLimit)
		}
	case !errors.Is(err, sql.ErrNoRows):
		return nil, err
	case recordAdded:
		var shareClass string
		if err := tx.QueryRow("SELECT share_class FROM watchlist_funds WHERE code = ?", snap.Code).Scan(&shareClass); err != nil {
			return nil, err
		}
		if shareClass != "USD" && !strings.Contains(snap.RawStatus, "封闭") {
			changeType, changed = "added", true
			channel = "agency"
			if snap.Status == StatusLimited && newLimit == nil && snap.DirectDailyLimit != nil && *snap.DirectDailyLimit > 0 {
				channel = "direct"
				newLimit = snap.DirectDailyLimit
			}
		}
	}

	var event *LimitEvent
	if changed {
		res, err := tx.Exec(`
			INSERT INTO fund_limit_events (code, fund_name, prev_status, new_status, prev_limit, new_limit, change_type, detected_at, limit_channel)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, snap.Code, snap.Name, prevStatus, snap.Status, nullFloat(prevLimit), nullFloat(newLimit), changeType, snap.FetchedAt, channel)
		if err != nil {
			return nil, err
		}
		id, err := res.LastInsertId()
		if err != nil {
			return nil, err
		}
		event = &LimitEvent{ID: id, Code: snap.Code, FundName: snap.Name, PrevStatus: prevStatus, NewStatus: snap.Status,
			PrevLimit: prevLimit, NewLimit: newLimit, ChangeType: changeType, DetectedAt: snap.FetchedAt, LimitChannel: channel}
	}

	_, err = tx.Exec(`
		INSERT INTO fund_snapshots (
			code, name, company, manager, status, raw_status, status_remark,
			effective_daily_limit, direct_daily_limit, min_subscribe, fee_rate, nav, nav_date,
			daily_change, return_1m, return_6m, return_1y, return_3y, return_ytd, return_since,
			inception_date, fund_size, fund_size_date, fetched_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(code) DO UPDATE SET
			name = excluded.name,
			company = excluded.company,
			manager = excluded.manager,
			status = excluded.status,
			raw_status = excluded.raw_status,
			status_remark = excluded.status_remark,
			effective_daily_limit = excluded.effective_daily_limit,
			direct_daily_limit = COALESCE(excluded.direct_daily_limit, fund_snapshots.direct_daily_limit),
			min_subscribe = excluded.min_subscribe,
			fee_rate = excluded.fee_rate,
			nav = excluded.nav,
			nav_date = excluded.nav_date,
			daily_change = excluded.daily_change,
			return_1m = excluded.return_1m,
			return_6m = excluded.return_6m,
			return_1y = excluded.return_1y,
			return_3y = excluded.return_3y,
			return_ytd = excluded.return_ytd,
			return_since = excluded.return_since,
			inception_date = excluded.inception_date,
			fund_size = excluded.fund_size,
			fund_size_date = excluded.fund_size_date,
			fetched_at = excluded.fetched_at
	`,
		snap.Code, snap.Name, snap.Company, snap.Manager, snap.Status, snap.RawStatus, snap.StatusRemark,
		nullFloat(snap.EffectiveDailyLimit), nullFloat(snap.DirectDailyLimit), nullFloat(snap.MinSubscribe), snap.FeeRate,
		nullFloat(snap.Nav), snap.NavDate, nullFloat(snap.DailyChange),
		nullFloat(snap.Return1M), nullFloat(snap.Return6M), nullFloat(snap.Return1Y),
		nullFloat(snap.Return3Y), nullFloat(snap.ReturnYTD), nullFloat(snap.ReturnSince),
		snap.InceptionDate, nullFloat(snap.FundSize), snap.FundSizeDate, snap.FetchedAt,
	)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return event, nil
}

func (s *Service) loadHistoryByCode(perFundLimit int) map[string][]LimitEvent {
	out := make(map[string][]LimitEvent)
	rows, err := s.db.Query(`
		SELECT id, code, fund_name, prev_status, new_status, prev_limit, new_limit, change_type, detected_at, limit_channel
		FROM (
			SELECT *, ROW_NUMBER() OVER (PARTITION BY code ORDER BY id DESC) AS rn
			FROM fund_limit_events
		)
		WHERE rn <= ?
		ORDER BY id DESC
	`, perFundLimit)
	if err != nil {
		return out
	}
	defer rows.Close()

	for rows.Next() {
		var ev LimitEvent
		var prevLimit, newLimit sql.NullFloat64
		if err := rows.Scan(
			&ev.ID, &ev.Code, &ev.FundName, &ev.PrevStatus, &ev.NewStatus,
			&prevLimit, &newLimit, &ev.ChangeType, &ev.DetectedAt, &ev.LimitChannel,
		); err != nil {
			continue
		}
		if prevLimit.Valid {
			v := prevLimit.Float64
			ev.PrevLimit = &v
		}
		if newLimit.Valid {
			v := newLimit.Float64
			ev.NewLimit = &v
		}
		out[ev.Code] = append(out[ev.Code], ev)
	}
	return out
}

func (s *Service) buildDashboardFromDB() (*DashboardPayload, error) {
	// Query history BEFORE opening the main rows cursor because sqlite uses SetMaxOpenConns(1).
	historyMap := s.loadHistoryByCode(10)

	rows, err := s.db.Query(`
		SELECT
			w.code, w.index_type, w.share_class, w.note, w.starred, w.created_at, w.updated_at,
			s.name, s.company, s.manager, s.status, s.raw_status, s.status_remark,
			s.effective_daily_limit, s.direct_daily_limit, s.min_subscribe, s.fee_rate, s.nav, s.nav_date,
			s.daily_change, s.return_1m, s.return_6m, s.return_1y, s.return_3y, s.return_ytd, s.return_since,
			s.inception_date, s.fund_size, s.fund_size_date,
			s.management_fee, s.custody_fee, s.sales_service_fee, s.tracking_error,
			s.fetched_at
		FROM watchlist_funds w
		LEFT JOIN fund_snapshots s ON w.code = s.code
		WHERE w.hidden = 0
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]FundItem, 0)
	latestFetched := ""
	staleCutoff := time.Now().Add(-4 * time.Hour)

	for rows.Next() {
		var item FundItem
		var starredInt int
		var name, company, manager, status, rawStatus, remark, feeRate, navDate, inceptionDate, fundSizeDate, mgmtFee, custodyFee, salesFee, fetchedAt sql.NullString
		var effLimit, directLimit, minSub, nav, dailyChg, r1m, r6m, r1y, r3y, rYtd, rSince, fundSize, trackErr sql.NullFloat64

		if err := rows.Scan(
			&item.Code, &item.IndexType, &item.ShareClass, &item.Note, &starredInt, &item.CreatedAt, &item.UpdatedAt,
			&name, &company, &manager, &status, &rawStatus, &remark,
			&effLimit, &directLimit, &minSub, &feeRate, &nav, &navDate,
			&dailyChg, &r1m, &r6m, &r1y, &r3y, &rYtd, &rSince,
			&inceptionDate, &fundSize, &fundSizeDate,
			&mgmtFee, &custodyFee, &salesFee, &trackErr,
			&fetchedAt,
		); err != nil {
			return nil, err
		}

		item.Starred = starredInt == 1
		item.Name = name.String
		if item.Name == "" {
			item.Name = "基金 " + item.Code
		}
		item.Company = company.String
		item.Manager = manager.String
		item.Status = status.String
		if item.Status == "" {
			item.Status = StatusPending
			item.Stale = true
		}
		item.RawStatus = rawStatus.String
		item.StatusRemark = remark.String
		item.EffectiveDailyLimit = toFloatPtr(effLimit)
		item.DirectDailyLimit = toFloatPtr(directLimit)
		item.MinSubscribe = toFloatPtr(minSub)
		item.FeeRate = feeRate.String
		item.Nav = toFloatPtr(nav)
		item.NavDate = navDate.String
		item.DailyChange = toFloatPtr(dailyChg)
		item.Return1M = toFloatPtr(r1m)
		item.Return6M = toFloatPtr(r6m)
		item.Return1Y = toFloatPtr(r1y)
		item.Return3Y = toFloatPtr(r3y)
		item.ReturnYTD = toFloatPtr(rYtd)
		item.ReturnSince = toFloatPtr(rSince)
		item.InceptionDate = inceptionDate.String
		item.FundSize = toFloatPtr(fundSize)
		item.FundSizeDate = fundSizeDate.String
		item.ManagementFee = mgmtFee.String
		item.CustodyFee = custodyFee.String
		item.SalesServiceFee = salesFee.String
		item.TrackingError = toFloatPtr(trackErr)
		if hist, ok := historyMap[item.Code]; ok {
			item.History = hist
		} else {
			item.History = []LimitEvent{}
		}
		item.FetchedAt = fetchedAt.String

		if fetchedAt.String != "" {
			if fetchedAt.String > latestFetched {
				latestFetched = fetchedAt.String
			}
			if t, err := time.Parse(time.RFC3339, fetchedAt.String); err == nil && t.Before(staleCutoff) {
				item.Stale = true
			}
		}

		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	_ = rows.Close()

	// Default ordering: purchasable highest agency limit first, then direct limit, then starred, then code.
	sort.Slice(items, func(i, j int) bool {
		ri, rj := statusRank(items[i]), statusRank(items[j])
		if ri != rj {
			return ri > rj
		}
		li, lj := limitSortValue(items[i]), limitSortValue(items[j])
		if li != lj {
			return li > lj
		}
		di, dj := directSortValue(items[i]), directSortValue(items[j])
		if di != dj {
			return di > dj
		}
		if items[i].Starred != items[j].Starred {
			return items[i].Starred
		}
		return items[i].Code < items[j].Code
	})

	summary := ComputeSummary(items, latestFetched, int(s.cacheTTL.Seconds()))
	events, err := s.ListEvents(20)
	if err != nil {
		return nil, err
	}

	return &DashboardPayload{
		Funds:   items,
		Summary: summary,
		Events:  events,
	}, nil
}

// IsStandardDisplayFund matches the standard domestic CNY QDII monitor scope:
// excludes USD shares, closed-period shares, and undisclosed non-buyable shares
// (where neither agency nor direct channel has a positive daily limit).
func IsStandardDisplayFund(f FundItem) bool {
	if f.ShareClass == "USD" {
		return false
	}
	if strings.Contains(f.RawStatus, "封闭") {
		return false
	}
	if f.Status == StatusPending || f.Status == StatusSuspended || f.Status == StatusOpen {
		return true
	}
	hasAgency := f.EffectiveDailyLimit != nil && *f.EffectiveDailyLimit > 0
	hasDirect := f.DirectDailyLimit != nil && *f.DirectDailyLimit > 0
	return hasAgency || hasDirect
}

func ComputeSummary(items []FundItem, lastUpdated string, cacheTTLSeconds int) SummaryStats {
	stats := SummaryStats{
		LastUpdated:     lastUpdated,
		CacheTTLSeconds: cacheTTLSeconds,
	}

	for _, f := range items {
		if !IsStandardDisplayFund(f) {
			continue
		}
		stats.TotalFunds++
		isPurchasable := f.Status == StatusOpen || f.Status == StatusLimited
		switch f.Status {
		case StatusOpen:
			stats.OpenCount++
			stats.PurchasableCount++
			stats.HasUnlimited = true
		case StatusLimited:
			stats.LimitedCount++
			stats.PurchasableCount++
			agency := 0.0
			if f.EffectiveDailyLimit != nil && *f.EffectiveDailyLimit > 0 {
				agency = *f.EffectiveDailyLimit
				stats.TotalDailyQuota += agency
			}
			direct := 0.0
			if f.DirectDailyLimit != nil && *f.DirectDailyLimit > 0 {
				if *f.DirectDailyLimit >= unlimitedThreshold {
					stats.HasUnlimited = true
				} else {
					direct = *f.DirectDailyLimit
				}
			}
			if direct > agency {
				stats.TotalDirectQuota += direct
			} else {
				stats.TotalDirectQuota += agency
			}
		case StatusPending:
			stats.PendingCount++
		case StatusSuspended:
			stats.SuspendedCount++
		}

		switch f.IndexType {
		case "nasdaq100":
			stats.NasdaqTotal++
			if isPurchasable {
				stats.NasdaqPurchasable++
			}
		case "sp500":
			stats.SP500Total++
			if isPurchasable {
				stats.SP500Purchasable++
			}
		}
	}

	return stats
}

func statusRank(f FundItem) int {
	switch f.Status {
	case StatusOpen:
		return 3
	case StatusLimited:
		return 2
	default:
		return 1
	}
}

func limitSortValue(f FundItem) float64 {
	if f.Status == StatusOpen {
		return 1e15
	}
	if f.Status == StatusLimited && f.EffectiveDailyLimit != nil {
		return *f.EffectiveDailyLimit
	}
	return 0
}

func directSortValue(f FundItem) float64 {
	if f.Status == StatusOpen {
		return 1e15
	}
	if f.Status == StatusLimited && f.DirectDailyLimit != nil {
		return *f.DirectDailyLimit
	}
	return 0
}

func nullFloat(v *float64) any {
	if v == nil {
		return nil
	}
	return *v
}

func toFloatPtr(n sql.NullFloat64) *float64 {
	if !n.Valid {
		return nil
	}
	v := n.Float64
	return &v
}
