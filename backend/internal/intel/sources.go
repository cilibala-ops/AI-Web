package intel

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"html"
	"io"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"golang.org/x/sync/errgroup"
)

type Upstream interface {
	Fetch(ctx context.Context, sourceID string) ([]Item, error)
}

type HTTPUpstream struct{ Client *http.Client }

// The nested RSS fan-out, retries and admin model tests share one budget.
var outbound = make(chan struct{}, 3)

const maxResponse = 2 << 20

func readResponse(client *http.Client, req *http.Request, timeout time.Duration, consume func(io.Reader) error) error {
	ctx, cancel := context.WithTimeout(req.Context(), timeout)
	defer cancel()
	select {
	case outbound <- struct{}{}:
		defer func() { <-outbound }()
	case <-ctx.Done():
		return ctx.Err()
	}
	req.Header.Set("Accept-Encoding", "gzip")
	req.Header.Set("User-Agent", "AetherObservatory/1.0")
	if client == nil {
		client = http.DefaultClient
	}
	res, err := client.Do(req.WithContext(ctx))
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		return fmt.Errorf("上游返回状态码 %d", res.StatusCode)
	}
	r := io.LimitReader(res.Body, maxResponse+1)
	if strings.EqualFold(res.Header.Get("Content-Encoding"), "gzip") {
		z, err := gzip.NewReader(r)
		if err != nil {
			return err
		}
		defer z.Close()
		r = io.LimitReader(z, maxResponse+1)
	}
	br := bufio.NewReader(r)
	if prefix, _ := br.Peek(3); bytes.Equal(prefix, []byte{0xef, 0xbb, 0xbf}) {
		_, _ = br.Discard(3)
	}
	return consume(br)
}

func requestBytes(client *http.Client, req *http.Request, timeout time.Duration) ([]byte, error) {
	var data []byte
	err := readResponse(client, req, timeout, func(r io.Reader) error {
		var err error
		data, err = io.ReadAll(r)
		if len(data) > maxResponse {
			return errors.New("响应内容过大")
		}
		return err
	})
	return data, err
}

func (u *HTTPUpstream) get(ctx context.Context, addr string, parse func([]byte) []Item) ([]Item, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, addr, nil)
	if err != nil {
		return nil, err
	}
	data, err := requestBytes(u.Client, req, 10*time.Second)
	if err != nil {
		return nil, err
	}
	items := parse(data)
	if len(items) == 0 {
		return nil, ErrUnavailable
	}
	return items, nil
}

func (u *HTTPUpstream) Fetch(ctx context.Context, id string) ([]Item, error) {
	switch id {
	case GitHubTrending:
		if items, err := u.get(ctx, "https://github.com/trending?since=daily", parseTrending); err == nil {
			return items, nil
		}
		since := time.Now().In(beijing).AddDate(0, 0, -7).Format(time.DateOnly)
		return u.get(ctx, "https://api.github.com/search/repositories?q=created:%3E"+since+"&sort=stars&order=desc&per_page=8", parseSearch)
	case HackerNews:
		if items, err := u.get(ctx, "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=20", parseHN); err == nil {
			return items, nil
		}
		return u.fetchHNFirebase(ctx)
	case FinanceMajor:
		if items, err := u.get(ctx, "https://api-one-wscn.awtmt.com/apiv1/content/lives?channel=global-channel&limit=40", parseWSCN); err == nil {
			return items, nil
		}
		return u.get(ctx, "https://np-weblist.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=30&req_trace=1", parseEastMoney)
	case AIFrontier:
		return u.feeds(ctx)
	}
	return nil, ErrInvalidMode
}

var (
	tags        = regexp.MustCompile(`<[^>]*>`)
	articles    = regexp.MustCompile(`(?is)<article\b[^>]*>(.*?)</article>`)
	repoHeading = regexp.MustCompile(`(?is)<h[12]\b[^>]*>(.*?)</h[12]>`)
	repoLink    = regexp.MustCompile(`(?i)href=["']/([a-z0-9_.-]+/[a-z0-9_.-]+)["']`)
	description = regexp.MustCompile(`(?is)<p\b[^>]*>(.*?)</p>`)
	language    = regexp.MustCompile(`(?is)itemprop=["']programmingLanguage["'][^>]*>([^<]+)`)
	todayStars  = regexp.MustCompile(`(?i)([0-9,]+)\s+stars?\s+today`)
	totalStars  = regexp.MustCompile(`(?is)/stargazers["'][^>]*>(.*?)</a>`)
	digits      = regexp.MustCompile(`[0-9][0-9,]*`)
)

func plain(s string) string {
	return strings.Join(strings.Fields(html.UnescapeString(tags.ReplaceAllString(s, " "))), " ")
}
func capture(re *regexp.Regexp, s string) string {
	if m := re.FindStringSubmatch(s); m != nil {
		return plain(m[1])
	}
	return ""
}
func number(s string) int {
	n, _ := strconv.Atoi(strings.ReplaceAll(s, ",", ""))
	return n
}

func repository(name, desc, lang string, today, total int) Item {
	label := fmt.Sprintf("共 %d 星", total)
	if today > 0 {
		label = fmt.Sprintf("今日新增 %d 星 · ", today) + label
	}
	if lang != "" {
		label = lang + " · " + label
	}
	return Item{Title: name, URL: "https://github.com/" + name, Summary: plain(desc), MetricLabel: label,
		Score: 10*math.Log1p(float64(max(today, 0))) + 2*math.Log1p(float64(max(total, 0)))}
}

func parseTrending(data []byte) []Item {
	var out []Item
	for _, a := range articles.FindAllSubmatch(data, 40) {
		block := string(a[1])
		links := block
		if h := repoHeading.FindStringSubmatch(block); h != nil {
			links = h[1]
		}
		name := capture(repoLink, links)
		if name == "" {
			continue
		}
		total := number(digits.FindString(capture(totalStars, block)))
		out = append(out, repository(name, capture(description, block), capture(language, block), number(capture(todayStars, plain(block))), total))
	}
	return out
}

func parseSearch(data []byte) []Item {
	var body struct {
		Items []struct {
			FullName              string `json:"full_name"`
			Description, Language string
			Stars                 int    `json:"stargazers_count"`
			Created               string `json:"created_at"`
		}
	}
	if json.Unmarshal(data, &body) != nil {
		return nil
	}
	var out []Item
	for _, r := range body.Items {
		if r.FullName == "" {
			continue
		}
		it := repository(r.FullName, r.Description, r.Language, 0, r.Stars)
		it.PublishedAt = r.Created
		out = append(out, it)
	}
	return out
}

func parseHN(data []byte) []Item {
	var body struct {
		Hits []struct {
			ObjectID, Title, URL string
			Points               int
			Comments             int    `json:"num_comments"`
			Created              string `json:"created_at"`
		}
	}
	if json.Unmarshal(data, &body) != nil {
		return nil
	}
	var out []Item
	for _, h := range body.Hits {
		if h.Title == "" {
			continue
		}
		if normalizeURL(h.URL) == "" && h.ObjectID != "" {
			h.URL = "https://news.ycombinator.com/item?id=" + url.QueryEscape(h.ObjectID)
		}
		score := 10*math.Log1p(float64(max(0, h.Points))) + 3*math.Log1p(float64(max(0, h.Comments)))
		if h.Points >= 80 {
			score += 15
		}
		out = append(out, Item{Title: plain(h.Title), URL: h.URL, Score: score, PublishedAt: h.Created, MetricLabel: fmt.Sprintf("%d 分 · %d 条评论", h.Points, h.Comments)})
	}
	return out
}

func (u *HTTPUpstream) fetchHNFirebase(ctx context.Context) ([]Item, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://hacker-news.firebaseio.com/v0/topstories.json", nil)
	if err != nil {
		return nil, err
	}
	data, err := requestBytes(u.Client, req, 10*time.Second)
	if err != nil {
		return nil, err
	}
	var ids []int64
	if json.Unmarshal(data, &ids) != nil || len(ids) == 0 {
		return nil, ErrUnavailable
	}
	limit := min(len(ids), 10)
	results := make([]Item, limit)
	var g errgroup.Group
	g.SetLimit(3)
	for i := 0; i < limit; i++ {
		id := ids[i]
		g.Go(func() error {
			itemReq, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("https://hacker-news.firebaseio.com/v0/item/%d.json", id), nil)
			if err != nil {
				return nil
			}
			raw, err := requestBytes(u.Client, itemReq, 8*time.Second)
			if err != nil {
				return nil
			}
			var story struct {
				ID, Time           int64
				Title, URL, Type   string
				Score, Descendants int
			}
			if json.Unmarshal(raw, &story) != nil || story.Title == "" || story.Type != "story" {
				return nil
			}
			addr := story.URL
			if normalizeURL(addr) == "" {
				addr = fmt.Sprintf("https://news.ycombinator.com/item?id=%d", story.ID)
			}
			sc := 10*math.Log1p(float64(max(0, story.Score))) + 3*math.Log1p(float64(max(0, story.Descendants)))
			if story.Score >= 80 {
				sc += 15
			}
			it := Item{
				Title:       plain(story.Title),
				URL:         addr,
				Score:       sc,
				MetricLabel: fmt.Sprintf("%d 分 · %d 条评论", story.Score, story.Descendants),
			}
			if story.Time > 0 {
				it.PublishedAt = time.Unix(story.Time, 0).UTC().Format(time.RFC3339)
			}
			results[i] = it
			return nil
		})
	}
	_ = g.Wait()
	out := make([]Item, 0, limit)
	for _, it := range results {
		if it.Title != "" {
			out = append(out, it)
		}
	}
	if len(out) == 0 {
		return nil, ErrUnavailable
	}
	return out, nil
}

func (u *HTTPUpstream) feeds(ctx context.Context) ([]Item, error) {
	feeds := []struct {
		name, addr string
		official   bool
	}{
		{"OpenAI 官方", "https://openai.com/news/rss.xml", true},
		{"Google DeepMind 官方", "https://deepmind.google/blog/rss.xml", true},
		{"量子位", "https://www.qbitai.com/feed", false},
	}
	now := time.Now()
	results := make([][]Item, len(feeds))
	var g errgroup.Group
	g.SetLimit(3)
	for i, f := range feeds {
		g.Go(func() error {
			req, err := http.NewRequestWithContext(ctx, http.MethodGet, f.addr, nil)
			if err != nil {
				return err
			}
			return readResponse(u.Client, req, 10*time.Second, func(r io.Reader) error {
				results[i] = parseFeed(io.LimitReader(r, maxResponse), f.name, f.official, now)
				return nil
			})
		})
	}
	_ = g.Wait()
	var out []Item
	for _, items := range results {
		out = append(out, items...)
	}
	if len(out) == 0 {
		return nil, ErrUnavailable
	}
	return out, nil
}

func parseTime(s string) time.Time {
	for _, layout := range []string{time.RFC3339, time.RFC1123Z, time.RFC1123, time.RFC822Z, "Mon, 2 Jan 2006 15:04:05 -0700", time.DateTime, time.DateOnly} {
		if t, err := time.ParseInLocation(layout, strings.TrimSpace(s), beijing); err == nil {
			return t
		}
	}
	return time.Time{}
}

// Decode one entry at a time. Some publishers include their entire history.
func parseFeed(r io.Reader, name string, official bool, now time.Time) []Item {
	dec := xml.NewDecoder(r)
	var out []Item
	for len(out) < 20 {
		tok, err := dec.Token()
		if err != nil {
			break
		}
		start, ok := tok.(xml.StartElement)
		if !ok || (start.Name.Local != "entry" && start.Name.Local != "item") {
			continue
		}
		var e struct {
			Title       string `xml:"title"`
			Description string `xml:"description"`
			Summary     string `xml:"summary"`
			Published   string `xml:"published"`
			Updated     string `xml:"updated"`
			Date        string `xml:"pubDate"`
			GUID        string `xml:"guid"`
			Links       []struct {
				Href string `xml:"href,attr"`
				Rel  string `xml:"rel,attr"`
				Text string `xml:",chardata"`
			} `xml:"link"`
		}
		if dec.DecodeElement(&e, &start) != nil {
			break
		}
		addr := e.GUID
		for _, link := range e.Links {
			if link.Rel == "" || link.Rel == "alternate" {
				addr = first(link.Href, link.Text)
				break
			}
		}
		if normalizeURL(addr) == "" || e.Title == "" {
			continue
		}
		it := Item{Title: plain(e.Title), SourceName: name, URL: addr, Summary: plain(first(e.Description, e.Summary)), Score: 30 - float64(len(out))}
		if t := parseTime(first(e.Date, e.Published, e.Updated)); !t.IsZero() {
			it.PublishedAt = t.UTC().Format(time.RFC3339)
			it.Score = 60 - max(0, now.Sub(t).Hours())/12
		}
		if official {
			it.Score += 2
			it.MetricLabel = "官方发布"
		}
		out = append(out, it)
	}
	return out
}

func first(values ...string) string {
	for _, v := range values {
		if v = strings.TrimSpace(v); v != "" {
			return v
		}
	}
	return ""
}

func parseWSCN(data []byte) []Item {
	var body struct {
		Data struct {
			Items []struct {
				ID                  json.Number
				Title, Content, URI string
				Text                string `json:"content_text"`
				Score               json.Number
				Display             json.Number `json:"display_time"`
			}
		}
	}
	if json.Unmarshal(data, &body) != nil {
		return nil
	}
	var out []Item
	for i, r := range body.Data.Items {
		score, _ := r.Score.Float64()
		if score < 2 {
			continue
		}
		content := plain(first(r.Text, r.Content))
		title := plain(first(r.Title, content))
		addr := r.URI
		if normalizeURL(addr) == "" && r.ID != "" {
			addr = "https://wallstreetcn.com/livenews/" + r.ID.String()
		}
		if title == "" || normalizeURL(addr) == "" {
			continue
		}
		it := Item{Title: title, Summary: content, SourceName: "华尔街见闻", URL: addr, Important: true, MetricLabel: "重磅快讯", Score: score*30 - float64(i)/2}
		if ts, _ := r.Display.Int64(); ts > 0 {
			it.PublishedAt = time.Unix(ts, 0).UTC().Format(time.RFC3339)
		}
		out = append(out, it)
	}
	return out
}

var majorNews = regexp.MustCompile(`(?i)美联储|央行|降息|加息|降准|通胀|非农|贸易|关税|国债|原油|黄金|涨停|跌停|暴涨|暴跌|指数|美股|A股|GDP|CPI|PMI|PCE`)

func parseEastMoney(data []byte) []Item {
	type news struct {
		Title, Summary, Content, URL, ShowTime                string
		TitleColor, Color, IsTop                              any
		Code, ID, IsImportant, Importance, IsRed, IsHighlight any
	}
	var body struct {
		Data struct{ FastNewsList, List []news }
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	if dec.Decode(&body) != nil {
		return nil
	}
	var out []Item
	for i, r := range append(body.Data.FastNewsList, body.Data.List...) {
		title := plain(first(r.Title, r.Summary, r.Content))
		high := false
		for _, v := range []any{r.IsImportant, r.Importance, r.IsRed, r.IsHighlight, r.IsTop, r.TitleColor, r.Color} {
			if s := fmt.Sprint(v); s == "true" || number(s) > 0 || strings.EqualFold(s, "red") || strings.HasPrefix(strings.ToLower(s), "#f") {
				high = true
			}
		}
		if title == "" || (!high && !majorNews.MatchString(title)) {
			continue
		}
		addr := r.URL
		if addr == "" {
			id := r.Code
			if id == nil {
				id = r.ID
			}
			if id == nil {
				continue
			}
			addr = "https://finance.eastmoney.com/a/" + fmt.Sprint(id) + ".html"
		}
		it := Item{SourceName: "东方财富", Title: title, Summary: plain(first(r.Summary, r.Content)), URL: addr, Score: 40 - float64(i)/2, Important: high, MetricLabel: "市场快讯"}
		if high {
			it.Score += 20
			it.MetricLabel = "重要快讯"
		}
		if t := parseTime(r.ShowTime); !t.IsZero() {
			it.PublishedAt = t.UTC().Format(time.RFC3339)
		}
		out = append(out, it)
	}
	return out
}
