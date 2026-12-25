// Package ndx keeps monthly Nasdaq-100 closes and yuan exchange rates in SQLite.
package ndx

import (
	"context"
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"maps"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	syncInterval = 6 * time.Hour
	cacheTTL     = 5 * time.Minute
	startupDelay = 2 * time.Second
	userAgent    = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

type Point struct {
	Month    string  `json:"month"`
	Close    float64 `json:"close"`
	Rate     float64 `json:"rate"`
	AsOfDate string  `json:"asOfDate"`
}

type Response struct {
	Points     []Point `json:"points"`
	LatestDate string  `json:"latestDate"`
	UpdatedAt  string  `json:"updatedAt"`
	Source     string  `json:"source"`
}

type Service struct {
	db     *sql.DB
	client *http.Client

	mu       sync.Mutex
	revision uint64
	cached   Response
	expires  time.Time
}

func NewService(db *sql.DB) *Service {
	return &Service{db: db, client: &http.Client{Timeout: 20 * time.Second}}
}

// Start preserves the six-hour refresh schedule across server restarts.
func (s *Service) Start(ctx context.Context) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)

		timer := time.NewTimer(s.firstDelay(ctx))
		defer timer.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				if err := s.sync(ctx); err != nil && ctx.Err() == nil {
					log.Printf("ndx sync: %v", err)
				}
				timer.Reset(syncInterval)
			}
		}
	}()
	return done
}

func (s *Service) firstDelay(ctx context.Context) time.Duration {
	var last string
	err := s.db.QueryRowContext(ctx, `SELECT COALESCE(MAX(updated_at), '') FROM ndx_monthly_points`).Scan(&last)
	if err != nil {
		log.Printf("ndx last update: %v", err)
		return startupDelay
	}
	if updated, err := time.Parse(time.RFC3339, last); err == nil {
		if age := time.Since(updated); age >= 0 && age < syncInterval {
			return syncInterval - age
		}
	}
	return startupDelay
}

type observation struct {
	date  string
	value float64
}

type monthly map[string]observation

func (m monthly) add(date, raw string) {
	date = strings.TrimSpace(date)
	if _, err := time.Parse(time.DateOnly, date); err != nil || date < "2026-01-01" || date > "2050-01-01" {
		return
	}
	value, err := strconv.ParseFloat(strings.TrimSpace(raw), 64)
	if err != nil || !(value > 0) || math.IsInf(value, 1) {
		return
	}
	month := date[:7]
	if date >= m[month].date {
		m[month] = observation{date, value}
	}
}

func (s *Service) get(ctx context.Context, url string) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	res, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode != http.StatusOK {
		res.Body.Close()
		return nil, fmt.Errorf("%s: %s", req.URL.Host, res.Status)
	}
	return http.MaxBytesReader(nil, res.Body, 2<<20), nil
}

func (s *Service) eastMoney(ctx context.Context, secid string) (monthly, error) {
	body, err := s.get(ctx, "https://push2his.eastmoney.com/api/qt/stock/kline/get?secid="+secid+
		"&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f53&klt=103&fqt=0&beg=20260101&end=20500101")
	if err != nil {
		return nil, err
	}
	defer body.Close()
	var payload struct {
		Data struct {
			Klines []string `json:"klines"`
		} `json:"data"`
	}
	if err := json.NewDecoder(body).Decode(&payload); err != nil {
		return nil, err
	}
	values := make(monthly)
	for _, line := range payload.Data.Klines {
		if date, value, ok := strings.Cut(line, ","); ok {
			values.add(date, value)
		}
	}
	if len(values) == 0 {
		return nil, fmt.Errorf("no valid klines for %s", secid)
	}
	return values, nil
}

func (s *Service) fred(ctx context.Context, id string) (monthly, error) {
	body, err := s.get(ctx, "https://fred.stlouisfed.org/graph/fredgraph.csv?id="+id+"&cosd=2026-01-01")
	if err != nil {
		return nil, err
	}
	defer body.Close()
	values := make(monthly)
	reader := csv.NewReader(body)
	reader.FieldsPerRecord = -1
	for {
		row, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, err
		}
		if len(row) == 2 {
			values.add(row[0], row[1])
		}
	}
	if len(values) == 0 {
		return nil, fmt.Errorf("no valid observations for %s", id)
	}
	return values, nil
}

func fetchPair(ctx context.Context, fetch func(context.Context, string) (monthly, error), indexID, fxID string) ([]Point, error) {
	closes, err := fetch(ctx, indexID)
	if err != nil {
		return nil, err
	}
	rates, err := fetch(ctx, fxID)
	if err != nil {
		return nil, err
	}
	// Walk both calendars so an FX-only month can supply a later close,
	// but a future rate can never be used for an earlier month.
	rateMonths := slices.Sorted(maps.Keys(rates))
	var rate float64
	var points []Point
	for _, month := range slices.Sorted(maps.Keys(closes)) {
		for len(rateMonths) > 0 && rateMonths[0] <= month {
			rate = rates[rateMonths[0]].value
			rateMonths = rateMonths[1:]
		}
		close := closes[month]
		if close.value > 0 && rate > 0 {
			points = append(points, Point{Month: month, Close: close.value, Rate: rate, AsOfDate: close.date})
		}
	}
	if len(points) == 0 {
		return nil, fmt.Errorf("no matching closes and rates")
	}
	return points, nil
}

func (s *Service) sync(ctx context.Context) error {
	source := "EastMoney"
	points, err := fetchPair(ctx, s.eastMoney, "100.NDX100", "133.USDCNH")
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		source = "FRED"
		var fallbackErr error
		points, fallbackErr = fetchPair(ctx, s.fred, "NASDAQ100", "DEXCHUS")
		if fallbackErr != nil {
			return fmt.Errorf("EastMoney: %v, FRED: %w", err, fallbackErr)
		}
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// A slower fallback feed must not roll back an already published close.
	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO ndx_monthly_points (month, close, rate, as_of_date, source, updated_at)
		VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT(month) DO UPDATE SET
			close=excluded.close, rate=excluded.rate, as_of_date=excluded.as_of_date,
			source=excluded.source, updated_at=excluded.updated_at
		WHERE excluded.as_of_date >= ndx_monthly_points.as_of_date`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	updated := time.Now().UTC().Format(time.RFC3339)
	for _, p := range points {
		if _, err := stmt.ExecContext(ctx, p.Month, p.Close, p.Rate, p.AsOfDate, source, updated); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.mu.Lock()
	s.revision++
	s.expires = time.Time{}
	s.mu.Unlock()
	return nil
}

func (s *Service) Revision() uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.revision
}

// History reads only local data. The most recent close supplies the response metadata.
func (s *Service) History(ctx context.Context) (Response, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if time.Now().Before(s.expires) {
		result := s.cached
		result.Points = slices.Clone(result.Points)
		return result, nil
	}

	rows, err := s.db.QueryContext(ctx, `
		SELECT month, close, rate, as_of_date, source, updated_at
		FROM ndx_monthly_points ORDER BY month`)
	if err != nil {
		return Response{}, err
	}
	defer rows.Close()
	result := Response{Points: []Point{}}
	for rows.Next() {
		var p Point
		if err := rows.Scan(&p.Month, &p.Close, &p.Rate, &p.AsOfDate, &result.Source, &result.UpdatedAt); err != nil {
			return Response{}, err
		}
		result.Points = append(result.Points, p)
		result.LatestDate = p.AsOfDate
	}
	if err := rows.Err(); err != nil {
		return Response{}, err
	}
	s.cached = result
	s.expires = time.Now().Add(cacheTTL)
	result.Points = slices.Clone(result.Points)
	return result, nil
}
