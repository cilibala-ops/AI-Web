package content

import (
	"strconv"
	"strings"
	"testing"
)

func TestTOCDuplicateHeadings(t *testing.T) {
	toc := extractTOC(strings.Repeat("## 同一标题\n", 13))
	if len(toc) != 13 {
		t.Fatalf("got %d headings", len(toc))
	}
	for i, item := range toc {
		want := "同一标题"
		if i > 0 {
			want += "-" + strconv.Itoa(i)
		}
		if item.ID != want {
			t.Errorf("heading %d: got %q, want %q", i, item.ID, want)
		}
	}
}

func TestTOCInlineMarkdown(t *testing.T) {
	body := "## `Go` **API** [参考](https://example.org/doc_(v1))\n" +
		"### ![图](pic.png) _text_ __bold__ ~~old~~ <i>HTML</i> *new* ###\n" +
		"## Go API 参考\n## user_id_key C#"
	want := []TOCItem{
		{"go-api-参考", "Go API 参考", 2},
		{"图-text-bold-old-html-new", "图 text bold old HTML new", 3},
		{"go-api-参考-1", "Go API 参考", 2},
		{"user-id-key-c", "user_id_key C#", 2},
	}
	got := extractTOC(body)
	if len(got) != len(want) {
		t.Fatalf("unexpected TOC: %+v", got)
	}
	for i, item := range got {
		if item != want[i] {
			t.Errorf("got %+v, want %+v", item, want[i])
		}
	}
}

func TestTOCLiteralCode(t *testing.T) {
	got := headingText("**`<div>`** and `_literal_`")
	if got != "<div> and _literal_" {
		t.Fatalf("got %q", got)
	}
}

func TestSaveProjectAccent(t *testing.T) {
	loader := NewLoader(t.TempDir())
	for in, want := range map[string]string{"  ": "mono", "  custom  ": "custom"} {
		detail, err := loader.SaveProject(SaveProjectInput{Slug: "sample", Title: "Sample", Accent: in})
		if err != nil || detail.Accent != want {
			t.Fatalf("accent %q: got %+v, %v", in, detail, err)
		}
	}
}

func TestNoteGraphIsLazyAndIsolated(t *testing.T) {
	l := NewLoader(t.TempDir())
	in := SaveNoteInput{Slug: "one", Title: "One", Tags: []string{"go"}, Related: []string{"two"}}
	if _, err := l.SaveNote(in); err != nil {
		t.Fatal(err)
	}
	metas, err := l.ListNoteMetas()
	if err != nil || len(metas) != 1 || l.noteCache.graph.Nodes != nil {
		t.Fatal("unexpected metadata or eager graph build", err)
	}
	metas[0].Tags[0], metas[0].Related[0] = "changed", "changed"
	for range 2 {
		notes, graph, err := l.ListNotes()
		if err != nil || notes[0].Tags[0] != "go" || notes[0].Related[0] != "two" ||
			graph.Nodes[0].Label != "One" || graph.Edges[0].Target != "tag:go" {
			t.Fatalf("unexpected notes or graph: %+v %+v %v", notes, graph, err)
		}
		notes[0].Tags[0], notes[0].Related[0] = "changed", "changed"
		graph.Nodes[0].Label, graph.Edges[0].Target = "changed", "changed"
	}
	if err := l.DeleteNote(in.Slug); err != nil {
		t.Fatal(err)
	}
	notes, graph, err := l.ListNotes()
	if err != nil || len(notes)+len(graph.Nodes)+len(graph.Edges) != 0 {
		t.Fatal("graph survived deletion", err)
	}
}
