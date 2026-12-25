import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { api } from '../src/lib/api.ts';
import { usd, quarter, percent, tone } from '../src/components/stocks/shared.ts';
import { parseCommand } from '../src/components/terminal/commands.ts';

const require = createRequire(import.meta.url);
const src = path.resolve(import.meta.dirname, '../src');
const manager = { cik: '0001067983', name: '巴菲特', fund: 'Berkshire Hathaway', reportDate: '2026-09-30', totalValueUSD: 285400000000, status: 'ok' };
const overview = {
  managers: [manager, { ...manager, cik: '0001759760', name: '段永平' }],
  synced: 2,
  consensus: [{ name: '苹果', ticker: 'AAPL', cusip: '037833100', holderCount: 2, totalValueUSD: 4500000,
    holders: [{ ...manager, weightPct: 12.31, action: 'ADD' }] }],
};
const node = { name: '英伟达', symbol: 'usNVDA.OQ', tier: 'overseas', price: 125, change1d: 2, change5d: -1, change20d: 4 };
const chain = {
  id: 'ai_compute', name: 'AI 算力与光通信链', verdict: '海内外共振走强',
  nodes: [node, { ...node, symbol: 'usAMD.OQ', name: 'AMD', tier: 'midstream' },
    { ...node, symbol: 'sh688041', name: '海光信息', tier: 'domestic' }],
  edges: [{ from: node.symbol, to: 'usAMD.OQ', relation: '加速卡竞争' },
    { from: 'usAMD.OQ', to: 'sh688041', relation: '国产处理器映射' }],
};
const chains = { chains: [chain], updatedAt: '2026-12-25T00:00:00Z', historyAt: '2026-12-25T00:00:00Z' };
const earnings = { updatedAt: chains.updatedAt, items: [{ ...node, quarter: 'FY2027 Q4',
  windowStart: '2027-02-18', windowEnd: '2027-03-03', daysUntil: 54, sampleCount: 3,
  postEarningsAvgAbs: 4.5, volatility20d: 21, maxAbs1y: 12 }] };

function modules(tab = '13f', initial = overview, detail = null) {
  const cache = new Map();
  const mocks = {
    'react-router-dom': { useSearchParams: () => [new URLSearchParams({ tab }), () => {}] },
    theme: { useTheme: () => ({ themeId: 'wormhole' }), isWormholeTheme: () => true },
    api: { api: { ...api, readCachedStocks13FManager: () => detail, readCachedStocks13F: () => initial, readCachedStocksChains: () => chains, readCachedStocksEarnings: () => earnings } },
  };
  function load(name) {
    if (cache.has(name)) return cache.get(name);
    const file = ['.ts', '.tsx'].map(ext => name + ext).find(existsSync);
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    } });
    const exports = {};
    cache.set(name, exports);
    new Function('exports', 'require', outputText)(exports, id => {
      if (id.endsWith('.css')) return {};
      if (mocks[path.basename(id)]) return mocks[path.basename(id)];
      return id.startsWith('.') ? load(path.resolve(path.dirname(name), id)) : require(id);
    });
    return exports;
  }
  return file => load(path.resolve(src, file));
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
  const rows = [{ name: '苹果', issuer: 'APPLE INC', cusip: '037833100', ticker: 'AAPL', action: 'ADD' }];
  for (const q of ['苹果', ' aapl ', '037833100', 'apple']) assert.deepEqual(filterHoldings(rows, 'ADD', q), rows);
  assert.deepEqual(filterHoldings(rows, 'TRIM', ''), []);
});

test('13F consensus and cold snapshots render on the server', () => {
  const html = render('13f');
  for (const text of ['个股研报', '大佬共识重仓榜', '单机构持仓透视', '巴菲特', 'AAPL', '加仓', '12.31%', 'wormhole-segmented-pill']) assert.ok(html.includes(text), text);
  assert.match(render('13f', null), /季报同步中/);
  assert.match(render('bad', { managers: [{ status: 'pending' }], synced: 0, consensus: [] }), /季报同步中/);
});

test('manager detail renders filters, option badges and position weights', () => {
  const detail = { ...manager, priorDate: '2026-06-30', filingDate: '2026-11-14', exited: [], holdings: [
    { ticker: 'AAPL', name: '苹果', issuer: 'APPLE INC', cusip: '037833100', putCall: 'CALL',
      valueUSD: 125000, weightPct: 2.5, shares: 1000, shareChangePct: -10, avgEstPrice: 125, action: 'TRIM' },
  ] };
  const { ManagerDetail } = modules('13f', overview, detail)('components/stocks/Superinvestor13F');
  const html = renderToStaticMarkup(React.createElement(ManagerDetail, { manager }));
  for (const text of ['已清仓', '新建仓', '看涨期权', '$125.00', '2.50%', '-10.00%', '搜索持仓']) assert.ok(html.includes(text), text);
});

test('chain renders paths, node detail and historical earnings metrics', () => {
  const html = render('chain');
  for (const text of ['跨市场产业链传导地图', '海内外共振走强', '加速卡竞争', '核心财报日历', '54 天后', '4.50%', 'FY2027 Q4', 'sh688041'.slice(2)]) assert.ok(html.includes(text), text);
  assert.match(html, /<path d="M240,.* C308,/);
  const { connectedPath } = modules()('components/stocks/SupplyChainMap');
  assert.deepEqual([...connectedPath(chain, node.symbol)], [node.symbol, 'usAMD.OQ', 'sh688041']);
});

test('stocks API coalesces prefetch, encodes CIK and replaces the chain snapshot on refresh', async t => {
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
  await Promise.all([api.prefetchStocks13F(), api.getStocks13F(), api.prefetchStocksChains(), api.getStocksChains()]);
  assert.deepEqual(api.readCachedStocks13F(), overview);
  await api.getStocks13FManager('1/2');
  await api.getStocksEarnings();
  await api.refreshStocksChainsLive();
  assert.deepEqual(await api.getStocksChains(), updated);
  assert.deepEqual(paths, [
    ['GET', '/api/stocks/13f'], ['GET', '/api/stocks/chains'], ['GET', '/api/stocks/13f/1%2F2'],
    ['GET', '/api/stocks/earnings'], ['POST', '/api/stocks/chains/refresh'],
  ]);
});
