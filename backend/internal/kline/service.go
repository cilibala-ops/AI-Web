package kline

import (
	"container/list"
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	randv2 "math/rand/v2"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"observatory/internal/radar"
)

const (
	warmup   = 60
	capacity = 2000
	ttl      = 2 * time.Hour
)

var (
	ErrBusy     = errors.New("题库同步进行中")
	ErrExpired  = errors.New("本局已过期，请新开一局")
	ErrConflict = errors.New("本局进度已锁定，无法修改此前的操作")
	ErrLimited  = errors.New("操作过于频繁，请稍后重试")
)

type Service struct {
	db             *sql.DB
	upstream       radar.Upstream
	now            func() time.Time
	mu             sync.Mutex
	creations      map[string][]time.Time
	coverageMu     sync.Mutex
	cachedCoverage map[string]coverage
	stats          Stats
	boards         map[string][]Entry
	sessions       map[string]*list.Element
	recent         list.List
	syncMu         sync.Mutex
	syncing        atomic.Bool
	submitMu       sync.Mutex
	submissions    map[string][]time.Time
}

func NewService(db *sql.DB, upstream radar.Upstream) *Service {
	return &Service{
		db: db, upstream: upstream, now: time.Now,
		creations: make(map[string][]time.Time), boards: make(map[string][]Entry),
		sessions:    make(map[string]*list.Element),
		submissions: make(map[string][]time.Time),
	}
}

type Session struct {
	SessionID   string     `json:"sessionId"`
	WarmupCount int        `json:"warmupCount"`
	Rounds      int        `json:"rounds"`
	Bars        []BlindBar `json:"bars"`
	FutureBars  []BlindBar `json:"futureBars,omitempty"`
	Fallback    bool       `json:"fallback"`
}

type game struct {
	mu       sync.Mutex
	id       string
	expires  time.Time
	stock    stock
	fallback bool
	bars     []BlindBar
	dates    []string
	cursor   int
	stepped  bool
	actions  []TradeAction
	lastStep StepRequest
	reveal   *Reveal
}

func (s *Service) remember(g *game) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.recent.Len() >= capacity {
		victim := s.recent.Back()
		now := s.now()
		for e := victim; e != nil; e = e.Prev() {
			if !now.Before(e.Value.(*game).expires) {
				victim = e
				break
			}
		}
		old := s.recent.Remove(victim).(*game)
		delete(s.sessions, old.id)
	}
	s.sessions[g.id] = s.recent.PushFront(g)
}

func (s *Service) lookup(id string) (*game, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e := s.sessions[id]
	if e == nil {
		return nil, ErrExpired
	}
	g := e.Value.(*game)
	if !s.now().Before(g.expires) {
		s.recent.Remove(e)
		delete(s.sessions, id)
		return nil, ErrExpired
	}
	s.recent.MoveToFront(e)
	return g, nil
}

func validMarket(m string) bool { return m == "all" || m == "cn" || m == "hk" || m == "us" }

func (s *Service) sample(ctx context.Context, market string, n int) (stock, []radar.DailyBar, bool, error) {
	all, err := s.coverage(ctx)
	if err != nil {
		return stock{}, nil, false, err
	}
	var eligible []stock
	for _, v := range corpus {
		if (market == "all" || market == v.market) && all[v.symbol].count >= n {
			eligible = append(eligible, v)
		}
	}
	if len(eligible) == 0 {
		if market == "all" {
			market = []string{"cn", "hk", "us"}[randv2.IntN(3)]
		}
		bars := demos[market]
		start := randv2.IntN(len(bars) - n + 1)
		return stock{"demo-" + market, "内置模拟行情", market}, bars[start : start+n], true, nil
	}
	v := eligible[randv2.IntN(len(eligible))]
	offset := randv2.IntN(all[v.symbol].count - n + 1)
	rows, err := s.db.QueryContext(ctx, `SELECT trade_date,open,high,low,close,volume FROM kline_bars WHERE symbol=? ORDER BY trade_date LIMIT ? OFFSET ?`, v.symbol, n, offset)
	if err != nil {
		return stock{}, nil, false, err
	}
	defer rows.Close()
	bars := make([]radar.DailyBar, 0, n)
	for rows.Next() {
		var b radar.DailyBar
		if err := rows.Scan(&b.Date, &b.Open, &b.High, &b.Low, &b.Close, &b.Volume); err != nil {
			return stock{}, nil, false, err
		}
		bars = append(bars, b)
	}
	if err := rows.Err(); err != nil {
		return stock{}, nil, false, err
	}
	if len(bars) != n {
		return stock{}, nil, false, ErrInvalid
	}
	return v, bars, false, nil
}

func (s *Service) allowCreation(ip string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	cutoff := now.Add(-5 * time.Minute)
	hits := s.creations[ip]
	for len(hits) > 0 && !hits[0].After(cutoff) {
		hits = hits[1:]
	}
	if len(hits) >= 60 {
		return false
	}
	if len(hits) == 0 && len(s.creations) >= 4096 {
		for key, times := range s.creations {
			if !times[len(times)-1].After(cutoff) {
				delete(s.creations, key)
			}
		}
		if len(s.creations) >= 4096 {
			return false
		}
	}
	s.creations[ip] = append(hits, now)
	return true
}

func (s *Service) CreateSession(ctx context.Context, market string, rounds int, ip string) (Session, error) {
	if market == "" {
		market = "all"
	}
	if rounds == 0 {
		rounds = 60
	}
	if !validMarket(market) || (rounds != 60 && rounds != 90 && rounds != 120) {
		return Session{}, ErrInvalid
	}
	if !s.allowCreation(ip) {
		return Session{}, ErrLimited
	}
	v, raw, fallback, err := s.sample(ctx, market, warmup+rounds)
	if err != nil {
		return Session{}, err
	}
	g := &game{
		id: rand.Text(), stock: v, fallback: fallback, expires: s.now().Add(ttl), cursor: warmup - 1,
		bars: make([]BlindBar, 0, len(raw)), dates: make([]string, 0, len(raw)),
	}
	base := raw[g.cursor].Close
	if !(base > 0) {
		return Session{}, ErrInvalid
	}
	for _, b := range raw {
		g.bars = append(g.bars, BlindBar{b.Open / base * 100, b.High / base * 100, b.Low / base * 100, b.Close / base * 100, b.Volume})
		g.dates = append(g.dates, b.Date)
	}
	s.remember(g)
	return Session{
		SessionID:   g.id,
		WarmupCount: warmup,
		Rounds:      rounds,
		Bars:        slices.Clone(g.bars[:warmup]),
		FutureBars:  slices.Clone(g.bars[warmup:]),
		Fallback:    fallback,
	}, nil
}

type StepRequest struct {
	BarIdx int          `json:"barIdx"`
	Days   int          `json:"days"`
	Action *TradeAction `json:"action,omitempty"`
}

// Lock in the decision before releasing tomorrow's price. A retry of the
// most recent step can recover a lost response without executing twice.
func (s *Service) Step(id string, req StepRequest) ([]BlindBar, error) {
	g, err := s.lookup(id)
	if err != nil {
		return nil, err
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.reveal != nil {
		return nil, ErrConflict
	}
	if req.BarIdx != g.cursor {
		last := g.lastStep
		if last.Days > 0 && last.BarIdx == req.BarIdx && last.Days == req.Days &&
			((last.Action == nil && req.Action == nil) || (last.Action != nil && req.Action != nil && *last.Action == *req.Action)) {
			return slices.Clone(g.bars[req.BarIdx+1 : g.cursor+1]), nil
		}
		return nil, ErrConflict
	}
	if (req.Days != 1 && req.Days != 5) || g.cursor == len(g.bars)-1 {
		return nil, ErrInvalid
	}
	if req.Action != nil {
		action := *req.Action
		if req.Days != 1 || action.BarIdx != g.cursor {
			return nil, ErrInvalid
		}
		actions := append(g.actions, action)
		if _, err := EvaluateActions(g.bars[:g.cursor+1], warmup, actions); err != nil {
			return nil, err
		}
		g.actions = actions
		req.Action = &action
	}
	g.lastStep = req
	g.stepped = true
	g.cursor = min(g.cursor+req.Days, len(g.bars)-1)
	return slices.Clone(g.bars[req.BarIdx+1 : g.cursor+1]), nil
}

type RevealRequest struct {
	EndIdx            *int          `json:"endIdx,omitempty"`
	Actions           []TradeAction `json:"actions,omitempty"`
	SubmitLeaderboard bool          `json:"submitLeaderboard"`
	Nickname          string        `json:"nickname"`
}

type Reveal struct {
	EvalResult
	Symbol      string   `json:"symbol"`
	DisplayCode string   `json:"displayCode"`
	Name        string   `json:"name"`
	Market      string   `json:"market"`
	StartDate   string   `json:"startDate"`
	EndDate     string   `json:"endDate"`
	PeriodLabel string   `json:"periodLabel"`
	Dates       []string `json:"dates"`
	Fallback    bool     `json:"fallback"`
	Submitted   bool     `json:"submitted"`
}

func buildReveal(g *game, result EvalResult) *Reveal {
	start, end := g.dates[warmup-1], g.dates[g.cursor]
	return &Reveal{
		EvalResult:  result,
		Symbol:      g.stock.symbol,
		DisplayCode: g.stock.code(),
		Name:        g.stock.name,
		Market:      g.stock.market,
		Fallback:    g.fallback,
		StartDate:   start,
		EndDate:     end,
		PeriodLabel: start + " — " + end,
		Dates:       slices.Clone(g.dates[:g.cursor+1]),
	}
}

func (s *Service) RevealSession(ctx context.Context, id string, req RevealRequest, ip string) (Reveal, error) {
	g, err := s.lookup(id)
	if err != nil {
		return Reveal{}, err
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.reveal != nil {
		if (req.EndIdx != nil && *req.EndIdx != g.cursor) || (req.Actions != nil && !slices.Equal(req.Actions, g.actions)) {
			return Reveal{}, ErrConflict
		}
	} else if g.stepped {
		if (req.EndIdx != nil && *req.EndIdx != g.cursor) || (req.Actions != nil && !slices.Equal(req.Actions, g.actions)) {
			return Reveal{}, ErrConflict
		}
		if g.cursor < warmup+9 {
			return Reveal{}, ErrInvalid
		}
		result, err := EvaluateActions(g.bars[:g.cursor+1], warmup, g.actions)
		if err != nil {
			return Reveal{}, err
		}
		g.reveal = buildReveal(g, result)
	} else {
		if req.EndIdx == nil {
			return Reveal{}, ErrInvalid
		}
		endIdx := *req.EndIdx
		if endIdx < warmup+9 || endIdx >= len(g.bars) {
			return Reveal{}, ErrInvalid
		}
		result, err := EvaluateActions(g.bars[:endIdx+1], warmup, req.Actions)
		if err != nil {
			return Reveal{}, err
		}
		g.cursor = endIdx
		g.actions = slices.Clone(req.Actions)
		g.reveal = buildReveal(g, result)
	}
	r := g.reveal
	if nickname := sanitize(req.Nickname); req.SubmitLeaderboard && nickname != "" && !r.Submitted {
		if err := s.submit(ctx, ip, nickname, r); err != nil {
			return Reveal{}, err
		}
		r.Submitted = true
	}
	return *r, nil
}
