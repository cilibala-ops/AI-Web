// Monthly last available observations, 2010-01 through 2026-12 (December is partial).
// Nasdaq, Inc., NASDAQ-100 via FRED https://fred.stlouisfed.org/series/NASDAQ100
const closes = [
  /* 2010 */ 1741.04, 1818.68, 1958.34, 2000.63, 1852.39, 1739.14, 1864, 1767.43, 1998.04, 2124.45,
  2117.33, 2217.86, /* 2011 */ 2281.91, 2350.99, 2338.99, 2404.08, 2372.54, 2325.07, 2362.81,
  2241.01, 2139.18, 2360.08, 2295.2, 2277.83, /* 2012 */ 2467.95, 2623.1, 2755.27, 2723.68, 2524.87,
  2615.72, 2642.53, 2772.24, 2799.19, 2647.92, 2677.88, 2660.93, /* 2013 */ 2731.53, 2738.58,
  2818.69, 2887.44, 2981.76, 2909.6, 3090.19, 3073.81, 3218.2, 3377.73, 3487.82, 3592,
  /* 2014 */ 3521.92, 3696.1, 3595.74, 3582.02, 3736.82, 3849.48, 3892.5, 4082.56, 4049.44, 4158.21,
  4337.78, 4236.28, /* 2015 */ 4148.43, 4440.67, 4333.69, 4414.25, 4508.25, 4396.76, 4588.91,
  4274.58, 4181.06, 4648.83, 4664.51, 4593.27, /* 2016 */ 4279.17, 4201.12, 4483.66, 4341.3,
  4523.89, 4417.7, 4730.23, 4771.05, 4875.7, 4801.27, 4810.81, 4863.62, /* 2017 */ 5116.77, 5330.31,
  5436.23, 5583.53, 5788.8, 5646.92, 5880.33, 5988.6, 5979.3, 6248.56, 6365.56, 6396.42,
  /* 2018 */ 6949.99, 6854.42, 6581.13, 6605.57, 6967.73, 7040.8, 7231.98, 7654.55, 7627.65, 6967.1,
  6949.01, 6329.96, /* 2019 */ 6906.84, 7097.53, 7378.77, 7781.46, 7127.96, 7671.07, 7848.78, 7691,
  7749.45, 8083.83, 8403.68, 8733.07, /* 2020 */ 8991.51, 8461.83, 7813.5, 9000.51, 9555.52,
  10156.85, 10905.88, 12110.7, 11418.06, 11052.95, 12268.32, 12888.28, /* 2021 */ 12925.38,
  12909.44, 13091.44, 13860.76, 13686.51, 14554.8, 14959.9, 15582.51, 14689.62, 15850.47, 16135.92,
  16320.08, /* 2022 */ 14930.05, 14237.81, 14838.49, 12854.8, 12642.1, 11503.72, 12947.97, 12272.03,
  10971.22, 11405.57, 12030.06, 10939.76, /* 2023 */ 12101.93, 12042.12, 13181.35, 13245.99,
  14254.09, 15179.21, 15757, 15501.07, 14715.24, 14409.78, 15947.87, 16825.93, /* 2024 */ 17137.24,
  18043.85, 18254.69, 17440.69, 18536.65, 19682.87, 19362.43, 19574.64, 20060.69, 19890.42,
  20930.37, 21012.17, /* 2025 */ 21478.05, 20884.41, 19278.45, 19571.02, 21340.99, 22679.01,
  23218.12, 23415.42, 24679.99, 25858.13, 25434.89, 25249.85, /* 2026 */ 25552.39, 24960.04,
  23740.19, 27452.12, 30333.18, 30276.35, 28274.2, 29456.97, 30408.5, 28384.85, 27065.43, 27865.04,
];
// Federal Reserve H.10, yuan per dollar via FRED https://fred.stlouisfed.org/series/DEXCHUS
const fx = [
  /* 2010 */ 6.8268, 6.8258, 6.8258, 6.8247, 6.8305, 6.7815, 6.7735, 6.8069, 6.6905, 6.6707, 6.667,
  6.6, /* 2011 */ 6.6017, 6.5713, 6.5483, 6.49, 6.4786, 6.4635, 6.436, 6.3778, 6.378, 6.3547,
  6.3765, 6.2939, /* 2012 */ 6.308, 6.2935, 6.2975, 6.279, 6.3684, 6.353, 6.361, 6.3484, 6.2848,
  6.2372, 6.2265, 6.2301, /* 2013 */ 6.2186, 6.2213, 6.2108, 6.1647, 6.134, 6.1374, 6.1284, 6.1193,
  6.12, 6.0943, 6.0922, 6.0537, /* 2014 */ 6.059, 6.1448, 6.2164, 6.2591, 6.2471, 6.2036, 6.1737,
  6.143, 6.138, 6.1124, 6.1429, 6.2046, /* 2015 */ 6.2495, 6.2695, 6.199, 6.2018, 6.198, 6.2,
  6.2097, 6.376, 6.3556, 6.318, 6.3883, 6.4778, /* 2016 */ 6.5752, 6.5525, 6.448, 6.4738, 6.5798,
  6.6459, 6.6371, 6.6776, 6.6685, 6.7735, 6.8837, 6.943, /* 2017 */ 6.8768, 6.8665, 6.8832, 6.89,
  6.8098, 6.7793, 6.724, 6.5888, 6.6533, 6.6328, 6.609, 6.5063, /* 2018 */ 6.2841, 6.328, 6.2726,
  6.3325, 6.4096, 6.6171, 6.8038, 6.83, 6.868, 6.9737, 6.9558, 6.8755, /* 2019 */ 6.6958, 6.6912,
  6.7112, 6.7347, 6.9027, 6.865, 6.8833, 7.1543, 7.1477, 7.0379, 7.0308, 6.9618, /* 2020 */ 6.9161,
  6.9906, 7.0808, 7.0622, 7.1348, 7.0651, 6.9744, 6.8474, 6.7896, 6.6919, 6.576, 6.525,
  /* 2021 */ 6.4282, 6.473, 6.5518, 6.4749, 6.3674, 6.4566, 6.4609, 6.4604, 6.4434, 6.405, 6.364,
  6.3726, /* 2022 */ 6.361, 6.3084, 6.3393, 6.608, 6.6715, 6.6981, 6.7433, 6.889, 7.1135, 7.3048,
  7.0879, 6.8972, /* 2023 */ 6.754, 6.9325, 6.8676, 6.911, 7.11, 7.2513, 7.1426, 7.2582, 7.296,
  7.3166, 7.136, 7.0999, /* 2024 */ 7.1673, 7.1977, 7.2203, 7.2401, 7.241, 7.2672, 7.2193, 7.09,
  7.0176, 7.1178, 7.2423, 7.2993, /* 2025 */ 7.2422, 7.2828, 7.2567, 7.2706, 7.1991, 7.1636, 7.2002,
  7.1304, 7.119, 7.1169, 7.0751, 6.9931, /* 2026 */ 6.951, 6.8579, 6.898, 6.8273, 6.7662, 6.7851,
  6.7509, 6.7197, 6.7045, 6.6538, 6.6522, 6.703,
];

export const embeddedLatestDate = '2026-12-23';
export const history = closes.map((close, i) => ({
  month: `${2010 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`,
  close,
  rate: fx[i],
  price: close * fx[i],
}));

type MonthlyPrice = (typeof history)[number];
type MonthlyQuote = Omit<MonthlyPrice, 'price'> & { asOfDate?: string };

export function mergeHistory(
  base: readonly MonthlyPrice[],
  dynamicPoints: readonly MonthlyQuote[]
) {
  const byMonth = new Map(base.map((p) => [p.month, p]));
  for (const row of dynamicPoints) {
    if (!row || typeof row.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(row.month))
      continue;
    const { month, close, rate } = row;
    if (!Number.isFinite(close) || !Number.isFinite(rate) || close <= 0 || rate <= 0) continue;
    const price = close * rate;
    if (Number.isFinite(price) && price > 0) byMonth.set(month, { month, close, rate, price });
  }
  return Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month));
}

export const milestones = [
  ['2011-08', '美债评级下调'],
  ['2015-08', '全球市场震荡'],
  ['2018-12', '科技股回调'],
  ['2020-03', '疫情熔断'],
  ['2022-10', '加息熊市'],
  ['2023-05', 'AI 爆发'],
  ['2024-07', '突破两万点'],
  ['2025-04', '关税冲击'],
] as const;

export type Mode = 'lump' | 'dca';
// Each contribution earns one more month of return before the next deposit.
// Iterating the balance avoids division by a near-zero monthly rate.
function dcaAnnualized(amount: number, periods: number, value: number) {
  const endingBalance = (rate: number) => {
    let balance = 0;
    for (let i = 0; i < periods; i++) balance = (balance + amount) * (1 + rate);
    return balance;
  };
  let lo = -0.99;
  let hi = 0.1;
  while (endingBalance(hi) < value) hi *= 2;
  for (let i = 0; i < 70; i++) {
    const mid = (lo + hi) / 2;
    if (endingBalance(mid) < value) lo = mid;
    else hi = mid;
  }
  return (1 + (lo + hi) / 2) ** 12 - 1;
}

export function simulate(start: number, amount: number, mode: Mode, series = history) {
  const prices = series.slice(start);
  if (prices.length < 2 || !Number.isFinite(amount) || amount <= 0)
    throw new RangeError('请选择有效月份和正数金额');
  const periods = prices.length - 1;
  const monthly = 1.022 ** (1 / 12);
  let units = 0,
    principal = 0,
    bank = 0,
    peak = 0,
    drawdown = 0,
    accountPeak = 0,
    accountDrawdown = 0;
  const points = prices.map(({ month, price }, i) => {
    // Each deposit is held for at least one month. The final mark is valuation only.
    if (i) bank *= monthly;
    if (!i || (mode === 'dca' && i < periods)) {
      principal += amount;
      accountPeak += amount;
      units += amount / price;
      bank += amount;
    }
    // Unit NAV strips out deposits, so a contribution cannot mask a drawdown.
    peak = Math.max(peak, price);
    drawdown = Math.max(drawdown, 1 - price / peak);
    const value = units * price;
    accountPeak = Math.max(accountPeak, value);
    accountDrawdown = Math.max(accountDrawdown, accountPeak > 0 ? 1 - value / accountPeak : 0);
    return { month, value, bank, principal };
  });
  const value = points[periods].value;
  const cagr = (prices[periods].price / prices[0].price) ** (12 / periods) - 1;
  const annualized = mode === 'lump' ? cagr : dcaAnnualized(amount, periods, value);
  return {
    points,
    value,
    principal,
    bank,
    cagr,
    annualized,
    drawdown,
    accountDrawdown: mode === 'lump' ? drawdown : accountDrawdown,
    mode,
    totalReturn: value / principal - 1,
  };
}

export type Result = ReturnType<typeof simulate>;
