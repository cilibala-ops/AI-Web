import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

async function load(path) {
  const code = fs.readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
}
const { history, simulate } = await load('lib/ndxHistory.ts');
const { parseCommand, completions } = await load('components/terminal/commands.ts');

test('monthly NDX and reference rate coverage', () => {
  assert.equal(history.length, 204);
  assert.equal(history[0].month, '2010-01');
  assert.equal(history.at(-1).month, '2026-12');
  assert.ok(history.every(p => p.price === p.close * p.rate && p.price > 0));
  const r = simulate(history.length - 61, 1000, 'dca');
  assert.equal(r.principal, 60000);
  assert.throws(() => simulate(203, 1000, 'lump'), RangeError);
});

test('lump sum tracks CNY return, annual growth and matching deposit benchmark', () => {
  const r = simulate(0, 1000, 'lump', Array.from({ length: 13 }, (_, i) => ({ price: 12 + i })));
  assert.equal(r.value, 2000);
  assert.equal(r.cagr, 1);
  assert.equal(r.totalReturn, 1);
  assert.equal(r.drawdown, 0);
  assert.ok(Math.abs(r.bank - 1022) < 1e-8);
});

test('monthly DCA excludes valuation date and drawdown ignores cash inflows', () => {
  const r = simulate(0, 100, 'dca', [10, 5, 15].map(price => ({ price })));
  assert.equal(r.principal, 200);
  assert.equal(r.value, 450);
  assert.equal(r.totalReturn, 1.25);
  assert.equal(r.drawdown, .5);
  assert.ok(Math.abs(r.bank - 100 * (1.022 ** (2/12) + 1.022 ** (1/12))) < 1e-8);
});

test('parser accepts only known commands, internal routes and pet actions', () => {
  for (const name of ['help','whoami','neofetch','ls','theme','ping','clear','exit']) {
    assert.deepEqual(parseCommand(name), { name, arg: '' });
  }
  assert.deepEqual(parseCommand(' OPEN  Lab '), { name: 'open', arg: 'lab' });
  assert.deepEqual(parseCommand('pet fly'), { name: 'pet', arg: 'fly' });
  for (const invalid of ['open', 'open constructor', 'open //host', 'pet foo', 'ping x', 'theme x y', 'rm']) {
    assert.ok(parseCommand(invalid).error);
  }
  assert.deepEqual(completions('open l', []), ['open lab']);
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
  assert.ok(path.every(p => Math.hypot(...p) > .99999));
  assert.ok(Math.hypot(...path[20]) > 1.1);
  assert.ok(geometry().dots.every(group => group.length > 500));
});

test('both report themes draw a 2x PNG and initiate one download each', async t => {
  const { downloadCard } = await load('components/lab/ndxCard.ts');
  const noop = () => {};
  const scales = [], downloads = [], labels = [];
  const ctx = {
    scale: (...args) => scales.push(args),
    createRadialGradient: () => ({ addColorStop: noop }),
    fillText: text => labels.push(text), fillRect: noop, save: noop, restore: noop,
    translate: noop, beginPath: noop, setLineDash: noop, lineTo: noop, stroke: noop,
  };
  const canvas = { getContext: () => ctx, toDataURL: type => 'data:' + type };
  const old = globalThis.document;
  t.after(() => { if (old) globalThis.document = old; else delete globalThis.document; });
  globalThis.document = {
    createElement: name => name === 'canvas' ? canvas : {
      click() { assert.equal(this.href, 'data:image/png'); downloads.push(this.download); },
    },
  };
  for (const paper of [true, false]) downloadCard(simulate(0, 100, 'lump'), paper, '一次投入 ¥100');
  assert.deepEqual([canvas.width, canvas.height], [1440, 1120]);
  assert.deepEqual(scales, [[2, 2], [2, 2]]);
  assert.deepEqual(downloads, ['NDX-2010-01-paper.png', 'NDX-2010-01-space.png']);
  assert.ok(labels.some(label => label.includes('23 日指数')));
});
