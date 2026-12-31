package intel

import (
	"errors"
	"maps"
	"slices"
	"strings"
	"time"
)

type Category = string

const (
	Tech           Category = "tech"
	AI             Category = "ai"
	Finance        Category = "finance"
	GitHubTrending          = "github_trending"
	HackerNews              = "hacker_news"
	AIFrontier              = "ai_frontier"
	FinanceMajor            = "finance_major"
)

var (
	ErrInvalidMode   = errors.New("不支持的同步方式")
	ErrInvalidConfig = errors.New("请检查早报配置和模型服务地址")
	ErrBusy          = errors.New("早报正在更新，请稍后重试")
	ErrUnavailable   = errors.New("暂时无法获取早报内容，已保留原有数据")
	beijing          = time.FixedZone("Asia/Shanghai", 8*3600)
	sourceList       = []struct{ ID, Name, Category string }{
		{GitHubTrending, "GitHub 每日热门", Tech},
		{HackerNews, "黑客新闻", Tech},
		{AIFrontier, "AI 前沿", AI},
		{FinanceMajor, "财经重磅", Finance},
	}
)

type Config struct {
	EnabledSources      map[string]bool `json:"enabledSources"`
	CategoryLimits      map[string]int  `json:"categoryLimits"`
	FocusKeywords       []string        `json:"focusKeywords"`
	MuteKeywords        []string        `json:"muteKeywords"`
	ShowOnHome          bool            `json:"showOnHome"`
	SyncIntervalMinutes int             `json:"syncIntervalMinutes"`
	LLMBaseURL          string          `json:"llmBaseUrl"`
	LLMModel            string          `json:"llmModel"`
	LLMAPIKey           string          `json:"llmApiKey,omitempty"`
}

type ConfigUpdate struct {
	Config
	ClearLLMAPIKey bool `json:"clearLlmApiKey"`
}

// Keep the stored key out of the response type altogether.
type AdminConfigView struct {
	EnabledSources      map[string]bool `json:"enabledSources"`
	CategoryLimits      map[string]int  `json:"categoryLimits"`
	FocusKeywords       []string        `json:"focusKeywords"`
	MuteKeywords        []string        `json:"muteKeywords"`
	ShowOnHome          bool            `json:"showOnHome"`
	SyncIntervalMinutes int             `json:"syncIntervalMinutes"`
	LLMBaseURL          string          `json:"llmBaseUrl"`
	LLMModel            string          `json:"llmModel"`
	LLMAPIKeyMasked     string          `json:"llmApiKeyMasked"`
	LLMAPIKeyConfigured bool            `json:"llmApiKeyConfigured"`
	LLMKeySource        string          `json:"llmKeySource"`
	LLMEnabled          bool            `json:"llmEnabled"`
}

func DefaultConfig() Config {
	return Config{
		EnabledSources:      map[string]bool{GitHubTrending: true, HackerNews: true, AIFrontier: true, FinanceMajor: true},
		CategoryLimits:      map[string]int{Tech: 8, AI: 5, Finance: 6},
		FocusKeywords:       []string{"AI", "Agent", "LLM", "美联储", "英伟达", "OpenAI", "Gemini", "DeepSeek", "开源"},
		MuteKeywords:        []string{"招聘", "广告", "赞助"},
		ShowOnHome:          true,
		SyncIntervalMinutes: 60,
	}
}

func normalizeConfig(c Config) Config {
	d := DefaultConfig()
	for k, v := range c.EnabledSources {
		if _, ok := d.EnabledSources[k]; ok {
			d.EnabledSources[k] = v
		}
	}
	for k, v := range c.CategoryLimits {
		if _, ok := d.CategoryLimits[k]; ok {
			d.CategoryLimits[k] = max(1, min(20, v))
		}
	}
	c.EnabledSources, c.CategoryLimits = d.EnabledSources, d.CategoryLimits
	c.SyncIntervalMinutes = max(15, min(360, c.SyncIntervalMinutes))
	clean := func(words, defaults []string) []string {
		if words == nil {
			return defaults
		}
		out := []string{}
		for _, word := range words {
			word = strings.TrimSpace(word)
			if word != "" && len(word) <= 128 && !slices.ContainsFunc(out, func(s string) bool { return strings.EqualFold(s, word) }) {
				out = append(out, word)
			}
			if len(out) == 64 {
				break
			}
		}
		return out
	}
	c.FocusKeywords = clean(c.FocusKeywords, d.FocusKeywords)
	c.MuteKeywords = clean(c.MuteKeywords, d.MuteKeywords)
	c.LLMBaseURL = strings.TrimRight(strings.TrimSpace(c.LLMBaseURL), "/")
	c.LLMModel = strings.TrimSpace(c.LLMModel)
	c.LLMAPIKey = strings.TrimSpace(c.LLMAPIKey)
	return c
}

func (c Config) view() AdminConfigView {
	llm, src := c.llm()
	return AdminConfigView{
		EnabledSources: maps.Clone(c.EnabledSources), CategoryLimits: maps.Clone(c.CategoryLimits),
		FocusKeywords: slices.Clone(c.FocusKeywords), MuteKeywords: slices.Clone(c.MuteKeywords),
		ShowOnHome: c.ShowOnHome, SyncIntervalMinutes: c.SyncIntervalMinutes,
		LLMBaseURL: llm.base, LLMModel: llm.model, LLMAPIKeyMasked: MaskAPIKey(llm.key),
		LLMAPIKeyConfigured: llm.key != "", LLMKeySource: src, LLMEnabled: llm.enabled(),
	}
}

type Item struct {
	ID              string   `json:"id"`
	DateKey         string   `json:"dateKey"`
	Category        string   `json:"category"`
	SourceID        string   `json:"sourceId"`
	SourceName      string   `json:"sourceName"`
	Title           string   `json:"title"`
	TitleZh         string   `json:"titleZh"`
	Summary         string   `json:"summary"`
	URL             string   `json:"url"`
	Score           float64  `json:"score"`
	MetricLabel     string   `json:"metricLabel"`
	Important       bool     `json:"important"`
	MatchedKeywords []string `json:"matchedKeywords"`
	PublishedAt     string   `json:"publishedAt"`
	FetchedAt       string   `json:"fetchedAt"`
}

type BriefingHighlight struct {
	Category string `json:"category"`
	Text     string `json:"text"`
	ItemID   string `json:"itemId"`
	URL      string `json:"url"`
}
type Briefing struct {
	DateKey     string              `json:"dateKey"`
	Mode        string              `json:"mode"`
	Headline    string              `json:"headline"`
	Highlights  []BriefingHighlight `json:"highlights"`
	Model       string              `json:"model"`
	GeneratedAt string              `json:"generatedAt"`
}
type PublicSourceInfo struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Category string `json:"category"`
	Enabled  bool   `json:"enabled"`
	Status   string `json:"status"`
	LastOKAt string `json:"lastOkAt"`
}
type SourceStatus struct {
	PublicSourceInfo
	LastSyncAt          string `json:"lastSyncAt"`
	ItemCount           int    `json:"itemCount"`
	LastError           string `json:"lastError"`
	ConsecutiveFailures int    `json:"consecutiveFailures"`
}
type PublicPayload struct {
	Date           string             `json:"date"`
	AvailableDates []string           `json:"availableDates"`
	Briefing       *Briefing          `json:"briefing"`
	Items          []Item             `json:"items"`
	CategoryCounts map[string]int     `json:"categoryCounts"`
	LastSyncAt     string             `json:"lastSyncAt"`
	Sources        []PublicSourceInfo `json:"sources"`
	FocusKeywords  []string           `json:"focusKeywords"`
}
type HomePreview struct {
	Enabled         bool   `json:"enabled"`
	Date            string `json:"date"`
	TotalCount      int    `json:"totalCount"`
	Headline        string `json:"headline"`
	TopItemTitle    string `json:"topItemTitle"`
	TopItemCategory string `json:"topItemCategory"`
	BriefingMode    string `json:"briefingMode"`
	LastSyncAt      string `json:"lastSyncAt"`
}
type AdminOverview struct {
	Config             AdminConfigView `json:"config"`
	Sources            []SourceStatus  `json:"sources"`
	LatestDate         string          `json:"latestDate"`
	AvailableDates     []string        `json:"availableDates"`
	TotalArchivedItems int             `json:"totalArchivedItems"`
	LatestBriefing     *Briefing       `json:"latestBriefing"`
	LastSyncAt         string          `json:"lastSyncAt"`
	Syncing            bool            `json:"syncing"`
}
type LLMTestResult struct {
	LatencyMS int64  `json:"latencyMs"`
	Model     string `json:"model"`
}
