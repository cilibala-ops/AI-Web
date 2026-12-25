// All rates are in percentage points, as in backend/internal/stocks/xray.go.
export function solveReverseDCF(
  marketCap: number | null,
  earnings: number | null,
  wacc = 9,
  multiple = 15
): number | null {
  if (
    marketCap == null ||
    earnings == null ||
    marketCap <= 0 ||
    earnings <= 0 ||
    wacc <= -100 ||
    multiple <= 0 ||
    ![marketCap, earnings, wacc, multiple].every(Number.isFinite)
  )
    return null;
  const value = (growth: number) => {
    const ratio = (100 + growth) / (100 + wacc);
    let term = earnings;
    let pv = 0;
    for (let i = 0; i < 10; i++) {
      term *= ratio;
      pv += term;
    }
    return pv + term * multiple;
  };
  let lo = -100,
    hi = 100;
  while (hi < 12800 && value(hi) < marketCap) hi *= 2;
  if (value(hi) < marketCap) return null;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (value(mid) < marketCap) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export const discountRates = [8, 9, 10];
export const multiples = [12, 15, 20];

export function buildSensitivityMatrix(marketCap: number | null, earnings: number | null) {
  return discountRates.map((rate) =>
    multiples.map((multiple) => solveReverseDCF(marketCap, earnings, rate, multiple))
  );
}

export function growthVerdict(implied: number | null, historical: number | null) {
  if (implied == null) return '需要正的年报净利润和有效市值，暂不能反推增速。';
  if (historical == null) return '历史盈利数据不足，无法比较复合增速。';
  const gap = implied - historical;
  if (Math.abs(gap) <= 3) return '当前市值隐含的盈利增速与历史表现接近。';
  return gap > 0
    ? `隐含增速高出历史 ${gap.toFixed(1)} 个百分点，需要更快的盈利增长。`
    : `隐含增速低于历史 ${(-gap).toFixed(1)} 个百分点，市场对增长的要求较低。`;
}
