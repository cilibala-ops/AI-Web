package stocks

import (
	"context"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"
)

func marketCurrency(market string) string {
	switch market {
	case "us":
		return "USD"
	case "hk":
		return "HKD"
	default:
		return "CNY"
	}
}

func (row indicatorRow) currency() string {
	for _, key := range []string{"CURRENCY_ABBR", "CURRENCY"} {
		switch strings.ToUpper(strings.TrimSpace(row.text(key))) {
		case "CNY", "RMB", "人民币", "人民币元", "人民幣":
			return "CNY"
		case "HKD", "港币", "港元", "港幣":
			return "HKD"
		case "USD", "美元", "美金", "美圆":
			return "USD"
		case "TWD", "NTD", "新台币", "新台幣", "台币", "新臺幣":
			return "TWD"
		case "EUR", "欧元", "歐元":
			return "EUR"
		case "DKK", "丹麦克朗":
			return "DKK"
		case "GBP", "英镑", "英鎊":
			return "GBP"
		case "JPY", "日元", "日圆":
			return "JPY"
		case "CAD", "加元", "加拿大元":
			return "CAD"
		case "CHF", "瑞士法郎":
			return "CHF"
		}
	}
	return ""
}

// USD per unit of statement or trading currency.
func fallbackFX() map[string]float64 {
	return map[string]float64{"USD": 1, "CNY": 1 / 7.10, "HKD": 1 / 7.80, "TWD": 1 / 32.5, "EUR": 1.08, "GBP": 1.27, "JPY": 1 / 152.0, "DKK": 1 / 6.95, "CAD": 1 / 1.38, "CHF": 1.13}
}

func (u *HTTPXRayUpstream) FetchFXRates(ctx context.Context) (map[string]float64, error) {
	rates := fallbackFX()
	b, err := u.get(ctx, "https://qt.gtimg.cn/q=whUSDCNY,whUSDHKD,whUSDTWD,whEURUSD,whGBPUSD,whUSDJPY", 64<<10)
	if err != nil {
		return rates, err
	}
	for _, line := range strings.Split(string(b), ";") {
		name, body, ok := strings.Cut(strings.TrimSpace(line), "=")
		fields := strings.Split(strings.Trim(body, "\""), "~")
		if !ok || len(fields) < 4 {
			continue
		}
		value := numeric(fields[3])
		if value == nil || *value <= 0 {
			continue
		}
		pair := strings.TrimPrefix(name, "v_wh")
		switch pair {
		case "USDCNY", "USDHKD", "USDTWD", "USDJPY":
			if v := 1 / *value; !math.IsInf(v, 0) {
				rates[pair[3:]] = v
			}
		case "EURUSD", "GBPUSD":
			rates[pair[:3]] = *value
		}
	}
	return rates, nil
}

// One immutable snapshot for all symbols, including the fallback during an outage.
func (s *Service) fxRates(ctx context.Context) map[string]float64 {
	gen := s.lookupGeneration()
	cached := func() map[string]float64 {
		s.cacheMu.RLock()
		defer s.cacheMu.RUnlock()
		if s.now().Before(s.fxExpires) {
			return s.fxSnapshot
		}
		return nil
	}
	if rates := cached(); rates != nil {
		return rates
	}
	result, _, _ := s.fxSF.Do(strconv.FormatUint(gen, 10), func() (any, error) {
		if rates := cached(); rates != nil {
			return rates, nil
		}
		rates := fallbackFX()
		if source, ok := s.xray.(FXUpstream); ok {
			fetch, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
			defer cancel()
			if fresh, err := source.FetchFXRates(fetch); err == nil {
				for code := range rates {
					if v := fresh[code]; code != "USD" && v > 0 && !math.IsInf(v, 0) {
						rates[code] = v
					}
				}
			}
		}
		s.cacheMu.Lock()
		if s.cacheGen == gen {
			s.fxSnapshot, s.fxExpires = rates, s.now().Add(12*time.Hour)
		}
		s.cacheMu.Unlock()
		return rates, nil
	})
	return result.(map[string]float64)
}

// Prefer an explicit statement currency over a market default. Where both
// feeds specify different units, normalize quarterly amounts before combining
// them with annual figures. Percentages are already dimensionless.
func (s *Service) alignCurrencies(ctx context.Context, quote string, annual Financials, q *QuarterlyData) (string, float64) {
	report := annual.ReportCurrency
	if (report == "" || annual.currencyDefaulted) && !q.currencyDefaulted && q.ReportCurrency != "" {
		report = q.ReportCurrency
	}
	if report == "" {
		report = quote
	}
	mixed := !q.currencyDefaulted && q.ReportCurrency != "" && q.ReportCurrency != report && len(q.Reports) > 0
	if report == quote && !mixed {
		return report, 1
	}
	rates := s.fxRates(ctx)
	if mixed {
		scale := rates[q.ReportCurrency] / rates[report]
		scaleSlice := func(in []QuarterlyReport) []QuarterlyReport {
			if len(in) == 0 {
				return in
			}
			cp := slices.Clone(in)
			for i := range cp {
				r := &cp[i]
				if r.Profit != nil {
					r.Profit = ptr(*r.Profit * scale)
				}
				if r.Revenue != nil {
					r.Revenue = ptr(*r.Revenue * scale)
				}
			}
			return cp
		}
		q.Reports = scaleSlice(q.Reports)
		q.History = scaleSlice(q.History)
		q.ReportCurrency = report
	}
	return report, rates[report] / rates[quote]
}
