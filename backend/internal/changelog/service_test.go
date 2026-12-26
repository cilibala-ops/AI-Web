package changelog

import (
	"database/sql"
	"encoding/json"
	"errors"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"observatory/internal/db"
)

func testService(t *testing.T) *Service {
	t.Helper()
	conn, err := db.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	return NewService(conn)
}

func list(t *testing.T, s *Service) ListResult {
	t.Helper()
	result, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	return result
}

func TestListSnapshotIsolationAndInvalidation(t *testing.T) {
	s := testService(t)
	if got := list(t, s); got.Entries == nil || got.Summary.Total != 0 {
		t.Fatal(got)
	}
	in := SaveInput{Date: "2026-12-23", Level: "minor", Title: "first", Details: []string{"detail"}, Tags: []string{"tag"}}
	entry, err := s.Create(in)
	if err != nil {
		t.Fatal(err)
	}
	first := list(t, s)
	if first.Summary.Total != 1 {
		t.Fatal(first)
	}
	// Bypass the service to distinguish a cache hit from another database read.
	if _, err := s.db.Exec("UPDATE site_changelogs SET title='uncached' WHERE id=?", entry.ID); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		first.Entries[0].Title = "modified"
		first.Entries[0].Details[0] = "modified"
		first.Entries[0].Tags[0] = "modified"
		first.Summary.Total = 0
		first = list(t, s)
		if first.Summary.Total != 1 || !reflect.DeepEqual(first.Entries[0], entry) {
			t.Fatal(first)
		}
	}
	in.Title = "updated"
	if _, err := s.Update(entry.ID, in); err != nil {
		t.Fatal(err)
	}
	if got := list(t, s); got.Entries[0].Title != in.Title {
		t.Fatal(got)
	}
	if err := s.Delete(entry.ID); err != nil {
		t.Fatal(err)
	}
	if got := list(t, s); got.Summary.Total != 0 || len(got.Entries) != 0 {
		t.Fatal(got)
	}
	if err := s.SyncEmbedded(); err != nil {
		t.Fatal(err)
	}
	if got := list(t, s); got.Summary.Total == 0 {
		t.Fatal("sync left the empty snapshot cached")
	}
}

func TestEmbeddedIntegrity(t *testing.T) {
	var es []Entry
	if err := json.Unmarshal(embedded, &es); err != nil {
		t.Fatal(err)
	}
	if len(es) < 10 {
		t.Fatalf("only %d releases", len(es))
	}
	seen := map[string]bool{}
	milestones := map[string]string{"v0.1": "2026-12-21", "v0.5": "2026-12-21", "v0.8": "2026-12-22", "v1.0": "2026-12-23"}
	for i, e := range es {
		if e.validate() != nil || seen[e.ID] || e.ID == "" || e.Summary == "" || len(e.Details) == 0 || len(e.Tags) == 0 {
			t.Fatalf("invalid release: %+v", e)
		}
		seen[e.ID] = true
		if i > 0 && (es[i-1].Date > e.Date || es[i-1].Date == e.Date && es[i-1].SortOrder >= e.SortOrder) {
			t.Errorf("out of order: %s", e.ID)
		}
		if e.Level == "milestone" && milestones[e.Version] == e.Date {
			delete(milestones, e.Version)
		}
	}
	if len(milestones) != 0 {
		t.Errorf("missing milestones: %v", milestones)
	}
	// Guard against leaking internal API paths, hidden admin routes, or CSS selectors in public changelog copy.
	forbidden := []string{"/api/", "/admin", ".log-"}
	for _, e := range es {
		haystack := strings.Join(append([]string{e.Title, e.Summary}, append(e.Details, e.Tags...)...), " ")
		for _, bad := range forbidden {
			if strings.Contains(haystack, bad) {
				t.Errorf("entry %s leaks internal token %q", e.ID, bad)
			}
		}
	}
}

func TestSyncEmbedded(t *testing.T) {
	s := testService(t)
	if err := s.SyncEmbedded(); err != nil {
		t.Fatal(err)
	}
	first := list(t, s)
	if first.Summary.Total < 10 || first.Summary.MilestoneCount < 4 {
		t.Fatal(first.Summary)
	}
	edit := first.Entries[0]
	edit.Title = "保留手动修改"
	saved, err := s.Update(edit.ID, edit.SaveInput)
	if err != nil || saved.Source != "release" || saved.CreatedAt != edit.CreatedAt || saved.Title != edit.Title {
		t.Fatal(saved, err)
	}
	if err := s.Delete(first.Entries[1].ID); err != nil {
		t.Fatal(err)
	}
	before := list(t, s)
	if before.Summary.Total != first.Summary.Total-1 {
		t.Fatal(before.Summary)
	}
	// Simulate upgrading from a build that did not include the last release.
	last := first.Entries[len(first.Entries)-1]
	if _, err := s.db.Exec("DELETE FROM site_changelogs WHERE id=?", last.ID); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := s.SyncEmbedded(); err != nil {
			t.Fatal(err)
		}
		after := list(t, s)
		if after.Summary != before.Summary || !reflect.DeepEqual(after.Entries[:len(after.Entries)-1], before.Entries[:len(before.Entries)-1]) || after.Entries[len(after.Entries)-1].ID != last.ID {
			t.Fatalf("sync changed existing rows or missed new release: %+v", after)
		}
		before = after
	}

	// Verify unmodified retired release IDs are pruned while admin-edited and manual rows survive.
	if _, err := s.db.Exec(
		`INSERT INTO site_changelogs (`+columns+`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"release-obsolete-unmodified", "2026-12-23", 999, "minor", "", "旧碎片条目", "s", "[]", "[]", "", "release", "2026-12-23T00:00:00.000000000Z", "2026-12-23T00:00:00.000000000Z",
	); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(
		`INSERT INTO site_changelogs (`+columns+`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"release-obsolete-edited", "2026-12-23", 998, "minor", "", "后台改过的旧条目", "s", "[]", "[]", "", "release", "2026-12-23T00:00:00.000000000Z", "2026-12-24T00:00:00.000000000Z",
	); err != nil {
		t.Fatal(err)
	}
	manual, err := s.Create(SaveInput{Date: "2026-12-23", SortOrder: 997, Level: "minor", Title: "手动记录"})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.SyncEmbedded(); err != nil {
		t.Fatal(err)
	}
	pruned := list(t, s)
	foundObsolete, foundEdited, foundManual := false, false, false
	for _, e := range pruned.Entries {
		if e.ID == "release-obsolete-unmodified" {
			foundObsolete = true
		}
		if e.ID == "release-obsolete-edited" {
			foundEdited = true
		}
		if e.ID == manual.ID {
			foundManual = true
		}
	}
	if foundObsolete || !foundEdited || !foundManual {
		t.Fatalf("retired pruning mismatch: obsolete=%v edited=%v manual=%v", foundObsolete, foundEdited, foundManual)
	}
}

func TestCRUDAndOrdering(t *testing.T) {
	s := testService(t)
	in := SaveInput{Date: "2026-12-22", Level: "minor", Title: "  third ", SortOrder: 20}
	third, err := s.Create(in)
	if err != nil || third.ID == "" || third.Source != "manual" || third.Title != "third" || third.Tags == nil || third.Details == nil {
		t.Fatal(third, err)
	}
	in.Title = "fourth"
	fourth, err := s.Create(in)
	if err != nil {
		t.Fatal(err)
	}
	in.Title, in.SortOrder, in.Level = "second", 10, "major"
	second, err := s.Create(in)
	if err != nil {
		t.Fatal(err)
	}
	in.Title, in.Date, in.SortOrder, in.Level = "first", "2026-12-21", 100, "milestone"
	first, err := s.Create(in)
	if err != nil {
		t.Fatal(err)
	}
	out := list(t, s)
	if !reflect.DeepEqual(out.Entries, []Entry{fourth, third, second, first}) || out.Summary != (Summary{Total: 4, MilestoneCount: 1, MajorCount: 1, MinorCount: 2}) {
		t.Fatal(out)
	}
	for _, bad := range []SaveInput{
		{Title: " ", Level: "major", Date: in.Date},
		{Title: "x", Level: "other", Date: in.Date},
		{Title: "x", Level: "minor", Date: "2026-02-29"},
		{Title: "x", Level: "minor", Date: "2026-1-01"},
	} {
		if _, err := s.Create(bad); !errors.Is(err, ErrInvalid) {
			t.Error("create", bad, err)
		}
		if _, err := s.Update(first.ID, bad); !errors.Is(err, ErrInvalid) {
			t.Error("update", bad, err)
		}
	}
	in.Date, in.Level, in.Version, in.Summary, in.CommitRef = "2026-12-23", "major", "v2", "概要", "abcdef"
	in.Details, in.Tags = []string{"one", "two"}, []string{"中文"}
	edited, err := s.Update(first.ID, in)
	if err != nil || !reflect.DeepEqual(edited.SaveInput, in) || edited.ID != first.ID || edited.CreatedAt != first.CreatedAt {
		t.Fatal(edited, err)
	}
	if !reflect.DeepEqual(list(t, s).Entries[0], edited) {
		t.Fatal("missing updated record")
	}
	if err := s.Delete(first.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(first.ID); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal(err)
	}
	if _, err := s.Update(first.ID, in); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal(err)
	}
	if got := list(t, s).Summary; got != (Summary{Total: 3, MajorCount: 1, MinorCount: 2}) {
		t.Fatal(got)
	}
}
