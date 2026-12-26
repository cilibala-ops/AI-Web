import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const srcRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../src');

function loadTsModule(absPath, overrides = {}, cache = new Map()) {
  if (cache.has(absPath)) return cache.get(absPath);
  const source = readFileSync(absPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const mod = { exports: {} };
  cache.set(absPath, mod.exports);
  vm.runInNewContext(outputText, {
    exports: mod.exports,
    module: mod,
    require(id) {
      if (id.endsWith('.css')) return {};
      if (overrides[id]) return overrides[id];
      if (id.startsWith('.')) {
        const base = path.resolve(path.dirname(absPath), id);
        for (const ext of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
          const candidate = base + ext;
          try {
            readFileSync(candidate);
            return loadTsModule(candidate, overrides, cache);
          } catch {
            // continue
          }
        }
      }
      return require(id);
    },
  });
  cache.set(absPath, mod.exports);
  return mod.exports;
}

const sampleDashboard = {
  meta: {
    title: '市场雷达',
    subtitle: '跨市场观测',
    disclaimer: '仅作研究参考',
  },
  modules: [
    { key: 'regime', title: '市场状态矩阵', subtitle: '牛熊震荡', enabled: true, sortOrder: 1 },
    { key: 'dual', title: '双动量低波轮动', subtitle: 'ETF 轮动', enabled: true, sortOrder: 2 },
    { key: 'ratio', title: '红利比价', subtitle: '风格温度计', enabled: true, sortOrder: 3 },
    { key: 'sg', title: '股债收益差', subtitle: '股债温度计', enabled: true, sortOrder: 4 },
    { key: 'div_channel', title: '红利通道', subtitle: '长期通道', enabled: true, sortOrder: 5 },
    { key: 'fed', title: '美联储利率周期', subtitle: 'FOMC', enabled: true, sortOrder: 6 },
    {
      key: 'sentiment',
      title: '市场情绪与板块热力图',
      subtitle: 'MA20 · MA60 · MA250 · Treemap',
      enabled: true,
      sortOrder: 7,
    },
  ],
  health: {
    regime: {
      key: 'regime',
      title: '市场状态矩阵',
      enabled: true,
      sortOrder: 1,
      dataDate: '2026-12-25',
      fetchedAt: '2026-12-25T07:00:00Z',
      status: 'ok',
      durationMs: 320,
    },
  },
  regime: {
    at: '2026-12-25',
    snapAt: '2026-12-25 15:00',
    rule: {
      maLong: 250,
      midMa: 60,
      slopeDays: 20,
      slopeUp: 0.3,
      slopeDn: -0.3,
      hiWindow: 250,
      bullDd: -10,
      bearDeepDd: -25,
      momDays: 60,
      momBear: -12,
      deepDd: -20,
      volShort: 20,
      volLong: 250,
      volRatio: 1.4,
    },
    bull: 1,
    range: 0,
    bear: 0,
    missing: [],
    markets: [
      {
        key: 'cnBk',
        group: 'A股',
        name: '银行板块',
        bench: '中证银行指数',
        code: '399986',
        sym: 'sz399986',
        tz: 'cn',
        src: 'tencent',
        at: '2026-12-25',
        from: '2022-01-01',
        n: 1200,
        prev: 8073.67,
        chg1: 0.5,
        close: 8114.22,
        ma250: 7402.11,
        ma60: 7913.45,
        gapMa250: 9.62,
        slope: 0.32,
        dd52: -1.91,
        up52: 22.3,
        hi52: 8272,
        lo52: 6634,
        mom60: 8.43,
        vol20: 11.25,
        vol250: 15.17,
        volRatio: 0.74,
        phase: '牛',
        verdict: '站上年线与60日线',
        stressHits: [],
        stressLevel: 0,
        realtime: false,
      },
    ],
  },
  dual: {
    at: '2026-12-25',
    snapAt: '2026-12-25 15:00',
    params: {
      pool: [],
      defenseCode: '515450',
      defenseName: '红利低波50ETF',
      cashCode: '511010',
      cashName: '国债ETF',
      cashMarket: 'sh',
      maFast: 20,
      maSlow: 60,
      slopeDays: 5,
      topN: 2,
      volWin: 15,
      switchThr: 0.15,
      minHoldBull: 5,
      minHoldBear: 10,
      minHoldMa: 60,
      cost: 0.0005,
      premLimit: 0.15,
      volTarget: 0.2,
      volWinBlend: 20,
      volFloor: 0.2,
    },
    holdCode: '515450',
    holdName: '红利低波50ETF',
    holdSince: '2026-10-09',
    targetCode: '515450',
    targetName: '红利低波50ETF',
    advice: {
      type: 'HOLD',
      to: '515450',
      name: '红利低波50ETF',
      text: '防守腿自身达标且为当前最优，继续持有',
    },
    rows: [
      {
        code: '159941',
        name: '纳指100ETF',
        qdii: true,
        close: 6.648,
        ma20: 6.336,
        ma60: 6.521,
        slope: 1.773,
        vol: 25.0,
        pass: false,
        rank: null,
        prem: 19.53,
        blocked: true,
      },
      {
        code: '515450',
        name: '红利低波50ETF',
        qdii: false,
        close: 2.008,
        ma20: 1.994,
        ma60: 1.948,
        slope: 0.167,
        vol: 8.3,
        pass: true,
        rank: 1,
        prem: null,
        blocked: false,
      },
    ],
    premDate: '2026-12-23',
    backtest: {
      from: '2020-06-29',
      to: '2026-12-25',
      days: 1578,
      total: 387.4,
      ann: 27.7,
      sharpe: 1.62,
      mdd: 11.4,
      calmar: 2.43,
      trades: 152,
      delays: 210,
    },
    blend: {
      volTarget: 0.2,
      volWin: 20,
      volFloor: 0.2,
      avgW: 0.966,
      curW: 1.0,
      cashCode: '511010',
      cashName: '国债ETF',
      total: 363.4,
      ann: 26.8,
      sharpe: 1.75,
      mdd: 10.3,
      calmar: 2.6,
      nav: [
        { d: '2020-06-29', v: 1 },
        { d: '2026-12-25', v: 4.634 },
      ],
    },
    account: {
      nLegs: 151,
      wins: 82,
      losses: 69,
      winRate: 54.3,
      avgLeg: 1.07,
      bestLeg: 24.97,
      worstLeg: -6.14,
    },
    liveLeg: {
      code: '515450',
      name: '红利低波50ETF',
      buyDate: '2026-10-09',
      buyPx: 1.878,
      sellPx: 2.008,
      ret: 6.85,
      dayRet: 0.33,
      holdDays: 55,
      open: true,
    },
    legs: [],
    trades: [],
    nav: [
      { d: '2020-06-29', v: 1 },
      { d: '2026-12-25', v: 4.874 },
    ],
  },
  ratio: {
    at: '2026-12-25',
    from: '2016-12-25',
    n: 2429,
    years: 10,
    legAName: '创业板指',
    legACode: '399006',
    legAVal: 2240.29,
    legBName: '中证红利',
    legBCode: '000922',
    legBVal: 5300.12,
    current: 0.4227,
    prev: 0.4221,
    chg: 0.0006,
    chgPct: 0.14,
    pct: 35.2,
    below: 855,
    chg20: -1.5,
    min250: 0.41,
    max250: 0.52,
    low: 0.36,
    lowDate: '2024-02-05',
    high: 0.88,
    highDate: '2021-07-22',
    buyPct: 70,
    sellPct: 40,
    buyLine: 0.62,
    sellLine: 0.45,
    zone: '卖出区',
    verdict: '红利相对成长偏贵',
    series: [
      { d: '2016-12-25', v: 0.5 },
      { d: '2026-12-25', v: 0.4227 },
    ],
  },
  sg: {
    at: '2026-12-23',
    from: '2007-12-28',
    totalDays: 4610,
    stockCode: 'H00300',
    stockName: '沪深300全收益',
    stockLast: 5100,
    stockChg: -0.68,
    bondCode: '930897',
    bondName: '二级债（非纯债基金）',
    bondLast: 2245,
    bondChg: -0.17,
    buyPct: 30,
    sellPct: 70,
    w10: {
      years: 10,
      points: 2430,
      from: '2016-12-23',
      to: '2026-12-23',
      sampleFrom: '2017-12-28',
      sampleSize: 2180,
      gainStock: 55.2,
      gainBond: 48.1,
      spread: 7.1,
      pct: 42.5,
      buyLine: -5.2,
      sellLine: 32.8,
      zone: '中间区',
      verdict: '收益差处于中间区',
      negDays: 510,
      negPct: 21.0,
      lastNeg: '2024-09-20',
      series: [
        { d: '2016-12-23', s: 100, b: 100 },
        { d: '2026-12-23', s: 155.2, b: 148.1 },
      ],
    },
  },
  divChannel: {
    code: 'H00922',
    name: '中证红利全收益指数',
    source: '中证指数官网',
    from: '2016-01-01',
    to: '2026-12-24',
    days: 2672,
    first: 5449.98,
    last: 12152.73,
    chg: 122.99,
    cagr: 7.58,
    channelCagr: 8.85,
    high: 12549.71,
    highAt: '2026-03-12',
    low: 4464.98,
    lowAt: '2016-01-28',
    avg: 8304.13,
    mdd: -27.08,
    insidePct: 86.6,
    sigma: 511.2,
    kSigma: 1.5,
    currentZ: 0.47,
    rows: [
      { d: '2016-01-01', c: 5450, m: 4695, u: 5462, l: 3928 },
      { d: '2026-12-24', c: 12153, m: 11913, u: 12680, l: 11146 },
    ],
  },
  fed: {
    at: '2026-12-24',
    from: '2008-12-16',
    rate: 4.0,
    upper: 4.25,
    range: '4.00%-4.25%',
    current: {
      type: '加息',
      status: '进行中',
      start: '2026-09-17',
      from: 3.5,
      to: 4.0,
      bps: 50,
      steps: 2,
      days: 98,
      since: 14,
      current: true,
      moves: [],
    },
    cycles: [],
    recentMoves: [
      { date: '2026-09-17', bp: 25, to: 3.75, upper: 4.0 },
      { date: '2026-12-10', bp: 25, to: 4.0, upper: 4.25, peak: true },
    ],
    span: '2026.09-2026.12',
    hikeCount: 2,
    hikeBps: 50,
    cutCount: 0,
    cutBps: 0,
    peakLower: 4.0,
    peakRange: '4.00%-4.25%',
    nextMeeting: '2027-01-27',
    nextMeetingDays: 33,
    effr: { date: '2026-12-23', rate: 4.14, targetFrom: 4.0, targetTo: 4.25, state: 'in' },
    noticeFreshDays: 21,
  },
  sentiment: {
    at: '2026-12-25',
    snapAt: '2026-12-25 15:05',
    overview: {
      score: 32,
      zone: '偏冷分歧',
      verdict: '权重护盘、中小盘承压',
      upCount: 1250,
      downCount: 3750,
      totalCount: 5000,
      upRatio: 25,
      limitUp: 27,
      limitDown: 35,
      strongUp: 110,
      deepDown: 174,
      medianChg: -0.655,
      hs300Chg: 0.32,
      divergence: -0.975,
      turnoverYi: 12845.23,
      ma20Pct: 33.33,
      ma60Pct: 50,
      ma250Pct: 56.67,
      breadthZone: '温和中性',
    },
    industries: [
      {
        code: 'pt01801790',
        name: '非银金融',
        group: '申万行业',
        chg: 0.82,
        chg5: 0.8,
        chg20: -2.99,
        turnoverYi: 263.1291,
        mktCapYi: 63591.17,
        netInflowYi: 5.45959,
        upCount: 46,
        totalCount: 78,
        leaderCode: 'sh600120',
        leaderName: '浙江东方',
        leaderChg: 9.91,
        weight: 263.1291,
      },
    ],
    hkTech: [
      { code: 'hk00700', name: '腾讯控股', group: '港股科技', chg: -1.4, price: 490, weight: 40 },
    ],
    usMega: [
      { code: 'usNVDA.OQ', name: '英伟达', group: '美股权重', chg: 2.5, price: 150, weight: 40 },
    ],
    breadthHistory: [
      { d: '2026-12-24', ma20: 40, ma60: 60, ma250: 63.33 },
      { d: '2026-12-25', ma20: 33.33, ma60: 50, ma250: 56.67 },
    ],
  },
  lastUpdated: '2026-12-25T07:00:00Z',
  cooldownRemaining: 0,
};

function renderRadar(dashboard) {
  const { RadarPage } = loadTsModule(path.join(srcRoot, 'pages/RadarPage.tsx'), {
    '../lib/api': {
      api: {
        getRadar: async () => dashboard,
        refreshRadarLive: async () => ({ dashboard, executed: true }),
      },
      readSWRCache: () => dashboard,
      writeSWRCache: () => {},
    },
    '../lib/theme': {
      useTheme: () => ({ themeId: 'obsidian' }),
      isWormholeTheme: (id) => id === 'wormhole' || id === 'wormhole-void',
    },
    '../components/layout/MotionPrimitives': {
      Skeleton: () => React.createElement('div'),
    },
  });
  const rawHtml = renderToStaticMarkup(React.createElement(RadarPage));
  const html = rawHtml.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

  return { rawHtml, html };
}

test('RadarPage renders all 7 market radar modules with key quantitative readouts in Chinese', () => {
  const { rawHtml, html } = renderRadar(sampleDashboard);
  assert.ok(html.includes('较长期中轨 +2.0%'));
  assert.ok(html.includes('±6.4% 等比宽度'));
  assert.ok(html.includes('分母采用价格指数'));
  assert.ok(html.includes('年化参考线待更新'));
  assert.ok(!html.includes('+7.10 百分点/年'));
  assert.ok(html.includes('市场雷达'));
  assert.ok(html.includes('跨市场宏观量化观测台'));
  assert.ok(html.includes('银行板块'));
  assert.ok(html.includes('红利低波50基金'));
  assert.ok(html.includes('维持持有'));
  assert.ok(html.includes('溢价超限'));
  assert.ok(html.includes('0.4227'));
  assert.ok(html.includes('沪深300全收益'));
  assert.ok(html.includes('中证红利全收益指数'));
  assert.ok(html.includes('4.00%-4.25%'));
  assert.ok(html.includes('2027-01-27'));
  for (const label of [
    '情绪宽度',
    '市场情绪与板块热力图',
    '综合情绪温度',
    '偏冷分歧',
    '25.00%',
    '下跌与平盘 3750',
    '权重护盘、中小盘承压',
    '-0.975 个百分点',
    '-0.655%',
    '12845.23',
    '涨停 27',
    '跌停 35',
    'A股申万行业',
    '港股科技',
    '美股权重',
    '按成交额',
    '按总市值',
    '非银金融',
    '浙江东方',
    '+9.91%',
    '主力净流入',
    '+5.46 亿元',
    '市场宽度',
    '20日均线',
    '60日均线',
    '年线',
    '33.33%',
    '56.67%',
    '冰点线',
    '过热线',
  ])
    assert.ok(html.includes(label), `missing ${label}`);
  assert.ok(!html.includes('快速定位'), 'old horizontal quick-jump bar should be removed');
  assert.ok(!html.includes('07 · '), 'decorative numeric eyebrow prefix should be removed');
  assert.ok(rawHtml.includes('雷达模块目录（当前 1/7）'));
  assert.ok(html.includes('跨市场状态'));
  assertChineseRadar(html);
});

function assertChineseRadar(html) {
  for (const forbidden of [
    'MACRO',
    'OBSERVATORY',
    'REGIME',
    'HOLD',
    'FOMC',
    'EFFR',
    '52W',
    'MA20',
    'MA60',
    'MA250',
    'ETF',
    'QDII',
    'Treemap',
    'NVDA',
    'sh600120',
    'NaN',
    'Infinity',
    'Sortino',
    'Z-score',
    'Pearson',
    'IRR',
    'H00922',
  ]) {
    assert.ok(
      !html.includes(forbidden),
      `expected no English token ${forbidden} in rendered RadarPage`
    );
  }
}

test('RadarPage shows compound bands, annual gaps, total returns and the locked holding', () => {
  const dash = structuredClone(sampleDashboard);
  Object.assign(dash.divChannel, { deviationPct: -4.23, bandWidthPct: 12.3, currentZ: -1.1 });
  Object.assign(dash.ratio, { legBCode: 'H00922', legBName: '中证红利全收益' });
  Object.assign(dash.sg.w10, {
    annStock: 4.49,
    annBond: 4.01,
    cumSpread: 7.1,
    spread: 0.48,
    buyLine: -0.27,
    sellLine: 2.34,
  });
  dash.sg.bondName = '债券ETF';
  dash.dual.targetName = '尚未换入的候选基金';
  dash.dual.targetCode = '518880';
  dash.dual.advice.text = '当前持仓仍在锁定期，继续持有红利低波50ETF';
  dash.dual.legs = null;
  dash.dual.trades = null;
  dash.sentiment.overview.strongUp = 473;
  const { html } = renderRadar(dash);
  for (const label of [
    '较长期中轨 -4.2%',
    '±12.3% 等比宽度',
    '对数复利回归通道',
    '分母采用全收益指数',
    '年化收益差 · 近 10 年',
    '+0.48 百分点/年',
    '买线 ≤ -0.27 · 卖线 ≥ 2.34 百分点/年',
    '累计收益差 +7.10 百分点',
    '+4.49%',
    '+4.01%',
    '债券基金',
    '趋势得分',
    '相差至少 5 个百分点',
    '仍在锁定期',
    '扣除国债基金的当日收益',
    '大涨 ≥5% · 473',
  ])
    assert.ok(html.includes(label), 'missing ' + label);
  assert.ok(!html.includes('尚未换入的候选基金'));
  assertChineseRadar(html);
});

test('RadarPage degrades cleanly when snapshots are still syncing', () => {
  const emptyDash = {
    ...sampleDashboard,
    regime: null,
    dual: null,
    ratio: null,
    sg: null,
    divChannel: null,
    fed: null,
    sentiment: null,
  };
  const { RadarPage } = loadTsModule(path.join(srcRoot, 'pages/RadarPage.tsx'), {
    '../lib/api': {
      api: { getRadar: async () => emptyDash },
      readSWRCache: () => emptyDash,
      writeSWRCache: () => {},
    },
    '../lib/theme': {
      useTheme: () => ({ themeId: 'wormhole' }),
      isWormholeTheme: (id) => id === 'wormhole' || id === 'wormhole-void',
    },
    '../components/layout/MotionPrimitives': {
      Skeleton: () => React.createElement('div'),
    },
  });
  const rawHtml = renderToStaticMarkup(React.createElement(RadarPage));
  const html = rawHtml.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(html.includes('正在等待市场状态雷达首次同步数据'));
  assert.ok(html.includes('正在等待美联储利率周期数据同步'));
  assert.ok(html.includes('正在等待市场情绪与板块热力图数据同步'));
});

const { computeTreemap } = loadTsModule(path.join(srcRoot, 'components/radar/treemapLayout.ts'));

test('treemap handles empty and invalid weights, zero extents and a single tile', () => {
  const one = { weight: 1, code: 'one' };
  const ignored = [0, -1, Infinity, NaN].map((weight) => ({ weight }));
  for (const items of [[], ignored]) assert.equal(computeTreemap(items, 10, 20).length, 0);
  for (const [w, h] of [
    [0, 1],
    [1, 0],
    [-1, 5],
    [5, Infinity],
  ]) {
    assert.equal(computeTreemap([one], w, h).length, 0);
  }
  const tiles = computeTreemap([...ignored, one], 320, 180);
  assert.equal(tiles.length, 1);
  assert.deepEqual({ ...tiles[0] }, { x: 0, y: 0, width: 320, height: 180, item: one });
});

test('treemap preserves 31 industry areas without overlap or overflow at phone and desktop sizes', () => {
  const items = Object.freeze(
    Array.from({ length: 31 }, (_, i) => Object.freeze({ weight: 0.25 + ((i * 17) % 31), id: i }))
  );
  const sum = items.reduce((s, item) => s + item.weight, 0);
  for (const [w, h] of [
    [320, 460],
    [840, 398],
    [1147.5, 380.5],
    [400, 400],
  ]) {
    const tiles = computeTreemap(items, w, h);
    assert.equal(new Set(tiles.map((t) => t.item.id)).size, 31);
    for (const [i, a] of tiles.entries()) {
      assert.ok(a.width > 0 && a.height > 0 && a.x >= 0 && a.y >= 0);
      assert.ok(a.x + a.width <= w + 1e-9 && a.y + a.height <= h + 1e-9);
      assert.ok(Math.abs((a.width * a.height) / (w * h) - a.item.weight / sum) < 1e-10);
      for (const b of tiles.slice(0, i)) {
        assert.ok(
          a.x + a.width <= b.x + 1e-9 ||
            b.x + b.width <= a.x + 1e-9 ||
            a.y + a.height <= b.y + 1e-9 ||
            b.y + b.height <= a.y + 1e-9
        );
      }
    }
  }
  for (const t of computeTreemap(
    items.map(() => ({ weight: 1 })),
    840,
    398
  )) {
    assert.ok(Math.max(t.width / t.height, t.height / t.width) < 2.5);
  }
});

const { computeScrollProgress, pickEnabledModuleKey, resolveActiveRadarModule } = loadTsModule(
  path.join(srcRoot, 'components/radar/radarToc.ts')
);

test('resolveActiveRadarModule tracks viewport position and bottom edge accurately', () => {
  const samples = [
    { key: 'regime', top: 280 },
    { key: 'dual', top: 960 },
    { key: 'ratio', top: 1700 },
    { key: 'sentiment', top: 2400 },
  ];
  assert.equal(resolveActiveRadarModule([]), '');
  assert.equal(resolveActiveRadarModule(samples, { triggerOffset: 148 }), 'regime');
  assert.equal(
    resolveActiveRadarModule(
      [
        { key: 'regime', top: -420 },
        { key: 'dual', top: 120 },
        { key: 'ratio', top: 820 },
      ],
      { triggerOffset: 148 }
    ),
    'dual'
  );
  assert.equal(
    resolveActiveRadarModule(
      [
        { key: 'regime', top: -1800 },
        { key: 'dual', top: -900 },
        { key: 'ratio', top: -240 },
        { key: 'div_channel', top: 190 },
        { key: 'fed', top: 880 },
      ],
      { triggerOffset: 200 }
    ),
    'div_channel'
  );
  assert.equal(
    resolveActiveRadarModule(
      [
        { key: 'regime', top: -1800 },
        { key: 'dual', top: -900 },
        { key: 'ratio', top: 180 },
        { key: 'sentiment', top: 640 },
      ],
      { triggerOffset: 148, atBottom: true }
    ),
    'sentiment'
  );
});

test('computeScrollProgress clamps cleanly and handles non-scrollable pages', () => {
  assert.equal(computeScrollProgress(0, 900, 900), 0);
  assert.equal(computeScrollProgress(0, 900, 600), 0);
  assert.equal(computeScrollProgress(500, 900, 2900), 25);
  assert.equal(computeScrollProgress(2500, 900, 2900), 100);
  assert.equal(computeScrollProgress(-100, 900, 2900), 0);
});

test('pickEnabledModuleKey resolves preferred KPI jump target with fallback', () => {
  const enabled = [{ key: 'regime' }, { key: 'sg' }, { key: 'fed' }];
  assert.equal(pickEnabledModuleKey(enabled, ['regime']), 'regime');
  assert.equal(pickEnabledModuleKey(enabled, ['ratio', 'sg']), 'sg');
  assert.equal(pickEnabledModuleKey(enabled, ['dual']), null);
  assert.equal(pickEnabledModuleKey([], ['regime']), null);
});
