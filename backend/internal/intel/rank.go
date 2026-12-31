package intel

import (
	"cmp"
	"crypto/sha256"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

func normalizeURL(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil {
		return ""
	}
	u.Host = strings.ToLower(u.Host)
	u.Fragment = ""
	q := u.Query()
	for k := range q {
		if strings.HasPrefix(strings.ToLower(k), "utm_") || k == "fbclid" || k == "gclid" {
			q.Del(k)
		}
	}
	u.RawQuery = q.Encode()
	return u.String()
}

func fingerprint(title string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return unicode.ToLower(r)
		}
		return -1
	}, title)
}

func clip(s string, n int) string {
	s = strings.TrimSpace(s)
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n-1]) + "…"
}

func prepare(raw []Item, src SourceStatus, date, stamp string) []Item {
	var out []Item
	byURL := map[string]int{}
	for _, it := range raw {
		it.URL = normalizeURL(it.URL)
		it.Title = clip(it.Title, 140)
		if it.URL == "" || len(it.URL) > 2048 || it.Title == "" {
			continue
		}
		it.Summary = clip(it.Summary, 320)
		if it.Summary == it.Title {
			it.Summary = ""
		}
		it.SourceID, it.Category = src.ID, src.Category
		it.SourceName = first(it.SourceName, src.Name)
		it.DateKey, it.FetchedAt = date, stamp
		hash := sha256.Sum256([]byte(src.ID + "\n" + it.URL))
		it.ID = fmt.Sprintf("%x", hash[:10])
		if idx, ok := byURL[it.URL]; ok {
			if compareItems(it, out[idx]) < 0 {
				out[idx] = it
			}
			continue
		}
		byURL[it.URL] = len(out)
		out = append(out, it)
		if len(out) == 60 {
			break
		}
	}
	return out
}

func compareItems(a, b Item) int {
	return cmp.Or(cmp.Compare(b.Score, a.Score), cmp.Compare(b.PublishedAt, a.PublishedAt), cmp.Compare(a.ID, b.ID))
}

// Rank copies candidates so a configuration edit never compounds earlier boosts.
func Rank(items []Item, c Config) []Item {
	pool := make([]Item, 0, len(items))
	for _, it := range items {
		if !c.EnabledSources[it.SourceID] {
			continue
		}
		text := strings.ToLower(it.Title + " " + it.TitleZh + " " + it.Summary)
		matches := func(k string) bool { return k != "" && strings.Contains(text, strings.ToLower(k)) }
		if slices.ContainsFunc(c.MuteKeywords, matches) {
			continue
		}
		it.MatchedKeywords = []string{}
		for _, k := range c.FocusKeywords {
			if matches(k) {
				it.MatchedKeywords = append(it.MatchedKeywords, k)
			}
		}
		it.Score += float64(min(3, len(it.MatchedKeywords)) * 6)
		pool = append(pool, it)
	}
	slices.SortStableFunc(pool, compareItems)
	urls, titles := map[string]bool{}, map[string]bool{}
	groups := map[string][]Item{}
	for _, it := range pool {
		addr := normalizeURL(it.URL)
		key := strings.TrimSuffix(strings.TrimPrefix(strings.TrimPrefix(addr, "https://"), "http://"), "/")
		title := fingerprint(it.Title)
		if (key != "" && urls[key]) || (title != "" && titles[title]) {
			continue
		}
		urls[key], titles[title] = true, true
		groups[it.Category] = append(groups[it.Category], it)
	}
	out := []Item{}
	for _, cat := range []string{Tech, AI, Finance} {
		group := groups[cat]
		limit := min(c.CategoryLimits[cat], len(group))
		if cat == Tech && len(group) > limit {
			// Reserve half for each source, then fill any unused seats by score.
			quota := map[string]int{GitHubTrending: limit / 2, HackerNews: limit / 2}
			var selected, extra []Item
			for _, it := range group {
				if quota[it.SourceID] > 0 {
					quota[it.SourceID]--
					selected = append(selected, it)
				} else {
					extra = append(extra, it)
				}
			}
			group = append(selected, extra[:limit-len(selected)]...)
			slices.SortStableFunc(group, compareItems)
		}
		out = append(out, group[:limit]...)
	}
	return out
}

func BuildRuleBriefing(dateKey string, items []Item) *Briefing {
	b := &Briefing{DateKey: dateKey, Mode: "rules", Headline: "今日早报正在整理中", Highlights: []BriefingHighlight{}}
	labels := map[string]string{Tech: "科技与开源", AI: "AI 与大模型", Finance: "财经重磅"}
	seen := map[string]bool{}
	for _, it := range items {
		b.GeneratedAt = max(b.GeneratedAt, it.FetchedAt)
		if seen[it.Category] || len(b.Highlights) >= 3 {
			continue
		}
		seen[it.Category] = true
		title := first(it.TitleZh, it.Title)
		if len(b.Highlights) == 0 {
			b.Headline = fmt.Sprintf("今日精选 %d 条，先看「%s」", len(items), clip(title, 44))
		}
		b.Highlights = append(b.Highlights, BriefingHighlight{Category: it.Category, Text: labels[it.Category] + " · " + clip(title, 68), ItemID: it.ID, URL: it.URL})
	}
	return b
}
