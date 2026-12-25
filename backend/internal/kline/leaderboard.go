package kline

import (
	"context"
	"slices"
	"strings"
	"time"
	"unicode"
)

func sanitize(name string) string {
	clean := strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return -1
		}
		return r
	}, name)
	chars := []rune(strings.TrimSpace(clean))
	return strings.TrimSpace(string(chars[:min(len(chars), 16)]))
}

func (s *Service) submit(ctx context.Context, ip, name string, r *Reveal) error {
	s.submitMu.Lock()
	defer s.submitMu.Unlock()
	now := s.now().UTC()
	cutoff := now.Add(-10 * time.Minute)
	for key, times := range s.submissions {
		for len(times) > 0 && !times[0].After(cutoff) {
			times = times[1:]
		}
		if len(times) == 0 {
			delete(s.submissions, key)
		} else {
			s.submissions[key] = times
		}
	}
	if len(s.submissions[ip]) >= 10 || (len(s.submissions[ip]) == 0 && len(s.submissions) >= 4096) {
		return ErrLimited
	}
	// Store the revealed market and completed days, including random-market
	// games and early settlements, so the board can filter actual results.
	_, err := s.db.ExecContext(ctx, `INSERT INTO kline_leaderboard
 (nickname,market_filter,rounds,total_return,benchmark_return,alpha,max_drawdown,trades_count,revealed_symbol,revealed_name,period_label,rank_title,created_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, name, r.Market, len(r.EquityCurve)-1, r.TotalReturn, r.BenchmarkReturn, r.Alpha, r.MaxDrawdown, r.TradesCount, r.Symbol, r.Name, r.PeriodLabel, r.RankTitle, now.Format("2006-01-02T15:04:05.000000000Z"))
	if err == nil {
		clear(s.boards)
		s.submissions[ip] = append(s.submissions[ip], now)
	}
	return err
}

type Entry struct {
	Rank         int     `json:"rank"`
	Nickname     string  `json:"nickname"`
	Market       string  `json:"market"`
	Rounds       int     `json:"rounds"`
	Alpha        float64 `json:"alpha"`
	TotalReturn  float64 `json:"totalReturn"`
	RevealedName string  `json:"revealedName"`
	PeriodLabel  string  `json:"periodLabel"`
	RankTitle    string  `json:"rankTitle"`
}

func (s *Service) Leaderboard(ctx context.Context, market string, limit int) ([]Entry, error) {
	if market == "" {
		market = "all"
	}
	if limit <= 0 {
		limit = 10
	}
	s.submitMu.Lock()
	defer s.submitMu.Unlock()
	entries, ok := s.boards[market]
	if !ok {
		rows, err := s.leaderboardRows(ctx, market, 100)
		if err != nil {
			return nil, err
		}
		entries = make([]Entry, len(rows))
		for i, row := range rows {
			entries[i] = row.Entry
		}
		s.boards[market] = entries
	}
	return slices.Clone(entries[:min(limit, len(entries))]), nil
}

type AdminEntry struct {
	Entry
	ID             int64   `json:"id"`
	MaxDrawdown    float64 `json:"maxDrawdown"`
	TradesCount    int     `json:"tradesCount"`
	RevealedSymbol string  `json:"revealedSymbol"`
	CreatedAt      string  `json:"createdAt"`
}

func (s *Service) leaderboardRows(ctx context.Context, market string, limit int) ([]AdminEntry, error) {
	if market == "" {
		market = "all"
	}
	if !validMarket(market) {
		return nil, ErrInvalid
	}
	if limit <= 0 {
		limit = 10
	}
	query := `SELECT nickname,market_filter,rounds,alpha,total_return,revealed_name,period_label,rank_title, id,max_drawdown,trades_count,revealed_symbol,created_at
 FROM kline_leaderboard`
	var args []any
	if market != "all" {
		query += " WHERE market_filter=?"
		args = append(args, market)
	}
	query += " ORDER BY alpha DESC,total_return DESC,created_at DESC,id DESC LIMIT ?"
	rows, err := s.db.QueryContext(ctx, query, append(args, min(limit, 100))...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AdminEntry{}
	for rows.Next() {
		e := AdminEntry{Entry: Entry{Rank: len(out) + 1}}
		if err := rows.Scan(&e.Nickname, &e.Market, &e.Rounds, &e.Alpha, &e.TotalReturn, &e.RevealedName, &e.PeriodLabel, &e.RankTitle, &e.ID, &e.MaxDrawdown, &e.TradesCount, &e.RevealedSymbol, &e.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}
