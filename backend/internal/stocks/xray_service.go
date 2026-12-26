package stocks

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	xrayTTL      = 12 * time.Hour
	xrayCapacity = 500
)

var (
	ErrRateLimit = errors.New("查询过于频繁，请稍后再试")
	ErrCompare   = errors.New("请选择一至三只不同的股票")
)

// SetXRayUpstream configures the service before it starts handling requests.
func (s *Service) SetXRayUpstream(u XRayUpstream) { s.xray = u }

func (s *Service) SearchStocks(ctx context.Context, q string) ([]StockMatch, error) {
	q = strings.TrimSpace(q)
	if q == "" || !utf8.ValidString(q) || utf8.RuneCountInString(q) > 50 {
		return nil, ErrQuery
	}
	if hits, ok := s.searches.Get(q, s.now()); ok {
		return slices.Clone(hits), nil
	}
	gen := s.lookupGeneration()
	result := s.searchSF.DoChan(strconv.FormatUint(gen, 10)+":"+q, func() (any, error) {
		if hits, ok := s.searches.Get(q, s.now()); ok {
			return hits, nil
		}
		fetch, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		select {
		case s.xraySlots <- struct{}{}:
			defer func() { <-s.xraySlots }()
		case <-fetch.Done():
			return nil, fetch.Err()
		}
		hits, err := s.xray.Search(fetch, q)
		s.cacheMu.RLock()
		defer s.cacheMu.RUnlock()
		if err == nil && gen == s.cacheGen {
			s.searches.Put(q, hits, s.now().Add(5*time.Minute))
		}
		return hits, err
	})
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case res := <-result:
		if res.Err != nil {
			return nil, res.Err
		}
		return slices.Clone(res.Val.([]StockMatch)), nil
	}
}

func (s *Service) lookupGeneration() uint64 {
	s.cacheMu.RLock()
	defer s.cacheMu.RUnlock()
	return s.cacheGen
}

func (s *Service) clearLookups() {
	s.cacheMu.Lock()
	defer s.cacheMu.Unlock()
	s.clearLookupsLocked()
}

func (s *Service) clearLookupsLocked() {
	s.cacheGen++
	s.fxSnapshot, s.fxExpires = nil, time.Time{}
	s.xrayCache.Clear()
	s.noData.Clear()
	s.searches.Clear()
}

func (s *Service) allowLookup(ip string) bool {
	s.xrayMu.Lock()
	defer s.xrayMu.Unlock()
	now := s.now()
	cutoff := now.Add(-5 * time.Minute)
	hits := s.xrayVisits[ip]
	for len(hits) > 0 && !hits[0].After(cutoff) {
		hits = hits[1:]
	}
	if len(hits) >= 30 {
		return false
	}
	if len(s.xrayVisits) >= 4096 && len(hits) == 0 {
		for key, times := range s.xrayVisits {
			if !times[len(times)-1].After(cutoff) {
				delete(s.xrayVisits, key)
			}
		}
		if len(s.xrayVisits) >= 4096 {
			return false
		}
	}
	s.xrayVisits[ip] = append(hits, now)
	return true
}

func (s *Service) cachedXRay(ctx context.Context, key string) (XRay, bool) {
	if x, ok := s.xrayCache.Get(key, s.now()); ok && x.DCF.ReportCurrency != "" && x.SchemaVersion >= xraySchemaVersion {
		return x, true
	}
	s.cacheMu.RLock()
	defer s.cacheMu.RUnlock()
	var data []byte
	var fetched string
	var x XRay
	err := s.db.QueryRowContext(ctx, "SELECT payload_json,fetched_at FROM stocks_xray_cache WHERE symbol=?", key).Scan(&data, &fetched)
	if err != nil || s.now().Sub(parseStamp(fetched)) >= xrayTTL || json.Unmarshal(data, &x) != nil || len(x.Reports) == 0 || x.Quarterly == nil || x.DCF.ReportCurrency == "" || x.SchemaVersion < xraySchemaVersion {
		return XRay{}, false
	}
	s.xrayCache.Put(key, x, parseStamp(fetched).Add(xrayTTL))
	return x, true
}

func (s *Service) saveXRay(ctx context.Context, key string, x XRay) error {
	data, err := json.Marshal(x)
	if err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "DELETE FROM stocks_xray_cache WHERE fetched_at < ?", stamp(s.now().Add(-xrayTTL))); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT OR REPLACE INTO stocks_xray_cache(symbol,payload_json,fetched_at) VALUES(?,?,?)", key, string(data), x.FetchedAt); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM stocks_xray_cache WHERE symbol IN (SELECT symbol FROM stocks_xray_cache ORDER BY fetched_at DESC, rowid DESC LIMIT -1 OFFSET ?)`, xrayCapacity); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Service) GetXRay(ctx context.Context, rawSymbol, clientIP string) (XRay, error) {
	symbol, market, code, err := NormalizeSymbol(rawSymbol)
	if err != nil {
		return XRay{}, err
	}
	key := market + code // bare ticker, search result and 13F links share a snapshot
	if _, ok := s.noData.Get(key, s.now()); ok {
		return XRay{}, ErrNoData
	}
	gen := s.lookupGeneration()
	if x, ok := s.cachedXRay(ctx, key); ok {
		return x, nil
	}
	if ctx.Err() != nil {
		return XRay{}, ctx.Err()
	}
	if !s.allowLookup(clientIP) {
		return XRay{}, ErrRateLimit
	}
	result := s.xraySF.DoChan(strconv.FormatUint(gen, 10)+":"+key, func() (any, error) {
		// A disconnected first caller must not cancel the other waiters.
		fetch, cancel := context.WithTimeout(context.WithoutCancel(ctx), 25*time.Second)
		defer cancel()
		if x, ok := s.cachedXRay(fetch, key); ok {
			return x, nil
		}
		if _, ok := s.noData.Get(key, s.now()); ok {
			return nil, ErrNoData
		}
		select {
		case s.xraySlots <- struct{}{}:
			defer func() { <-s.xraySlots }()
		case <-fetch.Done():
			return nil, fetch.Err()
		}
		x, err := s.fetchXRay(fetch, symbol, market, code)
		s.cacheMu.RLock()
		defer s.cacheMu.RUnlock()
		if gen != s.cacheGen {
			return x, err
		}
		if err != nil {
			if errors.Is(err, ErrNoData) {
				s.noData.Put(key, true, s.now().Add(2*time.Minute))
			}
			return nil, err
		}
		if err = s.saveXRay(fetch, key, x); err == nil {
			s.xrayCache.Put(key, x, parseStamp(x.FetchedAt).Add(xrayTTL))
		}
		return x, err
	})
	select {
	case <-ctx.Done():
		return XRay{}, ctx.Err()
	case res := <-result:
		if res.Err != nil {
			return XRay{}, res.Err
		}
		return res.Val.(XRay), nil
	}
}

func (s *Service) fetchXRay(ctx context.Context, symbol, market, code string) (XRay, error) {
	var financials Financials
	var quarterly QuarterlyData
	var quote StockQuote
	var quoteErr, reportErr error
	var wg sync.WaitGroup
	wg.Add(3)
	go func() { defer wg.Done(); financials, reportErr = s.xray.FetchFinancials(ctx, market, code) }()
	go func() { defer wg.Done(); quote, quoteErr = s.xray.FetchQuote(ctx, symbol) }()
	go func() {
		defer wg.Done()
		if data, err := s.xray.FetchQuarterly(ctx, market, code); err == nil {
			quarterly = data
		}
	}()
	wg.Wait()
	if err := errors.Join(reportErr, quoteErr); err != nil {
		return XRay{}, err
	}
	if len(financials.Reports) == 0 || quote.Price <= 0 {
		return XRay{}, ErrNoData
	}
	if market == "us" {
		switch strings.ToUpper(financials.SecuCode) {
		case code + ".O", code + ".OQ":
			symbol = "us" + code + ".OQ"
		case code + ".N":
			symbol = "us" + code + ".N"
		}
	}
	currency := marketCurrency(market)
	reportCurrency, fxScale := s.alignCurrencies(ctx, currency, financials, &quarterly)
	if quote.PB == nil && reportCurrency == currency {
		if bps := financials.Reports[len(financials.Reports)-1].BPS; bps != nil && *bps > 0 {
			quote.PB = ptr(quote.Price / *bps)
		}
	}
	name := financials.Name
	if name == "" {
		name = symbol
	}
	x := XRay{SchemaVersion: xraySchemaVersion, StockMatch: StockMatch{symbol, market, name}, Quote: quote, Reports: financials.Reports}
	history, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	bars, _ := s.market.FetchTencentKline(history, symbol, 750, "qfq")
	x.Band, x.Drawdown52w = valuation(market, quote, x.Reports, bars, fxScale, quarterly)
	x.DCF = baseline(market, quote, x.Reports, reportCurrency, fxScale, quarterly)
	x.Quarterly = buildQuarterly(quarterly, financials.Reports)
	health(&x)
	x.FetchedAt = stamp(s.now())
	return x, nil
}

func (s *Service) CompareStocks(ctx context.Context, rawSymbols []string, clientIP string) ([]XRay, error) {
	if len(rawSymbols) < 1 || len(rawSymbols) > 3 {
		return nil, ErrCompare
	}
	seen := map[string]bool{}
	for _, raw := range rawSymbols {
		_, market, code, err := NormalizeSymbol(raw)
		if err != nil {
			return nil, err
		}
		if seen[market+code] {
			return nil, ErrCompare
		}
		seen[market+code] = true
	}
	results := make([]XRay, len(rawSymbols))
	errs := make([]error, len(rawSymbols))
	var wg sync.WaitGroup
	for i, raw := range rawSymbols {
		wg.Add(1)
		go func() { defer wg.Done(); results[i], errs[i] = s.GetXRay(ctx, raw, clientIP) }()
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		return nil, err
	}
	return results, nil
}
