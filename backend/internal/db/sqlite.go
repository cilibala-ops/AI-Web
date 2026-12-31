package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite"
)

func Open(dbPath string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create data dir: %w", err)
	}

	dsn := fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)&_pragma=temp_store(MEMORY)&_pragma=cache_size(-8000)", dbPath)
	conn, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}

	// Single writer connection prevents SQLITE_BUSY under concurrent goroutines
	// while keeping memory footprint minimal on 2vCPU/2GB servers.
	conn.SetMaxOpenConns(1)
	conn.SetMaxIdleConns(1)

	if err := conn.Ping(); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}

	if err := migrate(conn); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("migrate sqlite: %w", err)
	}

	if err := seedDefaultFunds(conn); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("seed default funds: %w", err)
	}

	return conn, nil
}

func migrate(conn *sql.DB) error {
	schema := `
CREATE TABLE IF NOT EXISTS sec_13f_snapshots (
	cik TEXT PRIMARY KEY,
	manager_name TEXT NOT NULL,
	payload_json TEXT NOT NULL,
	report_date TEXT NOT NULL DEFAULT '',
	filing_date TEXT NOT NULL DEFAULT '',
	fetched_at TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'ok',
	error_msg TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS stocks_cache (
	key TEXT PRIMARY KEY,
	payload_json TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stocks_xray_cache (
	symbol TEXT PRIMARY KEY,
	payload_json TEXT NOT NULL,
	fetched_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stocks_xray_fetched ON stocks_xray_cache(fetched_at);

CREATE TABLE IF NOT EXISTS kline_bars (
	symbol TEXT NOT NULL,
	market TEXT NOT NULL,
	trade_date TEXT NOT NULL,
	open REAL NOT NULL,
	high REAL NOT NULL,
	low REAL NOT NULL,
	close REAL NOT NULL,
	volume REAL NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	PRIMARY KEY(symbol, trade_date)
);
DROP INDEX IF EXISTS idx_kline_bars_market_symbol;

CREATE TABLE IF NOT EXISTS kline_leaderboard (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	nickname TEXT NOT NULL,
	market_filter TEXT NOT NULL,
	rounds INTEGER NOT NULL DEFAULT 60,
	total_return REAL NOT NULL,
	benchmark_return REAL NOT NULL,
	alpha REAL NOT NULL,
	max_drawdown REAL NOT NULL,
	trades_count INTEGER NOT NULL,
	revealed_symbol TEXT NOT NULL,
	revealed_name TEXT NOT NULL,
	period_label TEXT NOT NULL,
	rank_title TEXT NOT NULL,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kline_leaderboard_market_rank ON kline_leaderboard(market_filter, alpha DESC, total_return DESC, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_kline_leaderboard_rank ON kline_leaderboard(alpha DESC, total_return DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS ndx_monthly_points (
	month TEXT PRIMARY KEY,
	close REAL NOT NULL,
	rate REAL NOT NULL,
	as_of_date TEXT NOT NULL DEFAULT '',
	source TEXT NOT NULL DEFAULT '',
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watchlist_funds (
	code TEXT PRIMARY KEY,
	index_type TEXT NOT NULL DEFAULT 'nasdaq100',
	share_class TEXT NOT NULL DEFAULT 'A',
	note TEXT NOT NULL DEFAULT '',
	starred INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fund_snapshots (
	code TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	company TEXT NOT NULL DEFAULT '',
	manager TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL,
	raw_status TEXT NOT NULL DEFAULT '',
	status_remark TEXT NOT NULL DEFAULT '',
	effective_daily_limit REAL,
	min_subscribe REAL,
	fee_rate TEXT NOT NULL DEFAULT '',
	nav REAL,
	nav_date TEXT NOT NULL DEFAULT '',
	daily_change REAL,
	return_1m REAL,
	return_1y REAL,
	return_ytd REAL,
	fund_size REAL,
	fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fund_limit_events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	code TEXT NOT NULL,
	fund_name TEXT NOT NULL,
	prev_status TEXT NOT NULL DEFAULT '',
	new_status TEXT NOT NULL,
	prev_limit REAL,
	new_limit REAL,
	change_type TEXT NOT NULL,
	detected_at TEXT NOT NULL
);

DROP INDEX IF EXISTS idx_fund_limit_events_detected;
DROP INDEX IF EXISTS idx_fund_limit_events_code;
CREATE INDEX IF NOT EXISTS idx_fund_limit_events_code_id ON fund_limit_events(code, id DESC);

CREATE TABLE IF NOT EXISTS email_verification_codes (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	email TEXT NOT NULL,
	code_hash TEXT NOT NULL,
	expires_at TEXT NOT NULL,
	attempts INTEGER NOT NULL DEFAULT 0,
	used_at TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_verif_email_created
	ON email_verification_codes(email, created_at DESC);

CREATE TABLE IF NOT EXISTS fund_subscribers (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	email TEXT NOT NULL UNIQUE,
	scope TEXT NOT NULL DEFAULT 'all',
	fund_codes TEXT NOT NULL DEFAULT '[]',
	unsubscribe_token TEXT NOT NULL UNIQUE,
	active INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	last_notified_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_fund_subscribers_active
	ON fund_subscribers(active);

CREATE TABLE IF NOT EXISTS fund_digest_queue (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	event_id INTEGER NOT NULL DEFAULT 0,
	code TEXT NOT NULL,
	fund_name TEXT NOT NULL,
	prev_status TEXT NOT NULL DEFAULT '',
	new_status TEXT NOT NULL,
	prev_limit REAL,
	new_limit REAL,
	change_type TEXT NOT NULL,
	limit_channel TEXT NOT NULL DEFAULT '',
	detected_at TEXT NOT NULL,
	index_type TEXT NOT NULL DEFAULT '',
	share_class TEXT NOT NULL DEFAULT '',
	raw_status TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS fund_digest_deliveries (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	subscriber_id INTEGER NOT NULL UNIQUE REFERENCES fund_subscribers(id) ON DELETE CASCADE,
	events_json TEXT NOT NULL,
	attempts INTEGER NOT NULL DEFAULT 0,
	last_error TEXT NOT NULL DEFAULT '',
	next_retry_at TEXT NOT NULL,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fund_digest_deliveries_retry
	ON fund_digest_deliveries(next_retry_at, id);

CREATE TABLE IF NOT EXISTS site_changelogs (
	id TEXT PRIMARY KEY,
	entry_date TEXT NOT NULL,
	sort_order INTEGER NOT NULL DEFAULT 0,
	level TEXT NOT NULL DEFAULT 'minor',
	version TEXT NOT NULL DEFAULT '',
	title TEXT NOT NULL,
	summary TEXT NOT NULL DEFAULT '',
	details_json TEXT NOT NULL DEFAULT '[]',
	tags_json TEXT NOT NULL DEFAULT '[]',
	commit_ref TEXT NOT NULL DEFAULT '',
	source TEXT NOT NULL DEFAULT 'manual',
	deleted_at TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
DROP INDEX IF EXISTS idx_site_changelogs_order;
CREATE INDEX IF NOT EXISTS idx_site_changelogs_active_order
	ON site_changelogs(entry_date DESC, sort_order DESC, created_at DESC, id DESC) WHERE deleted_at = '';

CREATE TABLE IF NOT EXISTS content_metrics (
	content_type TEXT NOT NULL,
	slug TEXT NOT NULL,
	views INTEGER NOT NULL DEFAULT 0,
	likes INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	PRIMARY KEY (content_type, slug)
);

CREATE TABLE IF NOT EXISTS visitor_ips (
	ip TEXT PRIMARY KEY,
	visit_count INTEGER NOT NULL DEFAULT 0,
	country TEXT NOT NULL DEFAULT '',
	region TEXT NOT NULL DEFAULT '',
	city TEXT NOT NULL DEFAULT '',
	location TEXT NOT NULL DEFAULT '',
	first_seen_at TEXT NOT NULL,
	last_seen_at TEXT NOT NULL,
	last_path TEXT NOT NULL DEFAULT '/',
	last_referrer TEXT NOT NULL DEFAULT '',
	last_user_agent TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_visitor_ips_last_seen
	ON visitor_ips(last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_ips_count
	ON visitor_ips(visit_count DESC, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS visitor_logs (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	ip TEXT NOT NULL,
	path TEXT NOT NULL DEFAULT '/',
	referrer TEXT NOT NULL DEFAULT '',
	user_agent TEXT NOT NULL DEFAULT '',
	visited_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_visitor_logs_visited_at
	ON visitor_logs(visited_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_logs_ip_time
	ON visitor_logs(ip, visited_at DESC);

CREATE TABLE IF NOT EXISTS radar_config (
	key TEXT PRIMARY KEY,
	value_json TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS radar_snapshots (
	module TEXT PRIMARY KEY,
	payload_json TEXT NOT NULL,
	data_date TEXT NOT NULL DEFAULT '',
	fetched_at TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'ok',
	error_msg TEXT NOT NULL DEFAULT '',
	duration_ms INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS radar_sync_logs (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	module TEXT NOT NULL,
	trigger TEXT NOT NULL DEFAULT 'schedule',
	status TEXT NOT NULL,
	message TEXT NOT NULL DEFAULT '',
	duration_ms INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_radar_sync_logs_created
	ON radar_sync_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS etf_config (
	key TEXT PRIMARY KEY,
	value_json TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS etf_baselines (
	code TEXT PRIMARY KEY,
	baseline_date TEXT NOT NULL DEFAULT '',
	payload_json TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS etf_daily_shares (
	code TEXT NOT NULL,
	trade_date TEXT NOT NULL,
	shares_yi REAL NOT NULL,
	close_price REAL NOT NULL DEFAULT 0,
	turnover_yi REAL NOT NULL DEFAULT 0,
	source TEXT NOT NULL DEFAULT 'qt',
	updated_at TEXT NOT NULL,
	PRIMARY KEY(code, trade_date)
);
CREATE INDEX IF NOT EXISTS idx_etf_daily_shares_date
	ON etf_daily_shares(trade_date DESC);

CREATE TABLE IF NOT EXISTS etf_sync_logs (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	mode TEXT NOT NULL,
	trigger TEXT NOT NULL DEFAULT 'schedule',
	status TEXT NOT NULL,
	message TEXT NOT NULL DEFAULT '',
	duration_ms INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_etf_sync_logs_created
	ON etf_sync_logs(created_at DESC);
`
	_, err := conn.Exec(schema)
	if err != nil {
		return err
	}

	// Idempotent column additions for existing installations.
	extraCols := []string{
		`ALTER TABLE visitor_ips ADD COLUMN lat REAL NOT NULL DEFAULT 0`,
		`ALTER TABLE visitor_ips ADD COLUMN lon REAL NOT NULL DEFAULT 0`,
		`ALTER TABLE fund_limit_events ADD COLUMN limit_channel TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE watchlist_funds ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0`,
		`ALTER TABLE fund_snapshots ADD COLUMN return_6m REAL`,
		`ALTER TABLE fund_snapshots ADD COLUMN return_3y REAL`,
		`ALTER TABLE fund_snapshots ADD COLUMN return_since REAL`,
		`ALTER TABLE fund_snapshots ADD COLUMN inception_date TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE fund_snapshots ADD COLUMN fund_size_date TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE fund_snapshots ADD COLUMN management_fee TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE fund_snapshots ADD COLUMN custody_fee TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE fund_snapshots ADD COLUMN sales_service_fee TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE fund_snapshots ADD COLUMN tracking_error REAL`,
		`ALTER TABLE fund_snapshots ADD COLUMN meta_fetched_at TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE fund_snapshots ADD COLUMN direct_daily_limit REAL`,
	}
	for _, stmt := range extraCols {
		if _, err := conn.Exec(stmt); err != nil {
			// Ignore duplicate column error on already-migrated databases.
			if !isDuplicateColumnErr(err) {
				return fmt.Errorf("migrate extra column (%s): %w", stmt, err)
			}
		}
	}
	return nil
}

func isDuplicateColumnErr(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return strings.Contains(msg, "duplicate column name")
}
