package kline

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"observatory/internal/db"
	"observatory/internal/radar"
)

func testService(t *testing.T) *Service {
	t.Helper()
	conn, err := db.Open(filepath.Join(t.TempDir(), "lab.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	return NewService(conn, nil)
}

func near(t *testing.T, got, want float64) {
	t.Helper()
	if !(math.Abs(got-want) < 1e-8) {
		t.Fatalf("got %.12f want %.12f", got, want)
	}
}

func TestReplay(t *testing.T) {
	bars := []BlindBar{{Close: 5}, {Close: 100}, {Close: 120}, {Close: 90}, {Close: 130}}
	actions := []TradeAction{{1, "buy", .5}, {2, "buy", 1}, {3, "sell", .25}, {4, "sell", 1}}
	r, err := EvaluateActions(bars, 2, actions)
	if err != nil {
		t.Fatal(err)
	}
	a, b := 50000/100.05, 50000/120.06
	q := a + b
	final := q * (90*.25 + 130*.75) * .9995
	for i, n := range []float64{50000 + a*100, q * 120, q * 90 * (.75 + .25*.9995), final} {
		near(t, r.EquityCurve[i], n)
	}
	near(t, r.TotalReturn, final/100000-1)
	near(t, r.BenchmarkReturn, .3)
	near(t, r.Alpha, r.TotalReturn-.3)
	near(t, r.MaxDrawdown, 1-90*(.75+.25*.9995)/120)
	near(t, r.WinRate, .5)
	if r.TradesCount != 4 || r.RankTitle == "" {
		t.Fatal(r)
	}
	flat, err := EvaluateActions(bars, 2, nil)
	if err != nil || flat.TotalReturn != 0 || flat.MaxDrawdown != 0 || flat.WinRate != 0 {
		t.Fatal(flat, err)
	}
	full, err := EvaluateActions(bars[:2], 2, actions[:1])
	if err != nil {
		t.Fatal(err)
	}
	near(t, full.MaxDrawdown, 1-(50000+a*100)/100000)
}

func TestInvalidReplay(t *testing.T) {
	bars := []BlindBar{{Close: 100}, {Close: 100}, {Close: 105}}
	for _, actions := range [][]TradeAction{
		{{0, "buy", 1}}, {{3, "buy", 1}}, {{1, "short", 1}}, {{1, "buy", 0}}, {{1, "buy", -.5}}, {{1, "buy", 1.1}}, {{1, "buy", math.NaN()}},
		{{1, "buy", 1}, {1, "sell", 1}}, {{2, "buy", .5}, {1, "buy", .5}}, {{1, "sell", 1}}, {{1, "buy", 1}, {2, "buy", .5}},
	} {
		if _, err := EvaluateActions(bars, 2, actions); err != ErrInvalid {
			t.Error(actions, err)
		}
	}
	for _, n := range []int{0, -1, 4} {
		if _, err := EvaluateActions(bars, n, nil); err != ErrInvalid {
			t.Error(n, err)
		}
	}
	for _, price := range []float64{0, -1, math.Inf(1), math.NaN()} {
		if _, err := EvaluateActions([]BlindBar{{Close: price}}, 1, nil); err != ErrInvalid {
			t.Error(price, err)
		}
	}
}

func create(t *testing.T, s *Service, market string, rounds int) Session {
	t.Helper()
	session, err := s.CreateSession(t.Context(), market, rounds, "test")
	if err != nil {
		t.Fatal(err)
	}
	return session
}

func TestBlindSession(t *testing.T) {
	s := testService(t)
	ctx := t.Context()
	if _, err := s.CreateSession(ctx, "xx", 60, "test"); err != ErrInvalid {
		t.Fatal(err)
	}
	if _, err := s.CreateSession(ctx, "all", 30, "test"); err != ErrInvalid {
		t.Fatal(err)
	}
	for _, m := range []string{"cn", "hk", "us", "all"} {
		for _, n := range []int{0, 90, 120} {
			game := create(t, s, m, n)
			if !game.Fallback || game.Rounds != max(n, 60) || len(game.Bars) != 60 || game.Bars[59].Close != 100 {
				t.Fatal(m, n)
			}
		}
	}
	v := stock{"usNVDA.OQ", "英伟达", "us"}
	raw := append([]radar.DailyBar(nil), demos["us"][:180]...)
	for i := range raw {
		raw[i].Open = 2000
		raw[i].Close = 2500
		raw[i].Low = 1500
		raw[i].High = 3000
	}
	if err := s.replaceSeries(ctx, v, raw); err != nil {
		t.Fatal(err)
	}
	game := create(t, s, "all", 120)
	if game.Fallback || !create(t, s, "cn", 90).Fallback {
		t.Fatal("wrong source")
	}
	public := game
	public.SessionID = "" // The random token can contain arbitrary substrings.
	data, err := json.Marshal(public)
	if err != nil {
		t.Fatal(err)
	}
	for _, leak := range []string{"symbol", "name", "market", "date", "NVDA", "英伟达", "2022-", "\"close\":2500", "\"open\":2000"} {
		if strings.Contains(string(data), leak) {
			t.Fatal(leak)
		}
	}
	b := game.Bars[59]
	if b.Open != 80 || b.High != 120 || b.Low != 60 || b.Close != 100 || b.Volume != raw[59].Volume {
		t.Fatal(b)
	}
	if _, err := s.RevealSession(ctx, game.SessionID, RevealRequest{}, ""); err != ErrInvalid {
		t.Fatal(err)
	}
	step := StepRequest{59, 1, &TradeAction{59, "buy", 1}}
	for range 2 {
		if bars, err := s.Step(game.SessionID, step); err != nil || len(bars) != 1 {
			t.Fatal(bars, err)
		}
	}
	if _, err := s.Step(game.SessionID, StepRequest{59, 5, nil}); err != ErrConflict {
		t.Fatal(err)
	}
	if _, err := s.Step(game.SessionID, StepRequest{60, 1, &TradeAction{61, "sell", 1}}); err != ErrInvalid {
		t.Fatal(err)
	}
	for _, i := range []int{60, 65} {
		if _, err := s.Step(game.SessionID, StepRequest{i, 5, nil}); err != nil {
			t.Fatal(err)
		}
	}
	end := 71
	req := RevealRequest{EndIdx: &end, Actions: []TradeAction{*step.Action}}
	if _, err := s.RevealSession(ctx, game.SessionID, req, ""); err != ErrConflict {
		t.Fatal(err)
	}
	end = 70
	r, err := s.RevealSession(ctx, game.SessionID, req, "")
	if err != nil || r.DisplayCode != "NVDA" || r.Name != v.name || r.Fallback || len(r.Dates) != 71 || r.StartDate != raw[59].Date || r.EndDate != raw[70].Date || len(r.EquityCurve) != 12 || r.TradesCount != 1 {
		t.Fatal(r, err)
	}
	near(t, r.TotalReturn, 1/1.0005-1)
	if _, err := s.Step(game.SessionID, StepRequest{70, 1, nil}); err != ErrConflict {
		t.Fatal(err)
	}
}

func TestExpiryAndLRU(t *testing.T) {
	s := testService(t)
	now := time.Now()
	s.now = func() time.Time { return now }
	session := create(t, s, "cn", 60)
	for i := range capacity - 1 {
		s.remember(&game{id: fmt.Sprint(i), expires: now.Add(ttl)})
	}
	if _, err := s.lookup(session.SessionID); err != nil {
		t.Fatal(err)
	}
	create(t, s, "hk", 60)
	if _, err := s.lookup("0"); err != ErrExpired || len(s.sessions) != capacity {
		t.Fatal(err)
	}
	if _, err := s.lookup(session.SessionID); err != nil {
		t.Fatal(err)
	}
	now = now.Add(ttl)
	if _, err := s.Step(session.SessionID, StepRequest{59, 5, nil}); err != ErrExpired {
		t.Fatal(err)
	}
}

func ready(t *testing.T, s *Service) string {
	t.Helper()
	id := create(t, s, "cn", 60).SessionID
	for _, i := range []int{59, 64} {
		if _, err := s.Step(id, StepRequest{i, 5, nil}); err != nil {
			t.Fatal(err)
		}
	}
	return id
}

func TestConcurrentSubmissionAndLimit(t *testing.T) {
	s := testService(t)
	now := time.Now()
	s.now = func() time.Time { return now }
	ctx := t.Context()
	id := ready(t, s)
	req := RevealRequest{SubmitLeaderboard: true, Nickname: " \n\x01 "}
	if r, err := s.RevealSession(ctx, id, req, "ip"); err != nil || r.Submitted {
		t.Fatal(r, err)
	}
	req.Nickname = "  甲\x00乙\n" + strings.Repeat("丙", 20)
	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, err := s.RevealSession(ctx, id, req, "ip")
			if err != nil || !r.Submitted {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	rows, err := s.Leaderboard(ctx, "all", 100)
	if err != nil || len(rows) != 1 || rows[0].Nickname != "甲乙"+strings.Repeat("丙", 14) || rows[0].Rounds != 10 {
		t.Fatal(rows, err)
	}
	for range 9 {
		if _, err := s.RevealSession(ctx, ready(t, s), req, "ip"); err != nil {
			t.Fatal(err)
		}
	}
	id = ready(t, s)
	if _, err := s.RevealSession(ctx, id, req, "ip"); err != ErrLimited {
		t.Fatal(err)
	}
	now = now.Add(10 * time.Minute)
	if _, err := s.RevealSession(ctx, id, req, "ip"); err != nil {
		t.Fatal(err)
	}
}

func TestLeaderboardOrder(t *testing.T) {
	s := testService(t)
	ctx := t.Context()
	for i, alpha := range []float64{.01, .03, .03, .04} {
		market := "us"
		if i == 3 {
			market = "hk"
		}
		if err := s.submit(ctx, "ip", "test", &Reveal{Market: market, EvalResult: EvalResult{Alpha: alpha, TotalReturn: float64(i) / 100, EquityCurve: []float64{1, 2}}}); err != nil {
			t.Fatal(err)
		}
	}
	all, err := s.Leaderboard(ctx, "all", 2)
	if err != nil || len(all) != 2 || all[0].Alpha != .04 || all[1].TotalReturn != .02 {
		t.Fatal(all, err)
	}
	us, err := s.Leaderboard(ctx, "us", 0)
	if err != nil || len(us) != 3 || us[0].TotalReturn != .02 || us[1].Rank != 2 || us[2].Alpha != .01 {
		t.Fatal(us, err)
	}
}

type mockSource struct {
	radar.Upstream
	mu                  sync.Mutex
	calls, active, peak int
	fail                bool
}

func (m *mockSource) FetchTencentKline(ctx context.Context, sym string, count int, fq string) ([]radar.DailyBar, error) {
	m.mu.Lock()
	m.calls++
	m.active++
	m.peak = max(m.active, m.peak)
	m.mu.Unlock()
	defer func() { m.mu.Lock(); m.active--; m.mu.Unlock() }()
	if count != 800 || fq != "qfq" || m.fail {
		return nil, errors.New("unavailable")
	}
	time.Sleep(time.Millisecond)
	return demos["cn"], nil
}
func TestSyncCorpus(t *testing.T) {
	s := testService(t)
	mock := &mockSource{}
	s.upstream = mock
	now := time.Now()
	s.now = func() time.Time { return now }
	ctx := t.Context()
	s.syncCorpus(ctx, corpus[:4], 0)
	stats, err := s.Stats(ctx)
	if err != nil || stats.Synced != 4 || stats.Total != 36 || mock.peak > 2 {
		t.Fatal(stats, err, mock.peak)
	}
	s.syncCorpus(ctx, corpus[:4], 0)
	if mock.calls != 4 {
		t.Fatal(mock.calls)
	}
	now = now.Add(25 * time.Hour)
	mock.fail = true
	s.syncCorpus(ctx, corpus[:4], 0)
	if mock.calls != 8 || create(t, s, "cn", 90).Fallback {
		t.Fatal("stale snapshot lost")
	}
	bad := append([]radar.DailyBar(nil), demos["cn"]...)
	bad[0] = bad[1]
	if err := s.replaceSeries(ctx, corpus[0], bad); err == nil {
		t.Fatal("duplicate dates")
	}
	if stats, err = s.Stats(ctx); err != nil || stats.Synced != 4 {
		t.Fatal("failed transaction", stats, err)
	}
}

func TestFullGames(t *testing.T) {
	s := testService(t)
	for _, rounds := range []int{60, 90, 120} {
		game := create(t, s, "us", rounds)
		id := game.SessionID
		actions := []TradeAction{{59, "buy", .5}, {60, "sell", .25}}
		for _, a := range actions {
			segment, err := s.Step(id, StepRequest{a.BarIdx, 1, &a})
			if err != nil || len(segment) != 1 {
				t.Fatal(err, segment)
			}
			game.Bars = append(game.Bars, segment...)
		}
		for len(game.Bars) < warmup+rounds {
			remaining := warmup + rounds - len(game.Bars)
			segment, err := s.Step(id, StepRequest{len(game.Bars) - 1, 5, nil})
			if err != nil || len(segment) != min(remaining, 5) {
				t.Fatal(remaining, err, segment)
			}
			game.Bars = append(game.Bars, segment...)
		}
		if _, err := s.Step(id, StepRequest{len(game.Bars) - 1, 1, nil}); err != ErrInvalid {
			t.Fatal(err)
		}
		result, err := s.RevealSession(t.Context(), id, RevealRequest{Actions: actions}, "")
		if err != nil || !result.Fallback || result.Market != "us" || len(result.EquityCurve) != rounds+1 || len(result.Dates) != warmup+rounds {
			t.Fatal(rounds, err)
		}
		expected, err := EvaluateActions(game.Bars, warmup, actions)
		if err != nil {
			t.Fatal(err)
		}
		near(t, result.Alpha, expected.Alpha)
		near(t, result.MaxDrawdown, expected.MaxDrawdown)
		near(t, result.TotalReturn, expected.TotalReturn)
	}
}

func TestConcurrentDecisionsCannotBranch(t *testing.T) {
	s := testService(t)
	id := create(t, s, "hk", 60).SessionID
	results := make(chan error, 2)
	for _, ratio := range []float64{.25, 1} {
		go func() {
			_, err := s.Step(id, StepRequest{59, 1, &TradeAction{59, "buy", ratio}})
			results <- err
		}()
	}
	first, second := <-results, <-results
	if first != nil {
		first, second = second, first
	}
	if first != nil || second != ErrConflict {
		t.Fatalf("concurrent decisions: %v and %v", first, second)
	}
}

func TestAdminLeaderboard(t *testing.T) {
	s := testService(t)
	ctx := t.Context()
	if err := s.replaceSeries(ctx, corpus[0], demos["cn"][:180]); err != nil {
		t.Fatal(err)
	}
	if _, err := s.AdminOverview(ctx, "bad", 1); err != ErrInvalid {
		t.Fatal(err)
	}
	for i := range 102 {
		market := "cn"
		if i < 2 {
			market = "us"
		}
		r := &Reveal{Market: market, Symbol: "test", Name: "样本", PeriodLabel: "区间", EvalResult: EvalResult{
			Alpha: float64(i) / 100, TotalReturn: .15, MaxDrawdown: .04, TradesCount: 3, RankTitle: "称号", EquityCurve: make([]float64, 61),
		}}
		if err := s.submit(ctx, fmt.Sprint(i), "同名", r); err != nil {
			t.Fatal(err)
		}
	}
	all, err := s.AdminOverview(ctx, "", 200)
	if err != nil || all.EntryCount != 102 || len(all.Entries) != 100 || all.Stats.Synced != 1 || all.Stats.Total != 36 || all.Stats.TotalBars != 180 || all.Stats.LatestDate != demos["cn"][179].Date {
		t.Fatal(all.Stats, err)
	}
	us, err := s.AdminOverview(ctx, "us", 1)
	if err != nil || len(us.Entries) != 1 || us.EntryCount != 102 {
		t.Fatal(us, err)
	}
	row := us.Entries[0]
	if row.ID <= 0 || row.CreatedAt == "" || row.Alpha != .01 || row.Rank != 1 || row.MaxDrawdown != .04 || row.TradesCount != 3 || row.RevealedSymbol != "test" || row.Rounds != 60 {
		t.Fatal(row)
	}
	for _, want := range []bool{true, false} {
		if ok, err := s.DeleteLeaderboardEntry(ctx, row.ID); err != nil || ok != want {
			t.Fatal(ok, err)
		}
	}
	public, err := s.Leaderboard(ctx, "us", 10)
	if err != nil || len(public) != 1 || public[0].Alpha != 0 {
		t.Fatal(public, err)
	}
	for _, want := range []int64{101, 0} {
		if n, err := s.ClearLeaderboard(ctx); err != nil || n != want {
			t.Fatal(n, err)
		}
	}
}

type blockingSource struct {
	radar.Upstream
	started chan struct{}
}

func (m blockingSource) FetchTencentKline(ctx context.Context, _ string, _ int, _ string) ([]radar.DailyBar, error) {
	select {
	case m.started <- struct{}{}:
	default:
	}
	<-ctx.Done()
	return nil, ctx.Err()
}

func TestAdminAndBackgroundSyncExcludeEachOther(t *testing.T) {
	s := testService(t)
	for _, manual := range []bool{true, false} {
		ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
		started := make(chan struct{}, 1)
		s.upstream = blockingSource{started: started}
		background := func(ctx context.Context) error { return s.syncCorpus(ctx, corpus[:1], 0) }
		first, second := s.AdminSync, background
		if !manual {
			first, second = second, first
		}
		done := make(chan error, 1)
		go func() { done <- first(ctx) }()
		select {
		case <-started:
		case <-ctx.Done():
			cancel()
			t.Fatal("sync did not start")
		}
		view, err := s.AdminOverview(ctx, "all", 0)
		if err != nil || !view.Syncing || second(ctx) != ErrBusy {
			t.Error("sync overlap", view, err)
		}
		cancel()
		if err := <-done; !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
		view, err = s.AdminOverview(t.Context(), "", 0)
		if err != nil || view.Syncing {
			t.Fatal(view, err)
		}
	}
}

func TestCoverageCacheAndFilteredBoard(t *testing.T) {
	s := testService(t)
	ctx := t.Context()
	if stats, err := s.Stats(ctx); err != nil || stats.Synced != 0 {
		t.Fatal(stats, err)
	}
	s.upstream = &mockSource{}
	if err := s.syncCorpus(ctx, corpus[:1], 0); err != nil {
		t.Fatal(err)
	}
	if stats, err := s.Stats(ctx); err != nil || stats.Synced != 1 {
		t.Fatal(stats, err)
	}
	if create(t, s, corpus[0].market, 60).Fallback {
		t.Fatal("stale coverage after sync")
	}
	if entries, err := s.Leaderboard(ctx, "us", 1); err != nil || len(entries) != 0 {
		t.Fatal(entries, err)
	}
	for i, market := range []string{"us", "hk", "us", "cn"} {
		if err := s.submit(ctx, "ip", fmt.Sprint(i), &Reveal{Market: market, EvalResult: EvalResult{Alpha: float64(i), EquityCurve: []float64{1, 2}}}); err != nil {
			t.Fatal(err)
		}
	}
	entries, err := s.Leaderboard(ctx, "us", 1)
	if err != nil || len(entries) != 1 || entries[0].Nickname != "2" {
		t.Fatal(entries, err)
	}
	entries[0].Nickname = "mutated"
	entries, err = s.Leaderboard(ctx, "us", 10)
	if err != nil || len(entries) != 2 || entries[0].Nickname != "2" || entries[1].Market != "us" {
		t.Fatal(entries, err)
	}
	if _, err := s.ClearLeaderboard(ctx); err != nil {
		t.Fatal(err)
	}
	if entries, err := s.Leaderboard(ctx, "us", 10); err != nil || len(entries) != 0 {
		t.Fatal(entries, err)
	}
}

func TestCreateSessionIPBudget(t *testing.T) {
	s := testService(t)
	now := time.Now()
	s.now = func() time.Time { return now }
	for range 60 {
		create(t, s, "all", 60)
	}
	if _, err := s.CreateSession(t.Context(), "all", 60, "test"); err != ErrLimited {
		t.Fatal(err)
	}
	if _, err := s.CreateSession(t.Context(), "all", 60, "another"); err != nil {
		t.Fatal(err)
	}
	now = now.Add(5 * time.Minute)
	create(t, s, "all", 60)
}

func TestLocalStepSessionReveal(t *testing.T) {
	s := testService(t)
	ctx := t.Context()
	game := create(t, s, "us", 60)
	if len(game.Bars) != warmup || len(game.FutureBars) != 60 {
		t.Fatalf("unexpected bars=%d futureBars=%d", len(game.Bars), len(game.FutureBars))
	}
	allBars := append(append([]BlindBar(nil), game.Bars...), game.FutureBars...)

	// Too early (< 10 days) and out-of-range endIdx must be rejected.
	for _, badEnd := range []int{warmup - 1, warmup + 8, len(allBars)} {
		end := badEnd
		if _, err := s.RevealSession(ctx, game.SessionID, RevealRequest{EndIdx: &end}, "ip"); err != ErrInvalid {
			t.Fatalf("endIdx=%d: got %v, want ErrInvalid", badEnd, err)
		}
	}

	// Invalid trade actions (e.g. selling before buying) must be rejected server-side.
	earlyEnd := warmup + 9
	if _, err := s.RevealSession(ctx, game.SessionID, RevealRequest{
		EndIdx:  &earlyEnd,
		Actions: []TradeAction{{BarIdx: warmup - 1, Type: "sell", Ratio: 1}},
	}, "ip"); err != ErrInvalid {
		t.Fatalf("invalid action: got %v, want ErrInvalid", err)
	}

	// Valid local play reveal computes authoritative score server-side.
	fullEnd := len(allBars) - 1
	actions := []TradeAction{
		{BarIdx: warmup - 1, Type: "buy", Ratio: 0.5},
		{BarIdx: warmup + 10, Type: "sell", Ratio: 0.5},
	}
	res, err := s.RevealSession(ctx, game.SessionID, RevealRequest{
		EndIdx:  &fullEnd,
		Actions: actions,
	}, "ip")
	if err != nil {
		t.Fatal(err)
	}
	expected, err := EvaluateActions(allBars, warmup, actions)
	if err != nil {
		t.Fatal(err)
	}
	near(t, res.TotalReturn, expected.TotalReturn)
	near(t, res.Alpha, expected.Alpha)
	near(t, res.MaxDrawdown, expected.MaxDrawdown)
	if res.Submitted || len(res.Dates) != len(allBars) || res.TradesCount != 2 {
		t.Fatal(res)
	}

	// Tampering actions or endIdx after reveal must return ErrConflict.
	otherEnd := fullEnd - 1
	if _, err := s.RevealSession(ctx, game.SessionID, RevealRequest{EndIdx: &otherEnd, Actions: actions}, "ip"); err != ErrConflict {
		t.Fatalf("tampered endIdx after reveal: got %v", err)
	}
	if _, err := s.RevealSession(ctx, game.SessionID, RevealRequest{EndIdx: &fullEnd, Actions: []TradeAction{}}, "ip"); err != ErrConflict {
		t.Fatalf("tampered empty actions after reveal: got %v", err)
	}
	if _, err := s.RevealSession(ctx, game.SessionID, RevealRequest{EndIdx: &fullEnd, Actions: []TradeAction{{BarIdx: warmup - 1, Type: "buy", Ratio: 1}}}, "ip"); err != ErrConflict {
		t.Fatalf("tampered actions after reveal: got %v", err)
	}
	if _, err := s.Step(game.SessionID, StepRequest{BarIdx: fullEnd, Days: 1}); err != ErrConflict {
		t.Fatalf("step after reveal: got %v", err)
	}

	// Submitting leaderboard with matching endIdx & actions succeeds once.
	sub, err := s.RevealSession(ctx, game.SessionID, RevealRequest{
		EndIdx:            &fullEnd,
		Actions:           actions,
		Nickname:          "极速操盘手",
		SubmitLeaderboard: true,
	}, "ip")
	if err != nil || !sub.Submitted {
		t.Fatalf("leaderboard submit after reveal: %v %+v", err, sub)
	}
}
