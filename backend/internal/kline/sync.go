package kline

import (
	"context"
	"log"
	"math"
	"sync"
	"time"

	"observatory/internal/radar"
)

type Stats struct {
	Synced int `json:"synced"`
	Total  int `json:"total"`
}

type coverage struct {
	count   int
	updated time.Time
}

func (s *Service) coverage(ctx context.Context) (map[string]coverage, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT symbol,count(*),max(updated_at) FROM kline_bars GROUP BY symbol`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]coverage)
	for rows.Next() {
		var sym, stamp string
		var c coverage
		if err := rows.Scan(&sym, &c.count, &stamp); err != nil {
			return nil, err
		}
		c.updated, _ = time.Parse(time.RFC3339, stamp)
		out[sym] = c
	}
	return out, rows.Err()
}

func (s *Service) Stats(ctx context.Context) (Stats, error) {
	all, err := s.coverage(ctx)
	stats := Stats{Total: len(corpus)}
	for _, v := range corpus {
		if all[v.symbol].count >= warmup+60 {
			stats.Synced++
		}
	}
	return stats, err
}

func (s *Service) Start(ctx context.Context) {
	go func() {
		timer := time.NewTimer(6 * time.Second)
		defer timer.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				s.syncCorpus(ctx, corpus, 350*time.Millisecond)
				timer.Reset(24 * time.Hour)
			}
		}
	}()
}

func (s *Service) syncCorpus(ctx context.Context, pool []stock, pace time.Duration) {
	all, err := s.coverage(ctx)
	if err != nil {
		log.Printf("kline coverage: %v", err)
		return
	}
	jobs := make(chan stock)
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for v := range jobs {
				bars, err := s.upstream.FetchTencentKline(ctx, v.symbol, 800, "qfq")
				if err == nil {
					err = s.replaceSeries(ctx, v, bars)
				}
				if err != nil && ctx.Err() == nil {
					log.Printf("kline sync %s: %v", v.symbol, err)
				}
			}
		}()
	}
	defer wg.Wait()
	defer close(jobs)
	for _, v := range pool {
		c := all[v.symbol]
		if c.count >= warmup+120 && s.now().Sub(c.updated) <= 24*time.Hour {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case jobs <- v:
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(pace):
		}
	}
}

// Replace the whole adjusted history atomically. Mixing two adjustment
// bases after a split would create a fictitious jump in the series.
func (s *Service) replaceSeries(ctx context.Context, v stock, bars []radar.DailyBar) error {
	if len(bars) < warmup+120 {
		return ErrInvalid
	}
	for _, b := range bars {
		if _, err := time.Parse(time.DateOnly, b.Date); err != nil || !(b.Low > 0 && b.Low <= min(b.Open, b.Close) && b.High >= max(b.Open, b.Close) && b.Volume >= 0) || math.IsInf(b.High+b.Volume, 0) {
			return ErrInvalid
		}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "DELETE FROM kline_bars WHERE symbol=?", v.symbol); err != nil {
		return err
	}
	stmt, err := tx.PrepareContext(ctx, `INSERT INTO kline_bars(symbol,market,trade_date,open,high,low,close,volume,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	stamp := s.now().UTC().Format(time.RFC3339)
	for _, b := range bars {
		if _, err = stmt.ExecContext(ctx, v.symbol, v.market, b.Date, b.Open, b.High, b.Low, b.Close, b.Volume, stamp); err != nil {
			return err
		}
	}
	return tx.Commit()
}
