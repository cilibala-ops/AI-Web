import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function compiledUrl(file, imports = {}) {
  let code = fs.readFileSync(new URL('../src/components/lab/' + file, import.meta.url), 'utf8');
  for (const [path, url] of Object.entries(imports))
    code = code.replace("'" + path + "'", "'" + url + "'");
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  return 'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64');
}

const engine = compiledUrl('klineEngine.ts');
const { movingAverage, replay, curveScale, pct, sessionBars, nextVisibleCount } = await import(
  engine
);
const { downloadKlineCard } = await import(
  compiledUrl('klineCard.ts', { './klineEngine': engine })
);
const bars = (...prices) =>
  prices.map((close) => ({ close, open: close, high: close, low: close, volume: 1 }));
const action = (barIdx, type, ratio = 1) => ({ barIdx, type, ratio });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' ≠ ' + b);

test('MA5/20/60 use trailing closes, with null until a full window exists', () => {
  const series = bars(...Array.from({ length: 61 }, (_, i) => i + 1));
  for (const period of [5, 20, 60]) {
    const ma = movingAverage(series, period);
    assert.equal(ma.length, 61);
    assert.ok(ma.slice(0, period - 1).every((v) => v === null));
    near(ma[period - 1], (period + 1) / 2);
    near(ma[60], 61 - (period - 1) / 2);
  }
  assert.throws(() => movingAverage(series, 0), RangeError);
  assert.deepEqual(movingAverage([], 5), []);
});

test('full buy includes entry fee and selling pays commission on proceeds', () => {
  const hold = replay(bars(100, 130), 1, [action(0, 'buy')]);
  near(hold.shares, 100000 / 100.05);
  near(hold.cash, 0);
  near(hold.position, 1);
  near(hold.avgCost, 100.05);
  near(hold.floating, hold.equity - 100000);
  near(hold.maxDrawdown, 1 - 1 / 1.0005);
  const sold = replay(bars(100, 130, 90), 1, [action(0, 'buy'), action(1, 'sell')]);
  near(sold.equity, hold.shares * 130 * 0.9995);
  near(sold.realized, sold.equity - 100000);
  near(sold.floating, 0);
  assert.equal(sold.avgCost, null);
  assert.equal(sold.winRate, 1);
  assert.equal(sold.shares, 0);
  assert.equal(sold.tradesCount, 2);
  assert.deepEqual(
    sold.markers.map((m) => m.price),
    [100, 130]
  );
});

// The same sample is checked by TestReplay in backend/internal/kline.
test('partial buys and sells match Go replay including peak drawdown, alpha and win rate', () => {
  const series = bars(5, 100, 120, 90, 130);
  const actions = [
    action(1, 'buy', 0.5),
    action(2, 'buy'),
    action(3, 'sell', 0.25),
    action(4, 'sell'),
  ];
  const r = replay(series, 2, actions);
  const a = 50000 / 100.05,
    b = 50000 / 120.06,
    q = a + b;
  const final = q * (90 * 0.25 + 130 * 0.75) * 0.9995;
  const expected = [50000 + a * 100, q * 120, q * 90 * (0.75 + 0.25 * 0.9995), final];
  assert.equal(r.equityCurve.length, 4);
  expected.forEach((v, i) => near(r.equityCurve[i], v));
  near(r.maxDrawdown, 1 - (90 * (0.75 + 0.25 * 0.9995)) / 120);
  near(r.benchmarkReturn, 0.3);
  near(r.totalReturn, final / 100000 - 1);
  near(r.alpha, r.totalReturn - 0.3);
  near(r.winRate, 0.5);
  const partial = replay(series.slice(0, 4), 2, actions.slice(0, 3));
  near(partial.avgCost, 100000 / q);
  near(partial.shares, q * 0.75);
  near(partial.floating + partial.realized, partial.equity - 100000);
  near(partial.benchmarkReturn, -0.1);
});

test('no trade and flat series keep stable scales, neutral signs and no drawdown', () => {
  const r = replay(bars(10, 200, 200), 2, []);
  assert.deepEqual(r.equityCurve, [100000, 100000]);
  assert.deepEqual(r.benchmark, r.equityCurve);
  assert.equal(r.alpha, 0);
  assert.equal(r.maxDrawdown, 0);
  assert.equal(r.winRate, 0);
  assert.equal(pct(-0), '0.00%');
  assert.equal(pct(0.02), '+2.00%');
  const scale = curveScale(r.equityCurve, r.benchmark, 100, 80);
  assert.equal(scale.y(100000), 40);
  assert.equal(scale.x(1), 100);
  near(replay(bars(100, 80), 1, []).alpha, 0.2);
});

test('invalid indices, out-of-order trades, empty balances and nonfinite prices are rejected', () => {
  for (const actions of [
    [action(0, 'buy')],
    [action(3, 'buy')],
    [action(1.5, 'buy')],
    [action(1, 'foo')],
    [action(1, 'sell')],
    [action(1, 'buy'), action(1, 'sell')],
    [action(2, 'buy'), action(1, 'buy')],
    [action(1, 'buy'), action(2, 'buy')],
    ...[0, -1, 1.1, Infinity, NaN].map((r) => [action(1, 'buy', r)]),
  ])
    assert.throws(() => replay(bars(1, 2, 3), 2, actions), RangeError);
  for (const n of [0, 2, NaN]) assert.throws(() => replay(bars(1), n, []), RangeError);
  for (const v of [0, -1, NaN, Infinity]) assert.throws(() => replay(bars(v), 1, []), RangeError);
});

test('2x PNG cards draw a titled report and both curves across editorial and glass themes', (t) => {
  const old = globalThis.document;
  t.after(() => {
    if (old) globalThis.document = old;
    else delete globalThis.document;
  });
  const result = {
    name: '英伟达',
    displayCode: 'NVDA',
    startDate: '2024-01-03',
    endDate: '2024-02-02',
    periodLabel: '2024-01-03 — 2024-02-02',
    rankTitle: '趋势猎手',
    totalReturn: 0.22,
    alpha: 0.12,
    benchmarkReturn: 0.1,
    equityCurve: [100000, 98000, 122000],
    tradesCount: 2,
    maxDrawdown: 0.02,
    winRate: 1,
  };
  for (const id of ['porcelain', 'obsidian', 'wormhole', 'wormhole-void']) {
    const labels = [],
      scales = [],
      points = [],
      backgrounds = [],
      links = [];
    const ctx = {
      scale: (...args) => scales.push(args),
      fillRect() {
        backgrounds.push(this.fillStyle);
      },
      createRadialGradient: () => ({ addColorStop() {} }),
      fillText: (s) => labels.push(s),
      lineTo: (x, y) => points.push([x, y]),
      roundRect() {},
      beginPath() {},
      fill() {},
      stroke() {},
      moveTo() {},
      setLineDash() {},
    };
    const canvas = { getContext: () => ctx, toDataURL: (type) => 'data:' + type };
    globalThis.document = {
      createElement: (tag) =>
        tag === 'canvas'
          ? canvas
          : {
              click() {
                links.push([this.href, this.download]);
              },
            },
    };
    downloadKlineCard({ ...result, fallback: id === 'porcelain' }, [100000, 106000, 110000], {
      id,
      name: id,
      mode: id === 'porcelain' ? 'light' : 'dark',
    });
    assert.equal(canvas.width, 1440);
    assert.equal(canvas.height, 1120);
    assert.deepEqual(scales, [[2, 2]]);
    assert.deepEqual(links, [['data:image/png', 'Kline-NVDA-2024-02-02-' + id + '.png']]);
    assert.equal(
      backgrounds[0],
      {
        porcelain: '#f8f5ed',
        obsidian: '#101620',
        wormhole: '#060c1b',
        'wormhole-void': '#000000',
      }[id]
    );
    assert.equal(points.length, 4);
    assert.ok(points.flat().every(Number.isFinite));
    for (const s of [
      '英伟达',
      'NVDA',
      result.periodLabel,
      result.rankTitle,
      '+12.00%',
      '最大回撤',
    ]) {
      assert.ok(
        labels.some((label) => label.includes(s)),
        s
      );
    }
    assert.equal(
      labels.some((label) => label.includes('内置模拟行情')),
      id === 'porcelain'
    );
  }
});

test('K-line API prefetch is read-only, advances by decision and submits no client scores', async (t) => {
  const { api } = await import('../src/lib/api.ts');
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init.method ?? 'GET', init.body && JSON.parse(init.body)]);
    assert.equal(init.headers.has('X-Admin-Secret'), false);
    if (url === '/api/kline/stats') return Response.json({ total: 36, synced: 2 });
    return Response.json({});
  });
  await api.prefetchKlineStats();
  assert.deepEqual(await api.getKlineStats(), { total: 36, synced: 2 });
  const order = action(59, 'buy', 0.25);
  const step = { barIdx: 59, days: 1, action: order };
  const submit = { endIdx: 69, actions: [order], nickname: '测试', submitLeaderboard: true };
  await api.createKlineSession('cn', 90);
  await api.stepKlineSession('a/b', step);
  await api.revealKlineSession('a/b', submit);
  await api.getKlineLeaderboard('cn');
  assert.deepEqual(calls, [
    ['/api/kline/stats', 'GET', undefined],
    ['/api/kline/sessions', 'POST', { marketFilter: 'cn', rounds: 90 }],
    ['/api/kline/sessions/a%2Fb/step', 'POST', step],
    ['/api/kline/sessions/a%2Fb/reveal', 'POST', submit],
    ['/api/kline/leaderboard?marketFilter=cn&limit=10', 'GET', undefined],
  ]);
});

test('local stepping combines warmup + futureBars, clamps bounds, and keeps trailing MA identical', () => {
  const warmup = bars(100, 102, 104, 106, 108);
  const future = bars(110, 112, 114, 116, 118, 120);
  const combined = sessionBars(warmup, future);
  assert.equal(combined.length, 11);
  assert.equal(sessionBars(warmup).length, 5);

  let count = warmup.length;
  count = nextVisibleCount(count, combined.length, 1);
  assert.equal(count, 6);
  count = nextVisibleCount(count, combined.length, 5);
  assert.equal(count, 11);
  count = nextVisibleCount(count, combined.length, 5);
  assert.equal(count, 11);

  // Precomputed MA over full series must exactly match incremental MA on any visible prefix.
  const fullMa5 = movingAverage(combined, 5);
  for (let visible = 5; visible <= combined.length; visible++) {
    const prefixMa5 = movingAverage(combined.slice(0, visible), 5);
    assert.deepEqual(fullMa5.slice(0, visible), prefixMa5);
  }
});
