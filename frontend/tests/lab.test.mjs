import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

async function load(path) {
  const code = fs.readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
}
const { history, mergeHistory, simulate } = await load('lib/ndxHistory.ts');
const { parseCommand, completions, routes } = await load('components/terminal/commands.ts');

test('monthly NDX and reference rate coverage', () => {
  assert.equal(history.length, 204);
  assert.equal(history[0].month, '2010-01');
  assert.equal(history.at(-1).month, '2026-12');
  assert.ok(history.every((p) => p.price === p.close * p.rate && p.price > 0));
  const r = simulate(history.length - 61, 1000, 'dca');
  assert.equal(r.principal, 60000);
  assert.throws(() => simulate(203, 1000, 'lump'), RangeError);
});

test('mergeHistory revises a partial month and orders later months without changing the embedded data', () => {
  const original = { ...history.at(-1) };
  const series = mergeHistory(history, [
    { month: '2027-02', close: 30000, rate: 7 },
    { month: '2026-12', close: 28000, rate: 6.75, asOfDate: '2026-12-24' },
    { month: '2027-01', close: 28500, rate: 6.8 },
    { month: '2027-01', close: 29000, rate: 6.9 },
  ]);
  assert.equal(series.length, history.length + 2);
  assert.deepEqual(series.slice(-3), [
    { month: '2026-12', close: 28000, rate: 6.75, price: 189000 },
    { month: '2027-01', close: 29000, rate: 6.9, price: 200100 },
    { month: '2027-02', close: 30000, rate: 7, price: 210000 },
  ]);
  assert.deepEqual(history.at(-1), original);
  const result = simulate(series.length - 3, 189000, 'lump', series);
  assert.equal(result.value, 210000);
  assert.equal(result.points.at(-1).month, '2027-02');
  assert.equal(simulate(series.length - 61, 1000, 'dca', series).principal, 60000);
});

test('mergeHistory ignores empty input, malformed months and invalid quotes', () => {
  assert.deepEqual(mergeHistory(history, []), history);
  const invalid = [
    null,
    {},
    { month: '2026-12', close: 0, rate: 7 },
    { month: '2026-12', close: 28000, rate: -7 },
    { month: '2026-12', close: '28000', rate: 7 },
    { month: '2027-01', close: NaN, rate: 7 },
    { month: '2027-01', close: 28000, rate: Infinity },
    { month: '2027-01', close: Number.MAX_VALUE, rate: 7 },
    ...['2027-00', '2027-13', '2027-2', '2027-01-01', 'bad'].map((month) => ({
      month,
      close: 28000,
      rate: 7,
    })),
  ];
  assert.deepEqual(mergeHistory(history, invalid), history);
});

test('lump sum tracks CNY return, annual growth and matching deposit benchmark', () => {
  const r = simulate(
    0,
    1000,
    'lump',
    Array.from({ length: 13 }, (_, i) => ({ price: 12 + i }))
  );
  assert.equal(r.value, 2000);
  assert.equal(r.cagr, 1);
  assert.equal(r.annualized, r.cagr);
  assert.equal(r.accountDrawdown, r.drawdown);
  assert.equal(r.totalReturn, 1);
  assert.equal(r.drawdown, 0);
  assert.ok(Math.abs(r.bank - 1022) < 1e-8);
});

test('DCA recovery uses actual deposit months and deposit-adjusted account peaks', async () => {
  const r = simulate(
    0,
    100,
    'dca',
    [10, 5, 15].map((price) => ({ price }))
  );
  assert.equal(r.principal, 200);
  assert.equal(r.value, 450);
  assert.equal(r.totalReturn, 1.25);
  assert.equal(r.drawdown, 0.5);
  assert.equal(r.accountDrawdown, 0.25);
  assert.equal(r.mode, 'dca');
  assert.ok(r.annualized > r.cagr);
  const factor = (1 + r.annualized) ** (1 / 12);
  assert.ok(Math.abs(100 * (factor ** 2 + factor) - r.value) < 1e-9);
  const { metrics, percent } = await load('components/lab/ndxCard.ts');
  assert.deepEqual(metrics(r).slice(2), [
    ['定投年化收益', percent(r.annualized)],
    ['账户最大回撤', '-25.0%'],
  ]);
  assert.ok(Math.abs(r.bank - 100 * (1.022 ** (2 / 12) + 1.022 ** (1 / 12))) < 1e-8);
});

test('account and index agree for lump sums, and DCA handles flat and falling markets', () => {
  const lump = simulate(0, 5388, 'lump');
  assert.ok(lump.drawdown > 0);
  assert.equal(lump.accountDrawdown, lump.drawdown);
  assert.equal(lump.annualized, lump.cagr);
  for (const factor of [1, 0.98, 1.5]) {
    const prices = Array.from({ length: 13 }, (_, i) => ({ price: 10 * factor ** i }));
    const r = simulate(0, 1000, 'dca', prices);
    assert.ok(Math.abs(r.annualized - (factor ** 12 - 1)) < 1e-9);
  }
});

test('parser accepts only known commands, internal routes and pet actions', () => {
  for (const name of ['help', 'whoami', 'neofetch', 'ls', 'theme', 'ping', 'clear', 'exit']) {
    assert.deepEqual(parseCommand(name), { name, arg: '' });
  }
  assert.deepEqual(parseCommand(' OPEN  Lab '), { name: 'open', arg: 'lab' });
  assert.deepEqual(parseCommand('open radar'), { name: 'open', arg: 'radar' });
  assert.equal(routes.intel, '/intel');
  assert.deepEqual(parseCommand('open intel'), { name: 'open', arg: 'intel' });
  assert.deepEqual(completions('open int', []), ['open intel']);
  assert.deepEqual(parseCommand('open etf'), { name: 'open', arg: 'etf' });
  assert.deepEqual(parseCommand('pet fly'), { name: 'pet', arg: 'fly' });
  assert.deepEqual(parseCommand('pet evolve'), { name: 'pet', arg: 'evolve' });
  assert.deepEqual(parseCommand('pet transform'), { name: 'pet', arg: 'transform' });
  assert.deepEqual(parseCommand('pet luffy'), { name: 'pet', arg: 'luffy' });
  assert.deepEqual(parseCommand('pet astro'), { name: 'pet', arg: 'astro' });
  assert.deepEqual(parseCommand('pet switch'), { name: 'pet', arg: 'switch' });
  assert.deepEqual(parseCommand('pet skill'), { name: 'pet', arg: 'skill' });
  for (const invalid of [
    'open',
    'open constructor',
    'open //host',
    'pet foo',
    'ping x',
    'theme x y',
    'rm',
  ]) {
    assert.ok(parseCommand(invalid).error);
  }
  assert.deepEqual(completions('open l', []), ['open lab']);
  assert.deepEqual(completions('pet e', []), ['pet evolve']);
  assert.deepEqual(completions('pet tr', []), ['pet transform']);
  assert.deepEqual(completions('pet lu', []), ['pet luffy']);
  assert.deepEqual(completions('pet sk', []), ['pet skill']);
  assert.deepEqual(completions('theme wo', ['wormhole']), ['theme wormhole']);
  assert.deepEqual(completions('neo', []), ['neofetch']);
});

test('great-circle flight stays above the globe and arrives at Shanghai', async () => {
  const { arc, vector, geometry } = await load('components/lab/globeGeometry.ts');
  const a = vector(37.77, -122.42);
  const b = vector(31.2304, 121.4737);
  const path = arc(a, b);
  assert.deepEqual(path[0], a);
  path.at(-1).forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-8));
  assert.ok(path.every((p) => Math.hypot(...p) > 0.99999));
  assert.ok(Math.hypot(...path[20]) > 1.1);
  assert.ok(geometry().dots.every((group) => group.length > 500));
});

test('report card inherits active site theme, draws a 2x PNG and initiates download', async (t) => {
  const { downloadCard } = await load('components/lab/ndxCard.ts');
  const noop = () => {};
  const scales = [],
    downloads = [],
    labels = [];
  const ctx = {
    scale: (...args) => scales.push(args),
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
    fillText: (text) => labels.push(text),
    fillRect: noop,
    save: noop,
    restore: noop,
    translate: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    fill: noop,
    setLineDash: noop,
    stroke: noop,
  };
  const canvas = { getContext: () => ctx, toDataURL: (type) => 'data:' + type };
  const old = globalThis.document;
  t.after(() => {
    if (old) globalThis.document = old;
    else delete globalThis.document;
  });
  globalThis.document = {
    createElement: (name) =>
      name === 'canvas'
        ? canvas
        : {
            click() {
              assert.equal(this.href, 'data:image/png');
              downloads.push(this.download);
            },
          },
  };
  downloadCard(
    simulate(0, 100, 'lump'),
    { themeId: 'porcelain', themeName: '青瓷晨雾', mode: 'light' },
    '一次投入 ¥100'
  );
  const series = mergeHistory(history, [{ month: '2027-01', close: 28000, rate: 6.8 }]);
  const cutoff = '截至 2027-01-04 收盘 · 每日自动同步';
  downloadCard(
    simulate(0, 100, 'lump', series),
    { themeId: 'wormhole', themeName: '时空虫洞', mode: 'dark' },
    '一次投入 ¥100',
    cutoff
  );
  downloadCard(
    simulate(0, 100, 'lump', series),
    { themeId: 'wormhole-void', themeName: '虚空虫洞', mode: 'dark' },
    '一次投入 ¥100',
    cutoff
  );
  assert.deepEqual([canvas.width, canvas.height], [1440, 1120]);
  assert.deepEqual(scales, [
    [2, 2],
    [2, 2],
    [2, 2],
  ]);
  assert.deepEqual(downloads, [
    'NDX-2010-01-porcelain.png',
    'NDX-2010-01-wormhole.png',
    'NDX-2010-01-wormhole-void.png',
  ]);
  assert.ok(labels.some((label) => label.includes('23 日指数')));
  assert.ok(labels.some((label) => label.includes('2010-01  →  2027-01')));
  assert.ok(labels.some((label) => label.includes(cutoff)));
});
