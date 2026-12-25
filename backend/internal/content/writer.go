package content

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

var validSlugRegex = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,80}$`)

type SaveNoteInput struct {
	CreateOnly bool     `json:"-"`
	Slug       string   `json:"slug"`
	Title      string   `json:"title"`
	Date       string   `json:"date"`
	Category   string   `json:"category"`
	Tags       []string `json:"tags"`
	Summary    string   `json:"summary"`
	Related    []string `json:"related"`
	Featured   bool     `json:"featured"`
	MetricID   string   `json:"-"`
	Content    string   `json:"content"`
}

type SaveProjectInput struct {
	CreateOnly bool     `json:"-"`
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
	MetricID   string   `json:"-"`
	Content    string   `json:"content"`
}

func SanitizeSlug(raw string) (string, error) {
	s := strings.ToLower(strings.TrimSpace(raw))
	if !validSlugRegex.MatchString(s) {
		return "", errors.New("slug 仅允许小写字母、数字和连字符（如 my-first-note）")
	}
	return s, nil
}

func (l *Loader) SaveNote(in SaveNoteInput) (*NoteDetail, error) {
	slug, err := SanitizeSlug(in.Slug)
	if err != nil {
		return nil, err
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, errors.New("文章标题不能为空")
	}
	date := strings.TrimSpace(in.Date)
	if date == "" {
		date = time.Now().Format("2006-01-02")
	}
	cat := strings.TrimSpace(in.Category)
	if cat == "" {
		cat = "随笔"
	}

	fm := noteFrontmatter{
		MetricID: in.MetricID,
		Title:    title,
		Date:     date,
		Category: cat,
		Tags:     cleanStringSlice(in.Tags),
		Summary:  strings.TrimSpace(in.Summary),
		Related:  cleanStringSlice(in.Related),
		Featured: in.Featured,
	}

	if err := writeMarkdownFile(filepath.Join(l.contentDir, "notes", slug+".md"), fm, in.Content, in.CreateOnly); err != nil {
		return nil, err
	}

	l.invalidateNotes()
	detail, _, err := l.GetNote(slug)
	return detail, err
}

func (l *Loader) DeleteNote(rawSlug string) error {
	slug, err := SanitizeSlug(rawSlug)
	if err != nil {
		return err
	}
	path := filepath.Join(l.contentDir, "notes", slug+".md")
	if err := os.Remove(path); err != nil {
		return err
	}
	l.invalidateNotes()
	return nil
}

func (l *Loader) SaveProject(in SaveProjectInput) (*ProjectDetail, error) {
	slug, err := SanitizeSlug(in.Slug)
	if err != nil {
		return nil, err
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, errors.New("作品名称不能为空")
	}
	date := strings.TrimSpace(in.Date)
	if date == "" {
		date = time.Now().Format("2006-01-02")
	}
	status := strings.TrimSpace(in.Status)
	if status == "" {
		status = "ACTIVE"
	}

	accent := strings.TrimSpace(in.Accent)
	if accent == "" {
		accent = "mono"
	}

	fm := projectFrontmatter{
		MetricID:   in.MetricID,
		Title:      title,
		Subtitle:   strings.TrimSpace(in.Subtitle),
		Date:       date,
		Status:     status,
		Accent:     accent,
		Tags:       cleanStringSlice(in.Tags),
		Summary:    strings.TrimSpace(in.Summary),
		Highlights: cleanStringSlice(in.Highlights),
		DemoURL:    strings.TrimSpace(in.DemoURL),
		RepoURL:    strings.TrimSpace(in.RepoURL),
		Featured:   in.Featured,
	}

	if err := writeMarkdownFile(filepath.Join(l.contentDir, "projects", slug+".md"), fm, in.Content, in.CreateOnly); err != nil {
		return nil, err
	}

	l.invalidateProjects()
	return l.GetProject(slug)
}

func (l *Loader) DeleteProject(rawSlug string) error {
	slug, err := SanitizeSlug(rawSlug)
	if err != nil {
		return err
	}
	path := filepath.Join(l.contentDir, "projects", slug+".md")
	if err := os.Remove(path); err != nil {
		return err
	}
	l.invalidateProjects()
	return nil
}

func (l *Loader) invalidateNotes() {
	l.mu.Lock()
	l.revision++
	l.noteCache = nil
	l.mu.Unlock()
}

func (l *Loader) invalidateProjects() {
	l.mu.Lock()
	l.revision++
	l.projSig = ""
	l.projects = nil
	l.mu.Unlock()
}

func writeMarkdownFile(targetPath string, frontmatter any, body string, createOnly bool) error {
	if err := os.MkdirAll(filepath.Dir(targetPath), 0o755); err != nil {
		return err
	}
	fmBytes, err := yaml.Marshal(frontmatter)
	if err != nil {
		return fmt.Errorf("marshal yaml: %w", err)
	}
	full := fmt.Sprintf("---\n%s---\n\n%s\n", string(fmBytes), strings.TrimSpace(body))

	tmp, err := os.CreateTemp(filepath.Dir(targetPath), ".markdown-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err = tmp.WriteString(full); err == nil {
		err = tmp.Chmod(0o644)
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if createOnly {
		// Publish atomically without clobbering a file created outside the CMS.
		return os.Link(tmp.Name(), targetPath)
	}
	return os.Rename(tmp.Name(), targetPath)
}

func cleanStringSlice(in []string) []string {
	out := make([]string, 0, len(in))
	seen := make(map[string]bool)
	for _, s := range in {
		t := strings.TrimSpace(s)
		if t == "" || seen[t] {
			continue
		}
		seen[t] = true
		out = append(out, t)
	}
	return out
}
