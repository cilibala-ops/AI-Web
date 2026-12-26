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

export const discountRates = (base = 9) => [base - 1, base, base + 1];
export const multiples = [12, 15, 20];

export function buildSensitivityMatrix(
  marketCap: number | null,
  earnings: number | null,
  baseRate = 9
) {
  return discountRates(baseRate).map((rate) =>
    multiples.map((multiple) => solveReverseDCF(marketCap, earnings, rate, multiple))
  );
}

export function growthVerdict(implied: number | null, historical: number | null) {
  if (implied == null) return '暂不能反推增速。估算需要有效市值和正的净利润。';
  if (historical == null) return '历史盈利数据不足，暂时无法判断市场对增长的要求有多高。';
  const gap = implied - historical;
  if (Math.abs(gap) <= 3) return '按当前股价估算，未来十年利润增速需要大致延续过去的水平。';
  return gap > 0
    ? `当前股价隐含的年均利润增速高出历史 ${gap.toFixed(1)} 个百分点，市场预期偏乐观，需要更快的业绩增长支撑。`
    : `当前股价隐含的年均利润增速低于历史 ${(-gap).toFixed(1)} 个百分点，市场对增长的要求较低。如果能延续过去的增速，定价就留有一定余地。`;
}
