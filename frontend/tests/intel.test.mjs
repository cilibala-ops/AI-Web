import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import * as apiModule from '../src/lib/api.ts';
import {
  addReadIds,
  categoryLabel,
  filterIntelItems,
  formatIntelTime,
  loadReadIds,
  loadSavedItems,
  storeReadIds,
  storeSavedItems,
  toggleSavedItem,
} from '../src/lib/intelState.ts';

function loadIntelApi() {
  const code = readFileSync(new URL('../src/lib/intelApi.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, () => apiModule);
  return exports.intelApi;
}

const item = {
  id: 'a',
  dateKey: '2026-12-31',
  category: 'tech',
  sourceName: 'GitHub 每日热门',
  title: 'Open source tools',
  titleZh: '开源工具',
  url: 'https://example.org/tools',
  metricLabel: '新增 20 星',
  summary: '面向开发者',
  important: true,
  matchedKeywords: ['Agent'],
};
const ai = {
  ...item,
  id: 'b',
  category: 'ai',
  title: 'new model',
  titleZh: '模型',
  sourceName: 'AI 前沿',
  matchedKeywords: [],
  summary: '',
};
const items = [item, ai];

test('filters combine category, keyword, original or translated title, source and read state', () => {
  assert.deepEqual(filterIntelItems(items, { category: 'ai' }), [ai]);
  for (const query of ['  AGent ', 'tools', '开源工具', '开发者', 'github']) {
    assert.deepEqual(filterIntelItems(items, { query }), [item]);
  }
  assert.deepEqual(filterIntelItems(items, { category: 'ai', query: 'Agent' }), []);
  assert.deepEqual(
    filterIntelItems(items, { category: 'all', hideRead: true, readIds: new Set(['a']) }),
    [ai]
  );
  assert.deepEqual(filterIntelItems(items, { hideRead: true, readIds: ['a', 'b'] }), []);
  assert.deepEqual(filterIntelItems(items, { query: ' ', readIds: ['a'] }), items);
  assert.deepEqual(['tech', 'ai', 'finance'].map(categoryLabel), [
    '科技与开源',
    'AI 与大模型',
    '财经重磅',
  ]);
});

test('read history refreshes repeated ids, deduplicates batches and evicts oldest beyond 300', () => {
  const existing = ['a', 'b', 'c'];
  assert.deepEqual(addReadIds(existing, ['a', 'a', 'd'], 3), ['c', 'a', 'd']);
  assert.deepEqual(existing, ['a', 'b', 'c']);
  const ids = Array.from({ length: 305 }, (_, i) => String(i));
  assert.deepEqual(addReadIds([], ids), ids.slice(5));
  assert.deepEqual(addReadIds(ids, ['a'], 0), []);
});

test('bookmarks retain only portable snapshots across dates and evict oldest beyond 100', () => {
  const savedAt = '2026-12-31T02:01:00Z';
  const saved = toggleSavedItem([], item, 100, savedAt);
  const { id, dateKey, category, sourceName, title, titleZh, url, metricLabel } = item;
  assert.deepEqual(saved, [
    { id, dateKey, category, sourceName, title, titleZh, url, metricLabel, savedAt },
  ]);
  const next = toggleSavedItem(saved, { ...ai, dateKey: '2027-01-01' });
  assert.equal(next[1].dateKey, '2026-12-31');
  assert.deepEqual(filterIntelItems(next, { query: 'tools' }), saved);
  assert.deepEqual(toggleSavedItem(next, next[0]), saved);
  let list = [];
  for (let i = 0; i < 101; i++) list = toggleSavedItem(list, { ...item, id: String(i) });
  assert.equal(list.length, 100);
  assert.equal(list[0].id, '100');
  assert.equal(list.at(-1).id, '1');
});

test('intel time is concise and handles invalid or missing dates', () => {
  const iso = '2026-12-31T01:21:00Z';
  const now = Date.parse(iso);
  assert.equal(formatIntelTime(iso, now), '刚刚');
  assert.equal(formatIntelTime(iso, now + 600000), '10 分钟前');
  assert.match(formatIntelTime(iso, now + 86400000), /月\d+日 \d\d:\d\d/);
  for (const invalid of ['', 'broken', undefined]) assert.equal(formatIntelTime(invalid), '—');
});

function storage(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const data = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  return data;
}

test('local state survives reload and rejects corrupt snapshots and unsafe links', (t) => {
  const data = storage(t);
  const saved = toggleSavedItem([], item);
  storeSavedItems(saved);
  storeReadIds(['a']);
  assert.deepEqual(loadSavedItems(), saved);
  assert.deepEqual(loadReadIds(), ['a']);
  data.set(
    'intel_saved_items_v1',
    JSON.stringify([null, {}, { ...saved[0], url: 'javascript:void(0)' }])
  );
  data.set('intel_read_ids_v1', '{');
  assert.deepEqual(loadSavedItems(), []);
  assert.deepEqual(loadReadIds(), []);
  localStorage.setItem = () => {
    throw new Error('quota');
  };
  assert.equal(storeSavedItems(saved), false);
});

test('latest and historical caches are separate and admin writes invalidate both and refresh bootstrap', async (t) => {
  storage(t);
  const intelApi = loadIntelApi();
  const calls = [];
  const payload = {
    date: '2026-12-31',
    availableDates: ['2026-12-31', '2026-12-30'],
    items,
    sources: [],
    briefing: null,
  };
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    calls.push({ path, ...init });
    if (path.startsWith('/api/admin/')) {
      assert.equal(init.cache, 'no-store');
      return Response.json({});
    }
    return Response.json(path.includes('?date=') ? { ...payload, date: '2026-12-30' } : payload);
  });
  await intelApi.prefetch();
  await intelApi.getLatest();
  assert.equal(calls[0].cache, 'no-cache');
  assert.equal(calls.length, 1);
  assert.deepEqual(apiModule.readSWRCache('intel_daily_v1'), payload);
  const past = () => intelApi.getByDate('2026-12-30');
  assert.equal((await past()).date, '2026-12-30');
  await past();
  assert.equal(calls[1].path, '/api/intel?date=2026-12-30');
  assert.equal(calls.length, 2);
  assert.deepEqual(intelApi.readCached(), payload);
  const gen = intelApi.generation();
  await intelApi.adminGetOverview();
  const llm = { baseUrl: 'https://example.org', model: 'model', apiKey: '' };
  await intelApi.adminTestLLM(llm);
  assert.equal(intelApi.generation(), gen);
  const config = { llmApiKey: '', showOnHome: false };
  await intelApi.adminSaveConfig(config);
  assert.equal(intelApi.readCached(), null);
  assert.equal(apiModule.readSWRCache('intel_daily_v1'), null);
  await past();
  assert.equal(calls.filter((c) => c.path.includes('?date=')).length, 2);
  await intelApi.adminSync('hacker_news');
  await intelApi.adminClearCache('briefing');
  assert.equal(intelApi.generation(), gen + 3);
  assert.equal(calls.filter((c) => c.path === '/api/bootstrap').length, 3);
  assert.deepEqual(
    calls
      .filter((c) => c.path.startsWith('/api/admin/'))
      .map((c) => [c.method ?? 'GET', c.path, c.body && JSON.parse(c.body)]),
    [
      ['GET', '/api/admin/intel', undefined],
      ['POST', '/api/admin/intel/test-llm', llm],
      ['PUT', '/api/admin/intel/config', config],
      ['POST', '/api/admin/intel/sync', { mode: 'hacker_news' }],
      ['DELETE', '/api/admin/intel/cache?scope=briefing', undefined],
    ]
  );
});
