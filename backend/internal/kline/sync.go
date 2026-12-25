package kline

import (
	"context"
	"errors"
	"fmt"
	"log"
	"maps"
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
	latest  string
	updated time.Time
}

func (s *Service) coverage(ctx context.Context) (map[string]coverage, error) {
	s.coverageMu.Lock()
	defer s.coverageMu.Unlock()
	if s.cachedCoverage != nil {
		return s.cachedCoverage, nil
	}
	rows, err := s.db.QueryContext(ctx, `SELECT symbol,count(*),max(updated_at),max(trade_date) FROM kline_bars GROUP BY symbol`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]coverage)
	for rows.Next() {
		var sym, stamp string
		var c coverage
		if err := rows.Scan(&sym, &c.count, &stamp, &c.latest); err != nil {
			return nil, err
		}
		c.updated, _ = time.Parse(time.RFC3339, stamp)
		out[sym] = c
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	s.cachedCoverage = out
	s.stats = corpusStats(out)
	return out, nil
}

func (s *Service) Stats(ctx context.Context) (Stats, error) {
	if _, err := s.coverage(ctx); err != nil {
		return Stats{}, err
	}
	s.coverageMu.Lock()
	defer s.coverageMu.Unlock()
	return s.stats, nil
}

func corpusStats(all map[string]coverage) Stats {
	stats := Stats{Total: len(corpus)}
	for _, v := range corpus {
		if all[v.symbol].count >= warmup+60 {
			stats.Synced++
		}
	}
	return stats
}

func (s *Service) Start(ctx context.Context) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)

		timer := time.NewTimer(6 * time.Second)
		defer timer.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				if err := s.syncCorpus(ctx, corpus, 350*time.Millisecond); err != nil && ctx.Err() == nil && !errors.Is(err, ErrBusy) {
					log.Printf("kline sync: %v", err)
				}
				timer.Reset(24 * time.Hour)
			}
		}
	}()
	return done
}

func (s *Service) AdminSync(ctx context.Context) error {
	return s.syncCorpus(ctx, corpus, 150*time.Millisecond)
}

func (s *Service) syncCorpus(ctx context.Context, pool []stock, pace time.Duration) error {
	if !s.syncMu.TryLock() {
		return ErrBusy
	}
	defer s.syncMu.Unlock()
	s.syncing.Store(true)
	defer s.syncing.Store(false)
	all, err := s.coverage(ctx)
	if err != nil {
		return err
	}
	jobs := make(chan stock)
	failures := make(chan error, len(pool))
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
					failures <- fmt.Errorf("%s: %w", v.symbol, err)
				}
			}
		}()
	}
dispatch:
	for _, v := range pool {
		c := all[v.symbol]
		if c.count >= warmup+120 && s.now().Sub(c.updated) <= 24*time.Hour {
			continue
		}
		select {
		case <-ctx.Done():
			break dispatch
		case jobs <- v:
		}
		select {
		case <-ctx.Done():
			break dispatch
		case <-time.After(pace):
		}
	}
	close(jobs)
	wg.Wait()
	close(failures)
	errs := []error{ctx.Err()}
	for err := range failures {
		errs = append(errs, err)
	}
	return errors.Join(errs...)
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
	if err := tx.Commit(); err != nil {
		return err
	}
	// Publish a new map so concurrent samplers can finish using the old one.
	s.coverageMu.Lock()
	defer s.coverageMu.Unlock()
	if s.cachedCoverage != nil {
		next := maps.Clone(s.cachedCoverage)
		c := coverage{count: len(bars)}
		c.updated, _ = time.Parse(time.RFC3339, stamp)
		for _, b := range bars {
			c.latest = max(c.latest, b.Date)
		}
		next[v.symbol] = c
		s.cachedCoverage = next
		s.stats = corpusStats(next)
	}
	return nil
}
