package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"
)

type SocialLink struct {
	Label string `json:"label"`
	URL   string `json:"url"`
	Icon  string `json:"icon"`
}

type TimelineItem struct {
	Period      string   `json:"period"`
	Role        string   `json:"role"`
	Org         string   `json:"org"`
	Description string   `json:"description"`
	Tags        []string `json:"tags"`
}

type HomeSections struct {
	FundsTitle    string `json:"fundsTitle"`
	FundsSubtitle string `json:"fundsSubtitle"`
	ProjectsTitle string `json:"projectsTitle"`
	NotesTitle    string `json:"notesTitle"`
	ProfileTitle  string `json:"profileTitle"`
}

type SiteConfig struct {
	Brand        string         `json:"brand"`
	BrandSub     string         `json:"brandSub"`
	OwnerName    string         `json:"ownerName"`
	Role         string         `json:"role"`
	Location     string         `json:"location"`
	Status       string         `json:"status"`
	Tagline      string         `json:"tagline"`
	HeroTitle    string         `json:"heroTitle"`
	HeroDesc     string         `json:"heroDesc"`
	Bio          string         `json:"bio"`
	Skills       []string       `json:"skills"`
	Socials      []SocialLink   `json:"socials"`
	Timeline     []TimelineItem `json:"timeline"`
	HomeSections HomeSections   `json:"homeSections"`
	FooterNote   string         `json:"footerNote"`
}

func DefaultSiteConfig() SiteConfig {
	return SiteConfig{
		Brand:     "AETHER",
		BrandSub:  "星穹观测站",
		OwnerName: "Yellven",
		Role:      "全栈工程师 / 创意技术探索者 / 长期指数投资者",
		Location:  "Shanghai · UTC+8",
		Status:    "观测信号在线 · 持续构建中",
		Tagline:   "PERSONAL DIGITAL OBSERVATORY",
		HeroTitle: "把代码、资本信号与长期思考，装进同一座星穹驾驶舱。",
		HeroDesc:  "在这里实时追踪纳斯达克100与标普500场外 QDII 基金限购额度，沉淀可联结的知识星图，并陈列我亲手打磨的创意交互实验与工程作品。",
		Bio:       "热衷于构建兼具工程美感与真实效用的数字工具。相信复利的力量——无论是优质代码架构、结构化知识网络，还是跨周期的全球宽基指数定投。",
		Skills: []string{
			"Go", "TypeScript", "React", "Three.js / WebGL",
			"SQLite", "Tailwind CSS", "Docker & Linux", "AI Engineering",
		},
		Socials: []SocialLink{
			{Label: "GitHub", URL: "https://github.com", Icon: "github"},
			{Label: "X / Twitter", URL: "https://x.com", Icon: "twitter"},
			{Label: "Email", URL: "mailto:hello@example.com", Icon: "mail"},
		},
		Timeline: []TimelineItem{
			{
				Period:      "2025 — PRESENT",
				Role:        "独立开发者 & AI 应用架构探索",
				Org:         "Aether Observatory",
				Description: "打造轻量化个人数字基建、QDII 限购监控雷达与可视化知识图谱工具，探索 WebGL 创意交互与低资源服务端架构。",
				Tags:        []string{"Go", "React", "Three.js", "SQLite"},
			},
			{
				Period:      "2023 — 2025",
				Role:        "高级全栈开发工程师",
				Org:         "Frontier Tech Lab",
				Description: "主导高并发数据看板、AI 工作流平台与设计系统落地，在性能、交互质感与运维成本间寻找最优解。",
				Tags:        []string{"TypeScript", "System Design", "Data Viz"},
			},
			{
				Period:      "2021 — 2023",
				Role:        "前端与可视化工程师",
				Org:         "Interactive Studio",
				Description: "深耕现代前端工程化、交互动画与 Web 图形渲染，构建多套高辨识度品牌站点与研发效能工具。",
				Tags:        []string{"WebGL", "Animation", "Engineering"},
			},
		},
		HomeSections: HomeSections{
			FundsTitle:    "01 / 美股场外限购雷达",
			FundsSubtitle: "纳斯达克 100 · 标普 500 场外限购实时概览",
			ProjectsTitle: "02 / 精选作品",
			NotesTitle:    "03 / 笔记与文章",
			ProfileTitle:  "04 / 个人简介",
		},
		FooterNote: "Built with React, Three.js & Go + SQLite · Optimized for 2vCPU/2GB",
	}
}

type SiteLoader struct {
	contentDir           string
	mu                   sync.RWMutex
	cached               SiteConfig
	revision             uint64
	checkAfter, diskTime time.Time
	modTime              time.Time
	loaded               bool
}

func NewSiteLoader(contentDir string) *SiteLoader {
	return &SiteLoader{contentDir: contentDir}
}

func (l *SiteLoader) Revision() uint64 {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if !now.Before(l.checkAfter) {
		var mod time.Time
		if info, err := os.Stat(filepath.Join(l.contentDir, "site.json")); err == nil {
			mod = info.ModTime()
		}
		if !mod.Equal(l.diskTime) {
			l.revision++
			l.diskTime = mod
		}
		l.checkAfter = now.Add(time.Second)
	}
	return l.revision
}

func (cfg SiteConfig) clone() SiteConfig {
	cfg.Skills = slices.Clone(cfg.Skills)
	cfg.Socials = slices.Clone(cfg.Socials)
	cfg.Timeline = slices.Clone(cfg.Timeline)
	for i := range cfg.Timeline {
		cfg.Timeline[i].Tags = slices.Clone(cfg.Timeline[i].Tags)
	}
	return cfg
}

func (l *SiteLoader) Get() SiteConfig {
	l.mu.Lock()
	defer l.mu.Unlock()
	path := filepath.Join(l.contentDir, "site.json")
	info, err := os.Stat(path)
	if err != nil {
		return DefaultSiteConfig()
	}

	if l.loaded && info.ModTime().Equal(l.modTime) {
		return l.cached.clone()
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return DefaultSiteConfig()
	}

	cfg := DefaultSiteConfig()
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return DefaultSiteConfig()
	}

	l.cached = cfg.clone()
	l.modTime = info.ModTime()
	l.loaded = true

	return cfg
}

func (l *SiteLoader) Save(cfg SiteConfig) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := os.MkdirAll(l.contentDir, 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	target := filepath.Join(l.contentDir, "site.json")
	tmp := target + ".tmp"
	if err := os.WriteFile(tmp, append(raw, '\n'), 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, target); err != nil {
		return err
	}
	info, err := os.Stat(target)
	l.revision++
	l.cached = cfg.clone()
	if err == nil {
		l.modTime = info.ModTime()
	}
	l.loaded = true
	return nil
}
