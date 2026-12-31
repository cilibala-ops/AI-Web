package intel

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"maps"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/sync/errgroup"
	"golang.org/x/sync/singleflight"
)

type Service struct {
	db       *sql.DB
	upstream Upstream
	state    atomic.Pointer[snapshot]
	rev      atomic.Uint64
	writes   sync.Mutex
	flight   singleflight.Group
	syncing  atomic.Bool
}

func NewService(conn *sql.DB, upstream Upstream) *Service {
	if conn == nil {
		return nil
	}
	if upstream == nil {
		upstream = &HTTPUpstream{}
	}
	s := &Service{db: conn, upstream: upstream}
	err := s.update(context.Background(), nil, func(ctx context.Context, tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, schema)
		return err
	})
	if err != nil {
		log.Printf("早报初始化失败：%v", err)
		return nil
	}
	return s
}

func (s *Service) Revision() uint64 { return s.rev.Load() }

// Publish only committed snapshots. A concurrent clear/config change invalidates
// an in-flight result instead of allowing stale work to undo the admin action.
func (s *Service) update(ctx context.Context, expected *snapshot, write func(context.Context, *sql.Tx) error) error {
	s.writes.Lock()
	defer s.writes.Unlock()
	if expected != nil && expected != s.state.Load() {
		return ErrBusy
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = write(ctx, tx); err != nil {
		return err
	}
	now := time.Now()
	if err = prune(ctx, tx, now); err != nil {
		return err
	}
	next, err := loadSnapshot(ctx, tx, now)
	if err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	s.state.Store(next)
	s.rev.Add(1)
	return nil
}

func (p *PublicPayload) setItems(items []Item) {
	p.Items = items
	p.CategoryCounts = map[string]int{Tech: 0, AI: 0, Finance: 0}
	for _, it := range items {
		p.CategoryCounts[it.Category]++
	}
}

func cloneBriefing(b *Briefing) *Briefing {
	if b == nil {
		return nil
	}
	out := *b
	out.Highlights = slices.Clone(b.Highlights)
	return &out
}

func (s *Service) GetPublicPayload(ctx context.Context, date string) PublicPayload {
	st := s.state.Load()
	p := st.public
	p.AvailableDates = slices.Clone(p.AvailableDates)
	p.FocusKeywords = slices.Clone(p.FocusKeywords)
	p.Sources = slices.Clone(p.Sources)
	if date == "" || date == p.Date {
		p.CategoryCounts = maps.Clone(p.CategoryCounts)
		p.Briefing = cloneBriefing(p.Briefing)
		p.Items = slices.Clone(p.Items)
		for i := range p.Items {
			p.Items[i].MatchedKeywords = slices.Clone(p.Items[i].MatchedKeywords)
		}
		return p
	}
	p.Date, p.Briefing, p.LastSyncAt = date, nil, ""
	p.setItems([]Item{})
	if _, err := time.Parse(time.DateOnly, date); err != nil || !slices.Contains(p.AvailableDates, date) {
		return p
	}
	raw, b, err := readIssue(ctx, s.db, date)
	if err != nil {
		return p
	}
	p.setItems(Rank(raw, st.config))
	p.Briefing = compatibleBriefing(date, b, p.Items)
	for _, it := range raw {
		p.LastSyncAt = max(p.LastSyncAt, it.FetchedAt)
	}
	return p
}

func (s *Service) GetHomePreview() *HomePreview {
	st := s.state.Load()
	p := st.public
	if !st.config.ShowOnHome || len(p.Items) == 0 {
		return nil
	}
	it := p.Items[0]
	view := &HomePreview{Enabled: true, Date: p.Date, TotalCount: len(p.Items), TopItemTitle: first(it.TitleZh, it.Title), TopItemCategory: it.Category, LastSyncAt: p.LastSyncAt}
	if p.Briefing != nil {
		view.Headline = p.Briefing.Headline
		view.BriefingMode = p.Briefing.Mode
	}
	return view
}

func (s *Service) GetAdminOverview(ctx context.Context) AdminOverview {
	st := s.state.Load()
	p := st.public
	a := AdminOverview{Config: st.config.view(), Sources: slices.Clone(st.sources), AvailableDates: slices.Clone(p.AvailableDates),
		TotalArchivedItems: st.total, LatestBriefing: cloneBriefing(p.Briefing), LastSyncAt: p.LastSyncAt, Syncing: s.syncing.Load()}
	if len(p.AvailableDates) > 0 {
		a.LatestDate = p.Date
	}
	return a
}

// ConfigForUpdate provides independent defaults for omitted JSON fields.
// Neither stored credentials nor environment overrides enter the request DTO.
func (s *Service) ConfigForUpdate() ConfigUpdate {
	c := s.state.Load().config
	c.LLMAPIKey = ""
	return ConfigUpdate{Config: normalizeConfig(c)}
}

func (s *Service) SaveConfig(ctx context.Context, req ConfigUpdate) (AdminConfigView, error) {
	st := s.state.Load()
	c := normalizeConfig(req.Config)
	if req.ClearLLMAPIKey {
		c.LLMAPIKey = ""
	} else if c.LLMAPIKey == "" {
		c.LLMAPIKey = st.config.LLMAPIKey
	}
	if (c.LLMBaseURL != "" && endpoint(c.LLMBaseURL) == "") || len(c.LLMModel) > 128 || len(c.LLMBaseURL) > 2048 || strings.ContainsAny(c.LLMAPIKey, "\r\n") {
		return AdminConfigView{}, ErrInvalidConfig
	}
	if !canReuseKey(st.config, c, req) {
		return AdminConfigView{}, ErrKeyDestination
	}
	err := s.update(ctx, st, func(ctx context.Context, tx *sql.Tx) error {
		if err := saveJSON(ctx, tx, "INSERT OR REPLACE INTO intel_config VALUES(?,?)", "1", c); err != nil {
			return err
		}
		if len(st.raw) == 0 {
			return nil
		}
		items := Rank(st.raw, c)
		b := compatibleBriefing(st.public.Date, st.public.Briefing, items)
		return saveIssue(ctx, tx, st.public.Date, st.raw, items, b)
	})
	if err != nil {
		return AdminConfigView{}, err
	}
	return c.view(), nil
}

func (s *Service) ClearCache(ctx context.Context, scope string) error {
	if scope != "briefing" && scope != "all" {
		return ErrInvalidMode
	}
	return s.update(ctx, nil, func(ctx context.Context, tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, "DELETE FROM intel_briefings"); err != nil {
			return err
		}
		if scope == "all" {
			if _, err := tx.ExecContext(ctx, "DELETE FROM intel_items"); err != nil {
				return err
			}
			_, err := tx.ExecContext(ctx, "DELETE FROM intel_source_status")
			return err
		}
		return nil
	})
}

func (s *Service) TestLLM(ctx context.Context, base, model, key string) (LLMTestResult, error) {
	l, _ := s.state.Load().config.llm()
	base = first(base, l.base)
	if endpoint(base) != endpoint(l.base) && strings.TrimSpace(key) == "" {
		return LLMTestResult{}, errors.New("测试新地址时请同时填写密钥")
	}
	l.base, l.model, l.key = base, first(model, l.model), first(key, l.key)
	return l.TestConnection(ctx)
}

func compatibleBriefing(date string, b *Briefing, items []Item) *Briefing {
	if len(items) == 0 || b == nil {
		return nil
	}
	if b.Mode != "llm" || b.DateKey != date {
		return BuildRuleBriefing(date, items)
	}
	for _, h := range b.Highlights {
		if !slices.ContainsFunc(items, func(it Item) bool { return h.ItemID == it.ID }) {
			return BuildRuleBriefing(date, items)
		}
	}
	return b
}

func (s *Service) AdminSync(ctx context.Context, mode string) (string, error) {
	return s.sync(context.WithoutCancel(ctx), first(mode, "all"))
}

func (s *Service) sync(ctx context.Context, mode string) (string, error) {
	if mode != "all" && mode != "sources" && mode != "briefing" && !s.state.Load().config.EnabledSources[mode] {
		return "", ErrInvalidMode
	}
	result, err, _ := s.flight.Do(mode, func() (any, error) {
		if !s.syncing.CompareAndSwap(false, true) {
			return "", ErrBusy
		}
		defer s.syncing.Store(false)
		ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
		defer cancel()
		return s.refresh(ctx, mode)
	})
	if err != nil {
		return "", err
	}
	return result.(string), nil
}

func (s *Service) fetch(ctx context.Context, mode, date, stamp string, statuses []SourceStatus) map[string][]Item {
	results := make([][]Item, len(statuses))
	var g errgroup.Group
	g.SetLimit(3)
	for i, src := range statuses {
		if !src.Enabled || (mode != "all" && mode != "sources" && mode != src.ID) {
			continue
		}
		g.Go(func() error {
			raw, err := s.upstream.Fetch(ctx, src.ID)
			if err == nil {
				results[i] = prepare(raw, src, date, stamp)
			}
			src.LastSyncAt = stamp
			if len(results[i]) == 0 {
				src.ConsecutiveFailures++
				src.LastError = "暂时未获取到有效内容，已保留上次结果"
				src.Status = "error"
			} else {
				src.LastOKAt, src.ItemCount, src.Status = stamp, len(results[i]), "ok"
				src.LastError, src.ConsecutiveFailures = "", 0
			}
			statuses[i] = src
			return nil
		})
	}
	_ = g.Wait()
	fresh := map[string][]Item{}
	for i, items := range results {
		if len(items) > 0 {
			fresh[statuses[i].ID] = items
		}
	}
	return fresh
}

func (s *Service) refresh(ctx context.Context, mode string) (string, error) {
	st := s.state.Load()
	now := time.Now().In(beijing)
	date, stamp := now.Format(time.DateOnly), now.Format(time.RFC3339)
	statuses := slices.Clone(st.sources)
	raw := slices.Clone(st.raw)
	if mode == "briefing" {
		if len(st.public.Items) == 0 {
			return "", ErrUnavailable
		}
		date = st.public.Date
	} else {
		fresh := s.fetch(ctx, mode, date, stamp, statuses)
		if len(fresh) == 0 {
			if err := s.update(ctx, st, func(ctx context.Context, tx *sql.Tx) error { return saveStatuses(ctx, tx, statuses) }); err != nil {
				return "", err
			}
			return "", ErrUnavailable
		}
		translations := map[string]string{}
		for _, it := range raw {
			translations[it.ID] = it.TitleZh
		}
		if date != st.public.Date {
			raw = nil
		}
		raw = slices.DeleteFunc(raw, func(it Item) bool { return fresh[it.SourceID] != nil })
		for _, src := range statuses {
			for _, it := range fresh[src.ID] {
				it.TitleZh = first(it.TitleZh, translations[it.ID])
				raw = append(raw, it)
			}
		}
	}
	items := Rank(raw, st.config)
	b := compatibleBriefing(date, st.public.Briefing, items)
	generate := mode == "all" || mode == "briefing"
	if len(items) > 0 && (generate || b == nil || b.DateKey != date) {
		b = BuildRuleBriefing(date, items)
		llm, _ := st.config.llm()
		if generate && llm.enabled() {
			if generated, translated, err := llm.generate(ctx, date, items); err == nil {
				for i, it := range raw {
					if title := translated[it.ID]; title != "" {
						raw[i].TitleZh = title
					}
				}
				items = Rank(raw, st.config)
				b = compatibleBriefing(date, generated, items)
			}
		}
		if b != nil {
			b.GeneratedAt = stamp
		}
	}
	err := s.update(ctx, st, func(ctx context.Context, tx *sql.Tx) error {
		if mode != "briefing" {
			if err := saveStatuses(ctx, tx, statuses); err != nil {
				return err
			}
		}
		return saveIssue(ctx, tx, date, raw, items, b)
	})
	if err != nil {
		return "", err
	}
	if b != nil && b.Mode == "rules" {
		return "早报已更新，使用规则摘要", nil
	}
	return "早报已更新", nil
}

func saveStatuses(ctx context.Context, tx *sql.Tx, statuses []SourceStatus) error {
	for _, status := range statuses {
		if err := saveJSON(ctx, tx, "INSERT OR REPLACE INTO intel_source_status VALUES(?,?)", status.ID, status); err != nil {
			return err
		}
	}
	return nil
}

func startupMode(st *snapshot, now time.Time) string {
	if !slices.ContainsFunc(st.sources, func(src SourceStatus) bool { return src.Enabled }) {
		return ""
	}
	// LastSyncAt includes failed attempts. Check real data freshness on restart.
	var fetched string
	for _, it := range st.raw {
		fetched = max(fetched, it.FetchedAt)
	}
	if fetched == "" || now.Sub(parseTime(fetched)) >= time.Duration(st.config.SyncIntervalMinutes)*time.Minute {
		return "all"
	}
	return due(st, now)
}

func due(st *snapshot, now time.Time) string {
	now = now.In(beijing)
	last := parseTime(st.public.LastSyncAt)
	if !slices.ContainsFunc(st.sources, func(src SourceStatus) bool { return src.Enabled }) {
		return ""
	}
	poll := now.Sub(last) >= time.Duration(st.config.SyncIntervalMinutes)*time.Minute
	window := time.Date(now.Year(), now.Month(), now.Day(), 7, 30, 0, 0, beijing)
	if !now.Before(window.Add(5 * time.Hour)) {
		window = window.Add(5 * time.Hour)
	}
	brief := !now.Before(window) && (st.public.Briefing == nil || parseTime(st.public.Briefing.GeneratedAt).Before(window))
	if poll && brief {
		return "all"
	}
	if poll {
		return "sources"
	}
	if brief && len(st.public.Items) > 0 && st.public.Date == now.Format(time.DateOnly) {
		return "briefing"
	}
	return ""
}

func (s *Service) Start(ctx context.Context) <-chan struct{} {
	done := make(chan struct{})
	if s == nil {
		close(done)
		return done
	}
	go func() {
		defer close(done)
		timer := time.NewTimer(8 * time.Second)
		defer timer.Stop()
		startup := true
		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				st := s.state.Load()
				check := due
				if startup {
					check = startupMode
					startup = false
				}
				mode := check(st, time.Now())
				if mode != "" {
					if _, err := s.sync(ctx, mode); err != nil && ctx.Err() == nil {
						log.Print("早报定时更新未完成，将保留上次结果")
					}
				}
				timer.Reset(time.Minute)
			}
		}
	}()
	return done
}
