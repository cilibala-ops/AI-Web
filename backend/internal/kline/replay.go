package kline

import (
	"errors"
	"math"
)

const (
	initialCash = 100000.
	commission  = .0005
)

var ErrInvalid = errors.New("无效的训练参数或交易操作")

type BlindBar struct {
	Open   float64 `json:"open"`
	High   float64 `json:"high"`
	Low    float64 `json:"low"`
	Close  float64 `json:"close"`
	Volume float64 `json:"volume"`
}

type TradeAction struct {
	BarIdx int     `json:"barIdx"`
	Type   string  `json:"type"`
	Ratio  float64 `json:"ratio"`
}

type EvalResult struct {
	TotalReturn     float64   `json:"totalReturn"`
	BenchmarkReturn float64   `json:"benchmarkReturn"`
	Alpha           float64   `json:"alpha"`
	MaxDrawdown     float64   `json:"maxDrawdown"`
	WinRate         float64   `json:"winRate"`
	TradesCount     int       `json:"tradesCount"`
	RankTitle       string    `json:"rankTitle"`
	EquityCurve     []float64 `json:"equityCurve"`
}

// EvaluateActions settles at the last supplied close. For early settlement
// the service supplies only the prefix visible to the player.
func EvaluateActions(bars []BlindBar, warmupCount int, actions []TradeAction) (EvalResult, error) {
	var result EvalResult
	if warmupCount < 1 || warmupCount > len(bars) {
		return result, ErrInvalid
	}
	start := warmupCount - 1
	prev := start - 1
	for _, a := range actions {
		if a.BarIdx <= prev || a.BarIdx >= len(bars) || !(a.Ratio > 0 && a.Ratio <= 1) || (a.Type != "buy" && a.Type != "sell") {
			return result, ErrInvalid
		}
		prev = a.BarIdx
	}
	cash, shares, cost, peak := initialCash, 0., 0., initialCash
	wins, sells := 0, 0
	for i := start; i < len(bars); i++ {
		p := bars[i].Close
		if !(p > 0) || math.IsInf(p, 0) {
			return EvalResult{}, ErrInvalid
		}
		if len(actions) > 0 && actions[0].BarIdx == i {
			a := actions[0]
			actions = actions[1:]
			if a.Type == "buy" {
				// Fractional shares. The selected cash budget includes the entry fee.
				budget := cash * a.Ratio
				qty := budget / (p * (1 + commission))
				if !(qty > 0) {
					return EvalResult{}, ErrInvalid
				}
				cash -= budget
				cost += budget
				shares += qty
			} else {
				qty := shares * a.Ratio
				if !(qty > 0) {
					return EvalResult{}, ErrInvalid
				}
				proceeds := qty * p * (1 - commission)
				basis := cost * a.Ratio
				if proceeds > basis {
					wins++
				}
				sells++
				cash += proceeds
				shares -= qty
				cost -= basis
			}
			result.TradesCount++
		}
		equity := cash + shares*p
		if math.IsInf(equity, 0) || math.IsNaN(equity) {
			return EvalResult{}, ErrInvalid
		}
		peak = max(peak, equity)
		result.MaxDrawdown = max(result.MaxDrawdown, 1-equity/peak)
		result.EquityCurve = append(result.EquityCurve, equity)
	}
	result.TotalReturn = result.EquityCurve[len(result.EquityCurve)-1]/initialCash - 1
	result.BenchmarkReturn = bars[len(bars)-1].Close/bars[start].Close - 1
	result.Alpha = result.TotalReturn - result.BenchmarkReturn
	if sells > 0 {
		result.WinRate = float64(wins) / float64(sells)
	}
	switch {
	case result.Alpha >= .2:
		result.RankTitle = "交易宗师"
	case result.Alpha >= .08:
		result.RankTitle = "趋势猎手"
	case result.Alpha >= 0:
		result.RankTitle = "稳健操盘手"
	case result.Alpha >= -.1:
		result.RankTitle = "市场学徒"
	default:
		result.RankTitle = "反向指标"
	}
	return result, nil
}
