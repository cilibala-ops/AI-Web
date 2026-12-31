package api

import (
	"errors"
	"net/http"
	"os"

	"github.com/go-chi/chi/v5"

	"observatory/internal/changelog"
)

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

	summary, topPurchasable, err := s.fundService.BootstrapPreview(r.Context(), 4)
	if err != nil {
		writeFailure(w, 500, "读取基金概览失败", err)
		return
	}
	milestones := []changelog.Milestone{}
	if s.changelog != nil {
		milestones, err = s.changelog.TopMilestones(2)
		if err != nil {
			writeFailure(w, 500, "读取改动日志失败", err)
			return
		}
	}
	w.Header().Set("Cache-Control", "public, max-age=15")
	payload := map[string]any{
		"site":           site,
		"summary":        summary,
		"topPurchasable": topPurchasable,
		"notes":          notes,
		"projects":       projects,
		"milestones":     milestones,
	}
	if s.intelSvc != nil {
		payload["intelPreview"] = s.intelSvc.GetHomePreview()
	}
	writeCachedJSON(w, r, http.StatusOK, payload)
}

func (s *Server) handleListNotes(w http.ResponseWriter, r *http.Request) {
	notes, graph, err := s.content.ListNotes()
	if err != nil {
		writeFailure(w, http.StatusInternalServerError, "读取文章列表失败", err)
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
		writeFailure(w, http.StatusInternalServerError, "读取文章失败", err)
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
		writeFailure(w, http.StatusInternalServerError, "读取作品列表失败", err)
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
		writeFailure(w, http.StatusInternalServerError, "读取作品失败", err)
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
