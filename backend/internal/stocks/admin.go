package stocks

import (
	"context"
	"time"
)

type AdminManager struct {
	Summary
	ErrorMsg string `json:"errorMsg"`
}

type XRayCacheItem struct {
	StockMatch
	FetchedAt string `json:"fetchedAt"`
}

type XRayCacheOverview struct {
	Count    int             `json:"count"`
	Capacity int             `json:"capacity"`
	TTLHours int             `json:"ttlHours"`
	Items    []XRayCacheItem `json:"items"`
}

type AdminStocksOverview struct {
	Managers          []AdminManager    `json:"managers"`
	ChainsUpdatedAt   string            `json:"chainsUpdatedAt"`
	ChainsHistoryAt   string            `json:"chainsHistoryAt"`
	EarningsUpdatedAt string            `json:"earningsUpdatedAt"`
	ChainCount        int               `json:"chainCount"`
	EarningsCount     int               `json:"earningsCount"`
	XRayCache         XRayCacheOverview `json:"xrayCache"`
}

func (s *Service) AdminOverview(ctx context.Context) (AdminStocksOverview, error) {
	s.mu.RLock()
	out := AdminStocksOverview{
		ChainsUpdatedAt:   s.chains.UpdatedAt,
		ChainsHistoryAt:   s.chains.HistoryAt,
		EarningsUpdatedAt: s.calendar.UpdatedAt,
		ChainCount:        len(s.chains.Chains),
		EarningsCount:     len(s.calendar.Items),
		XRayCache:         XRayCacheOverview{Capacity: xrayCapacity, TTLHours: int(xrayTTL / time.Hour), Items: []XRayCacheItem{}},
	}
	for _, m := range s.overview.Managers {
		out.Managers = append(out.Managers, AdminManager{Summary: m})
	}
	s.mu.RUnlock()

	// Keep upstream diagnostics out of public summaries.
	rows, err := s.db.QueryContext(ctx, "SELECT cik,status,error_msg FROM sec_13f_snapshots")
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var cik, status, msg string
		if err := rows.Scan(&cik, &status, &msg); err != nil {
			return out, err
		}
		for i, m := range out.Managers {
			if m.CIK == cik {
				out.Managers[i].Status, out.Managers[i].ErrorMsg = status, msg
				break
			}
		}
	}
	if err := rows.Err(); err != nil {
		return out, err
	}

	// Use the stored key for deletion.
	items, err := s.db.QueryContext(ctx, `SELECT symbol, fetched_at,
		CASE WHEN json_valid(payload_json) THEN coalesce(json_extract(payload_json,'$.name'),'') ELSE '' END,
		CASE WHEN json_valid(payload_json) THEN coalesce(json_extract(payload_json,'$.market'),'') ELSE '' END,
		(SELECT count(*) FROM stocks_xray_cache)
		FROM stocks_xray_cache ORDER BY fetched_at DESC, rowid DESC LIMIT 100`)
	if err != nil {
		return out, err
	}
	defer items.Close()
	for items.Next() {
		var item XRayCacheItem
		if err := items.Scan(&item.Symbol, &item.FetchedAt, &item.Name, &item.Market, &out.XRayCache.Count); err != nil {
			return out, err
		}
		out.XRayCache.Items = append(out.XRayCache.Items, item)
	}
	return out, items.Err()
}

func (s *Service) DeleteXRayCache(ctx context.Context, symbol string) (int64, error) {
	query := "DELETE FROM stocks_xray_cache"
	var args []any
	if symbol != "" {
		_, market, code, err := NormalizeSymbol(symbol)
		if err != nil {
			return 0, err
		}
		query += " WHERE symbol=?"
		args = append(args, market+code)
	}
	s.cacheMu.Lock()
	defer s.cacheMu.Unlock()
	res, err := s.db.ExecContext(ctx, query, args...)
	if err != nil {
		return 0, err
	}
	s.clearLookupsLocked()
	return res.RowsAffected()
}
