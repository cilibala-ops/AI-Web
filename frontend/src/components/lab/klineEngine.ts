import type { BlindBar, TradeAction } from '../../lib/api';

export const initialCash = 100_000;
export const commission = 0.0005;

export function movingAverage(bars: BlindBar[], period: number): (number | null)[] {
  if (!Number.isInteger(period) || period < 1) throw new RangeError('无效均线周期');
  let sum = 0;
  return bars.map(({ close }, i) => {
    sum += close;
    if (i >= period) sum -= bars[i - period].close;
    return i + 1 < period ? null : sum / period;
  });
}

// Matches kline.EvaluateActions. Each buy spends a fraction of available
// cash including commission. Sales remove a fraction of the cost basis.
export function replay(bars: BlindBar[], warmupCount: number, actions: TradeAction[]) {
  const start = warmupCount - 1;
  if (!Number.isInteger(start) || start < 0 || start >= bars.length)
    throw new RangeError('预热数据不足');
  let previous = start - 1;
  for (const a of actions) {
    if (
      !Number.isInteger(a.barIdx) ||
      a.barIdx <= previous ||
      a.barIdx >= bars.length ||
      !(a.ratio > 0 && a.ratio <= 1) ||
      !['buy', 'sell'].includes(a.type)
    )
      throw new RangeError('交易参数错误');
    previous = a.barIdx;
  }
  let cash = initialCash,
    shares = 0,
    cost = 0,
    realized = 0,
    peak = cash,
    maxDrawdown = 0;
  let sells = 0,
    wins = 0,
    next = 0;
  const equityCurve: number[] = [],
    benchmark: number[] = [];
  const markers: (TradeAction & { price: number })[] = [];
  for (let i = start; i < bars.length; i++) {
    const price = bars[i].close;
    if (!Number.isFinite(price) || price <= 0) throw new RangeError('无效收盘价');
    const a = actions[next];
    if (a?.barIdx === i) {
      if (a.type === 'buy') {
        const budget = cash * a.ratio;
        const qty = budget / (price * (1 + commission));
        if (!(qty > 0)) throw new RangeError('可用资金不足');
        shares += qty;
        cash -= budget;
        cost += budget;
      } else {
        const qty = shares * a.ratio;
        if (!(qty > 0)) throw new RangeError('无可卖持仓');
        const proceeds = qty * price * (1 - commission);
        const basis = cost * a.ratio;
        sells++;
        if (proceeds > basis) wins++;
        realized += proceeds - basis;
        shares -= qty;
        cost -= basis;
        cash += proceeds;
      }
      next++;
      markers.push({ ...a, price });
    }
    const value = cash + shares * price;
    if (!Number.isFinite(value)) throw new RangeError('资产计算溢出');
    peak = Math.max(peak, value);
    maxDrawdown = Math.max(maxDrawdown, 1 - value / peak);
    equityCurve.push(value);
    benchmark.push((price / bars[start].close) * initialCash);
  }
  const equity = equityCurve[equityCurve.length - 1];
  const totalReturn = equity / initialCash - 1;
  const benchmarkReturn = bars[bars.length - 1].close / bars[start].close - 1;
  return {
    cash,
    equity,
    shares,
    realized,
    floating: shares * bars[bars.length - 1].close - cost,
    position: (equity - cash) / equity,
    avgCost: shares ? cost / shares : null,
    totalReturn,
    benchmarkReturn,
    alpha: totalReturn - benchmarkReturn,
    maxDrawdown,
    equityCurve,
    benchmark,
    markers,
    tradesCount: next,
    winRate: sells ? wins / sells : 0,
  };
}

// Use one scale for both curves, including a completely flat game.
export function curveScale(equity: number[], benchmark: number[], width: number, height: number) {
  const low = Math.min(...equity, ...benchmark);
  const high = Math.max(...equity, ...benchmark);
  return {
    x: (i: number) => (i * width) / Math.max(1, equity.length - 1),
    y: (v: number) => (high === low ? height / 2 : (height * (high - v)) / (high - low)),
  };
}

export const pct = (v: number) => (v > 0 ? '+' : '') + (v * 100).toFixed(2) + '%';

export function sessionBars(bars: BlindBar[], futureBars?: BlindBar[]): BlindBar[] {
  return futureBars?.length ? [...bars, ...futureBars] : bars;
}

export function nextVisibleCount(current: number, total: number, days: 1 | 5): number {
  return Math.min(total, Math.max(current, current + days));
}
