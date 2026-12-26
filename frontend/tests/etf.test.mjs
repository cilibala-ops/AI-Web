import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';

async function loadTs(relPath) {
  const full = path.resolve(import.meta.dirname, '../src', relPath);
  const code = fs.readFileSync(full, 'utf8');
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
}

const etfMath = await loadTs('components/etf/etfMath.ts');
const {
  sliceAndRebaseShareSeries,
  filterAndSortETFs,
  ratioBarPercent,
  formatSignedYi,
  formatSignedPct,
  formatShortDate,
  formatChartMonth,
  formatChartAxisDate,
  formatDateSpan,
  formatAxisNumber,
} = etfMath;

test('sliceAndRebaseShareSeries rebases window start to 100 via chain-linked dailyRate', () => {
  const raw = [
    {
      date: '2026-10-01',
      deltaYiFen: 0,
      dailyRate: 0,
      indexBase100: 100,
      totalSharesYiFen: 1000,
      coveredCoreCount: 13,
    },
    {
      date: '2026-10-02',
      deltaYiFen: 50,
      dailyRate: 0.05,
      indexBase100: 105,
      totalSharesYiFen: 1050,
      coveredCoreCount: 13,
    },
    {
      date: '2026-10-03',
      deltaYiFen: -21,
      dailyRate: -0.02,
      indexBase100: 102.9,
      totalSharesYiFen: 1029,
      coveredCoreCount: 20,
    },
  ];
  const out = sliceAndRebaseShareSeries(raw, '3m');
  assert.equal(out.length, 3);
  assert.equal(out[0].rebasedIndex, 100);
  assert.equal(out[0].indexDayDelta, 0);
  assert.equal(out[1].rebasedIndex, 105);
  assert.equal(out[1].indexDayDelta, 5);
  assert.equal(out[2].rebasedIndex, 102.9);
  assert.equal(out[2].indexDayDelta, -2.1);

  // When slicing a long series to 3m (60 days), the first sliced point must re-anchor at 100.
  const longSeries = Array.from({ length: 80 }, (_, i) => ({
    date: `2026-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
    deltaYiFen: 10,
    dailyRate: 0.01,
    indexBase100: 100 + i,
    totalSharesYiFen: 1000 + i * 10,
    coveredCoreCount: 20,
  }));
  const sliced = sliceAndRebaseShareSeries(longSeries, '3m');
  assert.equal(sliced.length, 60);
  assert.equal(sliced[0].rebasedIndex, 100);
  assert.equal(sliced[1].rebasedIndex, 101);
});

test('filterAndSortETFs supports scope, search, and all sort orders cleanly', () => {
  const items = [
    {
      code: '510300',
      market: 'sh',
      symbol: 'sh510300',
      name: '沪深300ETF华泰柏瑞',
      indexName: '沪深300',
      group: 'core',
      huijinSharesYi: 735.1,
      scaleYi: 2710,
      turnoverYi: 37.4,
      ratio: 0.85,
      activeNetBuyYi: -6.5,
    },
    {
      code: '159915',
      market: 'sz',
      symbol: 'sz159915',
      name: '创业板ETF易方达',
      indexName: '创业板指',
      group: 'core',
      huijinSharesYi: 170.2,
      scaleYi: 1405,
      turnoverYi: 91.4,
      ratio: 1.92,
      activeNetBuyYi: 14.2,
    },
    {
      code: '588000',
      market: 'sh',
      symbol: 'sh588000',
      name: '科创50ETF华夏',
      indexName: '科创50',
      group: 'watch',
      huijinSharesYi: null,
      scaleYi: 1400,
      turnoverYi: 81.6,
      ratio: 1.45,
      activeNetBuyYi: 3.1,
    },
  ];

  // Default sort: huijin holdings descending
  const def = filterAndSortETFs(items, { scope: 'all', query: '', sortKey: 'default' });
  assert.deepEqual(
    def.core.map((i) => i.code),
    ['510300', '159915']
  );
  assert.deepEqual(
    def.watch.map((i) => i.code),
    ['588000']
  );

  // Ratio sort
  const byRatio = filterAndSortETFs(items, { scope: 'core', query: '', sortKey: 'ratio' });
  assert.deepEqual(
    byRatio.core.map((i) => i.code),
    ['159915', '510300']
  );
  assert.equal(byRatio.watch.length, 0);

  // Search by tracked index name
  const searched = filterAndSortETFs(items, { scope: 'all', query: '科创50', sortKey: 'turnover' });
  assert.equal(searched.core.length, 0);
  assert.deepEqual(
    searched.watch.map((i) => i.code),
    ['588000']
  );
});

test('ETF formatting helpers handle edge numbers and dates safely', () => {
  assert.equal(ratioBarPercent(1.25, 2.5), 50);
  assert.equal(ratioBarPercent(5.0, 2.5), 100);
  assert.equal(ratioBarPercent(-1, 2.5), 0);
  assert.equal(ratioBarPercent(Number.NaN, 2.5), 0);

  assert.equal(formatSignedYi(12.345), '+12.35 亿');
  assert.equal(formatSignedYi(-4.2), '-4.20 亿');
  assert.equal(formatSignedYi(null), '—');
  assert.equal(formatSignedPct(1.2), '+1.20%');
  assert.equal(formatSignedPct(-0.7), '-0.70%');
  assert.equal(formatShortDate('2026-12-25'), '12-25');
  assert.equal(formatChartMonth('2026-12-25'), '26/12');
  assert.equal(formatChartAxisDate('2026-12-25', 60), '12-25');
  assert.equal(formatChartAxisDate('2026-12-25', 240), '26/12');
  assert.equal(formatDateSpan('2026-09-24', '2026-12-25'), '2026-09-24 ~ 12-25');
  assert.equal(formatDateSpan('2025-12-25', '2026-12-25'), '2025-12-25 ~ 2026-12-25');
  assert.equal(formatAxisNumber(150.0), '150');
  assert.equal(formatAxisNumber(12.5), '12.5');
});

test('ETF domain UI files obey semantic-token and Simplified-Chinese rules', () => {
  const files = [
    'pages/EtfPage.tsx',
    'components/etf/EtfVerdictHero.tsx',
    'components/etf/EtfShareCharts.tsx',
    'components/etf/EtfPoolTable.tsx',
    'components/etf/EtfMethodologyFooter.tsx',
    'components/admin/EtfAdminPanel.tsx',
  ];
  const forbiddenPalette = /\b(bg-slate-|bg-gray-|bg-black|text-white|text-gray-|text-slate-)\d*/;
  const forbiddenBadges =
    />\s*(LIVE|OVERVIEW|DASHBOARD|LOADING|NO DATA|SYNC|RESET|BETA|STATUS|RETRY)\s*</i;

  for (const rel of files) {
    const src = fs.readFileSync(path.resolve(import.meta.dirname, '../src', rel), 'utf8');
    assert.equal(forbiddenPalette.test(src), false, `Hardcoded Tailwind color found in ${rel}`);
    assert.equal(forbiddenBadges.test(src), false, `Forbidden English badge found in ${rel}`);
  }
});
