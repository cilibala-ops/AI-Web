package etf

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"sort"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/sync/errgroup"
	"golang.org/x/sync/singleflight"

	"observatory/internal/cache"
)

const (
	configDBKey        = "etf_config_v1"
	liveCooldown       = 15 * time.Second
	perIPLiveCooldown  = 10 * time.Second
	liveBudget         = 1900 * time.Millisecond
	startupDelay       = 6 * time.Second
	intradayInterval   = 45 * time.Second
	scheduleCheckTick  = 15 * time.Minute
	maxSyncLogs        = 100
	maxShareDates      = 400
	defaultSSEBackfill = 60
)

type Service struct {
	db       *sql.DB
	upstream Upstream
	nowFn    func() time.Time

	mu              sync.RWMutex
	cfg             Config
	quotes          map[string]Quote
	baselines       map[string]Baseline
	shareRows       []DailyShareRow
	dashboard       *PublicDashboard
	lastLiveAt      time.Time
	lastBaselineAt  string
	lastShareSyncAt string
	lastError       string
	postCloseDone   string // "YYYY-MM-DD" once >=15:20 sync succeeded
	eveningDone     string // "YYYY-MM-DD" once >=18:30 SSE sync succeeded

	revision  atomic.Uint64
	sf        singleflight.Group
	ipLimiter *cache.LRU[struct{}]
}

func NewService(conn *sql.DB, upstream Upstream) *Service {
	if upstream == nil {
		upstream = NewHTTPUpstream()
	}
	s := &Service{
		db:        conn,
		upstream:  upstream,
		nowFn:     time.Now,
		cfg:       DefaultConfig(),
		quotes:    make(map[string]Quote),
		baselines: make(map[string]Baseline),
		ipLimiter: cache.New[struct{}](2048),
	}
	if err := s.loadFromDB(); err != nil {
		log.Printf("etf load from db: %v", err)
	}
	s.rebuildLocked()
	return s
}

func (s *Service) Revision() uint64 {
	return s.revision.Load()
}

func (s *Service) loadFromDB() error {
	// 1. Load or seed config.
	var rawCfg string
	err := s.db.QueryRow(`SELECT value_json FROM etf_config WHERE key = ?`, configDBKey).Scan(&rawCfg)
	if errors.Is(err, sql.ErrNoRows) {
		def := DefaultConfig()
		if b, mErr := json.Marshal(def); mErr == nil {
			_, _ = s.db.Exec(
				`INSERT OR REPLACE INTO etf_config (key, value_json, updated_at) VALUES (?, ?, ?)`,
				configDBKey, string(b), s.nowFn().UTC().Format(time.RFC3339),
			)
		}
		s.cfg = def
	} else if err != nil {
		return err
	} else {
		var parsed Config
		if json.Unmarshal([]byte(rawCfg), &parsed) == nil {
			norm := NormalizeConfig(parsed)
			if ValidateConfig(norm) == nil {
				s.cfg = norm
			}
		}
	}

	// 2. Load persisted baselines.
	bRows, err := s.db.Query(`SELECT code, payload_json, updated_at FROM etf_baselines`)
	if err != nil {
		return err
	}
	defer bRows.Close()
	for bRows.Next() {
		var code, payload, updatedAt string
		if err := bRows.Scan(&code, &payload, &updatedAt); err != nil {
			continue
		}
		var b Baseline
		if json.Unmarshal([]byte(payload), &b) == nil {
			b.Code = code
			if b.UpdatedAt == "" {
				b.UpdatedAt = updatedAt
			}
			s.baselines[code] = b
			if b.UpdatedAt > s.lastBaselineAt {
				s.lastBaselineAt = b.UpdatedAt
			}
		}
	}
	if err := bRows.Err(); err != nil {
		return err
	}

	// 3. Load persisted daily shares (last maxShareDates trade dates).
	if err := s.reloadShareRowsLocked(); err != nil {
		return err
	}

	// 4. Hydrate last quotes from the latest share/baseline rows so startup has immediate display data.
	latestByCode := make(map[string]DailyShareRow)
	for _, r := range s.shareRows {
		if prev, ok := latestByCode[r.Code]; !ok || r.TradeDate >= prev.TradeDate {
			latestByCode[r.Code] = r
		}
	}
	for _, it := range s.cfg.Items {
		if r, ok := latestByCode[it.Code]; ok && r.ClosePrice > 0 {
			s.quotes[it.Symbol()] = Quote{
				Symbol:      it.Symbol(),
				Code:        it.Code,
				Market:      it.Market,
				Price:       r.ClosePrice,
				PrevClose:   r.ClosePrice,
				TurnoverYi:  r.TurnoverYi,
				SharesYi:    r.SharesYi,
				MarketCapYi: r.ClosePrice * r.SharesYi,
				TradeDate:   r.TradeDate,
				QuoteTime:   r.TradeDate,
			}
		}
	}
	return nil
}

func (s *Service) reloadShareRowsLocked() error {
	rows, err := s.db.Query(`
		SELECT code, trade_date, shares_yi, close_price, turnover_yi, source, updated_at
		FROM etf_daily_shares
		WHERE trade_date >= COALESCE((
			SELECT trade_date FROM (
				SELECT DISTINCT trade_date FROM etf_daily_shares ORDER BY trade_date DESC LIMIT ?
			) ORDER BY trade_date ASC LIMIT 1
		), '')
		ORDER BY trade_date ASC, code ASC
	`, maxShareDates)
	if err != nil {
		return err
	}
	defer rows.Close()

	out := make([]DailyShareRow, 0, 1024)
	latestShareUpdated := ""
	for rows.Next() {
		var r DailyShareRow
		if err := rows.Scan(&r.Code, &r.TradeDate, &r.SharesYi, &r.ClosePrice, &r.TurnoverYi, &r.Source, &r.UpdatedAt); err != nil {
			continue
		}
		out = append(out, r)
		if r.UpdatedAt > latestShareUpdated {
			latestShareUpdated = r.UpdatedAt
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	s.shareRows = out
	if latestShareUpdated != "" {
		s.lastShareSyncAt = latestShareUpdated
	}
	return nil
}

func (s *Service) rebuildLocked() {
	now := s.nowFn()
	enabledCount := 0
	baselineCount := 0
	quoteCount := 0
	baselineDate := ""
	for _, it := range s.cfg.Items {
		if !it.Enabled {
			continue
		}
		enabledCount++
		if b, ok := s.baselines[it.Code]; ok && b.Avg20TurnoverYi > 0 {
			baselineCount++
			if b.BaselineDate > baselineDate {
				baselineDate = b.BaselineDate
			}
		}
		if q, ok := s.quotes[it.Symbol()]; ok && q.Price > 0 {
			quoteCount++
		}
	}

	status := "pending"
	if baselineCount > 0 && quoteCount > 0 {
		if baselineCount >= enabledCount && quoteCount >= enabledCount {
			status = "ok"
		} else {
			status = "partial"
		}
	} else if quoteCount > 0 {
		status = "partial"
	}

	lastLiveStr := ""
	if !s.lastLiveAt.IsZero() {
		lastLiveStr = s.lastLiveAt.UTC().Format(time.RFC3339)
	}
	health := SyncHealthDTO{
		Status:          status,
		BaselineDate:    baselineDate,
		BaselineCount:   baselineCount,
		QuoteCount:      quoteCount,
		LastLiveAt:      lastLiveStr,
		LastBaselineAt:  s.lastBaselineAt,
		LastShareSyncAt: s.lastShareSyncAt,
		HasWarning:      s.lastError != "",
	}
	s.dashboard = ComputeDashboard(s.cfg, s.quotes, s.baselines, s.shareRows, now, health, s.cooldownRemainingLocked(now))
	s.revision.Add(1)
}

func (s *Service) cooldownRemainingLocked(now time.Time) int {
	if s.lastLiveAt.IsZero() {
		return 0
	}
	rem := liveCooldown - now.Sub(s.lastLiveAt)
	if rem <= 0 {
		return 0
	}
	return int((rem + time.Second - 1) / time.Second)
}

// GetPublicDashboard returns a cloned, read-only public snapshot without touching SQLite.
func (s *Service) GetPublicDashboard() *PublicDashboard {
	s.mu.RLock()
	dash := s.dashboard
	rem := s.cooldownRemainingLocked(s.nowFn())
	s.mu.RUnlock()
	out := clonePublicDashboard(dash)
	if out != nil {
		out.CooldownRemaining = rem
	}
	return out
}

// Start launches the background intraday quote poller and post-close baseline/share scheduler.
func (s *Service) Start(ctx context.Context) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)

		startupTimer := time.NewTimer(startupDelay)
		defer startupTimer.Stop()
		select {
		case <-ctx.Done():
			return
		case <-startupTimer.C:
			s.syncOnStartupIfNeeded(ctx)
		}

		liveTicker := time.NewTicker(intradayInterval)
		schedTicker := time.NewTicker(scheduleCheckTick)
		defer liveTicker.Stop()
		defer schedTicker.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-liveTicker.C:
				nowBJ := bjNow(s.nowFn())
				wd := nowBJ.Weekday()
				hm := nowBJ.Hour()*60 + nowBJ.Minute()
				isSession := wd >= time.Monday && wd <= time.Friday &&
					((hm >= 9*60+25 && hm <= 11*60+35) || (hm >= 13*60 && hm <= 15*60+5))
				if isSession {
					if _, err := s.syncLiveQuotes(ctx, "intraday", 8*time.Second); err != nil && ctx.Err() == nil {
						log.Printf("etf intraday live quote sync: %v", err)
					}
				}
			case <-schedTicker.C:
				s.maybeRunPostClose(ctx)
			}
		}
	}()
	return done
}

func (s *Service) syncOnStartupIfNeeded(ctx context.Context) {
	now := s.nowFn()
	s.mu.RLock()
	needBaseline := len(s.baselines) < len(s.enabledItemsLocked())
	if !needBaseline && s.lastBaselineAt != "" {
		if t, err := time.Parse(time.RFC3339, s.lastBaselineAt); err != nil || now.Sub(t) > 16*time.Hour {
			needBaseline = true
		}
	}
	needBackfill := s.countDistinctSSEDatesLocked() < 10
	needQuotes := len(s.quotes) < len(s.enabledItemsLocked()) || s.lastLiveAt.IsZero()
	s.mu.RUnlock()

	if needBaseline {
		if err := s.SyncBaseline(ctx, "startup"); err != nil && ctx.Err() == nil {
			log.Printf("etf startup baseline sync: %v", err)
		}
	} else if needQuotes {
		if _, err := s.syncLiveQuotes(ctx, "startup", 10*time.Second); err != nil && ctx.Err() == nil {
			log.Printf("etf startup quote sync: %v", err)
		}
	}

	if needBackfill && ctx.Err() == nil {
		if _, err := s.BackfillSSEShares(ctx, defaultSSEBackfill, "startup"); err != nil && ctx.Err() == nil {
			log.Printf("etf startup SSE share backfill: %v", err)
		}
	}
}

func (s *Service) maybeRunPostClose(ctx context.Context) {
	nowBJ := bjNow(s.nowFn())
	wd := nowBJ.Weekday()
	if wd < time.Monday || wd > time.Friday {
		return
	}
	today := nowBJ.Format("2006-01-02")
	hm := nowBJ.Hour()*60 + nowBJ.Minute()

	s.mu.RLock()
	postDone := s.postCloseDone == today
	eveDone := s.eveningDone == today
	s.mu.RUnlock()

	if hm >= 15*60+20 && !postDone {
		if err := s.SyncBaseline(ctx, "schedule_close"); err != nil {
			if ctx.Err() == nil {
				log.Printf("etf post-close baseline sync: %v", err)
			}
			return
		}
		s.mu.Lock()
		s.postCloseDone = today
		s.mu.Unlock()
	} else if hm >= 18*60+30 && !eveDone {
		// Second evening pass captures delayed SSE official share publication.
		if err := s.SyncBaseline(ctx, "schedule_evening"); err != nil {
			if ctx.Err() == nil {
				log.Printf("etf evening share sync: %v", err)
			}
			return
		}
		s.mu.Lock()
		s.eveningDone = today
		s.mu.Unlock()
	}
}

func (s *Service) enabledItemsLocked() []ETFConfigItem {
	out := make([]ETFConfigItem, 0, len(s.cfg.Items))
	for _, it := range s.cfg.Items {
		if it.Enabled {
			out = append(out, it)
		}
	}
	return out
}

func (s *Service) countDistinctSSEDatesLocked() int {
	dates := make(map[string]bool)
	for _, r := range s.shareRows {
		if r.Source == "sse" && r.TradeDate != "" {
			dates[r.TradeDate] = true
		}
	}
	return len(dates)
}

// RefreshLive serves public POST /api/etf/live-refresh with per-IP rate limiting BEFORE
// singleflight, global short cooldown, and a bounded 1.9s live budget.
func (s *Service) RefreshLive(ctx context.Context, clientIP string) (*PublicDashboard, bool, error) {
	now := s.nowFn()
	if clientIP != "" {
		if _, limited := s.ipLimiter.Get(clientIP, now); limited {
			return s.GetPublicDashboard(), false, ErrRateLimit
		}
		s.ipLimiter.Put(clientIP, struct{}{}, now.Add(perIPLiveCooldown))
	}

	s.mu.RLock()
	rem := s.cooldownRemainingLocked(now)
	s.mu.RUnlock()
	if rem > 0 {
		return s.GetPublicDashboard(), false, nil
	}

	executed, err := s.syncLiveQuotes(ctx, "live", liveBudget)
	return s.GetPublicDashboard(), executed, err
}

func (s *Service) syncLiveQuotes(parent context.Context, trigger string, budget time.Duration) (bool, error) {
	sfKey := "etf_live"
	if trigger != "live" {
		sfKey = "etf_live_bg"
	}
	v, err, _ := s.sf.Do(sfKey, func() (any, error) {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), budget)
		defer cancel()

		s.mu.RLock()
		items := s.enabledItemsLocked()
		s.mu.RUnlock()

		syms := make([]string, 0, len(items))
		for _, it := range items {
			syms = append(syms, it.Symbol())
		}
		quotes, err := s.upstream.FetchQuotes(ctx, syms)
		if err != nil || len(quotes) == 0 {
			if err == nil {
				err = errors.New("未获取到有效 ETF 实时行情")
			}
			// Never overwrite healthy cached snapshot on transient failure or timeout.
			s.mu.Lock()
			s.lastError = err.Error()
			s.mu.Unlock()
			return false, err
		}

		s.mu.Lock()
		for sym, q := range quotes {
			s.quotes[sym] = q
		}
		s.lastLiveAt = s.nowFn()
		s.lastError = ""
		s.rebuildLocked()
		s.mu.Unlock()
		return true, nil
	})
	executed, _ := v.(bool)
	return executed, err
}

// SyncBaseline fetches latest batch quotes, Sina 5-minute + daily K-lines (bounded concurrency),
// and latest SSE official shares, then commits all updates in a single SQLite transaction.
func (s *Service) SyncBaseline(parent context.Context, trigger string) error {
	_, err, _ := s.sf.Do("etf_baseline", func() (any, error) {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), 90*time.Second)
		defer cancel()
		start := s.nowFn()

		s.mu.RLock()
		items := s.enabledItemsLocked()
		prevBaselines := make(map[string]Baseline, len(s.baselines))
		for k, v := range s.baselines {
			prevBaselines[k] = v
		}
		s.mu.RUnlock()

		syms := make([]string, 0, len(items))
		for _, it := range items {
			syms = append(syms, it.Symbol())
		}

		// 1. Fetch batch realtime/close quotes first.
		quotes, qErr := s.upstream.FetchQuotes(ctx, syms)

		// 2. Fetch Sina 5m + daily K-lines with bounded concurrency (4).
		var (
			bMu         sync.Mutex
			newBaseline = make(map[string]Baseline, len(items))
			okCount     int
			failCount   int
		)
		g, gCtx := errgroup.WithContext(ctx)
		g.SetLimit(4)

		for _, it := range items {
			item := it
			g.Go(func() error {
				m5, m5Err := s.upstream.FetchSina5m(gCtx, item.Symbol(), 1023)
				daily, dErr := s.upstream.FetchSinaDaily(gCtx, item.Symbol(), 45)
				if dErr != nil || len(daily) == 0 {
					if td, tdErr := s.upstream.FetchTencentDaily(gCtx, item.Symbol(), 45); tdErr == nil && len(td) > 0 {
						daily = td
						dErr = nil
					}
				}
				if (m5Err != nil || len(m5) == 0) && (dErr != nil || len(daily) == 0) {
					bMu.Lock()
					failCount++
					bMu.Unlock()
					return nil
				}
				b := BuildBaseline(item.Code, m5, daily, s.nowFn())
				if b.Avg20TurnoverYi <= 0 {
					if prev, ok := prevBaselines[item.Code]; ok && prev.Avg20TurnoverYi > 0 {
						b.Avg20TurnoverYi = prev.Avg20TurnoverYi
					}
				}
				bMu.Lock()
				newBaseline[item.Code] = b
				okCount++
				bMu.Unlock()
				return nil
			})
		}
		_ = g.Wait()

		// 3. Fetch latest official SSE ETF shares (non-fatal if SSE is temporarily unreachable).
		sseShares, sseDate, sseErr := s.upstream.FetchSSEDailyShares(ctx, "")
		if sseErr != nil {
			log.Printf("etf sse daily shares: %v", sseErr)
		}

		durMs := s.nowFn().Sub(start).Milliseconds()
		nowISO := s.nowFn().UTC().Format(time.RFC3339)

		if len(quotes) == 0 && okCount == 0 {
			errMsg := "所有外部行情源暂时不可用"
			if qErr != nil {
				errMsg = qErr.Error()
			}
			s.appendSyncLog("baseline", trigger, "error", errMsg, durMs, nowISO)
			s.mu.Lock()
			s.lastError = errMsg
			s.mu.Unlock()
			return nil, errors.New(errMsg)
		}

		// 4. Persist baselines + daily shares + sync log in one short SQLite transaction.
		shareRowsToSave := make([]DailyShareRow, 0, len(items)*2)
		quoteByCode := make(map[string]Quote, len(quotes))
		for _, q := range quotes {
			quoteByCode[q.Code] = q
		}
		nowBJ := bjNow(s.nowFn())
		todayBJ := nowBJ.Format("2006-01-02")
		marketClosedToday := nowBJ.Weekday() == time.Saturday || nowBJ.Weekday() == time.Sunday || nowBJ.Hour()*60+nowBJ.Minute() >= 15*60

		for _, it := range items {
			q, hasQ := quoteByCode[it.Code]
			// Record quote-based share snapshot once market is closed or for a past trade date.
			if hasQ && q.SharesYi > 0 && q.TradeDate != "" && (q.TradeDate != todayBJ || marketClosedToday) {
				shareRowsToSave = append(shareRowsToSave, DailyShareRow{
					Code:       it.Code,
					TradeDate:  q.TradeDate,
					SharesYi:   q.SharesYi,
					ClosePrice: q.Price,
					TurnoverYi: q.TurnoverYi,
					Source:     "qt",
					UpdatedAt:  nowISO,
				})
			}
			// Authoritative SSE share overwrites or adds for sseDate.
			if it.Market == "sh" && sseDate != "" {
				if sh, ok := sseShares[it.Code]; ok && sh > 0 {
					closePx := 0.0
					turnYi := 0.0
					if hasQ && q.TradeDate == sseDate {
						closePx = q.Price
						turnYi = q.TurnoverYi
					} else if b, ok := newBaseline[it.Code]; ok {
						for i := len(b.RecentDaily) - 1; i >= 0; i-- {
							if b.RecentDaily[i].Date == sseDate {
								closePx = b.RecentDaily[i].Close
								turnYi = b.RecentDaily[i].TurnoverYi
								break
							}
						}
					}
					shareRowsToSave = append(shareRowsToSave, DailyShareRow{
						Code:       it.Code,
						TradeDate:  sseDate,
						SharesYi:   sh,
						ClosePrice: closePx,
						TurnoverYi: turnYi,
						Source:     "sse",
						UpdatedAt:  nowISO,
					})
				}
			}
		}

		status := "ok"
		if failCount > 0 || len(quotes) == 0 {
			status = "partial"
		}
		msg := fmt.Sprintf("基线更新 %d/%d，实时行情 %d，份额落库 %d 条", okCount, len(items), len(quotes), len(shareRowsToSave))

		if err := s.commitBaselineTx(newBaseline, shareRowsToSave, "baseline", trigger, status, msg, durMs, nowISO); err != nil {
			return nil, err
		}

		// 5. Publish updated memory snapshot atomically.
		s.mu.Lock()
		for sym, q := range quotes {
			s.quotes[sym] = q
		}
		for code, b := range newBaseline {
			s.baselines[code] = b
		}
		if len(quotes) > 0 {
			s.lastLiveAt = s.nowFn()
		}
		if okCount > 0 {
			s.lastBaselineAt = nowISO
		}
		s.lastError = ""
		if err := s.reloadShareRowsLocked(); err != nil {
			log.Printf("etf reload share rows: %v", err)
		}
		s.rebuildLocked()
		s.mu.Unlock()
		return nil, nil
	})
	return err
}

// BackfillSSEShares fetches up to maxDays recent trading days of official SSE shares
// that are not yet persisted in SQLite, committing all fetched days in a single batch tx.
func (s *Service) BackfillSSEShares(parent context.Context, maxDays int, trigger string) (int, error) {
	if maxDays <= 0 || maxDays > 250 {
		maxDays = defaultSSEBackfill
	}
	v, err, _ := s.sf.Do("etf_backfill_sse", func() (any, error) {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), 90*time.Second)
		defer cancel()
		start := s.nowFn()

		s.mu.RLock()
		items := s.enabledItemsLocked()
		shCodes := make(map[string]bool)
		for _, it := range items {
			if it.Market == "sh" {
				shCodes[it.Code] = true
			}
		}
		existingSSE := make(map[string]bool)
		for _, r := range s.shareRows {
			if r.Source == "sse" && shCodes[r.Code] {
				existingSSE[r.TradeDate] = true
			}
		}
		s.mu.RUnlock()

		if len(shCodes) == 0 {
			return 0, nil
		}

		// Use 510300 daily K-line to get exact A-share trading dates (no wasted holiday requests).
		daily, err := s.upstream.FetchSinaDaily(ctx, "sh510300", maxDays+5)
		if err != nil || len(daily) == 0 {
			daily, err = s.upstream.FetchTencentDaily(ctx, "sh510300", maxDays+5)
		}
		if err != nil || len(daily) == 0 {
			if err == nil {
				err = errors.New("无法获取交易日历序列")
			}
			s.appendSyncLog("backfill_sse", trigger, "error", err.Error(), s.nowFn().Sub(start).Milliseconds(), s.nowFn().UTC().Format(time.RFC3339))
			return 0, err
		}

		dates := make([]string, 0, len(daily))
		for _, bar := range daily {
			if bar.Date != "" && !existingSSE[bar.Date] {
				dates = append(dates, bar.Date)
			}
		}
		sort.Strings(dates)
		if len(dates) > maxDays {
			dates = dates[len(dates)-maxDays:]
		}
		if len(dates) == 0 {
			return 0, nil
		}

		var (
			mu         sync.Mutex
			batchRows  []DailyShareRow
			filledDays int
		)
		nowISO := s.nowFn().UTC().Format(time.RFC3339)

		g, gCtx := errgroup.WithContext(ctx)
		g.SetLimit(4)
		for _, d := range dates {
			tradeDate := d
			g.Go(func() error {
				shares, statDate, err := s.upstream.FetchSSEDailyShares(gCtx, tradeDate)
				if err != nil || len(shares) == 0 {
					return nil
				}
				if statDate != "" && statDate != tradeDate {
					// SSE returned fallback date instead of requested date; skip to prevent mislabeling.
					return nil
				}
				dayRows := make([]DailyShareRow, 0, len(shCodes))
				for code := range shCodes {
					if sh, ok := shares[code]; ok && sh > 0 {
						dayRows = append(dayRows, DailyShareRow{
							Code:      code,
							TradeDate: tradeDate,
							SharesYi:  sh,
							Source:    "sse",
							UpdatedAt: nowISO,
						})
					}
				}
				if len(dayRows) > 0 {
					mu.Lock()
					batchRows = append(batchRows, dayRows...)
					filledDays++
					mu.Unlock()
				}
				return nil
			})
		}
		_ = g.Wait()

		durMs := s.nowFn().Sub(start).Milliseconds()
		msg := fmt.Sprintf("上交所历史份额回补 %d 个交易日（共 %d 条记录）", filledDays, len(batchRows))
		if err := s.commitBaselineTx(nil, batchRows, "backfill_sse", trigger, "ok", msg, durMs, nowISO); err != nil {
			return 0, err
		}

		s.mu.Lock()
		if err := s.reloadShareRowsLocked(); err != nil {
			log.Printf("etf reload share rows after backfill: %v", err)
		}
		s.rebuildLocked()
		s.mu.Unlock()
		return filledDays, nil
	})
	filled, _ := v.(int)
	return filled, err
}

func (s *Service) commitBaselineTx(
	baselines map[string]Baseline,
	shareRows []DailyShareRow,
	logMode, trigger, status, msg string,
	durMs int64,
	nowISO string,
) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if len(baselines) > 0 {
		stmt, err := tx.Prepare(`INSERT OR REPLACE INTO etf_baselines (code, baseline_date, payload_json, updated_at) VALUES (?, ?, ?, ?)`)
		if err != nil {
			return err
		}
		for code, b := range baselines {
			raw, mErr := json.Marshal(b)
			if mErr != nil {
				continue
			}
			if _, err := stmt.Exec(code, b.BaselineDate, string(raw), nowISO); err != nil {
				_ = stmt.Close()
				return err
			}
		}
		_ = stmt.Close()
	}

	if len(shareRows) > 0 {
		// Preserve close_price / turnover_yi when authoritative SSE row updates shares_yi.
		stmt, err := tx.Prepare(`
			INSERT INTO etf_daily_shares (code, trade_date, shares_yi, close_price, turnover_yi, source, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(code, trade_date) DO UPDATE SET
				shares_yi = CASE WHEN excluded.source = 'sse' OR etf_daily_shares.source != 'sse' THEN excluded.shares_yi ELSE etf_daily_shares.shares_yi END,
				close_price = CASE WHEN excluded.close_price > 0 THEN excluded.close_price ELSE etf_daily_shares.close_price END,
				turnover_yi = CASE WHEN excluded.turnover_yi > 0 THEN excluded.turnover_yi ELSE etf_daily_shares.turnover_yi END,
				source = CASE WHEN excluded.source = 'sse' THEN 'sse' ELSE etf_daily_shares.source END,
				updated_at = excluded.updated_at
		`)
		if err != nil {
			return err
		}
		for _, r := range shareRows {
			if _, err := stmt.Exec(r.Code, r.TradeDate, r.SharesYi, r.ClosePrice, r.TurnoverYi, r.Source, r.UpdatedAt); err != nil {
				_ = stmt.Close()
				return err
			}
		}
		_ = stmt.Close()

		// Prune dates beyond maxShareDates inside the same write transaction.
		_, _ = tx.Exec(`
			DELETE FROM etf_daily_shares
			WHERE trade_date NOT IN (
				SELECT DISTINCT trade_date FROM etf_daily_shares ORDER BY trade_date DESC LIMIT ?
			)
		`, maxShareDates)
	}

	_, _ = tx.Exec(
		`INSERT INTO etf_sync_logs (mode, trigger, status, message, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		logMode, trigger, status, msg, durMs, nowISO,
	)
	_, _ = tx.Exec(`
		DELETE FROM etf_sync_logs
		WHERE id NOT IN (SELECT id FROM etf_sync_logs ORDER BY id DESC LIMIT ?)
	`, maxSyncLogs)

	return tx.Commit()
}

func (s *Service) appendSyncLog(mode, trigger, status, msg string, durMs int64, nowISO string) {
	tx, err := s.db.Begin()
	if err != nil {
		return
	}
	defer func() { _ = tx.Rollback() }()
	_, _ = tx.Exec(
		`INSERT INTO etf_sync_logs (mode, trigger, status, message, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		mode, trigger, status, msg, durMs, nowISO,
	)
	_, _ = tx.Exec(`
		DELETE FROM etf_sync_logs
		WHERE id NOT IN (SELECT id FROM etf_sync_logs ORDER BY id DESC LIMIT ?)
	`, maxSyncLogs)
	_ = tx.Commit()
}

// AdminSync dispatches admin-triggered sync modes ("live", "baseline", "backfill_sse", "full").
func (s *Service) AdminSync(ctx context.Context, mode string) (string, error) {
	switch mode {
	case "", "full":
		if err := s.SyncBaseline(ctx, "admin_full"); err != nil {
			return "", err
		}
		days, bfErr := s.BackfillSSEShares(ctx, defaultSSEBackfill, "admin_full")
		if bfErr != nil {
			return "基线与实时行情已更新（上交所历史回补跳过）", nil
		}
		if days > 0 {
			return fmt.Sprintf("基线与实时行情已更新，并补齐 %d 个上交所历史交易日份额", days), nil
		}
		return "基线、实时行情与份额数据已同步完成", nil
	case "live":
		if _, err := s.syncLiveQuotes(ctx, "admin_live", 10*time.Second); err != nil {
			return "", err
		}
		return "实时行情已刷新", nil
	case "baseline":
		if err := s.SyncBaseline(ctx, "admin_baseline"); err != nil {
			return "", err
		}
		return "20 日基线与日内曲线重算完成", nil
	case "backfill_sse":
		days, err := s.BackfillSSEShares(ctx, defaultSSEBackfill, "admin_backfill")
		if err != nil {
			return "", err
		}
		if days == 0 {
			return "近 60 个交易日的上交所份额已完整，无需重复回补", nil
		}
		return fmt.Sprintf("已成功回补 %d 个交易日的上交所官方份额", days), nil
	default:
		return "", ErrInvalidMode
	}
}

func (s *Service) SaveConfig(ctx context.Context, next Config) (Config, error) {
	norm := NormalizeConfig(next)
	if err := ValidateConfig(norm); err != nil {
		return Config{}, err
	}
	raw, err := json.Marshal(norm)
	if err != nil {
		return Config{}, err
	}
	nowISO := s.nowFn().UTC().Format(time.RFC3339)
	if _, err := s.db.ExecContext(ctx,
		`INSERT OR REPLACE INTO etf_config (key, value_json, updated_at) VALUES (?, ?, ?)`,
		configDBKey, string(raw), nowISO,
	); err != nil {
		return Config{}, err
	}
	s.mu.Lock()
	s.cfg = norm
	s.rebuildLocked()
	s.mu.Unlock()
	return CloneConfig(norm), nil
}

func (s *Service) ResetConfig(ctx context.Context) (Config, error) {
	return s.SaveConfig(ctx, DefaultConfig())
}

func (s *Service) ClearCache(ctx context.Context) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.ExecContext(ctx, `DELETE FROM etf_baselines`); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.mu.Lock()
	s.baselines = make(map[string]Baseline)
	s.lastBaselineAt = ""
	s.lastLiveAt = time.Time{}
	s.postCloseDone = ""
	s.eveningDone = ""
	s.rebuildLocked()
	s.mu.Unlock()
	return nil
}

func (s *Service) GetAdminOverview(ctx context.Context) AdminOverview {
	s.mu.RLock()
	cfg := CloneConfig(s.cfg)
	health := s.dashboard.SyncHealth
	allDates := make(map[string]bool)
	sseDates := make(map[string]bool)
	szseDates := make(map[string]bool)
	marketByCode := make(map[string]string, len(s.cfg.Items))
	for _, it := range s.cfg.Items {
		marketByCode[it.Code] = it.Market
	}
	for _, r := range s.shareRows {
		if r.TradeDate == "" {
			continue
		}
		allDates[r.TradeDate] = true
		if marketByCode[r.Code] == "sh" {
			sseDates[r.TradeDate] = true
		} else if marketByCode[r.Code] == "sz" {
			szseDates[r.TradeDate] = true
		}
	}
	s.mu.RUnlock()

	logs := make([]SyncLog, 0, 30)
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, mode, trigger, status, message, duration_ms, created_at
		FROM etf_sync_logs
		ORDER BY id DESC
		LIMIT 30
	`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var lg SyncLog
			if rows.Scan(&lg.ID, &lg.Mode, &lg.Trigger, &lg.Status, &lg.Message, &lg.DurationMs, &lg.CreatedAt) == nil {
				logs = append(logs, lg)
			}
		}
	}

	return AdminOverview{
		Config:          cfg,
		SyncHealth:      health,
		ShareDatesTotal: len(allDates),
		SSEDatesCount:   len(sseDates),
		SZSEDatesCount:  len(szseDates),
		Logs:            logs,
	}
}
