package funds

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"
)

var fundCodeRegex = regexp.MustCompile(`^\d{6}$`)

type WatchlistEntry struct {
	Code       string `json:"code"`
	IndexType  string `json:"indexType"`
	ShareClass string `json:"shareClass"`
	Note       string `json:"note"`
	Starred    bool   `json:"starred"`
	CreatedAt  string `json:"createdAt"`
	UpdatedAt  string `json:"updatedAt"`
}

type FundItem struct {
	WatchlistEntry
	Name                string   `json:"name"`
	Company             string   `json:"company"`
	Manager             string   `json:"manager"`
	Status              string   `json:"status"`
	RawStatus           string   `json:"rawStatus"`
	StatusRemark        string   `json:"statusRemark"`
	EffectiveDailyLimit *float64 `json:"effectiveDailyLimit"`
	MinSubscribe        *float64 `json:"minSubscribe"`
	FeeRate             string   `json:"feeRate"`
	Nav                 *float64 `json:"nav"`
	NavDate             string   `json:"navDate"`
	DailyChange         *float64 `json:"dailyChange"`
	Return1M            *float64 `json:"return1m"`
	Return1Y            *float64 `json:"return1y"`
	ReturnYTD           *float64 `json:"returnYtd"`
	FundSize            *float64 `json:"fundSize"`
	FetchedAt           string   `json:"fetchedAt"`
	Stale               bool     `json:"stale"`
}

type LimitEvent struct {
	ID         int64    `json:"id"`
	Code       string   `json:"code"`
	FundName   string   `json:"fundName"`
	PrevStatus string   `json:"prevStatus"`
	NewStatus  string   `json:"newStatus"`
	PrevLimit  *float64 `json:"prevLimit"`
	NewLimit   *float64 `json:"newLimit"`
	ChangeType string   `json:"changeType"`
	DetectedAt string   `json:"detectedAt"`
}

type SummaryStats struct {
	TotalFunds        int     `json:"totalFunds"`
	PurchasableCount  int     `json:"purchasableCount"`
	OpenCount         int     `json:"openCount"`
	LimitedCount      int     `json:"limitedCount"`
	SuspendedCount    int     `json:"suspendedCount"`
	TotalDailyQuota   float64 `json:"totalDailyQuota"`
	HasUnlimited      bool    `json:"hasUnlimited"`
	NasdaqTotal       int     `json:"nasdaqTotal"`
	NasdaqPurchasable int     `json:"nasdaqPurchasable"`
	SP500Total        int     `json:"sp500Total"`
	SP500Purchasable  int     `json:"sp500Purchasable"`
	LastUpdated       string  `json:"lastUpdated"`
	CacheTTLSeconds   int     `json:"cacheTtlSeconds"`
}

type DashboardPayload struct {
	Funds   []FundItem   `json:"funds"`
	Summary SummaryStats `json:"summary"`
	Events  []LimitEvent `json:"events"`
}

type Service struct {
	db          *sql.DB
	client      *EastMoneyClient
	cacheTTL    time.Duration
	refreshCool time.Duration

	mu          sync.RWMutex
	lastRefresh time.Time
	sf          singleflight.Group
}

func NewService(conn *sql.DB, client *EastMoneyClient) *Service {
	return &Service{
		db:          conn,
		client:      client,
		cacheTTL:    10 * time.Minute,
		refreshCool: 20 * time.Second,
	}
}

func (s *Service) StartPoller(ctx context.Context, interval time.Duration) {
	if interval <= 0 {
		interval = 30 * time.Minute
	}
	// Initial warm-up shortly after server boot.
	go func() {
		select {
		case <-time.After(2 * time.Second):
			if _, err := s.RefreshAll(ctx, true); err != nil {
				log.Printf("[funds-poller] initial refresh warning: %v", err)
			} else {
				log.Printf("[funds-poller] initial QDII snapshot sync complete")
			}
		case <-ctx.Done():
			return
		}

		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ticker.C:
				if _, err := s.RefreshAll(ctx, true); err != nil {
					log.Printf("[funds-poller] periodic refresh warning: %v", err)
				}
			case <-ctx.Done():
				return
			}
		}
	}()
}

func (s *Service) GetDashboard(ctx context.Context, forceRefresh bool) (*DashboardPayload, error) {
	s.mu.RLock()
	last := s.lastRefresh
	s.mu.RUnlock()

	needsRefresh := last.IsZero() || time.Since(last) >= s.cacheTTL
	if forceRefresh && time.Since(last) >= s.refreshCool {
		needsRefresh = true
	}

	if needsRefresh {
		if _, err := s.RefreshAll(ctx, forceRefresh); err != nil {
			log.Printf("[funds] refresh partial/error (falling back to sqlite snapshots): %v", err)
		}
	}

	return s.buildDashboardFromDB()
}

func (s *Service) RefreshAll(ctx context.Context, force bool) (int, error) {
	val, err, _ := s.sf.Do("refresh_all", func() (any, error) {
		entries, err := s.listWatchlist()
		if err != nil {
			return 0, err
		}
		if len(entries) == 0 {
			s.mu.Lock()
			s.lastRefresh = time.Now()
			s.mu.Unlock()
			return 0, nil
		}

		codes := make([]string, len(entries))
		for i, e := range entries {
			codes[i] = e.Code
		}

		fetchCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
		defer cancel()

		snaps, errs := s.client.FetchBatch(fetchCtx, codes, 5)
		updated := 0
		for _, snap := range snaps {
			if err := s.saveSnapshotAndDetectEvent(snap); err != nil {
				log.Printf("[funds] save snapshot %s error: %v", snap.Code, err)
				continue
			}
			updated++
		}

		if updated > 0 || len(errs) == 0 {
			s.mu.Lock()
			s.lastRefresh = time.Now()
			s.mu.Unlock()
		}

		if len(errs) > 0 && updated == 0 {
			return 0, fmt.Errorf("failed fetching %d funds", len(errs))
		}
		return updated, nil
	})
	if err != nil {
		return 0, err
	}
	return val.(int), nil
}

type AddFundInput struct {
	Code       string `json:"code"`
	IndexType  string `json:"indexType"`
	ShareClass string `json:"shareClass"`
	Note       string `json:"note"`
	Starred    bool   `json:"starred"`
}

func (s *Service) AddFund(ctx context.Context, in AddFundInput) (*FundItem, error) {
	code := strings.TrimSpace(in.Code)
	if !fundCodeRegex.MatchString(code) {
		return nil, errors.New("基金代码必须为 6 位数字")
	}

	snap, err := s.client.FetchOne(ctx, code)
	if err != nil {
		return nil, fmt.Errorf("未能从天天基金查询到代码 %s 的信息: %w", code, err)
	}

	autoIndex, autoShare := DetectIndexAndShare(snap.Name)
	indexType := strings.TrimSpace(in.IndexType)
	if indexType == "" || indexType == "auto" {
		indexType = autoIndex
	}
	shareClass := strings.TrimSpace(in.ShareClass)
	if shareClass == "" || shareClass == "auto" {
		shareClass = autoShare
	}

	now := time.Now().Format(time.RFC3339)
	starredInt := 0
	if in.Starred {
		starredInt = 1
	}

	_, err = s.db.Exec(`
		INSERT INTO watchlist_funds (code, index_type, share_class, note, starred, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(code) DO UPDATE SET
			index_type = excluded.index_type,
			share_class = excluded.share_class,
			note = excluded.note,
			starred = excluded.starred,
			updated_at = excluded.updated_at
	`, code, indexType, shareClass, strings.TrimSpace(in.Note), starredInt, now, now)
	if err != nil {
		return nil, err
	}

	if err := s.saveSnapshotAndDetectEvent(snap); err != nil {
		return nil, err
	}

	return &FundItem{
		WatchlistEntry: WatchlistEntry{
			Code:       code,
			IndexType:  indexType,
			ShareClass: shareClass,
			Note:       strings.TrimSpace(in.Note),
			Starred:    in.Starred,
			CreatedAt:  now,
			UpdatedAt:  now,
		},
		Name:                snap.Name,
		Company:             snap.Company,
		Manager:             snap.Manager,
		Status:              snap.Status,
		RawStatus:           snap.RawStatus,
		StatusRemark:        snap.StatusRemark,
		EffectiveDailyLimit: snap.EffectiveDailyLimit,
		MinSubscribe:        snap.MinSubscribe,
		FeeRate:             snap.FeeRate,
		Nav:                 snap.Nav,
		NavDate:             snap.NavDate,
		DailyChange:         snap.DailyChange,
		Return1M:            snap.Return1M,
		Return1Y:            snap.Return1Y,
		ReturnYTD:           snap.ReturnYTD,
		FundSize:            snap.FundSize,
		FetchedAt:           snap.FetchedAt,
	}, nil
}

type UpdateFundInput struct {
	IndexType  *string `json:"indexType"`
	ShareClass *string `json:"shareClass"`
	Note       *string `json:"note"`
	Starred    *bool   `json:"starred"`
}

func (s *Service) UpdateFund(code string, in UpdateFundInput) error {
	if !fundCodeRegex.MatchString(code) {
		return errors.New("无效基金代码")
	}

	var cur WatchlistEntry
	var starredInt int
	err := s.db.QueryRow(`
		SELECT code, index_type, share_class, note, starred FROM watchlist_funds WHERE code = ?
	`, code).Scan(&cur.Code, &cur.IndexType, &cur.ShareClass, &cur.Note, &starredInt)
	if errors.Is(err, sql.ErrNoRows) {
		return sql.ErrNoRows
	}
	if err != nil {
		return err
	}
	cur.Starred = starredInt == 1

	if in.IndexType != nil && *in.IndexType != "" {
		cur.IndexType = *in.IndexType
	}
	if in.ShareClass != nil && *in.ShareClass != "" {
		cur.ShareClass = *in.ShareClass
	}
	if in.Note != nil {
		cur.Note = strings.TrimSpace(*in.Note)
	}
	if in.Starred != nil {
		cur.Starred = *in.Starred
	}

	newStarred := 0
	if cur.Starred {
		newStarred = 1
	}

	_, err = s.db.Exec(`
		UPDATE watchlist_funds
		SET index_type = ?, share_class = ?, note = ?, starred = ?, updated_at = ?
		WHERE code = ?
	`, cur.IndexType, cur.ShareClass, cur.Note, newStarred, time.Now().Format(time.RFC3339), code)
	return err
}

func (s *Service) DeleteFund(code string) error {
	res, err := s.db.Exec(`DELETE FROM watchlist_funds WHERE code = ?`, code)
	if err != nil {
		return err
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return sql.ErrNoRows
	}
	return nil
}

func (s *Service) ListEvents(limit int) ([]LimitEvent, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	rows, err := s.db.Query(`
		SELECT id, code, fund_name, prev_status, new_status, prev_limit, new_limit, change_type, detected_at
		FROM fund_limit_events
		ORDER BY id DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	events := make([]LimitEvent, 0)
	for rows.Next() {
		var ev LimitEvent
		var prevLimit, newLimit sql.NullFloat64
		if err := rows.Scan(
			&ev.ID, &ev.Code, &ev.FundName, &ev.PrevStatus, &ev.NewStatus,
			&prevLimit, &newLimit, &ev.ChangeType, &ev.DetectedAt,
		); err != nil {
			return nil, err
		}
		if prevLimit.Valid {
			v := prevLimit.Float64
			ev.PrevLimit = &v
		}
		if newLimit.Valid {
			v := newLimit.Float64
			ev.NewLimit = &v
		}
		events = append(events, ev)
	}
	return events, rows.Err()
}

func (s *Service) listWatchlist() ([]WatchlistEntry, error) {
	rows, err := s.db.Query(`
		SELECT code, index_type, share_class, note, starred, created_at, updated_at
		FROM watchlist_funds
		ORDER BY starred DESC, created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []WatchlistEntry
	for rows.Next() {
		var e WatchlistEntry
		var st int
		if err := rows.Scan(&e.Code, &e.IndexType, &e.ShareClass, &e.Note, &st, &e.CreatedAt, &e.UpdatedAt); err != nil {
			return nil, err
		}
		e.Starred = st == 1
		list = append(list, e)
	}
	return list, rows.Err()
}

func (s *Service) saveSnapshotAndDetectEvent(snap *Snapshot) error {
	var prevStatus string
	var prevLimitNull sql.NullFloat64
	err := s.db.QueryRow(`
		SELECT status, effective_daily_limit FROM fund_snapshots WHERE code = ?
	`, snap.Code).Scan(&prevStatus, &prevLimitNull)

	var prevLimit *float64
	if err == nil && prevLimitNull.Valid {
		v := prevLimitNull.Float64
		prevLimit = &v
	}

	if err == nil {
		if changeType, changed := ClassifyLimitChange(prevStatus, prevLimit, snap.Status, snap.EffectiveDailyLimit); changed {
			_, _ = s.db.Exec(`
				INSERT INTO fund_limit_events (code, fund_name, prev_status, new_status, prev_limit, new_limit, change_type, detected_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			`, snap.Code, snap.Name, prevStatus, snap.Status, nullFloat(prevLimit), nullFloat(snap.EffectiveDailyLimit), changeType, snap.FetchedAt)
		}
	}

	_, err = s.db.Exec(`
		INSERT INTO fund_snapshots (
			code, name, company, manager, status, raw_status, status_remark,
			effective_daily_limit, min_subscribe, fee_rate, nav, nav_date,
			daily_change, return_1m, return_1y, return_ytd, fund_size, fetched_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(code) DO UPDATE SET
			name = excluded.name,
			company = excluded.company,
			manager = excluded.manager,
			status = excluded.status,
			raw_status = excluded.raw_status,
			status_remark = excluded.status_remark,
			effective_daily_limit = excluded.effective_daily_limit,
			min_subscribe = excluded.min_subscribe,
			fee_rate = excluded.fee_rate,
			nav = excluded.nav,
			nav_date = excluded.nav_date,
			daily_change = excluded.daily_change,
			return_1m = excluded.return_1m,
			return_1y = excluded.return_1y,
			return_ytd = excluded.return_ytd,
			fund_size = excluded.fund_size,
			fetched_at = excluded.fetched_at
	`,
		snap.Code, snap.Name, snap.Company, snap.Manager, snap.Status, snap.RawStatus, snap.StatusRemark,
		nullFloat(snap.EffectiveDailyLimit), nullFloat(snap.MinSubscribe), snap.FeeRate,
		nullFloat(snap.Nav), snap.NavDate, nullFloat(snap.DailyChange),
		nullFloat(snap.Return1M), nullFloat(snap.Return1Y), nullFloat(snap.ReturnYTD),
		nullFloat(snap.FundSize), snap.FetchedAt,
	)
	return err
}

func (s *Service) buildDashboardFromDB() (*DashboardPayload, error) {
	rows, err := s.db.Query(`
		SELECT
			w.code, w.index_type, w.share_class, w.note, w.starred, w.created_at, w.updated_at,
			s.name, s.company, s.manager, s.status, s.raw_status, s.status_remark,
			s.effective_daily_limit, s.min_subscribe, s.fee_rate, s.nav, s.nav_date,
			s.daily_change, s.return_1m, s.return_1y, s.return_ytd, s.fund_size, s.fetched_at
		FROM watchlist_funds w
		LEFT JOIN fund_snapshots s ON w.code = s.code
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]FundItem, 0)
	latestFetched := ""
	staleCutoff := time.Now().Add(-30 * time.Minute)

	for rows.Next() {
		var item FundItem
		var starredInt int
		var name, company, manager, status, rawStatus, remark, feeRate, navDate, fetchedAt sql.NullString
		var effLimit, minSub, nav, dailyChg, r1m, r1y, rYtd, fundSize sql.NullFloat64

		if err := rows.Scan(
			&item.Code, &item.IndexType, &item.ShareClass, &item.Note, &starredInt, &item.CreatedAt, &item.UpdatedAt,
			&name, &company, &manager, &status, &rawStatus, &remark,
			&effLimit, &minSub, &feeRate, &nav, &navDate,
			&dailyChg, &r1m, &r1y, &rYtd, &fundSize, &fetchedAt,
		); err != nil {
			return nil, err
		}

		item.Starred = starredInt == 1
		item.Name = name.String
		if item.Name == "" {
			item.Name = "基金 " + item.Code
		}
		item.Company = company.String
		item.Manager = manager.String
		item.Status = status.String
		if item.Status == "" {
			item.Status = StatusSuspended
			item.Stale = true
		}
		item.RawStatus = rawStatus.String
		item.StatusRemark = remark.String
		item.EffectiveDailyLimit = toFloatPtr(effLimit)
		item.MinSubscribe = toFloatPtr(minSub)
		item.FeeRate = feeRate.String
		item.Nav = toFloatPtr(nav)
		item.NavDate = navDate.String
		item.DailyChange = toFloatPtr(dailyChg)
		item.Return1M = toFloatPtr(r1m)
		item.Return1Y = toFloatPtr(r1y)
		item.ReturnYTD = toFloatPtr(rYtd)
		item.FundSize = toFloatPtr(fundSize)
		item.FetchedAt = fetchedAt.String

		if fetchedAt.String != "" {
			if fetchedAt.String > latestFetched {
				latestFetched = fetchedAt.String
			}
			if t, err := time.Parse(time.RFC3339, fetchedAt.String); err == nil && t.Before(staleCutoff) {
				item.Stale = true
			}
		}

		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Default ordering: purchasable highest limit first, then starred, then code.
	sort.Slice(items, func(i, j int) bool {
		ri, rj := statusRank(items[i]), statusRank(items[j])
		if ri != rj {
			return ri > rj
		}
		li, lj := limitSortValue(items[i]), limitSortValue(items[j])
		if li != lj {
			return li > lj
		}
		if items[i].Starred != items[j].Starred {
			return items[i].Starred
		}
		return items[i].Code < items[j].Code
	})

	summary := ComputeSummary(items, latestFetched, int(s.cacheTTL.Seconds()))
	events, err := s.ListEvents(20)
	if err != nil {
		events = []LimitEvent{}
	}

	return &DashboardPayload{
		Funds:   items,
		Summary: summary,
		Events:  events,
	}, nil
}

func ComputeSummary(items []FundItem, lastUpdated string, cacheTTLSeconds int) SummaryStats {
	stats := SummaryStats{
		TotalFunds:      len(items),
		LastUpdated:     lastUpdated,
		CacheTTLSeconds: cacheTTLSeconds,
	}

	for _, f := range items {
		isPurchasable := f.Status == StatusOpen || f.Status == StatusLimited
		switch f.Status {
		case StatusOpen:
			stats.OpenCount++
			stats.PurchasableCount++
			stats.HasUnlimited = true
		case StatusLimited:
			stats.LimitedCount++
			stats.PurchasableCount++
			if f.EffectiveDailyLimit != nil && *f.EffectiveDailyLimit > 0 {
				stats.TotalDailyQuota += *f.EffectiveDailyLimit
			}
		default:
			stats.SuspendedCount++
		}

		switch f.IndexType {
		case "nasdaq100":
			stats.NasdaqTotal++
			if isPurchasable {
				stats.NasdaqPurchasable++
			}
		case "sp500":
			stats.SP500Total++
			if isPurchasable {
				stats.SP500Purchasable++
			}
		}
	}

	return stats
}

func statusRank(f FundItem) int {
	switch f.Status {
	case StatusOpen:
		return 3
	case StatusLimited:
		return 2
	default:
		return 1
	}
}

func limitSortValue(f FundItem) float64 {
	if f.Status == StatusOpen {
		return 1e15
	}
	if f.Status == StatusLimited && f.EffectiveDailyLimit != nil {
		return *f.EffectiveDailyLimit
	}
	return 0
}

func nullFloat(v *float64) any {
	if v == nil {
		return nil
	}
	return *v
}

func toFloatPtr(n sql.NullFloat64) *float64 {
	if !n.Valid {
		return nil
	}
	v := n.Float64
	return &v
}
