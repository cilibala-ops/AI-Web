package intel

import (
	"bytes"
	"compress/gzip"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func response(body string) *http.Response {
	return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}
}

func TestTrendingAndFallback(t *testing.T) {
	items := parseTrending([]byte(`<article class="Box-row"><a href="/sponsors/org">赞助</a><h2><a href="/org/project">org / project</a></h2>
 <p>A &amp; B</p><span itemprop="programmingLanguage">Go</span>
 <a href="/org/project/stargazers"><svg></svg>12,345</a><span>1,200 stars today</span></article>`))
	if len(items) != 1 || items[0].Title != "org/project" || items[0].Summary != "A & B" || items[0].MetricLabel != "Go · 今日新增 1200 星 · 共 12345 星" {
		t.Fatal(items)
	}
	u := &HTTPUpstream{Client: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host == "github.com" {
			return response("<html>empty</html>"), nil
		}
		if r.URL.Host != "api.github.com" || !strings.HasPrefix(r.URL.Query().Get("q"), "created:>") || r.URL.Query().Get("per_page") != "8" {
			t.Fatal(r.URL)
		}
		return response(`{"items":[{"full_name":"org/new","language":"Rust","stargazers_count":158}]}`), nil
	})}}
	items, err := u.Fetch(t.Context(), GitHubTrending)
	if err != nil || len(items) != 1 || items[0].Title != "org/new" || !strings.Contains(items[0].MetricLabel, "158") {
		t.Fatal(items, err)
	}
}

func TestHackerNews(t *testing.T) {
	items := parseHN([]byte(`{"hits":[{"objectID":"5","title":"Example","points":81,"num_comments":20},{"objectID":"9","title":"Other","url":"https://example.net","points":25,"num_comments":5}]}`))
	if len(items) != 2 || items[0].Score <= items[1].Score || items[0].MetricLabel != "81 分 · 20 条评论" || items[0].URL != "https://news.ycombinator.com/item?id=5" {
		t.Fatal(items)
	}
}

func TestFeedIsolationGzipBOM(t *testing.T) {
	u := &HTTPUpstream{Client: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if _, ok := r.Context().Deadline(); !ok {
			t.Error("missing timeout")
		}
		switch r.URL.Host {
		case "deepmind.google":
			return nil, errors.New("offline")
		case "openai.com":
			var buf bytes.Buffer
			w := gzip.NewWriter(&buf)
			io.WriteString(w, "\ufeff"+`<rss><channel><item><title>OpenAI</title><link>https://example.org/1</link><description><![CDATA[<b>新闻</b>]]></description><pubDate>Mon, 02 Jan 2006 15:04:05 GMT</pubDate></item></channel></rss>`)
			w.Close()
			res := response(buf.String())
			res.Header.Set("Content-Encoding", "gzip")
			return res, nil
		default:
			return response(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>量子位</title><link rel="self" href="https://bad.example"/><link href="https://example.org/2"/><updated>2006-01-02T15:04:05Z</updated></entry></feed>`), nil
		}
	})}}
	items, err := u.Fetch(t.Context(), AIFrontier)
	if err != nil || len(items) != 2 || items[0].Summary != "新闻" || items[0].PublishedAt != "2006-01-02T15:04:05Z" || items[1].URL != "https://example.org/2" || items[0].Score <= items[1].Score {
		t.Fatal(items, err)
	}
}

func TestFinanceFilterAndFallback(t *testing.T) {
	items := parseWSCN([]byte(`{"data":{"items":[{"id":1,"score":1,"content_text":"杂讯"},{"id":2,"score":2,"content_text":"重磅","display_time":1700000000}]}}`))
	if len(items) != 1 || items[0].Title != "重磅" || !items[0].Important {
		t.Fatal(items)
	}
	u := &HTTPUpstream{Client: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host == "api-one-wscn.awtmt.com" {
			return response(`{"data":{"items":[{"score":1,"content_text":"杂讯"}]}}`), nil
		}
		return response(`{"data":{"fastNewsList":[{"code":"1","title":"例行公告"},{"code":"2","title":"美联储公布利率"},{"code":"3","title":"重点新闻","isImportant":1}]}}`), nil
	})}}
	items, err := u.Fetch(t.Context(), FinanceMajor)
	if err != nil || len(items) != 2 || items[0].Title != "美联储公布利率" || !items[1].Important {
		t.Fatal(items, err)
	}
}

func TestRank(t *testing.T) {
	c := DefaultConfig()
	c.CategoryLimits[Tech] = 4
	c.CategoryLimits[AI] = 1
	c.MuteKeywords = []string{"spam"}
	items := []Item{
		{Category: Tech, SourceID: GitHubTrending, Title: "Spam!", Score: 100},
		{Category: Tech, SourceID: GitHubTrending, Title: "abc", URL: "https://a.test/?utm_source=a", Score: 90},
		{Category: Tech, SourceID: GitHubTrending, Title: "A B-C", URL: "https://z.test", Score: 89},
		{Category: Tech, SourceID: GitHubTrending, Title: "same", URL: "http://A.test#anchor", Score: 88},
		{Category: Tech, SourceID: GitHubTrending, Title: "second", Score: 80},
		{Category: Tech, SourceID: GitHubTrending, Title: "third", Score: 79},
		{Category: Tech, SourceID: HackerNews, Title: "news", Score: 4},
		{Category: Tech, SourceID: HackerNews, Title: "llm", Score: 1},
		{Category: AI, SourceID: AIFrontier, Title: "发布", Score: 7},
		{Category: AI, SourceID: AIFrontier, Title: "发布二", Score: 2},
		{Category: Finance, SourceID: FinanceMajor, Title: "财经"},
	}
	out := Rank(items, c)
	if len(out) != 6 || out[0].Title != "abc" || out[1].Title != "second" || out[2].Title != "llm" || out[3].Title != "news" || out[4].Title != "发布" || len(out[2].MatchedKeywords) != 1 || items[7].Score != 1 {
		t.Fatal(out)
	}
	b := BuildRuleBriefing("2026-01-02", out)
	if b.Mode != "rules" || len(b.Highlights) != 3 || b.Headline == "" {
		t.Fatal(b)
	}
}

type upstreamFunc func(context.Context, string) ([]Item, error)

func (f upstreamFunc) Fetch(ctx context.Context, id string) ([]Item, error) { return f(ctx, id) }

func testService(t *testing.T, u Upstream) *Service {
	t.Helper()
	for _, name := range []string{"INTEL_LLM_BASE_URL", "INTEL_LLM_MODEL", "INTEL_LLM_API_KEY"} {
		t.Setenv(name, "")
	}
	conn, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	conn.SetMaxOpenConns(1)
	t.Cleanup(func() { conn.Close() })
	s := NewService(conn, u)
	if s == nil {
		t.Fatal("schema")
	}
	return s
}

func sample(ctx context.Context, id string) ([]Item, error) {
	return []Item{{Title: "AI " + id, URL: "https://example.org/" + id, Score: 30}}, ctx.Err()
}

func TestServiceSnapshotsAndFailure(t *testing.T) {
	ctx := t.Context()
	var fail atomic.Bool
	s := testService(t, upstreamFunc(func(ctx context.Context, id string) ([]Item, error) {
		if fail.Load() {
			return nil, errors.New("sensitive error")
		}
		return sample(ctx, id)
	}))
	if s.GetHomePreview() != nil {
		t.Fatal("empty preview")
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := s.AdminSync(canceled, "all"); err != nil {
		t.Fatal(err)
	}
	p := s.GetPublicPayload(ctx, "")
	if len(p.Items) != 4 || p.Briefing.Mode != "rules" || s.GetHomePreview().TotalCount != 4 {
		t.Fatal(p)
	}
	p.Items[0].MatchedKeywords[0] = "mutated"
	p.Briefing.Highlights[0].Text = "mutated"
	p.Sources[0].Status = "mutated"
	p.CategoryCounts[Tech] = 0
	fresh := s.GetPublicPayload(ctx, p.Date)
	if fresh.Items[0].MatchedKeywords[0] != "AI" || fresh.Sources[0].Status != "ok" || fresh.Briefing.Highlights[0].Text == "mutated" || fresh.CategoryCounts[Tech] != 2 {
		t.Fatal("snapshot alias")
	}
	fail.Store(true)
	if _, err := s.AdminSync(ctx, "sources"); !errors.Is(err, ErrUnavailable) {
		t.Fatal(err)
	}
	s = NewService(s.db, s.upstream)
	a := s.GetAdminOverview(ctx)
	if a.TotalArchivedItems != 4 || a.Sources[0].ConsecutiveFailures != 1 || a.Sources[0].LastOKAt == "" || strings.Contains(a.Sources[0].LastError, "sensitive") || s.GetHomePreview().TotalCount != 4 {
		t.Fatal(a)
	}
	c := DefaultConfig()
	c.ShowOnHome = false
	c.EnabledSources[HackerNews] = false
	c.CategoryLimits[AI] = 100
	c.SyncIntervalMinutes = 10
	old := s.Revision()
	saved, err := s.SaveConfig(ctx, ConfigUpdate{Config: c})
	if err != nil || saved.CategoryLimits[AI] != 20 || saved.SyncIntervalMinutes != 15 || s.GetHomePreview() != nil || s.Revision() <= old || len(s.GetPublicPayload(ctx, "").Items) != 3 {
		t.Fatal(saved, err)
	}
	if err = s.ClearCache(ctx, "briefing"); err != nil || s.GetPublicPayload(ctx, "").Briefing != nil {
		t.Fatal(err)
	}
	if err = s.ClearCache(ctx, "all"); err != nil || len(s.GetPublicPayload(ctx, "").Items) != 0 {
		t.Fatal(err)
	}
}

func TestLLMTranslationAndKeys(t *testing.T) {
	ctx := t.Context()
	s := testService(t, upstreamFunc(sample))
	c := DefaultConfig()
	c.LLMBaseURL, c.LLMModel, c.LLMAPIKey = "https://model.example/v1/", "mock", "unit-test-secret"
	saved, err := s.SaveConfig(ctx, ConfigUpdate{Config: c})
	if err != nil || saved.LLMKeySource != "db" || !saved.LLMEnabled || saved.LLMAPIKeyMasked == c.LLMAPIKey || MaskAPIKey("abc") == "abc" {
		t.Fatal(err)
	}
	c.LLMAPIKey = ""
	if _, err = s.SaveConfig(ctx, ConfigUpdate{Config: c}); err != nil {
		t.Fatal(err)
	}
	s = NewService(s.db, s.upstream)
	update := s.ConfigForUpdate()
	if update.LLMAPIKey != "" {
		t.Fatal("stored key in update")
	}
	update.LLMBaseURL = ""
	if _, err := s.SaveConfig(ctx, update); !errors.Is(err, ErrKeyDestination) {
		t.Fatal("key detached from provider")
	}
	update.LLMBaseURL = "https://other.example"
	if _, err := s.SaveConfig(ctx, update); !errors.Is(err, ErrKeyDestination) {
		t.Fatal("key redirected")
	}
	if _, err := s.TestLLM(ctx, update.LLMBaseURL, "", ""); err == nil {
		t.Fatal("test key redirected")
	}
	if _, err := s.AdminSync(ctx, GitHubTrending); err != nil {
		t.Fatal(err)
	}
	id := s.GetPublicPayload(ctx, "").Items[0].ID
	transport := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = transport })
	var failed atomic.Bool
	http.DefaultTransport = roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer unit-test-secret" || r.Method != "POST" {
			t.Error("incorrect model request")
		}
		if failed.Load() {
			return nil, errors.New("mock error")
		}
		content := fmt.Sprintf("```json\n"+`{"headline":"今日要闻","highlights":[{"itemId":"%s","text":"新项目发布","url":"https://wrong.test"}],"translations":{"%s":"项目更新"}}`+"\n```", id, id)
		data, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": content}}}})
		return response(string(data)), nil
	})
	if result, err := s.TestLLM(ctx, "", "", ""); err != nil || result.Model != "mock" {
		t.Fatal(result, err)
	}
	if _, err = s.AdminSync(ctx, "briefing"); err != nil {
		t.Fatal(err)
	}
	p := s.GetPublicPayload(ctx, "")
	if p.Items[0].TitleZh != "项目更新" || p.Briefing.Mode != "llm" || p.Briefing.Highlights[0].URL != p.Items[0].URL {
		t.Fatal(p)
	}
	failed.Store(true)
	if _, err = s.AdminSync(ctx, "all"); err != nil || s.GetPublicPayload(ctx, "").Briefing.Mode != "rules" {
		t.Fatal(err)
	}
	t.Setenv("INTEL_LLM_API_KEY", "environment-test-value")
	saved, err = s.SaveConfig(ctx, ConfigUpdate{Config: c, ClearLLMAPIKey: true})
	if err != nil || saved.LLMKeySource != "env" || strings.Contains(saved.LLMAPIKeyMasked, "environment") {
		t.Fatal(saved, err)
	}
	if endpoint("https://model.example/v1/chat/completions/") != "https://model.example/v1/chat/completions" {
		t.Fatal("duplicate suffix")
	}
}

func TestRetentionAndHistory(t *testing.T) {
	s := testService(t, upstreamFunc(sample))
	ctx := t.Context()
	now := time.Now().In(beijing)
	err := s.update(ctx, nil, func(ctx context.Context, tx *sql.Tx) error {
		for i := 15; i >= 0; i-- {
			d := now.AddDate(0, 0, -i).Format(time.DateOnly)
			items := []Item{{ID: d, DateKey: d, Category: Tech, SourceID: GitHubTrending, Title: d}}
			if err := saveIssue(ctx, tx, d, items, items, BuildRuleBriefing(d, items)); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	a := s.GetAdminOverview(ctx)
	if len(a.AvailableDates) != 14 || a.TotalArchivedItems != 14 || a.AvailableDates[13] != cutoff(now) {
		t.Fatal(a)
	}
	for _, table := range []string{"intel_items", "intel_briefings"} {
		var count int
		if err = s.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != 14 {
			t.Fatal(table, count, err)
		}
	}
	if _, err = s.db.Exec("PRAGMA query_only=ON"); err != nil {
		t.Fatal(err)
	}
	past := s.GetPublicPayload(ctx, a.AvailableDates[3])
	if len(past.Items) != 1 || past.Items[0].Title != past.Date || past.Briefing.DateKey != past.Date {
		t.Fatal(past)
	}
	if len(s.GetPublicPayload(ctx, "bad-date").Items) != 0 {
		t.Fatal("invalid date")
	}
}

func TestScheduleAndConcurrentClear(t *testing.T) {
	ctx := t.Context()
	started, release := make(chan struct{}), make(chan struct{})
	s := testService(t, upstreamFunc(func(ctx context.Context, id string) ([]Item, error) {
		close(started)
		<-release
		return sample(ctx, id)
	}))
	done := make(chan error, 1)
	go func() { _, err := s.AdminSync(ctx, HackerNews); done <- err }()
	<-started
	if !s.GetAdminOverview(ctx).Syncing {
		t.Fatal("missing busy flag")
	}
	err := s.ClearCache(ctx, "all")
	close(release)
	if err != nil || !errors.Is(<-done, ErrBusy) || s.GetHomePreview() != nil {
		t.Fatal("clear lost")
	}
	now := time.Date(2026, 1, 2, 7, 30, 0, 0, beijing)
	st := *s.state.Load()
	st.public.Date = now.Format(time.DateOnly)
	st.public.Items = []Item{{Title: "早报"}}
	st.public.LastSyncAt = now.Add(-time.Minute).Format(time.RFC3339)
	if due(&st, now) != "briefing" {
		t.Fatal("morning")
	}
	st.public.Briefing = &Briefing{GeneratedAt: now.Format(time.RFC3339)}
	if due(&st, now) != "" || due(&st, now.Add(time.Hour)) != "sources" || due(&st, now.Add(5*time.Hour)) != "all" {
		t.Fatal("interval")
	}
	stop, cancel := context.WithCancel(ctx)
	drained := s.Start(stop)
	cancel()
	select {
	case <-drained:
	case <-time.After(time.Second):
		t.Fatal("shutdown")
	}
}

func TestBoundedResponses(t *testing.T) {
	prefix := `<rss><channel><item><title>开头的新闻</title><link>https://example.org/article</link></item>`
	body := prefix + strings.Repeat(" ", maxResponse) + "</channel></rss>"
	u := &HTTPUpstream{Client: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		return response(body), nil
	})}}
	if _, err := u.Fetch(t.Context(), HackerNews); err == nil {
		t.Fatal("oversized JSON accepted")
	}
	items, err := u.Fetch(t.Context(), AIFrontier)
	if err != nil || len(items) != 3 || items[0].Title != "开头的新闻" {
		t.Fatal(items, err)
	}
}

func TestStartupUsesFreshItems(t *testing.T) {
	ctx := t.Context()
	s := testService(t, upstreamFunc(sample))
	if startupMode(s.state.Load(), time.Now()) != "all" {
		t.Fatal("empty database")
	}
	if _, err := s.AdminSync(ctx, "all"); err != nil {
		t.Fatal(err)
	}
	s = NewService(s.db, s.upstream)
	st := s.state.Load()
	stamp := parseTime(st.public.LastSyncAt)
	if startupMode(st, stamp) != "" {
		t.Fatal("fresh snapshot polled again")
	}
	if startupMode(st, stamp.Add(time.Hour)) != "all" {
		t.Fatal("stale snapshot ignored")
	}
}

func TestBriefingRejectsMissingReferences(t *testing.T) {
	items := []Item{{ID: "a", Title: "English"}, {ID: "b", Title: "中文"}, {ID: "c", Title: "Release", TitleZh: "已有翻译"}}
	if _, _, err := parseBriefing(`{"headline":"早报","highlights":[{"itemId":"unknown","text":"未知"}]}`, "", "", items); err == nil {
		t.Fatal("unknown reference")
	}
	_, translations, err := parseBriefing(`{"headline":"早报","highlights":[{"itemId":"a","text":"一"},{"itemId":"b","text":"二"},{"itemId":"c","text":"三"}],"translations":{"a":"英文","b":"改写","c":"覆盖"}}`, "", "", items)
	if err != nil || len(translations) != 1 || translations["a"] != "英文" {
		t.Fatal(translations, err)
	}
}
