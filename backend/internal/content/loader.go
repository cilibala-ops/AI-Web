package content

import (
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"gopkg.in/yaml.v3"
)

type TOCItem struct {
	ID    string `json:"id"`
	Text  string `json:"text"`
	Level int    `json:"level"`
}

type NoteMeta struct {
	Slug        string   `json:"slug"`
	Title       string   `json:"title"`
	Date        string   `json:"date"`
	Category    string   `json:"category"`
	Tags        []string `json:"tags"`
	Summary     string   `json:"summary"`
	Related     []string `json:"related"`
	ReadingTime int      `json:"readingTime"`
	Featured    bool     `json:"featured"`
	Views       int64    `json:"views"`
	Likes       int64    `json:"likes"`
}

type NoteDetail struct {
	NoteMeta
	MetricID string    `json:"metricId,omitempty"`
	Content  string    `json:"content"`
	TOC      []TOCItem `json:"toc"`
}

type ProjectMeta struct {
	Slug       string   `json:"slug"`
	Title      string   `json:"title"`
	Subtitle   string   `json:"subtitle"`
	Date       string   `json:"date"`
	Status     string   `json:"status"`
	Accent     string   `json:"accent"`
	Tags       []string `json:"tags"`
	Summary    string   `json:"summary"`
	Highlights []string `json:"highlights"`
	DemoURL    string   `json:"demoUrl"`
	RepoURL    string   `json:"repoUrl"`
	Featured   bool     `json:"featured"`
	Views      int64    `json:"views"`
	Likes      int64    `json:"likes"`
}

type ProjectDetail struct {
	ProjectMeta
	MetricID string    `json:"metricId,omitempty"`
	Content  string    `json:"content"`
	TOC      []TOCItem `json:"toc"`
}

type GraphNode struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Type     string `json:"type"` // "note" | "tag"
	Category string `json:"category,omitempty"`
	Slug     string `json:"slug,omitempty"`
	Weight   int    `json:"weight"`
}

type GraphEdge struct {
	Source string `json:"source"`
	Target string `json:"target"`
	Kind   string `json:"kind"` // "tag" | "related"
}

type KnowledgeGraph struct {
	Nodes []GraphNode `json:"nodes"`
	Edges []GraphEdge `json:"edges"`
}

type noteFrontmatter struct {
	MetricID string   `yaml:"metricId,omitempty"`
	Title    string   `yaml:"title"`
	Date     string   `yaml:"date"`
	Category string   `yaml:"category"`
	Tags     []string `yaml:"tags"`
	Summary  string   `yaml:"summary"`
	Related  []string `yaml:"related"`
	Featured bool     `yaml:"featured"`
}

type projectFrontmatter struct {
	MetricID   string   `yaml:"metricId,omitempty"`
	Title      string   `yaml:"title"`
	Subtitle   string   `yaml:"subtitle"`
	Date       string   `yaml:"date"`
	Status     string   `yaml:"status"`
	Accent     string   `yaml:"accent"`
	Tags       []string `yaml:"tags"`
	Summary    string   `yaml:"summary"`
	Highlights []string `yaml:"highlights"`
	DemoURL    string   `yaml:"demoUrl"`
	RepoURL    string   `yaml:"repoUrl"`
	Featured   bool     `yaml:"featured"`
}

// Each file signature owns its lazy graph, even while a newer snapshot is loading.
type noteSnapshot struct {
	sig       string
	notes     []NoteDetail
	graphOnce sync.Once
	graph     KnowledgeGraph
}

type Loader struct {
	contentDir string
	mu         sync.RWMutex
	noteCache  *noteSnapshot
	revision   uint64
	checkAfter time.Time
	diskSig    [2]string
	projSig    string
	projects   []ProjectDetail
}

func NewLoader(contentDir string) *Loader {
	return &Loader{contentDir: contentDir}
}

// Counts avoids constructing the knowledge graph for the public system summary.
func (l *Loader) Counts() (int, int, error) {
	snapshot, err := l.loadAllNotes()
	if err != nil {
		return 0, 0, err
	}
	projects, err := l.loadAllProjects()
	return len(snapshot.notes), len(projects), err
}

func (m NoteMeta) clone() NoteMeta {
	m.Tags = slices.Clone(m.Tags)
	m.Related = slices.Clone(m.Related)
	return m
}

func (s *noteSnapshot) metas() []NoteMeta {
	metas := make([]NoteMeta, len(s.notes))
	for i := range s.notes {
		metas[i] = s.notes[i].NoteMeta.clone()
	}
	return metas
}

func (l *Loader) ListNoteMetas() ([]NoteMeta, error) {
	snapshot, err := l.loadAllNotes()
	if err != nil {
		return nil, err
	}
	return snapshot.metas(), nil
}

func (l *Loader) ListNotes() ([]NoteMeta, KnowledgeGraph, error) {
	snapshot, err := l.loadAllNotes()
	if err != nil {
		return nil, KnowledgeGraph{}, err
	}
	metas := snapshot.metas()
	snapshot.graphOnce.Do(func() { snapshot.graph = buildGraph(metas) })
	return metas, KnowledgeGraph{
		Nodes: slices.Clone(snapshot.graph.Nodes),
		Edges: slices.Clone(snapshot.graph.Edges),
	}, nil
}

func (l *Loader) GetNote(slug string) (*NoteDetail, []NoteMeta, error) {
	snapshot, err := l.loadAllNotes()
	if err != nil {
		return nil, nil, err
	}
	all := snapshot.notes
	var found *NoteDetail
	bySlug := make(map[string]NoteMeta, len(all))
	for i := range all {
		bySlug[all[i].Slug] = all[i].NoteMeta
		if all[i].Slug == slug {
			cp := all[i]
			found = &cp
		}
	}
	if found == nil {
		return nil, nil, os.ErrNotExist
	}

	related := make([]NoteMeta, 0)
	seen := map[string]bool{slug: true}
	for _, r := range found.Related {
		if m, ok := bySlug[r]; ok && !seen[r] {
			seen[r] = true
			related = append(related, m)
		}
	}
	// Backfill with shared-tag notes if explicit related list is short.
	if len(related) < 3 {
		tagSet := make(map[string]bool, len(found.Tags))
		for _, t := range found.Tags {
			tagSet[t] = true
		}
		for _, n := range all {
			if seen[n.Slug] {
				continue
			}
			for _, t := range n.Tags {
				if tagSet[t] {
					seen[n.Slug] = true
					related = append(related, n.NoteMeta)
					break
				}
			}
			if len(related) >= 3 {
				break
			}
		}
	}
	found.NoteMeta = found.NoteMeta.clone()
	found.TOC = slices.Clone(found.TOC)
	for i := range related {
		related[i] = related[i].clone()
	}
	return found, related, nil
}

// Revision bounds filesystem work for hot serialized reads. Direct loader
// calls still validate file signatures immediately, including in-place edits.
func (l *Loader) Revision() uint64 {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if !now.Before(l.checkAfter) {
		for i, dir := range []string{"notes", "projects"} {
			sig, _, err := scanMarkdownFiles(filepath.Join(l.contentDir, dir))
			if err != nil && !os.IsNotExist(err) {
				l.revision++
				continue
			}
			if sig != l.diskSig[i] {
				l.diskSig[i] = sig
				l.revision++
			}
		}
		l.checkAfter = now.Add(time.Second)
	}
	return l.revision
}

func (m ProjectMeta) clone() ProjectMeta {
	m.Tags = slices.Clone(m.Tags)
	m.Highlights = slices.Clone(m.Highlights)
	return m
}

func (l *Loader) ListProjects() ([]ProjectMeta, error) {
	all, err := l.loadAllProjects()
	if err != nil {
		return nil, err
	}
	metas := make([]ProjectMeta, len(all))
	for i, p := range all {
		metas[i] = p.ProjectMeta.clone()
	}
	return metas, nil
}

func (l *Loader) GetProject(slug string) (*ProjectDetail, error) {
	all, err := l.loadAllProjects()
	if err != nil {
		return nil, err
	}
	for i := range all {
		if all[i].Slug == slug {
			cp := all[i]
			cp.ProjectMeta = cp.ProjectMeta.clone()
			cp.TOC = slices.Clone(cp.TOC)
			return &cp, nil
		}
	}
	return nil, os.ErrNotExist
}

func (l *Loader) loadAllNotes() (*noteSnapshot, error) {
	dir := filepath.Join(l.contentDir, "notes")
	sig, files, err := scanMarkdownFiles(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return &noteSnapshot{}, nil
		}
		return nil, err
	}

	l.mu.RLock()
	cached := l.noteCache
	l.mu.RUnlock()
	if cached != nil && cached.sig == sig {
		return cached, nil
	}

	notes := make([]NoteDetail, 0, len(files))
	for _, path := range files {
		raw, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		fmBytes, body := splitFrontmatter(string(raw))
		var fm noteFrontmatter
		_ = yaml.Unmarshal(fmBytes, &fm)

		slug := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))
		title := strings.TrimSpace(fm.Title)
		if title == "" {
			title = slug
		}
		cat := strings.TrimSpace(fm.Category)
		if cat == "" {
			cat = "随笔"
		}
		tags := fm.Tags
		if tags == nil {
			tags = []string{}
		}
		related := fm.Related
		if related == nil {
			related = []string{}
		}

		notes = append(notes, NoteDetail{
			NoteMeta: NoteMeta{
				Slug:        slug,
				Title:       title,
				Date:        strings.TrimSpace(fm.Date),
				Category:    cat,
				Tags:        tags,
				Summary:     strings.TrimSpace(fm.Summary),
				Related:     related,
				ReadingTime: estimateReadingMinutes(body),
				Featured:    fm.Featured,
			},
			MetricID: fm.MetricID,
			Content:  strings.TrimSpace(body),
			TOC:      extractTOC(body),
		})
	}

	sort.Slice(notes, func(i, j int) bool {
		if notes[i].Date != notes[j].Date {
			return notes[i].Date > notes[j].Date
		}
		return notes[i].Slug < notes[j].Slug
	})

	snapshot := &noteSnapshot{sig: sig, notes: notes}
	l.mu.Lock()
	if l.noteCache == cached {
		l.noteCache = snapshot
	} else if l.noteCache != nil && l.noteCache.sig == sig {
		snapshot = l.noteCache
	}
	l.mu.Unlock()
	return snapshot, nil
}

func (l *Loader) loadAllProjects() ([]ProjectDetail, error) {
	dir := filepath.Join(l.contentDir, "projects")
	sig, files, err := scanMarkdownFiles(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return []ProjectDetail{}, nil
		}
		return nil, err
	}

	l.mu.RLock()
	if l.projSig == sig && l.projects != nil {
		res := l.projects
		l.mu.RUnlock()
		return res, nil
	}
	l.mu.RUnlock()

	projects := make([]ProjectDetail, 0, len(files))
	for _, path := range files {
		raw, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		fmBytes, body := splitFrontmatter(string(raw))
		var fm projectFrontmatter
		_ = yaml.Unmarshal(fmBytes, &fm)

		slug := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))
		title := strings.TrimSpace(fm.Title)
		if title == "" {
			title = slug
		}
		tags := fm.Tags
		if tags == nil {
			tags = []string{}
		}
		highlights := fm.Highlights
		if highlights == nil {
			highlights = []string{}
		}
		accent := strings.TrimSpace(fm.Accent)
		if accent == "" {
			accent = "cyan"
		}

		projects = append(projects, ProjectDetail{
			ProjectMeta: ProjectMeta{
				Slug:       slug,
				Title:      title,
				Subtitle:   strings.TrimSpace(fm.Subtitle),
				Date:       strings.TrimSpace(fm.Date),
				Status:     strings.TrimSpace(fm.Status),
				Accent:     accent,
				Tags:       tags,
				Summary:    strings.TrimSpace(fm.Summary),
				Highlights: highlights,
				DemoURL:    strings.TrimSpace(fm.DemoURL),
				RepoURL:    strings.TrimSpace(fm.RepoURL),
				Featured:   fm.Featured,
			},
			MetricID: fm.MetricID,
			Content:  strings.TrimSpace(body),
			TOC:      extractTOC(body),
		})
	}

	sort.Slice(projects, func(i, j int) bool {
		if projects[i].Featured != projects[j].Featured {
			return projects[i].Featured
		}
		return projects[i].Date > projects[j].Date
	})

	l.mu.Lock()
	l.projSig = sig
	l.projects = projects
	l.mu.Unlock()
	return projects, nil
}

func scanMarkdownFiles(dir string) (string, []string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", nil, err
	}
	var files []string
	var sb strings.Builder
	for _, e := range entries {
		if e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		ext := strings.ToLower(filepath.Ext(e.Name()))
		if ext != ".md" && ext != ".mdx" {
			continue
		}
		full := filepath.Join(dir, e.Name())
		info, err := e.Info()
		if err != nil {
			continue
		}
		files = append(files, full)
		sb.WriteString(e.Name())
		sb.WriteByte(':')
		sb.WriteString(info.ModTime().UTC().String())
		sb.WriteByte(';')
	}
	sort.Strings(files)
	return sb.String(), files, nil
}

func splitFrontmatter(raw string) ([]byte, string) {
	trimmed := strings.TrimLeft(raw, "\r\n")
	if !strings.HasPrefix(trimmed, "---") {
		return nil, raw
	}
	rest := trimmed[3:]
	if strings.HasPrefix(rest, "\r\n") {
		rest = rest[2:]
	} else if strings.HasPrefix(rest, "\n") {
		rest = rest[1:]
	} else {
		return nil, raw
	}

	idx := strings.Index(rest, "\n---")
	if idx < 0 {
		return nil, raw
	}
	fm := rest[:idx]
	body := rest[idx+4:]
	body = strings.TrimLeft(body, "\r\n")
	return []byte(fm), body
}

var (
	headingRegex  = regexp.MustCompile(`^(#{2,3})\s+(.+)$`)
	closingHashes = regexp.MustCompile(`\s+#+$`)
	headingLink   = regexp.MustCompile(`!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)`)
	headingTag    = regexp.MustCompile(`</?[a-zA-Z][^>\x00]*>`)
	headingCode   = regexp.MustCompile("`+([^`]+)`+")
	headingStyle  = regexp.MustCompile(`\*\*(.+?)\*\*|~~(.+?)~~|\*([^*]+)\*|\b__(.+?)__\b|\b_([^_]+)_\b`)
)

func headingText(raw string) string {
	text := closingHashes.ReplaceAllString(raw, "")
	text = headingLink.ReplaceAllString(text, "$1")
	// Protect literal markup inside code spans while stripping tags and emphasis.
	var spans []string
	text = headingCode.ReplaceAllStringFunc(strings.ReplaceAll(text, "\x00", "\uFFFD"), func(span string) string {
		spans = append(spans, strings.Trim(span, "`"))
		return "\x00"
	})
	text = headingTag.ReplaceAllString(text, "")
	// A second pass unwraps nested emphasis such as ***bold italic***.
	for range 2 {
		text = headingStyle.ReplaceAllString(text, "$1$2$3$4$5")
	}
	if len(spans) > 0 {
		parts := strings.Split(text, "\x00")
		var b strings.Builder
		b.WriteString(parts[0])
		for i, part := range parts[1:] {
			b.WriteString(spans[i])
			b.WriteString(part)
		}
		text = b.String()
	}
	return strings.TrimSpace(text)
}

func extractTOC(body string) []TOCItem {
	lines := strings.Split(body, "\n")
	inFence := false
	toc := make([]TOCItem, 0)
	used := map[string]int{}

	for _, line := range lines {
		trim := strings.TrimSpace(line)
		if strings.HasPrefix(trim, "```") {
			inFence = !inFence
			continue
		}
		if inFence {
			continue
		}
		m := headingRegex.FindStringSubmatch(trim)
		if m == nil {
			continue
		}
		level := len(m[1])
		text := headingText(m[2])
		id := SlugifyHeading(text)
		if count := used[id]; count > 0 {
			used[id] = count + 1
			id = id + "-" + strconv.Itoa(count)
		} else {
			used[id] = 1
		}
		toc = append(toc, TOCItem{ID: id, Text: text, Level: level})
	}
	return toc
}

func SlugifyHeading(text string) string {
	s := strings.ToLower(strings.TrimSpace(text))
	var b strings.Builder
	prevDash := false
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r >= 0x4e00 && r <= 0x9fff {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		return "section"
	}
	return out
}

func estimateReadingMinutes(body string) int {
	count := utf8.RuneCountInString(body)
	mins := int(math.Ceil(float64(count) / 450.0))
	if mins < 1 {
		return 1
	}
	return mins
}

func buildGraph(notes []NoteMeta) KnowledgeGraph {
	nodes := make([]GraphNode, 0, len(notes)*2)
	edges := make([]GraphEdge, 0, len(notes)*3)
	tagCount := map[string]int{}
	noteSlugSet := map[string]bool{}

	for _, n := range notes {
		noteSlugSet[n.Slug] = true
		nodes = append(nodes, GraphNode{
			ID:       "note:" + n.Slug,
			Label:    n.Title,
			Type:     "note",
			Category: n.Category,
			Slug:     n.Slug,
			Weight:   len(n.Tags) + 2,
		})
		for _, t := range n.Tags {
			tagCount[t]++
			edges = append(edges, GraphEdge{
				Source: "note:" + n.Slug,
				Target: "tag:" + t,
				Kind:   "tag",
			})
		}
	}

	seenRel := map[string]bool{}
	for _, n := range notes {
		for _, r := range n.Related {
			if !noteSlugSet[r] || r == n.Slug {
				continue
			}
			a, b := n.Slug, r
			if a > b {
				a, b = b, a
			}
			key := a + "|" + b
			if seenRel[key] {
				continue
			}
			seenRel[key] = true
			edges = append(edges, GraphEdge{
				Source: "note:" + a,
				Target: "note:" + b,
				Kind:   "related",
			})
		}
	}

	tagKeys := make([]string, 0, len(tagCount))
	for k := range tagCount {
		tagKeys = append(tagKeys, k)
	}
	sort.Strings(tagKeys)
	for _, t := range tagKeys {
		nodes = append(nodes, GraphNode{
			ID:     "tag:" + t,
			Label:  "#" + t,
			Type:   "tag",
			Weight: tagCount[t] + 1,
		})
	}

	return KnowledgeGraph{Nodes: nodes, Edges: edges}
}
