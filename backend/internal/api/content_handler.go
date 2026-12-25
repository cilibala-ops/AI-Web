package api

import (
	"errors"
	"net/http"
	"os"

	"github.com/go-chi/chi/v5"

	"observatory/internal/funds"
)

type BootstrapMilestone struct {
	ID    string `json:"id"`
	Date  string `json:"date"`
	Title string `json:"title"`
	Level string `json:"level"`
}

func (s *Server) handleBootstrap(w http.ResponseWriter, r *http.Request) {
	site := s.site.Get()

	notes, err := s.content.ListNoteMetas()
	if err != nil {
		notes = nil
	}
	noteMetrics := s.loadMetricsMap("note")
	for i := range notes {
		if m, ok := noteMetrics[notes[i].Slug]; ok {
			notes[i].Views = m.views
			notes[i].Likes = m.likes
		}
	}
	if len(notes) > 4 {
		notes = notes[:4]
	}

	projects, err := s.content.ListProjects()
	if err != nil {
		projects = nil
	}
	projMetrics := s.loadMetricsMap("project")
	for i := range projects {
		if m, ok := projMetrics[projects[i].Slug]; ok {
			projects[i].Views = m.views
			projects[i].Likes = m.likes
		}
	}
	if len(projects) > 3 {
		projects = projects[:3]
	}

	var summary funds.SummaryStats
	topPurchasable := make([]funds.FundItem, 0, 4)
	if dash, err := s.fundService.GetDashboard(r.Context()); err == nil && dash != nil {
		summary = dash.Summary
		for _, f := range dash.Funds {
			if funds.IsStandardDisplayFund(f) && (f.Status == funds.StatusLimited || f.Status == funds.StatusOpen) {
				topPurchasable = append(topPurchasable, f)
				if len(topPurchasable) >= 4 {
					break
				}
			}
		}
	}

	milestones := make([]BootstrapMilestone, 0, 2)
	if s.changelog != nil {
		if res, err := s.changelog.List(); err == nil {
			for _, e := range res.Entries {
				if e.Level == "milestone" {
					milestones = append(milestones, BootstrapMilestone{
						ID: e.ID, Date: e.Date, Title: e.Title, Level: e.Level,
					})
					if len(milestones) == 2 {
						break
					}
				}
			}
			if len(milestones) < 2 {
				for _, e := range res.Entries {
					if e.Level == "major" {
						milestones = append(milestones, BootstrapMilestone{
							ID: e.ID, Date: e.Date, Title: e.Title, Level: e.Level,
						})
						if len(milestones) == 2 {
							break
						}
					}
				}
			}
		}
	}

	w.Header().Set("Cache-Control", "public, max-age=15")
	writeCachedJSON(w, r, http.StatusOK, map[string]any{
		"site":           site,
		"summary":        summary,
		"topPurchasable": topPurchasable,
		"notes":          notes,
		"projects":       projects,
		"milestones":     milestones,
	})
}

func (s *Server) handleListNotes(w http.ResponseWriter, r *http.Request) {
	notes, graph, err := s.content.ListNotes()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	metricsMap := s.loadMetricsMap("note")
	for i := range notes {
		if m, ok := metricsMap[notes[i].Slug]; ok {
			notes[i].Views = m.views
			notes[i].Likes = m.likes
		}
	}
	writeCachedJSON(w, r, http.StatusOK, map[string]any{
		"notes": notes,
		"graph": graph,
	})
}

func (s *Server) handleGetNote(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	note, related, err := s.content.GetNote(slug)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "文章不存在"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	metricsMap := s.loadMetricsMap("note")
	if m, ok := metricsMap[note.Slug]; ok {
		note.Views = m.views
		note.Likes = m.likes
	}
	for i := range related {
		if m, ok := metricsMap[related[i].Slug]; ok {
			related[i].Views = m.views
			related[i].Likes = m.likes
		}
	}
	writeCachedJSON(w, r, http.StatusOK, map[string]any{
		"note":    note,
		"related": related,
	})
}

func (s *Server) handleListProjects(w http.ResponseWriter, r *http.Request) {
	projects, err := s.content.ListProjects()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	metricsMap := s.loadMetricsMap("project")
	for i := range projects {
		if m, ok := metricsMap[projects[i].Slug]; ok {
			projects[i].Views = m.views
			projects[i].Likes = m.likes
		}
	}
	writeCachedJSON(w, r, http.StatusOK, map[string]any{
		"projects": projects,
	})
}

func (s *Server) handleGetProject(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	proj, err := s.content.GetProject(slug)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "作品不存在"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	metricsMap := s.loadMetricsMap("project")
	if m, ok := metricsMap[proj.Slug]; ok {
		proj.Views = m.views
		proj.Likes = m.likes
	}
	writeCachedJSON(w, r, http.StatusOK, map[string]any{
		"project": proj,
	})
}
