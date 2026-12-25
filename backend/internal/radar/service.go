package radar

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"sort"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"
)

const (
	configDBKey      = "radar_config_v1"
	liveCooldown     = 60 * time.Second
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
	case ModuleFed:
		st.Fed = decodeSnapshot[FedSnapshot](payload)
	}
}

func (st *storedSnapshot) hasPayload() bool {
	return st.Regime != nil || st.Dual != nil || st.Ratio != nil ||
		st.DivChannel != nil || st.SG != nil || st.Fed != nil
}

type Service struct {
	db       *sql.DB
	upstream Upstream
	nowFn    func() time.Time

	mu         sync.RWMutex
	cfg        Config
	cfgRev     uint64
	snapshots  map[string]storedSnapshot
	lastLiveAt time.Time
	sf         singleflight.Group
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
		st.decode(payload)
		s.snapshots[st.Module] = st
	}
	return rows.Err()
}

// Start launches the background periodic scheduler.
func (s *Service) Start(ctx context.Context) {
	go func() {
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
				// Refresh regime intraday during China/HK trading hours (09:20-16:15) on weekdays.
				if wd >= time.Monday && wd <= time.Friday && hm >= 9*60+20 && hm <= 16*60+15 {
					if err := s.SyncModule(ctx, ModuleRegime, "intraday"); err != nil && ctx.Err() == nil {
						log.Printf("radar intraday regime sync: %v", err)
					}
				}
			case <-fullTicker.C:
				s.SyncAll(ctx, "schedule")
			}
		}
	}()
}

func (s *Service) syncStaleOnStartup(ctx context.Context) {
	s.mu.RLock()
	need := make([]string, 0, len(AllModuleKeys))
	now := s.nowFn()
	for _, key := range AllModuleKeys {
		st, ok := s.snapshots[key]
		if !ok || !st.hasPayload() {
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
		return Config{}, fmt.Errorf("unknown reset section: %s", section)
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
			h.ErrorMsg = st.ErrorMsg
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
			h.ErrorMsg = st.ErrorMsg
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
	s.mu.Unlock()

	var wg sync.WaitGroup
	var errRegime, errRatio error
	wg.Add(2)
	go func() {
		defer wg.Done()
		errRegime = s.SyncModule(ctx, ModuleRegime, "live")
	}()
	go func() {
		defer wg.Done()
		errRatio = s.SyncModule(ctx, ModuleRatio, "live")
	}()
	wg.Wait()

	var combinedErr error
	if errRegime != nil && errRatio != nil {
		combinedErr = fmt.Errorf("regime: %v; ratio: %v", errRegime, errRatio)
	}
	return s.GetPublicDashboard(), true, combinedErr
}

func (s *Service) SyncAll(ctx context.Context, trigger string) map[string]string {
	results := make(map[string]string, len(AllModuleKeys))
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, key := range AllModuleKeys {
		k := key
		wg.Add(1)
		go func() {
			defer wg.Done()
			err := s.SyncModule(ctx, k, trigger)
			mu.Lock()
			if err != nil {
				results[k] = err.Error()
			} else {
				results[k] = "ok"
			}
			mu.Unlock()
		}()
	}
	wg.Wait()
	return results
}

func (s *Service) SyncModule(ctx context.Context, module, trigger string) error {
	if !IsValidModule(module) {
		return fmt.Errorf("unknown radar module: %s", module)
	}
	s.mu.RLock()
	cfg := s.cfg
	rev := s.cfgRev
	s.mu.RUnlock()

	sfKey := fmt.Sprintf("%s#%d", module, rev)
	_, err, _ := s.sf.Do(sfKey, func() (any, error) {
		start := s.nowFn()
		var (
			payload  any
			dataDate string
			syncErr  error
		)
		switch module {
		case ModuleRegime:
			snap, err := s.fetchAndComputeRegime(ctx, cfg.Regime)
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

		if syncErr != nil {
			s.recordFailure(module, trigger, syncErr.Error(), fetchedAt, durMs)
			return nil, syncErr
		}
		raw, err := json.Marshal(payload)
		if err != nil {
			s.recordFailure(module, trigger, err.Error(), fetchedAt, durMs)
			return nil, err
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
	s.mu.Unlock()

	_, _ = s.db.Exec(
		`INSERT OR REPLACE INTO radar_snapshots (module, payload_json, data_date, fetched_at, status, error_msg, duration_ms) VALUES (?, ?, ?, ?, 'ok', '', ?)`,
		module, string(payload), dataDate, fetchedAt, durMs,
	)
	s.appendSyncLog(module, trigger, "ok", fmt.Sprintf("同步成功（数据日 %s）", dataDate), durMs, fetchedAt)
}

func (s *Service) recordFailure(module, trigger, errMsg, fetchedAt string, durMs int64) {
	s.mu.Lock()
	prev, exists := s.snapshots[module]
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
	var barsA, barsB []DailyBar
	var errA, errB error
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		barsA, errA = s.upstream.FetchTencentKline(ctx, cfg.LegASym, count, "")
	}()
	go func() {
		defer wg.Done()
		barsB, errB = s.upstream.FetchTencentKline(ctx, cfg.LegBSym, count, "")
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
	// Ensure all 6 modules are present.
	byKey := make(map[string]ModuleConfig, len(cfg.Modules))
	for _, m := range cfg.Modules {
		if IsValidModule(m.Key) {
			byKey[m.Key] = m
		}
	}
	mergedMods := make([]ModuleConfig, 0, len(def.Modules))
	for _, dm := range def.Modules {
		if cur, ok := byKey[dm.Key]; ok {
			if strings.TrimSpace(cur.Title) == "" {
				cur.Title = dm.Title
			}
			mergedMods = append(mergedMods, cur)
		} else {
			mergedMods = append(mergedMods, dm)
		}
	}
	sort.Slice(mergedMods, func(i, j int) bool { return mergedMods[i].SortOrder < mergedMods[j].SortOrder })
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
		return fmt.Errorf("双动量 ETF 候选池不能为空")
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
		return fmt.Errorf("红利通道 σ 倍数需在 (0, 5] 范围内")
	}
	return nil
}
