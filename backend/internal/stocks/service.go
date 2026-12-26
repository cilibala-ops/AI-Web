package stocks

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"sort"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"

	"observatory/internal/cache"
	"observatory/internal/radar"
)

var ErrBusy = errors.New("同步进行中")
var ErrScope = errors.New("无效的同步范围")

type Service struct {
	xray                   XRayUpstream
	xraySF                 singleflight.Group
	fxSF                   singleflight.Group
	fxSnapshot             map[string]float64
	fxExpires              time.Time
	searchSF               singleflight.Group
	xrayCache              *cache.LRU[XRay]
	noData                 *cache.LRU[bool]
	searches               *cache.LRU[[]StockMatch]
	cacheMu                sync.RWMutex
	cacheGen               uint64
	revision               uint64
	xrayMu                 sync.Mutex
	xrayVisits             map[string][]time.Time
	xraySlots              chan struct{}
	db                     *sql.DB
	market                 radar.Upstream
	sec                    SECUpstream
	now                    func() time.Time
	barDelay, managerDelay time.Duration
	syncMu                 sync.Mutex
	liveMu                 sync.Mutex
	// Published snapshots are immutable. No network or SQLite work under mu.
	mu       sync.RWMutex
	details  map[string]Detail
	overview Overview
	chains   Chains
	calendar Calendar
}

func stamp(t time.Time) string      { return t.UTC().Format(time.RFC3339Nano) }
func parseStamp(v string) time.Time { t, _ := time.Parse(time.RFC3339Nano, v); return t }

func NewService(db *sql.DB, market radar.Upstream, sec SECUpstream) *Service {
	if market == nil {
		market = radar.NewHTTPUpstream()
	}
	if sec == nil {
		sec = NewHTTPSECUpstream()
	}
	s := &Service{
		xrayCache: cache.New[XRay](64), noData: cache.New[bool](256), searches: cache.New[[]StockMatch](256),
		db: db, market: market, sec: sec, now: time.Now,
		xray: NewHTTPXRayUpstream(), xrayVisits: make(map[string][]time.Time), xraySlots: make(chan struct{}, 8),
		barDelay: 150 * time.Millisecond, managerDelay: 350 * time.Millisecond,
		details: map[string]Detail{}, chains: topology(),
	}
	for _, m := range managers {
		d := Detail{Summary: Summary{Manager: m, Status: "pending"}, Holdings: []Holding{}, Exited: []Holding{}}
		var payload, status string
		var cached Detail
		err := db.QueryRow("SELECT payload_json,status FROM sec_13f_snapshots WHERE cik=?", m.CIK).Scan(&payload, &status)
		if err == nil && json.Unmarshal([]byte(payload), &cached) == nil && cached.CIK == m.CIK {
			d = cached
			d.Manager = m
			d.Status = status
		}
		s.details[m.CIK] = d
	}
	s.overview = overview(s.details)
	var c Chains
	if !s.load("chains", &c).IsZero() && len(c.Chains) == len(s.chains.Chains) {
		s.chains = c
		s.revision++
	}
	var history map[string][]radar.DailyBar
	at := s.load("earnings", &history)
	s.calendar = calendar(history, at)
	return s
}

func (s *Service) load(key string, dst any) time.Time {
	var payload, at string
	if s.db.QueryRow("SELECT payload_json,updated_at FROM stocks_cache WHERE key=?", key).Scan(&payload, &at) != nil || json.Unmarshal([]byte(payload), dst) != nil {
		return time.Time{}
	}
	return parseStamp(at)
}

func (s *Service) save(key string, v any, t time.Time) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = s.db.Exec("INSERT OR REPLACE INTO stocks_cache(key,payload_json,updated_at) VALUES(?,?,?)", key, string(b), stamp(t))
	return err
}

func (s *Service) Overview() Overview { s.mu.RLock(); defer s.mu.RUnlock(); return s.overview }
func (s *Service) Manager(cik string) (Detail, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	d, ok := s.details[cik]
	return d, ok
}
func (s *Service) Chains() Chains { s.mu.RLock(); defer s.mu.RUnlock(); return s.chains }

func calendar(history map[string][]radar.DailyBar, at time.Time) Calendar {
	var c Calendar
	if !at.IsZero() {
		c.UpdatedAt = stamp(at)
	}
	for _, f := range flagships {
		c.Items = append(c.Items, volatility(f, history[f.symbol]))
	}
	return c
}

func (s *Service) Earnings() Calendar {
	s.mu.RLock()
	c := s.calendar
	s.mu.RUnlock()
	c.Items = append([]Earnings(nil), c.Items...)
	now := s.now()
	for i, f := range flagships {
		schedule(&c.Items[i], f, now)
	}
	sort.SliceStable(c.Items, func(i, j int) bool { return c.Items[i].WindowStart < c.Items[j].WindowStart })
	return c
}

func (s *Service) Revision() uint64 { s.mu.RLock(); defer s.mu.RUnlock(); return s.revision }

func (s *Service) marketFresh(ctx context.Context) bool {
	for _, chain := range s.Chains().Chains {
		for _, n := range chain.Nodes {
			if n.Change20d != nil && n.Vol20d == nil {
				return false
			}
		}
	}
	var chains, earnings string
	err := s.db.QueryRowContext(ctx, "SELECT (SELECT updated_at FROM stocks_cache WHERE key='chains'),(SELECT updated_at FROM stocks_cache WHERE key='earnings')").Scan(&chains, &earnings)
	now := s.now()
	return err == nil && now.Sub(parseStamp(chains)) < 4*time.Hour && now.Sub(parseStamp(earnings)) < 4*time.Hour
}

func (s *Service) Start(ctx context.Context) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)

		if pause(ctx, 10*time.Second) != nil {
			return
		}
		scope := "all"
		if s.marketFresh(ctx) {
			scope = "13f"
		}
		for {
			if err := s.sync(ctx, scope, false); err != nil && ctx.Err() == nil {
				log.Printf("stocks: %v", err)
			}
			scope = "all"
			// Wait from completion so the sixth run sees the entire
			// previous batch past its 24h TTL, including the last filer.
			if pause(ctx, 4*time.Hour) != nil {
				return
			}
		}
	}()
	return done
}

func (s *Service) AdminSync(ctx context.Context, scope string) error {
	defer s.clearLookups()
	return s.sync(ctx, scope, true)
}

func (s *Service) sync(ctx context.Context, scope string, force bool) error {
	if scope != "all" && scope != "13f" && scope != "chains" {
		return ErrScope
	}
	if !s.syncMu.TryLock() {
		return ErrBusy
	}
	defer s.syncMu.Unlock()
	var err error
	if scope != "13f" {
		err = s.syncMarket(ctx)
	}
	if scope != "chains" && ctx.Err() == nil {
		err = errors.Join(err, s.syncManagers(ctx, force))
	}
	return err
}

func (s *Service) syncManagers(ctx context.Context, force bool) error {
	var pending []Manager
	for _, m := range managers {
		d, _ := s.Manager(m.CIK)
		if force || d.Status != "ok" || (len(d.Holdings) > 0 && d.PriorTotalValueUSD == 0) || s.now().Sub(parseStamp(d.FetchedAt)) >= 24*time.Hour {
			pending = append(pending, m)
		}
	}
	if len(pending) == 0 {
		return nil
	}
	var names map[string]string
	var errs []error
	if s.now().Sub(s.load("tickers", &names)) >= 24*time.Hour {
		if fresh, err := s.sec.Tickers(ctx); err == nil && len(fresh) > 0 {
			names = fresh
			errs = append(errs, s.save("tickers", names, s.now()))
		} else if err != nil {
			errs = append(errs, err)
		}
	}
	for i, m := range pending {
		if i > 0 {
			if err := pause(ctx, s.managerDelay); err != nil {
				return err
			}
		}
		d, err := s.fetchManager(ctx, m, names)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		msg := ""
		if err != nil {
			errs = append(errs, fmt.Errorf("%s: %w", m.Fund, err))
			msg = err.Error()
			d, _ = s.Manager(m.CIK)
			d.Status = "error"
		}
		b, err := json.Marshal(d)
		if err == nil {
			_, err = s.db.Exec(`INSERT OR REPLACE INTO sec_13f_snapshots(cik,manager_name,payload_json,report_date,filing_date,fetched_at,status,error_msg) VALUES(?,?,?,?,?,?,?,?)`, m.CIK, m.Name, string(b), d.ReportDate, d.FilingDate, d.FetchedAt, d.Status, msg)
		}
		if err != nil {
			errs = append(errs, err)
			continue
		}
		// syncMu serializes writers. Build the ranking before publishing
		// so reads don't wait on the cross-manager sort.
		s.mu.RLock()
		next := make(map[string]Detail, len(s.details))
		for cik, detail := range s.details {
			next[cik] = detail
		}
		s.mu.RUnlock()
		next[m.CIK] = d
		ranking := overview(next)
		s.mu.Lock()
		s.details = next
		s.revision++
		s.overview = ranking
		s.mu.Unlock()
	}
	return errors.Join(errs...)
}

func (s *Service) fetchManager(ctx context.Context, m Manager, names map[string]string) (Detail, error) {
	f, err := s.sec.Filings(ctx, m.CIK)
	if err != nil {
		return Detail{}, err
	}
	if len(f) < 2 {
		return Detail{}, errors.New("missing prior filing")
	}
	cur, err := s.sec.Positions(ctx, m.CIK, f[0])
	if err != nil {
		return Detail{}, err
	}
	prev, err := s.sec.Positions(ctx, m.CIK, f[1])
	if err != nil {
		return Detail{}, err
	}
	if len(cur) == 0 || len(prev) == 0 {
		return Detail{}, errors.New("empty filing")
	}
	return compare(Summary{Manager: m, ReportDate: f[0].ReportDate, PriorDate: f[1].ReportDate, FilingDate: f[0].FilingDate, FetchedAt: stamp(s.now()), Status: "ok"}, cur, prev, names), nil
}

func symbols(c Chains) []string {
	var syms []string
	seen := map[string]bool{}
	for _, chain := range c.Chains {
		for _, n := range chain.Nodes {
			if !seen[n.Symbol] {
				syms = append(syms, n.Symbol)
				seen[n.Symbol] = true
			}
		}
	}
	return syms
}

// Copy only the slices being updated. Edges and existing numbers are immutable.
func updateNodes(snapshot Chains, apply func(*Node)) Chains {
	snapshot.Chains = append([]Chain(nil), snapshot.Chains...)
	for i := range snapshot.Chains {
		c := &snapshot.Chains[i]
		c.Nodes = append([]Node(nil), c.Nodes...)
		for j := range c.Nodes {
			apply(&c.Nodes[j])
		}
		summarize(c)
	}
	return snapshot
}

func (s *Service) publish(c Chains) error {
	err := s.save("chains", c, s.now())
	s.mu.Lock()
	s.chains = c
	s.revision++
	s.mu.Unlock()
	return err
}

func (s *Service) RefreshChainsLive(ctx context.Context) (Chains, bool, error) {
	return s.quotes(ctx, true)
}

func (s *Service) quotes(ctx context.Context, manual bool) (Chains, bool, error) {
	if !s.liveMu.TryLock() {
		return s.Chains(), false, nil
	}
	defer s.liveMu.Unlock()
	c := s.Chains()
	now := s.now()
	if manual {
		if now.Before(parseStamp(c.RefreshAfter)) {
			return c, false, nil
		}
		c.RefreshAfter = stamp(now.Add(time.Minute))
		s.mu.Lock()
		s.chains = c
		s.revision++
		s.mu.Unlock()
	}
	syms := symbols(c)
	quotes, err := s.market.FetchTencentRealtime(ctx, syms)
	if err != nil {
		if manual {
			err = errors.Join(err, s.save("chains", c, now))
		}
		return c, true, err
	}
	count := 0
	c = updateNodes(c, func(n *Node) {
		q := quotes[n.Symbol]
		if change := pct(q.Price, q.Prev); change != nil {
			n.Price, n.Change1d, n.QuoteDate = &q.Price, change, q.Date
			count++
		}
	})
	if count > 0 {
		c.UpdatedAt = stamp(now)
	}
	if count < len(syms) {
		err = fmt.Errorf("quotes available for %d/%d", count, len(syms))
	}
	return c, true, errors.Join(err, s.publish(c))
}

func (s *Service) syncMarket(ctx context.Context) error {
	_, _, err := s.quotes(ctx, false)
	errs := []error{err}
	bars := map[string][]radar.DailyBar{}
	fetch := func(sym string, n int) []radar.DailyBar {
		if pause(ctx, s.barDelay) != nil {
			return nil
		}
		call, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		b, err := s.market.FetchTencentKline(call, sym, n, "qfq")
		if err != nil || len(b) < 21 {
			errs = append(errs, fmt.Errorf("history unavailable for %s: %v", sym, err))
			return nil
		}
		return b
	}
	for _, sym := range symbols(s.Chains()) {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if b := fetch(sym, 40); len(b) > 0 {
			bars[sym] = b
		}
	}
	// Merge into the newest live snapshot, including a refresh during kline I/O.
	s.liveMu.Lock()
	c := updateNodes(s.Chains(), func(n *Node) {
		if b := bars[n.Symbol]; len(b) > 0 {
			n.Vol20d = dailyVolatility(b)
			n.Change5d, n.Change20d, n.BarDate = trailing(b, 5), trailing(b, 20), b[len(b)-1].Date
		}
	})
	if len(bars) > 0 {
		c.HistoryAt = stamp(s.now())
		errs = append(errs, s.publish(c))
	}
	s.liveMu.Unlock()
	var history map[string][]radar.DailyBar
	if s.load("earnings", &history).IsZero() || history == nil {
		history = map[string][]radar.DailyBar{}
	}
	changed := false
	for _, f := range flagships {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		// Keep two years of actual reactions and a full calendar year of daily returns.
		if b := fetch(f.symbol, 520); len(b) > 0 {
			history[f.symbol] = b
			changed = true
		}
	}
	if changed {
		now := s.now()
		errs = append(errs, s.save("earnings", history, now))
		cal := calendar(history, now)
		s.mu.Lock()
		s.calendar = cal
		s.mu.Unlock()
	}
	return errors.Join(errs...)
}
