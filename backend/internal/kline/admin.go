package kline

import "context"

type AdminStats struct {
	Stats
	TotalBars  int    `json:"totalBars"`
	LatestDate string `json:"latestDate"`
}

type AdminKlineOverview struct {
	Stats      AdminStats   `json:"stats"`
	Syncing    bool         `json:"syncing"`
	EntryCount int          `json:"entryCount"`
	Entries    []AdminEntry `json:"entries"`
}

func (s *Service) AdminOverview(ctx context.Context, market string, limit int) (AdminKlineOverview, error) {
	var out AdminKlineOverview
	if limit <= 0 {
		limit = 100
	}
	var err error
	out.Entries, err = s.leaderboardRows(ctx, market, limit)
	if err != nil {
		return out, err
	}
	if err = s.db.QueryRowContext(ctx, "SELECT count(*) FROM kline_leaderboard").Scan(&out.EntryCount); err != nil {
		return out, err
	}
	out.Syncing = s.syncing.Load()
	all, err := s.coverage(ctx)
	if err != nil {
		return out, err
	}
	out.Stats.Stats = corpusStats(all)
	for _, c := range all {
		out.Stats.TotalBars += c.count
		out.Stats.LatestDate = max(out.Stats.LatestDate, c.latest)
	}
	return out, nil
}

func (s *Service) DeleteLeaderboardEntry(ctx context.Context, id int64) (bool, error) {
	if id <= 0 {
		return false, ErrInvalid
	}
	s.submitMu.Lock()
	defer s.submitMu.Unlock()
	defer clear(s.boards)
	res, err := s.db.ExecContext(ctx, "DELETE FROM kline_leaderboard WHERE id=?", id)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

func (s *Service) ClearLeaderboard(ctx context.Context) (int64, error) {
	s.submitMu.Lock()
	defer s.submitMu.Unlock()
	defer clear(s.boards)
	res, err := s.db.ExecContext(ctx, "DELETE FROM kline_leaderboard")
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
