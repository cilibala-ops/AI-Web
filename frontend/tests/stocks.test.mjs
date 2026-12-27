import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { percent, quarter, tone, usd } from '../src/components/stocks/shared.ts';
import {
  buildSensitivityMatrix,
  growthVerdict,
  solveReverseDCF,
} from '../src/components/stocks/xrayMath.ts';
import { parseCommand } from '../src/components/terminal/commands.ts';
import { api } from '../src/lib/api.ts';

const require = createRequire(import.meta.url);
const src = path.resolve(import.meta.dirname, '../src');
const manager = {
  cik: '0001067983',
  name: '巴菲特',
  fund: 'Berkshire Hathaway',
  reportDate: '2026-09-30',
  totalValueUSD: 285400000000,
  status: 'ok',
};
const overview = {
  managers: [manager, { ...manager, cik: '0001759760', name: '段永平' }],
  synced: 2,
  consensus: [
    {
      name: '苹果',
      ticker: 'AAPL',
      cusip: '037833100',
      holderCount: 2,
      totalValueUSD: 4500000,
      holders: [{ ...manager, weightPct: 12.31, action: 'ADD' }],
    },
  ],
};
const node = {
  name: '英伟达',
  symbol: 'usNVDA.OQ',
  tier: 'overseas',
  price: 125,
  change1d: 2,
  change5d: -1,
  change20d: 4,
};
const chain = {
  id: 'ai_compute',
  name: 'AI 算力与光通信链',
  verdict: '海内外共振走强',
  nodes: [
    node,
    { ...node, symbol: 'usAMD.OQ', name: 'AMD', tier: 'midstream' },
    { ...node, symbol: 'sh688041', name: '海光信息', tier: 'domestic' },
  ],
  edges: [
    { from: node.symbol, to: 'usAMD.OQ', relation: '加速卡竞争' },
    { from: 'usAMD.OQ', to: 'sh688041', relation: '国产处理器映射' },
  ],
};
const chains = {
  chains: [chain],
  updatedAt: '2026-12-25T00:00:00Z',
  historyAt: '2026-12-25T00:00:00Z',
};
const earnings = {
  updatedAt: chains.updatedAt,
  items: [
    {
      ...node,
      quarter: '2027-01 期',
      fiscalQuarter: '2027财年 Q4',
      windowStart: '2027-02-18',
      windowEnd: '2027-03-03',
      daysUntil: 54,
      sampleCount: 3,
      postEarningsAvgAbs: 4.5,
      volatility20d: 21,
      maxAbs1y: 12,
    },
  ],
};

function modules(tab = '13f', initial = overview, detail = null, params = {}, overrides = {}) {
  const cache = new Map();
  const mocks = {
    'react-router-dom': {
      useSearchParams: () => [new URLSearchParams({ tab, ...params }), () => {}],
    },
    theme: { useTheme: () => ({ themeId: 'wormhole' }), isWormholeTheme: () => true },
    api: {
      api: {
        ...api,
        readCachedStocks13FManager: () => detail,
        readCachedStocks13F: () => initial,
        readCachedStocksChains: () => chains,
        readCachedStocksEarnings: () => earnings,
        ...overrides,
      },
    },
  };
  function load(name) {
    if (cache.has(name)) return cache.get(name);
    const file = ['.ts', '.tsx'].map((ext) => name + ext).find(existsSync);
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    const exports = {};
    cache.set(name, exports);
    new Function('exports', 'require', outputText)(exports, (id) => {
      if (id.endsWith('.css')) return {};
      if (mocks[path.basename(id)]) return mocks[path.basename(id)];
      return id.startsWith('.') ? load(path.resolve(path.dirname(name), id)) : require(id);
    });
    return exports;
  }
  return (file) => load(path.resolve(src, file));
}

function render(tab, data) {
  const { StocksPage } = modules(tab, data)('pages/StocksPage');
  return renderToStaticMarkup(React.createElement(StocksPage));
}

test('stock formatters, terminal route and manager filters', () => {
  assert.equal(usd(285400000000), '$285.4B');
  assert.equal(usd(472572546), '$472.6M');
  assert.equal(percent(null), '—');
  assert.equal(percent(0), '0.00%');
  assert.equal(percent(2), '+2.00%');
  assert.equal(tone(-2), 'text-loss');
  assert.equal(quarter('2026-09-30'), '2026 Q3');
  assert.equal(parseCommand('open stocks').arg, 'stocks');
  const { filterHoldings } = modules()('components/stocks/Superinvestor13F');
  const rows = [
    { name: '苹果', issuer: 'APPLE INC', cusip: '037833100', ticker: 'AAPL', action: 'ADD' },
  ];
  for (const q of ['苹果', ' aapl ', '037833100', 'apple'])
    assert.deepEqual(filterHoldings(rows, 'ADD', q), rows);
  assert.deepEqual(filterHoldings(rows, 'TRIM', ''), []);
});

test('13F consensus and cold snapshots render on the server', () => {
  const html = render('13f');
  for (const text of [
    '个股研报',
    '大佬共识重仓榜',
    '单机构持仓透视',
    '巴菲特',
    'AAPL',
    '加仓',
    '12.31%',
    'wormhole-segmented-pill',
  ])
    assert.ok(html.includes(text), text);
  assert.match(html, /href="\/stocks\?tab=xray&amp;symbol=usAAPL"/);
  assert.match(render('13f', null), /季报同步中/);
  assert.match(
    render('bad', { managers: [{ status: 'pending' }], synced: 0, consensus: [] }),
    /季报同步中/
  );
});

test('manager detail renders filters, option badges and position weights', () => {
  const detail = {
    ...manager,
    priorDate: '2026-06-30',
    filingDate: '2026-11-14',
    exited: [],
    holdings: [
      {
        ticker: 'AAPL',
        name: '苹果',
        issuer: 'APPLE INC',
        cusip: '037833100',
        putCall: 'CALL',
        valueUSD: 125000,
        weightPct: 2.5,
        shares: 1000,
        shareChangePct: -10,
        splitAdjusted: true,
        avgEstPrice: 125,
        action: 'TRIM',
      },
    ],
  };
  const { ManagerDetail } = modules('13f', overview, detail)('components/stocks/Superinvestor13F');
  const html = renderToStaticMarkup(React.createElement(ManagerDetail, { manager }));
  assert.match(html, /href="\/stocks\?tab=xray&amp;symbol=usAAPL"/);
  for (const text of [
    '已清仓',
    '新建仓',
    '看涨期权',
    '$125.00',
    '2.50%',
    '-10.00%',
    '已除权',
    '搜索持仓',
  ])
    assert.ok(html.includes(text), text);
});

test('chain renders paths, node detail and historical earnings metrics', () => {
  const html = render('chain');
  for (const text of [
    '跨市场产业链传导地图',
    '海内外共振走强',
    '加速卡竞争',
    '核心财报日历',
    '54 天后',
    '4.50%',
    '2027-01 期',
    '公司原财年口径：2027财年 Q4',
    'sh688041'.slice(2),
  ])
    assert.ok(html.includes(text), text);
  assert.match(html, /href="\/stocks\?tab=xray&amp;symbol=usNVDA\.OQ"/);
  assert.match(html, /<path d="M240,.* C308,/);
  const { connectedPath } = modules()('components/stocks/SupplyChainMap');
  assert.deepEqual([...connectedPath(chain, node.symbol)], [node.symbol, 'usAMD.OQ', 'sh688041']);
});

test('stocks API coalesces prefetch, encodes CIK and replaces the chain snapshot on refresh', async (t) => {
  const paths = [];
  const updated = { ...chains, updatedAt: '2026-12-26T01:00:00Z' };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    paths.push([options.method ?? 'GET', url]);
    if (url.endsWith('refresh')) return Response.json({ dashboard: updated, executed: true });
    if (url.endsWith('chains')) return Response.json(chains);
    if (url.endsWith('earnings')) return Response.json(earnings);
    if (url.endsWith('13f')) return Response.json(overview);
    return Response.json({ ...manager, holdings: [], exited: [] });
  });
  await Promise.all([
    api.prefetchStocks13F(),
    api.getStocks13F(),
    api.prefetchStocksChains(),
    api.getStocksChains(),
  ]);
  assert.deepEqual(api.readCachedStocks13F(), overview);
  await api.getStocks13FManager('1/2');
  await api.getStocksEarnings();
  await api.refreshStocksChainsLive();
  assert.deepEqual(await api.getStocksChains(), updated);
  assert.deepEqual(paths, [
    ['GET', '/api/stocks/13f'],
    ['GET', '/api/stocks/chains'],
    ['GET', '/api/stocks/13f/1%2F2'],
    ['GET', '/api/stocks/earnings'],
    ['POST', '/api/stocks/chains/refresh'],
  ]);
});

test('reverse DCF discounts earnings plus terminal value and handles losses', () => {
  for (const growth of [-15, 0, 9, 23.5]) {
    const pv = Array.from({ length: 10 }, (_, i) => 100 * ((100 + growth) / 109) ** (i + 1));
    const cap = pv.reduce((a, b) => a + b) + pv[9] * 15;
    assert.ok(Math.abs(solveReverseDCF(cap, 100) - growth) < 1e-7);
  }
  const matrix = buildSensitivityMatrix(2500, 100);
  assert.deepEqual(
    matrix.map((row) => row.length),
    [3, 3, 3]
  );
  assert.ok(Math.abs(matrix[1][1] - 9) < 1e-7);
  assert.ok(matrix[0][1] < matrix[2][1] && matrix[1][0] > matrix[1][2]);
  for (const earnings of [-5, 0, null, NaN]) assert.equal(solveReverseDCF(2500, earnings), null);
  assert.ok(
    buildSensitivityMatrix(2500, -5)
      .flat()
      .every((x) => x === null)
  );
  assert.match(growthVerdict(null, null), /暂不能/);
  assert.match(growthVerdict(20, 5), /高出历史 15.0 个百分点/);
  assert.match(growthVerdict(5, 12), /低于历史 7.0 个百分点/);
  assert.match(growthVerdict(12, 9), /延续过去/);
});

const quarterly = {
  basis: 'single',
  basisLabel: '单季口径',
  latestLabel: '2026-10',
  latestDate: '2026-10-25',
  tag: '企稳回暖',
  status: 'green',
  summary: '利润同比恢复增长。',
  cards: ['卖货增速', '赚钱增速', '近期节奏', '赚钱效率'].map((title) => ({
    title,
    subtitle: '本期',
    value: '+3.8%',
    detail: '同比增长',
    status: 'green',
  })),
  reports: [
    {
      date: '2026-07-26',
      label: '26-07',
      reportName: '2026-07',
      fiscalLabel: '2027财年 Q2',
      periodType: 'single',
      revenue: 2e9,
      profit: -1e8,
      revenueYoY: null,
      profitYoY: -8,
      grossMargin: null,
      netMargin: -5,
    },
    {
      date: '2026-10-25',
      label: '26-10',
      reportName: '2026-10',
      fiscalLabel: '2027财年 Q3',
      periodType: 'single',
      revenue: 3e9,
      profit: 6e8,
      revenueYoY: 3,
      profitYoY: 3.8,
      grossMargin: null,
      netMargin: 20,
    },
  ],
};
const xray = {
  symbol: 'usNVDA.OQ',
  market: 'us',
  name: '英伟达',
  fetchedAt: '2026-12-26T00:00:00Z',
  healthScore: 90,
  healthGrade: '优等白马',
  drawdown52w: -8,
  quarterly: { ...quarterly, reports: [], cards: [], status: 'na', tag: '暂无数据' },
  quote: { price: 25, changePct: 1.3, marketCapYi: 250, peTtm: 25, pb: 5 },
  reports: [2023, 2024, 2025].map((year) => ({
    date: year + '-12-31',
    revenue: 3e9,
    profit: year === 2023 ? -1e8 : 1e9,
    revenueYoY: 20,
    profitYoY: 10,
    grossMargin: 60,
    netMargin: 30,
    roe: 20,
    debtRatio: 40,
  })),
  healthChecks: Array.from({ length: 10 }, (_, i) => ({
    title: '指标' + i,
    status: 'green',
    verdict: '良好',
  })),
  dcf: { marketCap: 250e8, baseEarnings: 1e9, histCagr: 10, currency: 'USD' },
  band: {
    pePct: 42,
    peMin: 10,
    peMedian: 25,
    peMax: 55,
    points: [1, 2, 3].map((i) => ({
      date: '2026-01-0' + i,
      price: 21 + i,
      pe: 21 + i,
      p20: 15,
      p50: 25,
      p80: 35,
    })),
  },
};

function renderXRay(params, overrides) {
  const { StocksPage } = modules('xray', overview, null, params, overrides)('pages/StocksPage');
  return renderToStaticMarkup(React.createElement(StocksPage));
}

test('stock analysis SSR reads deep links, draws all panels and degrades on losses', () => {
  const html = renderXRay(
    { symbol: 'NVDA' },
    { readCachedStockXRay: (s) => (s === 'NVDA' ? xray : null) }
  );
  for (const label of [
    '个股 X 光机',
    '单股 X 光体检',
    '优等白马',
    '42% 分位',
    '多年财报趋势',
    '营收与净利润',
    '近 3 年估值河流图',
    '隐含未来 10 年年化增速',
    '反向 DCF',
    '敏感性分析',
    '+9.00%',
    '折现率 WACC',
  ]) {
    assert.ok(html.includes(label), label);
  }
  assert.equal(html.match(/class="xr-light"/g).length, 10);
  assert.equal(html.match(/type="range"/g).length, 2);
  assert.equal(html.match(/class="xr-plot"/g).length, 3);
  assert.match(html, /个股 X 光体检目录（当前 1\/6）/);
  assert.match(html, /暂无该标的的近期季报数据/);
  const loss = renderXRay(
    {},
    {
      readCachedStockXRay: () => ({
        ...xray,
        dcf: { ...xray.dcf, baseEarnings: null },
        band: { points: [], pePct: null },
      }),
    }
  );
  assert.match(loss, /暂不能反推增速/);
  assert.match(loss, /历史行情不足/);
  assert.doesNotMatch(html + loss, /NaN|Infinity/);
});

test('quarterly tracker renders between annual sections, with signed growth and sparse reports', () => {
  const render = (reports) =>
    renderXRay(
      {},
      { readCachedStockXRay: () => ({ ...xray, quarterly: { ...quarterly, reports } }) }
    );
  const html = render(quarterly.reports);
  assert.match(html, /10 项财务排雷.*近期业绩追踪.*多年财报趋势/s);
  assert.equal(html.match(/class="xr-light xr-qcard"/g).length, 4);
  for (const text of [
    '最新截至 2026-10-25 · 单季口径',
    '公司口径 2027财年 Q3',
    '企稳回暖',
    '横轴按报告期末自然年月统一展示',
    '上方体检总分会自动下调预警',
    '26-07',
    '26-10',
    '截至 2026-10-25（2027财年 Q3） · 营收 30.00 亿 USD',
    '按报告期末自然年 · 最新截至',
    'var(--loss)">-8.0%',
    'var(--gain)">+3.8%',
    'aria-pressed="true">增速走势',
    '营收同比与利润同比走势',
    'stroke-dasharray="6 4"',
    '>0%</text>',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<title>/);
  assert.ok(html.includes('class="stock-tip"'));
  const single = render(quarterly.reports.slice(-1));
  assert.match(single, /目前只有一期数据/);
  assert.doesNotMatch(single, /切换近期走势/);
  assert.doesNotMatch(html + single, /NaN|Infinity/);
});

test('quarterly chart hover renders instant frosted tooltip with fiscal badge', (t) => {
  const { AnnualCharts, QuarterlyCharts } = modules()('components/stocks/XRayCharts');
  const useState = React.useState;
  let call = 0;
  t.mock.method(React, 'useState', (initial) => {
    call++;
    return useState(call === 1 ? initial : 1);
  });
  const html = renderToStaticMarkup(
    React.createElement(QuarterlyCharts, { quarterly, currency: 'USD' })
  );
  for (const text of [
    'class="xr-chart-tooltip"',
    '截至 2026-10-25',
    '公司口径 2027财年 Q3',
    '30.00 亿 USD',
    '+3.80%',
  ])
    assert.ok(html.includes(text), text);
  const [qBarSvg, qLineSvg] = html.match(/<svg[\s\S]*?<\/svg>/g);
  assert.doesNotMatch(qBarSvg, /stroke-dasharray="3 3"/);
  assert.match(qBarSvg, /opacity="0\.55"/);
  assert.match(qLineSvg, /stroke-dasharray="3 3"/);
  assert.doesNotMatch(html, /<title>|NaN|Infinity/);

  const annualHtml = renderToStaticMarkup(
    React.createElement(AnnualCharts, { reports: xray.reports, currency: 'USD' })
  );
  const [aBarSvg, aLineSvg] = annualHtml.match(/<svg[\s\S]*?<\/svg>/g);
  assert.doesNotMatch(aBarSvg, /stroke-dasharray="3 3"/);
  assert.match(aBarSvg, /opacity="0\.55"/);
  assert.match(aLineSvg, /stroke-dasharray="3 3"/);
});

test('efficiency view hides missing gross margins and shows latest net margin', (t) => {
  const { QuarterlyCharts } = modules()('components/stocks/XRayCharts');
  const useState = React.useState;
  t.mock.method(React, 'useState', () => useState(true));
  const html = renderToStaticMarkup(
    React.createElement(QuarterlyCharts, { quarterly, currency: 'HKD' })
  );
  assert.match(html, /aria-pressed="true">赚钱效率/);
  assert.match(html, /最新净利率.*20\.00%/);
  assert.doesNotMatch(html, /毛利率|NaN|Infinity/);
});

test('peer SSR shows ordered peers, presets and direction-aware highlights', () => {
  const first = { ...xray, quarterly };
  const other = {
    ...xray,
    quarterly: {
      ...quarterly,
      reports: [
        ...quarterly.reports.slice(0, -1),
        {
          ...quarterly.reports[quarterly.reports.length - 1],
          revenueYoY: 18.5,
          profitYoY: -12.4,
        },
      ],
    },
    symbol: 'usAMD.OQ',
    name: '超威半导体',
    healthScore: 70,
    quote: { ...xray.quote, peTtm: 20 },
  };
  const html = renderXRay(
    { peers: 'usNVDA.OQ,usAMD.OQ' },
    {
      readCachedStockComparison: (keys) => {
        assert.deepEqual(keys, [first.symbol, other.symbol]);
        return [first, other];
      },
    }
  );
  for (const label of [
    '同行横评',
    '腾讯 vs 阿里',
    '茅台 vs 五粮液',
    '宁德时代 vs 比亚迪',
    '英伟达 vs 超威',
    '超威半导体',
    '资产负债率',
    '营收增速',
    '利润增速',
    '体检得分',
  ])
    assert.ok(html.includes(label), label);
  const latestQuarterlyName = quarterly.reports[quarterly.reports.length - 1].reportName;
  assert.match(html, /title="usNVDA\.OQ" aria-label="移除 英伟达">英伟达<svg/);
  assert.match(html, /title="usAMD\.OQ" aria-label="移除 超威半导体">超威半导体<svg/);
  assert.match(html, /data-best="true"><span class="xr-peer-val">20\.00<\/span><svg/);
  assert.match(html, /data-best="true"><span class="xr-peer-val">90<\/span><svg/);
  assert.match(
    html,
    /最新季营收同比<span[^>]*>↑<\/span>.*data-best="false"><span class="xr-peer-val">\+3\.00%<\/span><svg.*data-best="true"><span class="xr-peer-val">\+18\.50%<\/span><svg/s
  );
  assert.match(
    html,
    new RegExp(
      `最新季利润同比<span[^>]*>↑<\\/span>.*data-best="true"><span class="xr-peer-val">\\+3\\.80%<\\/span><svg.*${latestQuarterlyName} · 单季口径.*data-best="false"><span class="xr-peer-val">-12\\.40%<\\/span><svg`,
      's'
    )
  );
  assert.doesNotMatch(html, /NaN|Infinity/);

  // 仅有一只标的有季报数据时，最新季同比不触发误高亮
  const partialQuarterly = renderXRay(
    { peers: 'usNVDA.OQ,usAMD.OQ' },
    { readCachedStockComparison: () => [xray, other] }
  );
  assert.match(
    partialQuarterly,
    /最新季营收同比<span[^>]*>↑<\/span>.*data-best="false"><span class="xr-peer-val">—<\/span>.*data-best="false"><span class="xr-peer-val">\+18\.50%<\/span><svg/s
  );

  // 预设股在缓存未就绪时仍优先显示中文名，未知冷门股优先取缓存名并可安全兜底原始代码
  const uncached = renderXRay(
    { peers: 'usNVDA.OQ,usMSFT.OQ,sz000858' },
    {
      readCachedStockComparison: () => null,
      readCachedStockXRay: (s) => (s === 'usMSFT.OQ' ? { ...xray, symbol: s, name: '微软' } : null),
    }
  );
  assert.match(uncached, /title="usNVDA\.OQ" aria-label="移除 英伟达">英伟达<svg/);
  assert.match(uncached, /title="usMSFT\.OQ" aria-label="移除 微软">微软<svg/);
  assert.match(uncached, /title="sz000858" aria-label="移除 五粮液">五粮液<svg/);

  const fallback = renderXRay(
    { peers: 'usXYZ.OQ' },
    { readCachedStockComparison: () => null, readCachedStockXRay: () => null }
  );
  assert.match(fallback, /title="usXYZ\.OQ" aria-label="移除 usXYZ\.OQ">usXYZ\.OQ<svg/);
});

test('chain skips fund links and radar exposes Chinese health links without a router', () => {
  const fund = { ...node, symbol: 'sh518880', name: '黄金ETF' };
  const { SupplyChainMap } = modules(
    'chain',
    overview,
    null,
    {},
    {
      readCachedStocksChains: () => ({
        ...chains,
        chains: [{ ...chain, nodes: [fund], edges: [] }],
      }),
    }
  )('components/stocks/SupplyChainMap');
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(SupplyChainMap)), /symbol=sh518880/);
  const { HeatDetail } = modules()('components/radar/MarketSentimentSection');
  for (const [market, symbol] of [
    ['industries', 'sh600120'],
    ['hkTech', 'hk00700'],
    ['usMega', 'usNVDA.OQ'],
  ]) {
    const item = {
      code: market === 'industries' ? 'pt000' : symbol,
      name: '样本',
      leaderCode: 'sh600120',
      leaderName: '浙江东方',
      totalCount: 18,
      upCount: 12,
      price: 2,
      chg: 1,
    };
    const html = renderToStaticMarkup(React.createElement(HeatDetail, { item, market }));
    assert.ok(html.includes(`href="/stocks?tab=xray&amp;symbol=${symbol}">深度体检</a>`));
  }
});

test('legacy X-Ray data is not cached for single or mixed peer results', async (t) => {
  const legacy = { ...xray, quarterly: undefined };
  t.mock.method(globalThis, 'fetch', async (url) =>
    Response.json(url.includes('xray?') ? legacy : [xray, legacy])
  );
  await api.getStockXRay('AAPL');
  await api.compareStocks(['NVDA', 'AAPL']);
  assert.equal(api.readCachedStockXRay('AAPL'), null);
  assert.equal(api.readCachedStockComparison(['NVDA', 'AAPL']), null);
});

test('stock lookup clients encode queries and comparison symbols', async (t) => {
  const paths = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    paths.push(url);
    return Response.json(url.includes('xray?') ? xray : [xray]);
  });
  await api.searchStocks('茅&台');
  await api.getStockXRay('usNVDA.OQ');
  await api.compareStocks(['usNVDA.OQ', 'usAMD.OQ']);
  assert.deepEqual(paths, [
    '/api/stocks/search?q=' + encodeURIComponent('茅&台'),
    '/api/stocks/xray?symbol=usNVDA.OQ',
    '/api/stocks/compare?symbols=usNVDA.OQ%2CusAMD.OQ',
  ]);
});

test('admin stock and training clients encode routes and invalidate public snapshots', async (t) => {
  const admin = [];
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.startsWith('/api/admin/')) {
      admin.push([options.method ?? 'GET', url, options.body]);
      if (!options.method) assert.equal(options.cache, 'no-store');
      return Response.json({ deleted: 1, status: 'ok' });
    }
    if (url.endsWith('/kline/stats')) return Response.json({ synced: ++reads, total: 36 });
    if (url.endsWith('/13f')) return Response.json(overview);
    if (url.endsWith('/chains')) return Response.json(chains);
    if (url.endsWith('/earnings')) return Response.json(earnings);
    if (url.includes('/xray?')) return Response.json(xray);
    if (url.includes('/compare?')) return Response.json([xray]);
    return Response.json({ ...manager, holdings: [], exited: [] });
  });
  const peers = ['NVDA', 'usAMD.OQ'];
  function snapshots() {
    return [
      api.readCachedStocks13F(),
      api.readCachedStocks13FManager(manager.cik),
      api.readCachedStocksChains(),
      api.readCachedStocksEarnings(),
      api.readCachedStockXRay('NVDA'),
      api.readCachedStockComparison(peers),
    ];
  }
  await api.adminGetStocksOverview();
  for (const mutate of [
    () => api.adminSyncStocks('chains'),
    () => api.adminDeleteXRayCache('A/B &中'),
    () => api.adminDeleteXRayCache(),
  ]) {
    await Promise.all([
      api.getStocks13F(),
      api.getStocks13FManager(manager.cik),
      api.getStocksChains(),
      api.getStocksEarnings(),
      api.getStockXRay('NVDA'),
      api.compareStocks(peers),
    ]);
    assert.ok(snapshots().every(Boolean));
    const pending = mutate();
    assert.ok(snapshots().every((value) => value === null));
    await pending;
    assert.ok(snapshots().every((value) => value === null));
  }
  await api.adminGetKlineOverview('us', 25);
  await api.adminGetKlineOverview();
  assert.equal((await api.getKlineStats(true)).synced, 1);
  await api.adminSyncKline();
  assert.equal((await api.getKlineStats()).synced, 2);
  await api.adminDeleteKlineEntry(42);
  await api.adminClearKlineBoard();
  assert.deepEqual(admin, [
    ['GET', '/api/admin/stocks', undefined],
    ['POST', '/api/admin/stocks/sync', '{"scope":"chains"}'],
    ['DELETE', '/api/admin/stocks/xray-cache/A%2FB%20%26%E4%B8%AD', undefined],
    ['DELETE', '/api/admin/stocks/xray-cache', undefined],
    ['GET', '/api/admin/kline?market=us&limit=25', undefined],
    ['GET', '/api/admin/kline?market=all&limit=100', undefined],
    ['POST', '/api/admin/kline/sync', undefined],
    ['DELETE', '/api/admin/kline/leaderboard/42', undefined],
    ['DELETE', '/api/admin/kline/leaderboard', undefined],
  ]);
});

test('partially failed admin sync drops public data fetched during the batch', async (t) => {
  let finish;
  t.mock.method(globalThis, 'fetch', (url) =>
    url.endsWith('/sync')
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(Response.json(overview))
  );
  const sync = api.adminSyncStocks();
  await api.getStocks13F();
  assert.deepEqual(api.readCachedStocks13F(), overview);
  finish(Response.json({ error: '部分失败' }, { status: 502 }));
  await assert.rejects(sync, /部分失败/);
  assert.equal(api.readCachedStocks13F(), null);
});

test('stock admin follows radar and renders all three operational sections on the server', () => {
  const load = modules();
  const { ADMIN_TABS, isAdminTab } = load('components/admin/AdminSidebar');
  const tab = ADMIN_TABS[ADMIN_TABS.findIndex((item) => item.id === 'radar') + 1];
  assert.equal(tab.id, 'stocks');
  assert.equal(tab.group, 'operations');
  assert.equal(tab.title, '个股研报与训练管理');
  assert.ok(isAdminTab('stocks') && tab.icon);
  const { StocksAdminPanel } = load('components/admin/StocksAdminPanel');
  const renderPanel = () =>
    renderToStaticMarkup(React.createElement(StocksAdminPanel, { showToast() {} }));
  const shell = renderPanel();
  for (const text of [
    '个股与训练管理',
    '13F 已同步机构',
    '13F 季报与产业链同步中心',
    '同步全部',
    '仅同步 13F',
    '仅同步产业链与财报',
    '个股 X 光机缓存管理',
    '清空全部缓存',
    '搜索代码或名称',
    'K 线盲测题库与战绩榜审核',
    '立即同步题库',
    '全部市场',
    '搜索昵称',
    '超额 Alpha',
    '清空全部榜单',
  ])
    assert.ok(shell.includes(text), text);
  assert.equal(shell.match(/<table /g).length, 3);
  assert.doesNotMatch(shell, /NaN|Invalid Date|确认清空/);
});

test('populated admin SSR shows stale 13F errors, cache keys, all-market counts and fractional returns', (t) => {
  const { StocksAdminPanel } = modules()('components/admin/StocksAdminPanel');
  const snapshots = [
    {
      managers: [
        {
          ...manager,
          status: 'error',
          errorMsg: 'SEC offline',
          holdingCount: 3,
          style: '价值投资',
        },
      ],
      chainCount: 4,
      earningsCount: 16,
      chainsUpdatedAt: chains.updatedAt,
      earningsUpdatedAt: earnings.updatedAt,
      xrayCache: {
        count: 105,
        capacity: 500,
        ttlHours: 12,
        items: [{ ...xray, symbol: 'usNVDA' }],
      },
    },
    {
      stats: { synced: 35, total: 36, totalBars: 25000, latestDate: '2026-12-25' },
      syncing: true,
      entryCount: 123,
      entries: [
        {
          id: 7,
          rank: 1,
          nickname: '练习生',
          market: 'us',
          revealedName: '英伟达',
          revealedSymbol: 'usNVDA.OQ',
          alpha: 0.121,
          totalReturn: -0.035,
          createdAt: xray.fetchedAt,
          rounds: 60,
          periodLabel: '测试区间',
        },
      ],
    },
  ];
  // SSR skips effects. Seed just the two initially undefined overview states.
  const useState = React.useState;
  t.mock.method(React, 'useState', (initial) =>
    useState(initial === undefined ? snapshots.shift() : initial)
  );
  const html = renderToStaticMarkup(React.createElement(StocksAdminPanel, { showToast() {} }));
  for (const text of [
    '巴菲特',
    '异常',
    'SEC offline',
    '价值投资',
    '105 / 500',
    '12 小时 TTL · 上限 500 条 LRU',
    'usNVDA',
    '35 / 36',
    '全站榜单 123 条',
    '题库同步中',
    '练习生',
    '+12.10%',
    '-3.50%',
    '测试区间',
  ]) {
    assert.ok(html.includes(text), text);
  }
  assert.doesNotMatch(html, /NaN|Invalid Date|确认删除/);
});

test('ADR charts use statement currency and DCF can reprice annual or rolling profit', (t) => {
  const stock = {
    ...xray,
    quarterly,
    healthScore: 80,
    healthBaseScore: 90,
    healthPenalty: -10,
    healthGrade: '质地稳健',
    healthPenaltyNote: '最新季报出现亏损，总分已下调 10 分',
    dcf: {
      ...xray.dcf,
      reportCurrency: 'TWD',
      fxRate: 1 / 32.5,
      defaultWacc: 9.5,
      ttmEarnings: 1e9,
      annualEarnings: 5e8,
      basisLabel: '滚动四季度利润',
    },
  };
  const draw = () => renderXRay({ symbol: 'TSM' }, { readCachedStockXRay: () => stock });
  const html = draw();
  for (const text of [
    '总市值 · 亿 USD',
    '截至 2025-12-31 · 营收 30.00 亿 TWD',
    '截至 2026-10-25（2027财年 Q3） · 营收 30.00 亿 TWD',
    '基础 90 · 季报承压 -10',
    '最新季报出现亏损',
    '已按汇率从 TWD 折算为市值币种 USD',
    'aria-pressed="true">滚动四季度利润',
    'aria-pressed="false">最新年报利润',
    '10.00 亿 USD',
    '+9.50%',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /不改变上方年报|未调整汇率|NaN|Infinity/);
  const useState = React.useState;
  t.mock.method(React, 'useState', (initial) => useState(initial === false ? true : initial));
  const annual = draw();
  assert.match(annual, /aria-pressed="true">最新年报利润/);
  assert.ok(annual.includes('5.00 亿 USD'));
  assert.ok(annual.includes(percent(solveReverseDCF(stock.dcf.marketCap, 5e8, 9.5))));
  assert.ok(
    annual.includes(percent(buildSensitivityMatrix(stock.dcf.marketCap, 5e8, 9.5)[0][0], false))
  );
});

test('conviction ranking keeps original snapshot order and displays mean portfolio weights', (t) => {
  const first = { ...overview.consensus[0], avgWeightPct: 2.4, convictionScore: 42 };
  const second = {
    ...first,
    ticker: 'GOOGL',
    cusip: '02079K305',
    name: '谷歌 A/C',
    avgWeightPct: 15.6,
    convictionScore: 67,
  };
  const data = { ...overview, consensus: [first, second] };
  const byCount = render('13f', data);
  for (const text of ['按机构家数', '按真重仓共识', '平均仓位', '15.60%'])
    assert.ok(byCount.includes(text), text);
  assert.ok(byCount.indexOf('AAPL') < byCount.indexOf('GOOGL'));
  const useState = React.useState;
  t.mock.method(React, 'useState', (initial) => useState(initial === false ? true : initial));
  const weighted = render('13f', data);
  assert.match(weighted, /aria-pressed="true">按真重仓共识/);
  assert.ok(weighted.indexOf('GOOGL') < weighted.indexOf('AAPL'));
  assert.equal(data.consensus[0], first);
});

test('earnings readouts distinguish zero wins from unavailable comparisons', () => {
  const draw = (values) => {
    const { SupplyChainMap } = modules(
      'chain',
      overview,
      null,
      {},
      {
        readCachedStocksEarnings: () => ({
          ...earnings,
          items: [{ ...earnings.items[0], ...values }],
        }),
      }
    )('components/stocks/SupplyChainMap');
    return renderToStaticMarkup(React.createElement(SupplyChainMap));
  };
  const html = draw({ winCount: 0, jumpRatio: 3.21 });
  for (const text of ['2025 至 2026', '财报日波动倍数', '平时的 3.2 倍', '历史收涨', '0 / 3 次'])
    assert.ok(html.includes(text), text);
  for (const values of [{}, { sampleCount: 0, winCount: 0 }]) {
    const sparse = draw(values);
    assert.doesNotMatch(sparse, /undefined|NaN|Infinity|平时的|0 \/ 0 次/);
  }
});

test('13F consensus renders stacked mobile cards and wide-column desktop table', () => {
  const html = render('13f');
  assert.match(
    html,
    /class="stock-consensus-list divide-y divide-line-subtle overflow-hidden md:hidden"/
  );
  assert.match(html, /2 家机构/);
  assert.match(html, /class="stock-table hidden md:block"/);
  assert.match(html, /class="flex min-w-\[24rem\] flex-wrap gap-2"/);
});
