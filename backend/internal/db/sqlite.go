package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

func Open(dbPath string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create data dir: %w", err)
	}

	dsn := fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)", dbPath)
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

CREATE INDEX IF NOT EXISTS idx_fund_limit_events_detected ON fund_limit_events(detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_fund_limit_events_code ON fund_limit_events(code);

CREATE TABLE IF NOT EXISTS content_metrics (
	content_type TEXT NOT NULL,
	slug TEXT NOT NULL,
	views INTEGER NOT NULL DEFAULT 0,
	likes INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	PRIMARY KEY (content_type, slug)
);
`
	_, err := conn.Exec(schema)
	return err
}
