package changelog

import (
	"crypto/rand"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"
)

//go:embed entries.json
var embedded []byte

type SaveInput struct {
	Date      string   `json:"date"`
	SortOrder int      `json:"sortOrder"`
	Level     string   `json:"level"`
	Version   string   `json:"version"`
	Title     string   `json:"title"`
	Summary   string   `json:"summary"`
	Details   []string `json:"details"`
	Tags      []string `json:"tags"`
	CommitRef string   `json:"commitRef"`
}

type Entry struct {
	SaveInput
	ID        string `json:"id"`
	Source    string `json:"source"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

type Summary struct {
	Total          int `json:"total"`
	MilestoneCount int `json:"milestoneCount"`
	MajorCount     int `json:"majorCount"`
	MinorCount     int `json:"minorCount"`
}

type ListResult struct {
	Entries []Entry `json:"entries"`
	Summary Summary `json:"summary"`
}

func (r ListResult) clone() ListResult {
	r.Entries = slices.Clone(r.Entries)
	for i := range r.Entries {
		e := &r.Entries[i]
		e.Details = slices.Clone(e.Details)
		e.Tags = slices.Clone(e.Tags)
	}
	return r
}

type Service struct {
	db         *sql.DB
	mu         sync.RWMutex
	generation uint64
	snapshot   *ListResult
}

func (s *Service) invalidate() {
	s.mu.Lock()
	s.generation++
	s.snapshot = nil
	s.mu.Unlock()
}

func NewService(conn *sql.DB) *Service { return &Service{db: conn} }

var ErrInvalid = errors.New("改动记录无效")

func (in *SaveInput) validate() error {
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" {
		return fmt.Errorf("%w，请填写标题", ErrInvalid)
	}
	if _, err := time.Parse(time.DateOnly, in.Date); err != nil {
		return fmt.Errorf("%w，请填写有效日期（YYYY-MM-DD）", ErrInvalid)
	}
	switch in.Level {
	case "milestone", "major", "minor":
		return nil
	default:
		return fmt.Errorf("%w，请选择改动级别", ErrInvalid)
	}
}

func encodeList(items []string) string {
	if items == nil {
		return "[]"
	}
	data, _ := json.Marshal(items) // []string is always JSON-encodable.
	return string(data)
}

const columns = `id, entry_date, sort_order, level, version, title, summary,
	details_json, tags_json, commit_ref, source, created_at, updated_at`

func scanEntry(row interface{ Scan(...any) error }) (Entry, error) {
	var e Entry
	var details, tags string
	if err := row.Scan(&e.ID, &e.Date, &e.SortOrder, &e.Level, &e.Version, &e.Title,
		&e.Summary, &details, &tags, &e.CommitRef, &e.Source, &e.CreatedAt, &e.UpdatedAt); err != nil {
		return Entry{}, err
	}
	if err := json.Unmarshal([]byte(details), &e.Details); err != nil {
		return Entry{}, err
	}
	if err := json.Unmarshal([]byte(tags), &e.Tags); err != nil {
		return Entry{}, err
	}
	return e, nil
}

func (s *Service) Revision() uint64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.generation
}

type Milestone struct {
	ID    string `json:"id"`
	Date  string `json:"date"`
	Title string `json:"title"`
	Level string `json:"level"`
}

func (s *Service) TopMilestones(limit int) ([]Milestone, error) {
	raw, err := s.current()
	if err != nil {
		return nil, err
	}
	out := make([]Milestone, 0, min(max(0, limit), len(raw.Entries)))
	for _, level := range []string{"milestone", "major"} {
		for _, e := range raw.Entries {
			if len(out) >= limit {
				return out, nil
			}
			if e.Level == level {
				out = append(out, Milestone{e.ID, e.Date, e.Title, e.Level})
			}
		}
	}
	return out, nil
}

func (s *Service) List() (ListResult, error) {
	out, err := s.current()
	return out.clone(), err
}

func (s *Service) current() (ListResult, error) {
	s.mu.RLock()
	snapshot, generation := s.snapshot, s.generation
	s.mu.RUnlock()
	// Published snapshots are immutable, including the nested string slices.
	if snapshot != nil {
		return *snapshot, nil
	}

	out := ListResult{Entries: []Entry{}}
	rows, err := s.db.Query(`SELECT ` + columns + ` FROM site_changelogs WHERE deleted_at=''
		ORDER BY entry_date DESC, sort_order DESC, created_at DESC, id DESC`)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		e, err := scanEntry(rows)
		if err != nil {
			return out, err
		}
		out.Entries = append(out.Entries, e)
		switch e.Level {
		case "milestone":
			out.Summary.MilestoneCount++
		case "major":
			out.Summary.MajorCount++
		case "minor":
			out.Summary.MinorCount++
		}
	}
	out.Summary.Total = len(out.Entries)
	if err := rows.Err(); err != nil {
		return out, err
	}
	s.mu.Lock()
	if s.generation == generation {
		s.snapshot = &out
	}
	s.mu.Unlock()
	return out, nil
}

// Use fixed-width UTC timestamps so text ordering preserves creation order.
func now() string { return time.Now().UTC().Format("2006-01-02T15:04:05.000000000Z") }

const insert = `INSERT INTO site_changelogs (` + columns + `) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`

func insertArgs(id, source string, in SaveInput) []any {
	stamp := now()
	return []any{id, in.Date, in.SortOrder, in.Level, in.Version, in.Title, in.Summary,
		encodeList(in.Details), encodeList(in.Tags), in.CommitRef, source, stamp, stamp}
}

func (s *Service) SyncEmbedded() error {
	var entries []Entry
	if err := json.Unmarshal(embedded, &entries); err != nil {
		return err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	seen := make(map[string]bool)
	for _, e := range entries {
		if strings.TrimSpace(e.ID) == "" || seen[e.ID] {
			return fmt.Errorf("empty or duplicate changelog id %q", e.ID)
		}
		seen[e.ID] = true
		if err := e.validate(); err != nil {
			return fmt.Errorf("%s: %w", e.ID, err)
		}
		// The primary key also covers tombstones. Insert new releases, and refresh
		// unmodified embedded releases (created_at = updated_at) without touching
		// admin-edited or soft-deleted entries.
		if _, err := tx.Exec(insert+" ON CONFLICT(id) DO NOTHING", insertArgs(e.ID, "release", e.SaveInput)...); err != nil {
			return fmt.Errorf("%s: %w", e.ID, err)
		}
		if _, err := tx.Exec(`UPDATE site_changelogs
			SET entry_date=?, sort_order=?, level=?, version=?, title=?, summary=?,
				details_json=?, tags_json=?, commit_ref=?
			WHERE id=? AND source='release' AND deleted_at='' AND created_at=updated_at`,
			e.Date, e.SortOrder, e.Level, e.Version, e.Title, e.Summary,
			encodeList(e.Details), encodeList(e.Tags), e.CommitRef, e.ID); err != nil {
			return fmt.Errorf("%s: %w", e.ID, err)
		}
	}
	// Retire unmodified embedded releases that were consolidated out of entries.json,
	// while preserving manual entries, admin-edited releases, and soft-deleted tombstones.
	rows, err := tx.Query(`SELECT id FROM site_changelogs WHERE source='release' AND deleted_at='' AND created_at=updated_at`)
	if err != nil {
		return err
	}
	var retired []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		if !seen[id] {
			retired = append(retired, id)
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	for _, id := range retired {
		if _, err := tx.Exec(`DELETE FROM site_changelogs WHERE id=? AND source='release' AND deleted_at='' AND created_at=updated_at`, id); err != nil {
			return fmt.Errorf("retire %s: %w", id, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.invalidate()
	return nil
}

func (s *Service) Create(in SaveInput) (Entry, error) {
	if err := in.validate(); err != nil {
		return Entry{}, err
	}
	defer s.invalidate()
	return scanEntry(s.db.QueryRow(insert+" RETURNING "+columns, insertArgs(rand.Text(), "manual", in)...))
}

func (s *Service) Update(id string, in SaveInput) (Entry, error) {
	if err := in.validate(); err != nil {
		return Entry{}, err
	}
	defer s.invalidate()
	return scanEntry(s.db.QueryRow(`UPDATE site_changelogs SET entry_date=?, sort_order=?, level=?,
		version=?, title=?, summary=?, details_json=?, tags_json=?, commit_ref=?, updated_at=?
		WHERE id=? AND deleted_at='' RETURNING `+columns,
		in.Date, in.SortOrder, in.Level, in.Version, in.Title, in.Summary, encodeList(in.Details),
		encodeList(in.Tags), in.CommitRef, now(), id))
}

func (s *Service) Delete(id string) error {
	defer s.invalidate()
	stamp := now()
	var deleted string
	return s.db.QueryRow(`UPDATE site_changelogs SET deleted_at=?, updated_at=?
		WHERE id=? AND deleted_at='' RETURNING id`, stamp, stamp, id).Scan(&deleted)
}
