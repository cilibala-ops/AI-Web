package radar

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"sort"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/errgroup"
	"golang.org/x/sync/singleflight"
)

const (
	configDBKey      = "radar_config_v1"
	liveCooldown     = 60 * time.Second
	liveBudget       = 1900 * time.Millisecond
	fullSyncInterval = 4 * time.Hour
	intradayTick     = 20 * time.Minute
	startupSyncDelay = 4 * time.Second
	maxSyncLogs      = 200
)

type storedSnapshot struct {
	Module     string
	DataDate   string
	FetchedAt  string
	Status     string
	ErrorMsg   string
	DurationMs int64

	// Only the matching module is populated. Published snapshots are immutable.
	Regime     *RegimeSnapshot
	Dual       *DualSnapshot
	Ratio      *RatioSnapshot
	DivChannel *DivChannelSnapshot
	SG         *SGSnapshot
	Fed        *FedSnapshot
	Sentiment  *SentimentSnapshot `json:"sentiment,omitempty"`
}

func decodeSnapshot[T any](payload []byte) *T {
	var v T
	if json.Unmarshal(payload, &v) != nil {
		return nil
	}
	return &v
}

func (st *storedSnapshot) decode(payload []byte) {
	switch st.Module {
	case ModuleRegime:
		st.Regime = decodeSnapshot[RegimeSnapshot](payload)
	case ModuleDual:
		st.Dual = decodeSnapshot[DualSnapshot](payload)
	case ModuleRatio:
		st.Ratio = decodeSnapshot[RatioSnapshot](payload)
	case ModuleDivChannel:
		st.DivChannel = decodeSnapshot[DivChannelSnapshot](payload)
	case ModuleSG:
		st.SG = decodeSnapshot[SGSnapshot](payload)
	case ModuleSentiment:
		st.Sentiment = decodeSnapshot[SentimentSnapshot](payload)
	case ModuleFed:
		st.Fed = decodeSnapshot[FedSnapshot](payload)
	}
}

func (st *storedSnapshot) hasPayload() bool {
	return st.Regime != nil || st.Dual != nil || st.Ratio != nil ||
		st.DivChannel != nil || st.SG != nil || st.Fed != nil || st.Sentiment != nil
}

type Service struct {
	db       *sql.DB
	upstream Upstream
	nowFn    func() time.Time

	mu               sync.RWMutex
	cfg              Config
	cfgRev           uint64
	revision         uint64
	publishMu        sync.Mutex
	snapshots        map[string]storedSnapshot
	lastLiveAt       time.Time
	sf               singleflight.Group
	sentimentPublish sync.Mutex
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
		snapshots: make(map[string]storedSnapshot),
	}
	if err := s.loadFromDB(); err != nil {
		log.Printf("radar load from db: %v", err)
	}
	return s
}

func (s *Service) loadFromDB() error {
	// Load config (or seed default if absent).
	var raw string
	err := s.db.QueryRow(`SELECT value_json FROM radar_config WHERE key = ?`, configDBKey).Scan(&raw)
	if err == sql.ErrNoRows {
		def := DefaultConfig()
		if b, mErr := json.Marshal(def); mErr == nil {
			_, _ = s.db.Exec(
				`INSERT OR REPLACE INTO radar_config (key, value_json, updated_at) VALUES (?, ?, ?)`,
				configDBKey, string(b), s.nowFn().UTC().Format(time.RFC3339),
			)
		}
		s.cfg = def
	} else if err != nil {
		return err
	} else {
		cfg := DefaultConfig()
		if uErr := json.Unmarshal([]byte(raw), &cfg); uErr == nil {
			s.cfg = normalizeConfig(cfg)
			if len(cfg.Modules) < len(s.cfg.Modules) || cfg.Ratio != s.cfg.Ratio {
				// Persist newly introduced defaults once, keeping admin choices.
				b, err := json.Marshal(s.cfg)
				if err != nil {
					return err
				}
				if _, err = s.db.Exec(`UPDATE radar_config SET value_json=?, updated_at=? WHERE key=? AND value_json=?`,
					string(b), s.nowFn().UTC().Format(time.RFC3339), configDBKey, raw); err != nil {
					log.Printf("radar config upgrade: %v", err)
				}
			}
		}
	}

	// Load existing snapshots.
	rows, err := s.db.Query(`SELECT module, payload_json, data_date, fetched_at, status, error_msg, duration_ms FROM radar_snapshots`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var st storedSnapshot
		var payload []byte
		if err := rows.Scan(&st.Module, &payload, &st.DataDate, &st.FetchedAt, &st.Status, &st.ErrorMsg, &st.DurationMs); err != nil {
			continue
		}
		// The previous spread and channel used different units. Let startup
		// refresh those snapshots instead of re-labelling old numbers.
		if (st.Module == ModuleSG && !bytes.Contains(payload, []byte(`"annStock"`))) ||
			(st.Module == ModuleDivChannel && !bytes.Contains(payload, []byte(`"deviationPct"`))) {
			continue
		}
		st.decode(payload)
		s.snapshots[st.Module] = st
	}
	return rows.Err()
}

// Start launches the background periodic scheduler.
func (s *Service) Start(ctx context.Context) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)

		// Initial check shortly after startup: fill any missing or stale snapshots.
		timer := time.NewTimer(startupSyncDelay)
		defer timer.Stop()
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			s.syncStaleOnStartup(ctx)
		}

		fullTicker := time.NewTicker(fullSyncInterval)
		intradayTicker := time.NewTicker(intradayTick)
		defer fullTicker.Stop()
		defer intradayTicker.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-intradayTicker.C:
				nowBJ := bjNow(s.nowFn())
				wd := nowBJ.Weekday()
				hm := nowBJ.Hour()*60 + nowBJ.Minute()
				// Refresh live modules intraday during China/HK trading hours (09:20-16:15) on weekdays.
				if wd >= time.Monday && wd <= time.Friday && hm >= 9*60+20 && hm <= 16*60+15 {
					for _, key := range []string{ModuleSentiment, ModuleRegime} {
						if err := s.SyncModule(ctx, key, "intraday"); err != nil && ctx.Err() == nil {
							log.Printf("radar intraday %s sync: %v", key, err)
						}
					}
				}
			case <-fullTicker.C:
				s.SyncAll(ctx, "schedule")
			}
		}
	}()
	return done
}

func (s *Service) syncStaleOnStartup(ctx context.Context) {
	s.mu.RLock()
	need := make([]string, 0, len(AllModuleKeys))
	now := s.nowFn()
	for _, key := range AllModuleKeys {
		st, ok := s.snapshots[key]
		if !ok || !st.hasPayload() ||
			(key == ModuleSentiment && len(st.Sentiment.BreadthHistory) == 0) ||
			(key == ModuleRatio && s.cfg.Ratio.LegBCode == "H00922" && st.Ratio != nil && st.Ratio.LegBCode == "000922") {
			need = append(need, key)
			continue
		}
		if t, err := time.Parse(time.RFC3339, st.FetchedAt); err != nil || now.Sub(t) > fullSyncInterval {
			need = append(need, key)
		}
	}
	s.mu.RUnlock()

	for _, key := range need {
		if ctx.Err() != nil {
			return
		}
		if err := s.SyncModule(ctx, key, "startup"); err != nil {
			log.Printf("radar startup sync %s: %v", key, err)
		}
	}
}

func (s *Service) GetConfig() Config {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.cfg
}

func (s *Service) SaveConfig(ctx context.Context, next Config) (Config, error) {
	norm := normalizeConfig(next)
	if err := validateConfig(norm); err != nil {
		return Config{}, err
	}
	b, err := json.Marshal(norm)
	if err != nil {
		return Config{}, err
	}
	nowStr := s.nowFn().UTC().Format(time.RFC3339)
	if _, err := s.db.ExecContext(ctx,
		`INSERT OR REPLACE INTO radar_config (key, value_json, updated_at) VALUES (?, ?, ?)`,
		configDBKey, string(b), nowStr,
	); err != nil {
		return Config{}, err
	}
	s.mu.Lock()
	s.cfg = norm
	s.cfgRev++
	s.revision++
	s.mu.Unlock()
	return norm, nil
}

func (s *Service) ResetConfig(ctx context.Context, section string) (Config, error) {
	def := DefaultConfig()
	cur := s.GetConfig()
	switch section {
	case "", "all":
		cur = def
	case "meta":
		cur.Meta = def.Meta
	case "modules":
		cur.Modules = def.Modules
	case "regime":
		cur.Regime = def.Regime
	case "dual":
		cur.Dual = def.Dual
	case "fed":
		cur.Fed = def.Fed
	case "ratio":
		cur.Ratio = def.Ratio
	case "div_channel":
		cur.DivChannel = def.DivChannel
	case "sg":
		cur.SG = def.SG
	default:
		return Config{}, fmt.Errorf("未知的重置分组：%s", section)
	}
	return s.SaveConfig(ctx, cur)
}

// GetPublicDashboard shares read-only module snapshots across requests.
func (s *Service) GetPublicDashboard() PublicDashboard {
	s.mu.RLock()
	defer s.mu.RUnlock()

	mods := make([]ModuleConfig, 0, len(s.cfg.Modules))
	for _, m := range s.cfg.Modules {
		if m.Enabled {
			mods = append(mods, m)
		}
	}
	sort.Slice(mods, func(i, j int) bool { return mods[i].SortOrder < mods[j].SortOrder })

	health := make(map[string]ModuleHealth, len(mods))
	lastUpdated := ""
	dash := PublicDashboard{
		Meta:    s.cfg.Meta,
		Modules: mods,
		Health:  health,
	}

	for _, m := range mods {
		st, ok := s.snapshots[m.Key]
		h := ModuleHealth{
			Key:       m.Key,
			Title:     m.Title,
			Enabled:   m.Enabled,
			SortOrder: m.SortOrder,
			Status:    "pending",
		}
		if ok {
			h.DataDate = st.DataDate
			h.FetchedAt = st.FetchedAt
			h.Status = st.Status
			if st.ErrorMsg != "" {
				h.ErrorMsg = "数据源暂不可用，请稍后重试"
			}
			h.DurationMs = st.DurationMs
			if st.FetchedAt > lastUpdated {
				lastUpdated = st.FetchedAt
			}
			switch m.Key {
			case ModuleRegime:
				dash.Regime = st.Regime
			case ModuleDual:
				dash.Dual = st.Dual
			case ModuleRatio:
				dash.Ratio = st.Ratio
			case ModuleDivChannel:
				dash.DivChannel = st.DivChannel
			case ModuleSG:
				dash.SG = st.SG
			case ModuleSentiment:
				dash.Sentiment = st.Sentiment
			case ModuleFed:
				dash.Fed = st.Fed
			}
		}
		health[m.Key] = h
	}
	dash.LastUpdated = lastUpdated

	if !s.lastLiveAt.IsZero() {
		rem := liveCooldown - s.nowFn().Sub(s.lastLiveAt)
		if rem > 0 {
			dash.CooldownRemaining = int(rem.Seconds()) + 1
		}
	}
	return dash
}

func (s *Service) GetAdminOverview(ctx context.Context) AdminOverview {
	s.mu.RLock()
	cfg := s.cfg
	health := make([]ModuleHealth, 0, len(cfg.Modules))
	sortedMods := append([]ModuleConfig(nil), cfg.Modules...)
	sort.Slice(sortedMods, func(i, j int) bool { return sortedMods[i].SortOrder < sortedMods[j].SortOrder })
	for _, m := range sortedMods {
		st, ok := s.snapshots[m.Key]
		h := ModuleHealth{
			Key:       m.Key,
			Title:     m.Title,
			Enabled:   m.Enabled,
			SortOrder: m.SortOrder,
			Status:    "pending",
		}
		if ok {
			h.DataDate = st.DataDate
			h.FetchedAt = st.FetchedAt
			h.Status = st.Status
			if st.ErrorMsg != "" {
				h.ErrorMsg = "数据源暂不可用，请稍后重试"
			}
			h.DurationMs = st.DurationMs
		}
		health = append(health, h)
	}
	s.mu.RUnlock()

	logs := make([]SyncLogEntry, 0, 50)
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, module, trigger, status, message, duration_ms, created_at FROM radar_sync_logs ORDER BY id DESC LIMIT 50`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var e SyncLogEntry
			if rows.Scan(&e.ID, &e.Module, &e.Trigger, &e.Status, &e.Message, &e.DurationMs, &e.CreatedAt) == nil {
				if e.Status == "error" {
					e.Message = "数据同步失败，请稍后重试"
				}
				logs = append(logs, e)
			}
		}
	}

	return AdminOverview{
		Config: cfg,
		Health: health,
		Logs:   logs,
	}
}

// RefreshLive is invoked by public visitors (rate-limited by liveCooldown).
func (s *Service) RefreshLive(ctx context.Context) (PublicDashboard, bool, error) {
	s.mu.Lock()
	if !s.lastLiveAt.IsZero() && s.nowFn().Sub(s.lastLiveAt) < liveCooldown {
		s.mu.Unlock()
		return s.GetPublicDashboard(), false, nil
	}
	s.lastLiveAt = s.nowFn()
	s.revision++
	s.mu.Unlock()

	err := s.SyncLive(ctx)
	return s.GetPublicDashboard(), true, err
}

func (s *Service) DashboardRevision() (uint64, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.revision, s.lastLiveAt.IsZero() || s.nowFn().Sub(s.lastLiveAt) >= liveCooldown
}

// Bound the caller's wait separately from the shared live work.
func (s *Service) SyncLive(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, liveBudget)
	defer cancel()
	keys := []string{ModuleRegime, ModuleRatio, ModuleSentiment}
	done := make(chan error, len(keys))
	for _, key := range keys {
		go func() { done <- s.SyncModule(ctx, key, "live") }()
	}
	var errs []error
	for range keys {
		select {
		case err := <-done:
			if err != nil {
				errs = append(errs, err)
			}
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	return errors.Join(errs...)
}

func (s *Service) SyncAll(ctx context.Context, trigger string) map[string]string {
	results := make(map[string]string, len(AllModuleKeys))
	var mu sync.Mutex
	var g errgroup.Group
	g.SetLimit(3)
	for _, key := range AllModuleKeys {
		g.Go(func() error {
			status := "ok"
			if err := s.SyncModule(ctx, key, trigger); err != nil {
				status = "同步失败，请稍后重试"
			}
			mu.Lock()
			results[key] = status
			mu.Unlock()
			return nil
		})
	}
	_ = g.Wait()
	return results
}

func (s *Service) SyncModule(parent context.Context, module, trigger string) error {
	if !IsValidModule(module) {
		return fmt.Errorf("unknown radar module: %s", module)
	}
	s.mu.RLock()
	cfg := s.cfg
	rev := s.cfgRev
	s.mu.RUnlock()

	sfKey := fmt.Sprintf("%s#%d", module, rev)
	fastSentiment := module == ModuleSentiment && (trigger == "live" || trigger == "intraday")
	if trigger == "live" {
		sfKey += "#live"
	} else if fastSentiment {
		sfKey += "#fast" // A live request must never wait for the 30-stock backfill.
	}
	_, err, _ := s.sf.Do(sfKey, func() (any, error) {
		ctx := parent
		var prior storedSnapshot
		if trigger == "live" {
			var cancel context.CancelFunc
			ctx, cancel = context.WithTimeout(context.WithoutCancel(ctx), liveBudget)
			defer cancel()
			s.mu.RLock()
			prior = s.snapshots[module]
			s.mu.RUnlock()
		}
		start := s.nowFn()
		var (
			payload  any
			dataDate string
			syncErr  error
		)
		switch module {
		case ModuleSentiment:
			var history []SentimentBreadthPt
			if !fastSentiment {
				history, syncErr = s.fetchBreadth(ctx)
			}
			if syncErr != nil {
				break
			}
			inputs, err := s.fetchSentimentInputs(ctx, fastSentiment)
			// Serialize only the cache merge and publication, never network I/O.
			s.sentimentPublish.Lock()
			defer s.sentimentPublish.Unlock()
			if err != nil {
				syncErr = err
				break
			}
			if fastSentiment {
				history = s.cachedBreadth()
			}
			snap, err := computeSentimentSnapshot(inputs,
				inputs.quotes["sh000300"], inputs.quotes, inputs.quotes, history, s.nowFn())
			if err == nil {
				payload, dataDate = snap, snap.At
			}
			syncErr = err
		case ModuleRegime:
			var snap *RegimeSnapshot
			var err error
			if prior.Regime != nil && len(prior.Regime.Markets) > 0 {
				snap, err = s.refreshRegime(ctx, prior.Regime)
			} else {
				snap, err = s.fetchAndComputeRegime(ctx, cfg.Regime)
			}
			if err == nil {
				payload, dataDate = snap, snap.At
			}
			syncErr = err
		case ModuleDual:
			snap, err := s.fetchAndComputeDual(ctx, cfg.Dual)
			if err == nil {
				payload, dataDate = snap, snap.At
			}
			syncErr = err
		case ModuleRatio:
			// Only the downsampled chart is persisted. Leave the exact percentile
			// and its timestamp intact until the next full sync.
			if prior.Ratio != nil && prior.Ratio.N > 0 {
				return nil, nil
			}
			snap, err := s.fetchAndComputeRatio(ctx, cfg.Ratio)
			if err == nil {
				payload, dataDate = snap, snap.At
			}
			syncErr = err
		case ModuleDivChannel:
			snap, err := s.fetchAndComputeDivChannel(ctx, cfg.DivChannel)
			if err == nil {
				payload, dataDate = snap, snap.To
			}
			syncErr = err
		case ModuleSG:
			snap, err := s.fetchAndComputeSG(ctx, cfg.SG)
			if err == nil {
				payload, dataDate = snap, snap.At
			}
			syncErr = err
		case ModuleFed:
			snap, err := s.fetchAndComputeFed(ctx, cfg.Fed)
			if err == nil {
				payload, dataDate = snap, snap.At
			}
			syncErr = err
		}

		durMs := s.nowFn().Sub(start).Milliseconds()
		fetchedAt := s.nowFn().UTC().Format(time.RFC3339)

		if trigger == "live" && ctx.Err() != nil {
			// Do not publish partial benchmark results after a live timeout.
			syncErr = errors.New("盘中刷新超时或已取消")
		}
		if syncErr != nil {
			s.recordFailure(module, trigger, syncErr.Error(), fetchedAt, durMs)
			return nil, syncErr
		}
		raw, err := json.Marshal(payload)
		if err != nil {
			s.recordFailure(module, trigger, err.Error(), fetchedAt, durMs)
			return nil, err
		}
		s.publishMu.Lock()
		defer s.publishMu.Unlock()
		if trigger == "live" && (module == ModuleRegime || module == ModuleRatio) {
			s.mu.RLock()
			current := s.snapshots[module]
			changed := current.Regime != prior.Regime || current.Ratio != prior.Ratio
			s.mu.RUnlock()
			if changed {
				return nil, nil
			} // A full sync published newer history.
		}
		s.recordSuccess(module, trigger, rev, raw, dataDate, fetchedAt, durMs)
		return nil, nil
	})
	return err
}

func (s *Service) recordSuccess(module, trigger string, rev uint64, payload []byte, dataDate, fetchedAt string, durMs int64) {
	st := storedSnapshot{
		Module:     module,
		DataDate:   dataDate,
		FetchedAt:  fetchedAt,
		Status:     "ok",
		ErrorMsg:   "",
		DurationMs: durMs,
	}
	st.decode(payload)
	s.mu.Lock()
	if s.cfgRev != rev {
		s.mu.Unlock()
		return
	}
	s.snapshots[module] = st
	s.revision++
	s.mu.Unlock()

	_, _ = s.db.Exec(
		`INSERT OR REPLACE INTO radar_snapshots (module, payload_json, data_date, fetched_at, status, error_msg, duration_ms) VALUES (?, ?, ?, ?, 'ok', '', ?)`,
		module, string(payload), dataDate, fetchedAt, durMs,
	)
	s.appendSyncLog(module, trigger, "ok", fmt.Sprintf("同步成功（数据日 %s）", dataDate), durMs, fetchedAt)
}

func (s *Service) recordFailure(module, trigger, errMsg, fetchedAt string, durMs int64) {
	s.publishMu.Lock()
	defer s.publishMu.Unlock()
	s.mu.Lock()
	prev, exists := s.snapshots[module]
	if trigger == "live" && prev.hasPayload() {
		s.mu.Unlock()
		s.appendSyncLog(module, trigger, "error", errMsg, durMs, fetchedAt)
		return
	}
	s.revision++
	if exists {
		prev.Status = "error"
		prev.ErrorMsg = errMsg
		prev.DurationMs = durMs
		s.snapshots[module] = prev
	} else {
		s.snapshots[module] = storedSnapshot{
			Module:     module,
			FetchedAt:  fetchedAt,
			Status:     "error",
			ErrorMsg:   errMsg,
			DurationMs: durMs,
		}
	}
	s.mu.Unlock()

	if exists {
		_, _ = s.db.Exec(
			`UPDATE radar_snapshots SET status = 'error', error_msg = ?, duration_ms = ? WHERE module = ?`,
			errMsg, durMs, module,
		)
	} else {
		_, _ = s.db.Exec(
			`INSERT OR REPLACE INTO radar_snapshots (module, payload_json, data_date, fetched_at, status, error_msg, duration_ms) VALUES (?, '', '', ?, 'error', ?, ?)`,
			module, fetchedAt, errMsg, durMs,
		)
	}
	s.appendSyncLog(module, trigger, "error", errMsg, durMs, fetchedAt)
}

func (s *Service) appendSyncLog(module, trigger, status, msg string, durMs int64, createdAt string) {
	_, _ = s.db.Exec(
		`INSERT INTO radar_sync_logs (module, trigger, status, message, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		module, trigger, status, msg, durMs, createdAt,
	)
	_, _ = s.db.Exec(
		`DELETE FROM radar_sync_logs WHERE id NOT IN (SELECT id FROM radar_sync_logs ORDER BY id DESC LIMIT ?)`,
		maxSyncLogs,
	)
}

// ---------- Per-module fetch + compute pipelines ----------

func (s *Service) refreshRegime(ctx context.Context, prior *RegimeSnapshot) (*RegimeSnapshot, error) {
	snap := *prior
	snap.Markets = append([]RegimeMarketItem(nil), prior.Markets...)
	var symbols []string
	quotes := make([]*RealtimeQuote, len(snap.Markets))
	var group errgroup.Group
	group.SetLimit(4)
	for i, m := range snap.Markets {
		if m.Src != "sina" {
			symbols = append(symbols, m.Sym)
			continue
		}
		group.Go(func() error {
			q, err := s.upstream.FetchSinaFuturesMin(ctx, m.Sym)
			if err == nil {
				quotes[i] = q
			}
			return err
		})
	}
	if len(symbols) > 0 {
		group.Go(func() error {
			qt, err := s.upstream.FetchTencentRealtime(ctx, symbols)
			if err != nil {
				return err
			}
			for i, m := range snap.Markets {
				if q, ok := qt[m.Sym]; ok && m.Src != "sina" {
					quotes[i] = &q
				}
			}
			return nil
		})
	}
	if err := group.Wait(); err != nil {
		return nil, err
	}
	now := s.nowFn()
	snap.Bull, snap.Range, snap.Bear, snap.At = 0, 0, 0, ""
	snap.SnapAt = bjNow(now).Format("2006-01-02 15:04")
	valid := false
	for i, q := range quotes {
		m := &snap.Markets[i]
		if q != nil && q.Price > 0 && q.Date != "" {
			valid = true
			ApplyRealtimeQuote(m, q, now)
		}
		snap.At = max(snap.At, m.At)
		switch m.Phase {
		case "牛":
			snap.Bull++
		case "熊":
			snap.Bear++
		default:
			snap.Range++
		}
	}
	if !valid {
		return nil, errors.New("暂无实时行情")
	}
	return &snap, nil
}

func (s *Service) fetchAndComputeRegime(ctx context.Context, cfg RegimeConfig) (*RegimeSnapshot, error) {
	enabled := make([]RegimeMarketConfig, 0, len(cfg.Markets))
	for _, m := range cfg.Markets {
		if m.Enabled {
			enabled = append(enabled, m)
		}
	}
	sort.Slice(enabled, func(i, j int) bool { return enabled[i].SortOrder < enabled[j].SortOrder })
	if len(enabled) == 0 {
		return nil, fmt.Errorf("no enabled regime markets")
	}

	now := s.nowFn()
	type fetchRes struct {
		idx  int
		bars []DailyBar
		err  error
	}
	resCh := make(chan fetchRes, len(enabled))
	var wg sync.WaitGroup
	var qtSyms []string
	var sinaSyms []string
	for idx, m := range enabled {
		if m.Src == "sina" {
			sinaSyms = append(sinaSyms, m.Sym)
		} else {
			qtSyms = append(qtSyms, m.Sym)
		}
		i, mk := idx, m
		wg.Add(1)
		go func() {
			defer wg.Done()
			var bars []DailyBar
			var err error
			if mk.Src == "sina" {
				bars, err = s.upstream.FetchSinaFuturesDaily(ctx, mk.Sym)
				if err == nil && len(bars) > 1200 {
					bars = bars[len(bars)-1200:]
				}
			} else {
				bars, err = s.upstream.FetchTencentKline(ctx, mk.Sym, 1200, "")
			}
			resCh <- fetchRes{idx: i, bars: bars, err: err}
		}()
	}

	// Fetch realtime quotes in parallel with daily klines.
	var qtQuotes map[string]RealtimeQuote
	sinaQuotes := make(map[string]*RealtimeQuote, len(sinaSyms))
	var rtMu sync.Mutex
	if len(qtSyms) > 0 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if q, err := s.upstream.FetchTencentRealtime(ctx, qtSyms); err == nil {
				rtMu.Lock()
				qtQuotes = q
				rtMu.Unlock()
			}
		}()
	}
	for _, sym := range sinaSyms {
		sm := sym
		wg.Add(1)
		go func() {
			defer wg.Done()
			if q, err := s.upstream.FetchSinaFuturesMin(ctx, sm); err == nil {
				rtMu.Lock()
				sinaQuotes[sm] = q
				rtMu.Unlock()
			}
		}()
	}

	wg.Wait()
	close(resCh)

	barsByIdx := make([][]DailyBar, len(enabled))
	for r := range resCh {
		if r.err == nil {
			barsByIdx[r.idx] = r.bars
		}
	}

	items := make([]RegimeMarketItem, 0, len(enabled))
	missing := make([]string, 0)
	latestAt := ""
	bull, rng, bear := 0, 0, 0
	for idx, m := range enabled {
		bars := barsByIdx[idx]
		if len(bars) == 0 {
			missing = append(missing, m.Name)
			continue
		}
		item, err := AnalyzeRegimeMarket(m, bars, cfg.Rule, now)
		if err != nil {
			missing = append(missing, m.Name)
			continue
		}
		if m.Src == "sina" {
			if q := sinaQuotes[m.Sym]; q != nil {
				ApplyRealtimeQuote(item, q, now)
			}
		} else if q, ok := qtQuotes[m.Sym]; ok {
			ApplyRealtimeQuote(item, &q, now)
		}
		if item.At > latestAt {
			latestAt = item.At
		}
		switch item.Phase {
		case "牛":
			bull++
		case "熊":
			bear++
		default:
			rng++
		}
		items = append(items, *item)
	}
	if len(items) == 0 {
		return nil, fmt.Errorf("all regime benchmarks failed to fetch")
	}

	return &RegimeSnapshot{
		At:      latestAt,
		SnapAt:  bjNow(now).Format("2006-01-02 15:04"),
		Rule:    cfg.Rule,
		Markets: items,
		Missing: missing,
		Bull:    bull,
		Range:   rng,
		Bear:    bear,
	}, nil
}

func etfFullSym(code, market string) string {
	m := strings.ToLower(strings.TrimSpace(market))
	if m == "" {
		if strings.HasPrefix(code, "5") || strings.HasPrefix(code, "6") {
			m = "sh"
		} else {
			m = "sz"
		}
	}
	return m + code
}

func (s *Service) fetchAndComputeDual(ctx context.Context, cfg DualConfig) (*DualSnapshot, error) {
	type targetETF struct {
		code string
		sym  string
		qdii bool
	}
	seen := map[string]bool{}
	targets := make([]targetETF, 0, len(cfg.Pool)+2)
	add := func(code, market string, qdii bool) {
		if code != "" && !seen[code] {
			seen[code] = true
			targets = append(targets, targetETF{code: code, sym: etfFullSym(code, market), qdii: qdii})
		}
	}
	for _, etf := range cfg.Pool {
		add(etf.Code, etf.Market, etf.QDII)
	}
	add(cfg.DefenseCode, "", false)
	add(cfg.CashCode, cfg.CashMarket, false)

	seriesByCode := make(map[string][]DailyBar, len(targets))
	navByCode := make(map[string][]FundNAVPoint)
	var qtSyms []string
	var mu sync.Mutex
	var wg sync.WaitGroup
	var firstErr error

	for _, t := range targets {
		qtSyms = append(qtSyms, t.sym)
		tgt := t
		wg.Add(1)
		go func() {
			defer wg.Done()
			bars, err := s.upstream.FetchTencentKline(ctx, tgt.sym, 1800, "hfq")
			mu.Lock()
			if err != nil && firstErr == nil {
				firstErr = fmt.Errorf("%s: %w", tgt.code, err)
			} else if err == nil {
				seriesByCode[tgt.code] = bars
			}
			mu.Unlock()
		}()
		if tgt.qdii {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if list, err := s.upstream.FetchEastMoneyNAV(ctx, tgt.code, 20); err == nil {
					mu.Lock()
					navByCode[tgt.code] = list
					mu.Unlock()
				}
			}()
		}
	}

	spotByCode := make(map[string]float64, len(targets))
	wg.Add(1)
	go func() {
		defer wg.Done()
		if quotes, err := s.upstream.FetchTencentRealtime(ctx, qtSyms); err == nil {
			mu.Lock()
			for _, t := range targets {
				if q, ok := quotes[t.sym]; ok && q.Price > 0 {
					spotByCode[t.code] = q.Price
				}
			}
			mu.Unlock()
		}
	}()

	wg.Wait()
	if firstErr != nil {
		return nil, firstErr
	}
	return ComputeDual(cfg, seriesByCode, spotByCode, navByCode, s.nowFn())
}

func (s *Service) fetchAndComputeRatio(ctx context.Context, cfg RatioConfig) (*RatioSnapshot, error) {
	count := cfg.Years*255 + 60
	if count < 2600 {
		count = 2600
	}
	end := bjNow(s.nowFn())
	startDate := end.AddDate(-cfg.Years-1, 0, 0).Format(time.DateOnly)
	endDate := end.Format(time.DateOnly)
	fetch := func(sym string, displayCode, name *string) ([]DailyBar, error) {
		code := *displayCode
		if strings.HasPrefix(strings.ToUpper(sym), "H") || strings.HasPrefix(code, "H") || strings.HasPrefix(code, "93") {
			bars, err := s.upstream.FetchCSIndexPerf(ctx, code, startDate, endDate)
			if err == nil || code != "H00922" {
				return bars, err
			}
			// Label only this snapshot with the actual price index used.
			*name, *displayCode = "中证红利", "000922"
			sym = "sh000922"
		}
		return s.upstream.FetchTencentKline(ctx, sym, count, "")
	}
	var barsA, barsB []DailyBar
	var errA, errB error
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		barsA, errA = fetch(cfg.LegASym, &cfg.LegACode, &cfg.LegAName)
	}()
	go func() {
		defer wg.Done()
		barsB, errB = fetch(cfg.LegBSym, &cfg.LegBCode, &cfg.LegBName)
	}()
	wg.Wait()
	if errA != nil {
		return nil, fmt.Errorf("ratio legA: %w", errA)
	}
	if errB != nil {
		return nil, fmt.Errorf("ratio legB: %w", errB)
	}
	return ComputeRatio(cfg, barsA, barsB)
}

func (s *Service) fetchAndComputeDivChannel(ctx context.Context, cfg DivChannelConfig) (*DivChannelSnapshot, error) {
	endDate := bjNow(s.nowFn()).Format("2006-01-02")
	bars, err := s.upstream.FetchCSIndexPerf(ctx, cfg.IndexCode, cfg.FromDate, endDate)
	if err != nil {
		return nil, err
	}
	return ComputeDivChannel(cfg, bars)
}

func (s *Service) fetchAndComputeSG(ctx context.Context, cfg SGConfig) (*SGSnapshot, error) {
	endDate := bjNow(s.nowFn()).Format("2006-01-02")
	startDate := "2007-12-28"
	var stockBars, bondBars []DailyBar
	var errS, errB error
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		stockBars, errS = s.upstream.FetchCSIndexPerf(ctx, cfg.StockCode, startDate, endDate)
	}()
	go func() {
		defer wg.Done()
		bondBars, errB = s.upstream.FetchCSIndexPerf(ctx, cfg.BondCode, startDate, endDate)
	}()
	wg.Wait()
	if errS != nil {
		return nil, fmt.Errorf("sg stock: %w", errS)
	}
	if errB != nil {
		return nil, fmt.Errorf("sg bond: %w", errB)
	}
	return ComputeSG(cfg, stockBars, bondBars)
}

func (s *Service) fetchAndComputeFed(ctx context.Context, cfg FedConfig) (*FedSnapshot, error) {
	var bars []DailyBar
	var effr *EFFRQuote
	var errFred error
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		bars, errFred = s.upstream.FetchFredSeries(ctx, "DFEDTARL", "2008-01-01")
	}()
	go func() {
		defer wg.Done()
		if q, err := s.upstream.FetchNYFedEFFR(ctx); err == nil {
			effr = q
		}
	}()
	wg.Wait()
	if errFred != nil {
		return nil, errFred
	}

	s.mu.RLock()
	prev := s.snapshots[ModuleFed].Fed
	s.mu.RUnlock()

	return ComputeFed(cfg, bars, effr, prev, s.nowFn())
}

// ---------- Validation & Normalization ----------

func normalizeConfig(cfg Config) Config {
	def := DefaultConfig()
	if strings.TrimSpace(cfg.Meta.Title) == "" {
		cfg.Meta.Title = def.Meta.Title
	}
	if strings.TrimSpace(cfg.Meta.Subtitle) == "" {
		cfg.Meta.Subtitle = def.Meta.Subtitle
	}
	if strings.TrimSpace(cfg.Meta.Disclaimer) == "" {
		cfg.Meta.Disclaimer = def.Meta.Disclaimer
	}
	// Preserve the configured order, then append new defaults in release order.
	byKey := make(map[string]ModuleConfig, len(cfg.Modules))
	for _, m := range cfg.Modules {
		if IsValidModule(m.Key) {
			byKey[m.Key] = m
		}
	}
	mergedMods := make([]ModuleConfig, 0, len(def.Modules))
	var missing []ModuleConfig
	for _, dm := range def.Modules {
		if cur, ok := byKey[dm.Key]; ok {
			if strings.TrimSpace(cur.Title) == "" {
				cur.Title = dm.Title
			}
			if (cur.Key == ModuleDivChannel && cur.Subtitle == "中证红利全收益线性回归中轨与上下轨") ||
				(cur.Key == ModuleSG && cur.Subtitle == "沪深300全收益 × 二级债归一化叠加") ||
				(cur.Key == ModuleRatio && cur.Subtitle == "创业板指 ÷ 中证红利近十年历史分位") {
				cur.Subtitle = dm.Subtitle
			}
			mergedMods = append(mergedMods, cur)
		} else {
			missing = append(missing, dm)
		}
	}
	sort.Slice(mergedMods, func(i, j int) bool { return mergedMods[i].SortOrder < mergedMods[j].SortOrder })
	mergedMods = append(mergedMods, missing...)
	for i := range mergedMods {
		mergedMods[i].SortOrder = i + 1
	}
	cfg.Modules = mergedMods

	if len(cfg.Regime.Markets) == 0 {
		cfg.Regime.Markets = def.Regime.Markets
	}
	if cfg.Regime.Rule.MaLong <= 0 {
		cfg.Regime.Rule = def.Regime.Rule
	}
	if len(cfg.Dual.Pool) == 0 {
		cfg.Dual = def.Dual
	}
	if cfg.Dual.MaFast <= 0 {
		cfg.Dual.MaFast = def.Dual.MaFast
	}
	if cfg.Dual.MaSlow <= 0 {
		cfg.Dual.MaSlow = def.Dual.MaSlow
	}
	if cfg.Dual.SlopeDays <= 0 {
		cfg.Dual.SlopeDays = def.Dual.SlopeDays
	}
	if cfg.Dual.TopN <= 0 {
		cfg.Dual.TopN = def.Dual.TopN
	}
	if cfg.Dual.VolWin <= 1 {
		cfg.Dual.VolWin = def.Dual.VolWin
	}
	if cfg.Dual.VolWinBlend <= 1 {
		cfg.Dual.VolWinBlend = def.Dual.VolWinBlend
	}
	if cfg.Fed.MinMoveBp <= 0 {
		cfg.Fed.MinMoveBp = def.Fed.MinMoveBp
	}
	if cfg.Fed.WidthBp <= 0 {
		cfg.Fed.WidthBp = def.Fed.WidthBp
	}
	if cfg.Fed.PauseDays <= 0 {
		cfg.Fed.PauseDays = def.Fed.PauseDays
	}
	if cfg.Fed.NoticeFreshDays <= 0 {
		cfg.Fed.NoticeFreshDays = def.Fed.NoticeFreshDays
	}
	if strings.TrimSpace(cfg.Ratio.LegASym) == "" {
		cfg.Ratio = def.Ratio
	}
	if cfg.Ratio.LegBSym == "sh000922" && cfg.Ratio.LegBCode == "000922" {
		cfg.Ratio.LegBSym = def.Ratio.LegBSym
		cfg.Ratio.LegBCode = def.Ratio.LegBCode
		cfg.Ratio.LegBName = def.Ratio.LegBName
	}
	if strings.TrimSpace(cfg.DivChannel.IndexCode) == "" {
		cfg.DivChannel = def.DivChannel
	}
	if strings.TrimSpace(cfg.SG.StockCode) == "" {
		cfg.SG = def.SG
	}
	return cfg
}

func validateConfig(cfg Config) error {
	if cfg.Regime.Rule.MaLong < 60 || cfg.Regime.Rule.MidMa < 5 || cfg.Regime.Rule.MidMa >= cfg.Regime.Rule.MaLong {
		return fmt.Errorf("市场状态均线周期不合法（需满足 5 <= 中期均线 < 年线且年线 >= 60）")
	}
	seenKey := map[string]bool{}
	for _, m := range cfg.Regime.Markets {
		if strings.TrimSpace(m.Key) == "" || strings.TrimSpace(m.Sym) == "" || strings.TrimSpace(m.Name) == "" {
			return fmt.Errorf("市场状态标的存在空的 key / 名称 / 代码")
		}
		if seenKey[m.Key] {
			return fmt.Errorf("市场状态标的 key 重复：%s", m.Key)
		}
		seenKey[m.Key] = true
	}
	if len(cfg.Dual.Pool) == 0 {
		return fmt.Errorf("双动量基金候选池不能为空")
	}
	if cfg.Dual.MaFast >= cfg.Dual.MaSlow {
		return fmt.Errorf("双动量快均线必须小于慢均线")
	}
	if cfg.Dual.VolFloor <= 0 || cfg.Dual.VolFloor > 1 {
		return fmt.Errorf("双动量仓位下限需在 (0, 1] 范围内")
	}
	if cfg.Ratio.BuyPct <= cfg.Ratio.SellPct || cfg.Ratio.BuyPct > 100 || cfg.Ratio.SellPct < 0 {
		return fmt.Errorf("红利比价买入分位必须大于卖出分位，且在 0~100 之间")
	}
	if cfg.SG.BuyPct >= cfg.SG.SellPct || cfg.SG.SellPct > 100 || cfg.SG.BuyPct < 0 {
		return fmt.Errorf("股债收益差买入分位必须小于卖出分位，且在 0~100 之间")
	}
	if cfg.DivChannel.KSigma <= 0 || cfg.DivChannel.KSigma > 5 {
		return fmt.Errorf("红利通道宽度倍数须大于 0 且不超过 5")
	}
	return nil
}

// Diversify across banking, consumer, EVs, healthcare, semis, optical equipment,
// utilities, resources, financials, appliances, telecom and industrials.
var breadthBasket = []string{
	"sh600036", "sh601398", "sh600519", "sz000858", "sz300750", "sz002594",
	"sh600276", "sz300760", "sh688981", "sz002371", "sz300308", "sz002475",
	"sh600900", "sh600905", "sh601899", "sh601088", "sh600030", "sh601318",
	"sz000333", "sz000651", "sh600941", "sz000063", "sh600760", "sh600031",
	"sh601857", "sh600309", "sz002352", "sh601006", "sz002714", "sh600690",
}

func (s *Service) cachedBreadth() []SentimentBreadthPt {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if prev := s.snapshots[ModuleSentiment].Sentiment; prev != nil {
		return prev.BreadthHistory
	}
	return nil
}

func (s *Service) fetchBreadth(ctx context.Context) ([]SentimentBreadthPt, error) {
	// 320 bars yield 71 full annual averages. Reuse earlier observations
	// from recent full snapshots. Bootstrap in one larger request per stock
	// when the cache cannot cover the beginning of the chart.
	const normalCount = 320
	const warmup = 249
	cached := s.cachedBreadth()
	count := warmup + breadthDays
	if len(cached) == breadthDays {
		age := dayDiff(cached[len(cached)-1].D, bjNow(s.nowFn()).Format("2006-01-02"))
		if age >= 0 && age < normalCount-warmup {
			count = normalCount
		}
	}
	group, ctx := errgroup.WithContext(ctx)
	group.SetLimit(3)
	series := make([][]DailyBar, len(breadthBasket))
	for i, sym := range breadthBasket {
		group.Go(func() error {
			if err := ctx.Err(); err != nil {
				return err
			}
			bars, err := s.upstream.FetchTencentKline(ctx, sym, count, "qfq")
			if err != nil {
				return fmt.Errorf("市场宽度 %s：%w", sym, err)
			}
			if len(bars) < 250 {
				return fmt.Errorf("市场宽度 %s 历史数据不足", sym)
			}
			series[i] = bars
			return nil
		})
	}
	if err := group.Wait(); err != nil {
		return nil, err
	}
	fresh := ComputeBreadthHistory(series)
	// Suspensions can produce extra early dates with only a few eligible stocks.
	fresh = fresh[max(0, len(fresh)-(count-warmup)):]
	if count == normalCount && len(fresh) > 0 && len(fresh) < breadthDays {
		end := sort.Search(len(cached), func(i int) bool { return cached[i].D >= fresh[0].D })
		start := max(0, end-(breadthDays-len(fresh)))
		// A published slice may still be held by concurrent dashboard readers.
		fresh = append(cached[start:end:end], fresh...)
	}
	return fresh, nil
}

type sentimentInputs struct {
	industries              []TencentIndustryRow
	gainers, losers, median []TencentRankRow
	strongUp, deepDown      int
	quotes                  map[string]RealtimeQuote
}

func (s *Service) fetchSentimentInputs(ctx context.Context, fast bool) (sentimentInputs, error) {
	if fast {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, liveBudget)
		defer cancel()
	}
	group, fetchCtx := errgroup.WithContext(ctx)
	var in sentimentInputs
	var total int
	group.Go(func() error {
		var err error
		in.industries, err = s.upstream.FetchTencentIndustries(fetchCtx)
		return err
	})
	group.Go(func() error {
		page, err := s.upstream.FetchTencentAStockRank(fetchCtx, "up", 0, 200)
		in.losers = page.Rows
		return err
	})
	group.Go(func() error {
		page, err := s.upstream.FetchTencentAStockRank(fetchCtx, "down", 0, 200)
		if err != nil {
			return err
		}
		if page.Total < 1 {
			return fmt.Errorf("全市场排行为空")
		}
		total = page.Total
		in.gainers = page.Rows
		// Offsets are zero-based: even totals straddle total/2, odd totals
		// have just one middle observation. Both use one two-row request.
		middle, err := s.upstream.FetchTencentAStockRank(fetchCtx, "down", (page.Total-1)/2, 2)
		if err != nil {
			return err
		}
		n := 2 - page.Total%2
		if middle.Total != page.Total || len(middle.Rows) < n {
			return fmt.Errorf("全市场排行中位数数据不完整")
		}
		in.median = middle.Rows[:n]
		return nil
	})
	group.Go(func() error {
		symbols := []string{"sh000300"}
		for _, basket := range [][]basketStock{hkTechBasket, usMegaBasket} {
			for _, stock := range basket {
				symbols = append(symbols, stock.code)
			}
		}
		var err error
		in.quotes, err = s.upstream.FetchTencentRealtime(fetchCtx, symbols)
		return err
	})
	if err := group.Wait(); err != nil {
		return in, err
	}

	// Tail counts are optional. Leave time to publish the main live snapshot.
	if deadline, ok := ctx.Deadline(); ok {
		var cancel context.CancelFunc
		ctx, cancel = context.WithDeadline(ctx, deadline.Add(-100*time.Millisecond))
		defer cancel()
	}
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		in.strongUp = s.probeTail(ctx, "down", 1, total, in.gainers, in.median)
	}()
	go func() {
		defer wg.Done()
		in.deepDown = s.probeTail(ctx, "up", -1, total, in.losers, in.median)
	}()
	wg.Wait()
	return in, nil
}

// probeTail locates the first rank below 5% in the chosen direction. Zero
// means to keep the count from the original page, including on probe failure.
func (s *Service) probeTail(ctx context.Context, dir string, sign float64, total int, rows, median []TencentRankRow) int {
	const pageSize = 200
	if len(rows) != pageSize || total <= pageSize {
		return 0
	}
	if last := rankNumber(rows[pageSize-1].ZDF); last == nil || sign*(*last) < 5 {
		return 0
	}
	lo, hi := pageSize, min(total, 5000)
	// Reuse the central ranks (fetched in descending order) as free bounds.
	for i, row := range median {
		idx := (total-1)/2 + i
		if sign < 0 {
			idx = total - 1 - idx
		}
		if v := rankNumber(row.ZDF); v != nil && idx >= lo && idx < hi {
			if sign*(*v) >= 5 {
				lo = idx + 1
			} else {
				hi = idx
			}
		}
	}
	for remaining := 5; remaining > 0 && lo < hi; remaining-- {
		if ctx.Err() != nil {
			return 0
		}
		// Five single comparisons distinguish only 32 possible counts.
		// Read the unresolved interval on the final call. For exceptionally
		// large lists widen the middle probe to stay within five calls.
		width := hi - lo
		count := 1
		if remaining == 1 || width > pageSize<<(remaining-1) {
			count = min(width, pageSize)
		}
		mid := lo + (width-count+1)/2
		page, err := s.upstream.FetchTencentAStockRank(ctx, dir, mid, count)
		if err != nil || ctx.Err() != nil || page.Total != total || len(page.Rows) != count {
			return 0
		}
		passed := 0
		for _, row := range page.Rows {
			v := rankNumber(row.ZDF)
			if v == nil {
				return 0
			}
			if sign*(*v) < 5 {
				break
			}
			passed++
		}
		switch passed {
		case 0:
			hi = mid
		case count:
			lo = mid + count
		default:
			return mid + passed
		}
	}
	return lo
}
