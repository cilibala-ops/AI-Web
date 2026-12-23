package funds

import (
	"fmt"
	"html"
	"net/url"
	"strconv"
	"strings"
	"time"

	"observatory/internal/mailer"
)

const mailHeader = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body style="margin:0;background:#f5f5f1;color:#232723;font:15px/1.7 sans-serif">
<div style="max-width:620px;margin:24px auto;padding:24px;background:white;border-top:4px solid #18634e">
<strong style="color:#18634e">场外美股基金限购监控</strong>`
const mailFooter = `</div></body></html>`

func verificationMessage(email, code string) mailer.Message {
	return mailer.Message{To: email, Subject: "场外美股基金限购监控 · 订阅验证码",
		HTMLBody: mailHeader + `<h2>确认邮箱订阅</h2><p>请在订阅窗口输入以下验证码，10 分钟内有效。</p>
		<p style="font:bold 32px monospace;letter-spacing:6px;padding:16px;background:#eff6f2;text-align:center">` + html.EscapeString(code) + `</p>
		<p style="color:#626960">请勿将验证码转发给他人。若非本人操作，请忽略此邮件。</p>` + mailFooter}
}

var scopeLabels = map[string]string{"all": "全部人民币基金", "nasdaq100": "纳斯达克 100", "sp500": "标普 500", "watched": "当前关注列表"}
var changeLabels = map[string]string{
	"reopened": "恢复申购", "relaxed": "额度放宽", "tightened": "额度收紧", "suspended": "暂停申购",
	"direct_relaxed": "直销放宽", "direct_tightened": "直销收紧", "changed": "限购变更",
}

func limitLabel(status string, limit *float64, direct bool) string {
	if !direct {
		switch status {
		case StatusOpen:
			return "开放申购"
		case StatusSuspended:
			return "暂停申购"
		}
	}
	if limit == nil {
		if direct {
			return "未披露"
		}
		return "限额未披露"
	}
	if *limit == 0 {
		return "暂停申购"
	}
	if *limit >= unlimitedThreshold {
		return "不限额"
	}
	return "限购 " + strconv.FormatFloat(*limit, 'f', -1, 64) + " 元/日"
}

func (s *SubscriptionService) alertMessage(sub Subscriber, events []DetectedLimitEvent) mailer.Message {
	var b strings.Builder
	b.WriteString(mailHeader)
	subject := "[美股基金限购异动] "
	switch len(events) {
	case 0:
		subject += "测试邮件"
		b.WriteString("<h2>异动提醒测试</h2><p>这封邮件用于确认您能正常接收提醒，不代表实际限购变化。</p>")
	case 1:
		ev := events[0]
		subject += ev.FundName + " " + changeLabels[ev.ChangeType]
	default:
		subject += fmt.Sprintf("%d 只基金限购发生变化", len(events))
	}
	if len(events) > 0 {
		fmt.Fprintf(&b, `<h2 style="margin-bottom:4px">%d 只基金限购发生变化</h2><div style="font-size:13px;color:#626960">本次巡检 · 北京时间 %s</div>
<table style="width:100%%;border-collapse:collapse;text-align:left;font-size:14px;margin:20px 0" cellpadding="8">
<tr style="background:#f5f5f1"><th>基金 / 指数</th><th>异动</th><th>原状态 → 新状态</th></tr>`, len(events), s.now().In(beijingTZ).Format(time.DateTime))
		for _, ev := range events {
			index := scopeLabels[ev.IndexType]
			if index == "" {
				index = "其他"
			}
			direct := strings.HasPrefix(ev.ChangeType, "direct_")
			color := "#18634e"
			if ev.ChangeType == "suspended" || strings.HasSuffix(ev.ChangeType, "tightened") {
				color = "#a44328"
			}
			fmt.Fprintf(&b, `<tr style="border-bottom:1px solid #e3e6e3"><td>%s<br><small style="color:#626960">%s · %s</small></td>
<td><span style="display:inline-block;padding:2px 7px;border-radius:12px;color:white;background:%s;font-size:12px">%s</span></td>
<td>%s → <strong>%s</strong></td></tr>`, html.EscapeString(ev.FundName), html.EscapeString(ev.Code), index, color, changeLabels[ev.ChangeType],
				limitLabel(ev.PrevStatus, ev.PrevLimit, direct), limitLabel(ev.NewStatus, ev.NewLimit, direct))
		}
		b.WriteString("</table>")
	}
	base := html.EscapeString(s.publicBaseURL)
	scope := scopeLabels[sub.Scope]
	if sub.Scope == "watched" {
		scope += fmt.Sprintf("（%d 只）", len(sub.FundCodes))
	}
	fmt.Fprintf(&b, `<p><a style="display:inline-block;padding:10px 18px;border-radius:24px;text-decoration:none;color:white;background:#18634e" href="%s/funds">查看基金监控 →</a></p>
<p style="margin-top:24px;font-size:12px;color:#626960">订阅范围 · %s &nbsp; <a style="color:#626960" href="%s/api/funds/subscriptions/unsubscribe?token=%s">退订提醒</a></p>`,
		base, scope, base, url.QueryEscape(sub.token))
	b.WriteString(mailFooter)
	return mailer.Message{To: sub.Email, Subject: subject, HTMLBody: b.String()}
}
