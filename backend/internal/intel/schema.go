package intel

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"time"
)

const schema = `
CREATE TABLE IF NOT EXISTS intel_config (
 id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS intel_items (
 date_key TEXT NOT NULL, id TEXT NOT NULL, selected INTEGER NOT NULL, payload TEXT NOT NULL,
 PRIMARY KEY(date_key,id)
);
CREATE INDEX IF NOT EXISTS intel_selected ON intel_items(selected,date_key DESC);
CREATE TABLE IF NOT EXISTS intel_briefings (
 date_key TEXT PRIMARY KEY, payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS intel_source_status (
 source_id TEXT PRIMARY KEY, payload TEXT NOT NULL
);`

func cutoff(now time.Time) string { return now.In(beijing).AddDate(0, 0, -13).Format(time.DateOnly) }

func prune(ctx context.Context, tx *sql.Tx, now time.Time) error {
	for _, q := range []string{
		"DELETE FROM intel_items WHERE date_key < ?",
		"DELETE FROM intel_briefings WHERE date_key < ?",
	} {
		if _, err := tx.ExecContext(ctx, q, cutoff(now)); err != nil {
			return err
		}
	}
	return nil
}

type reader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func readJSON(row *sql.Row, dst any) error {
	var raw []byte
	err := row.Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, dst)
}

func saveJSON(ctx context.Context, tx *sql.Tx, stmt string, key string, v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, stmt, key, string(raw))
	return err
}

// Keep bounded, unboosted candidates for re-ranking the latest issue. Older
// issues retain only the selected rows, so the archive count is the visible count.
func saveIssue(ctx context.Context, tx *sql.Tx, date string, raw, items []Item, b *Briefing) error {
	if _, err := tx.ExecContext(ctx, "DELETE FROM intel_items WHERE date_key = ? OR (date_key < ? AND selected=0)", date, date); err != nil {
		return err
	}
	selected := map[string]bool{}
	for _, it := range items {
		selected[it.ID] = true
	}
	stmt, err := tx.PrepareContext(ctx, "INSERT INTO intel_items(date_key,id,selected,payload) VALUES(?,?,?,?)")
	if err != nil {
		return err
	}
	defer stmt.Close()
	for _, it := range raw {
		data, err := json.Marshal(it)
		if err != nil {
			return err
		}
		if _, err = stmt.ExecContext(ctx, date, it.ID, selected[it.ID], string(data)); err != nil {
			return err
		}
	}
	if b == nil {
		_, err = tx.ExecContext(ctx, "DELETE FROM intel_briefings WHERE date_key=?", date)
		return err
	}
	return saveJSON(ctx, tx, "INSERT OR REPLACE INTO intel_briefings VALUES(?,?)", date, b)
}

func readIssue(ctx context.Context, db reader, date string) ([]Item, *Briefing, error) {
	var b *Briefing
	if err := readJSON(db.QueryRowContext(ctx, "SELECT payload FROM intel_briefings WHERE date_key=?", date), &b); err != nil {
		return nil, nil, err
	}
	rows, err := db.QueryContext(ctx, "SELECT payload FROM intel_items WHERE date_key=? ORDER BY rowid", date)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var raw []Item
	for rows.Next() {
		var data []byte
		var it Item
		if err = rows.Scan(&data); err != nil {
			return nil, nil, err
		}
		if err = json.Unmarshal(data, &it); err != nil {
			return nil, nil, err
		}
		raw = append(raw, it)
	}
	return raw, b, rows.Err()
}

type snapshot struct {
	config  Config
	sources []SourceStatus
	total   int
	raw     []Item
	public  PublicPayload
}

func loadSnapshot(ctx context.Context, db reader, now time.Time) (*snapshot, error) {
	st := &snapshot{config: DefaultConfig()}
	if err := readJSON(db.QueryRowContext(ctx, "SELECT payload FROM intel_config WHERE id=1"), &st.config); err != nil {
		return nil, err
	}
	st.config = normalizeConfig(st.config)
	p := &st.public
	p.AvailableDates = []string{}
	p.FocusKeywords = slices.Clone(st.config.FocusKeywords)
	for _, src := range sourceList {
		var status SourceStatus
		if err := readJSON(db.QueryRowContext(ctx, "SELECT payload FROM intel_source_status WHERE source_id=?", src.ID), &status); err != nil {
			return nil, err
		}
		status.ID, status.Name, status.Category = src.ID, src.Name, src.Category
		status.Enabled = st.config.EnabledSources[src.ID]
		status.Status = first(status.Status, "idle")
		st.sources = append(st.sources, status)
		p.Sources = append(p.Sources, status.PublicSourceInfo)
		p.LastSyncAt = max(p.LastSyncAt, status.LastSyncAt)
	}
	rows, err := db.QueryContext(ctx, "SELECT date_key,SUM(selected) FROM intel_items WHERE date_key>=? GROUP BY date_key ORDER BY date_key DESC LIMIT 14", cutoff(now))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var date string
		var count int
		if err := rows.Scan(&date, &count); err != nil {
			return nil, err
		}
		p.AvailableDates = append(p.AvailableDates, date)
		st.total += count
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	// Exhaust the rows before another query on the single SQLite connection.
	p.Date = now.In(beijing).Format(time.DateOnly)
	if len(p.AvailableDates) > 0 {
		p.Date = p.AvailableDates[0]
		st.raw, p.Briefing, err = readIssue(ctx, db, p.Date)
		if err != nil {
			return nil, err
		}
	}
	p.setItems(Rank(st.raw, st.config))
	return st, nil
}
