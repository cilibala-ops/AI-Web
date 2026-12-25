import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const frontendDir = path.resolve(import.meta.dirname, '..');

test('index.html has valid root, module entry, and non-stale title', () => {
  const html = fs.readFileSync(path.join(frontendDir, 'index.html'), 'utf8');
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  assert.ok(titleMatch, 'index.html must define a <title>');
  const title = titleMatch[1].trim();
  assert.ok(title.length > 0, '<title> must not be empty');
  assert.equal(/YELLVEN/i.test(title), false, `stale brand found in index.html <title>: ${title}`);
  assert.ok(html.includes('<div id="root"></div>'), 'index.html must mount #root');
  assert.ok(html.includes('src="/src/main.tsx"'), 'index.html must load /src/main.tsx');
});

test('App.tsx keeps document.title synced with site brand across routes', () => {
  const appSrc = fs.readFileSync(path.join(frontendDir, 'src', 'App.tsx'), 'utf8');
  assert.ok(
    appSrc.includes('document.title = resolveDocumentTitle('),
    'App.tsx must sync document.title'
  );
  assert.ok(
    appSrc.includes('bootstrap?.site?.brand'),
    'App.tsx must derive title from live site.brand'
  );
});

function runThemeScript(saved, prefs) {
  const html = fs.readFileSync(path.join(frontendDir, 'index.html'), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'missing inline theme initializer');
  const storage = { yellven_theme: saved, yellven_wormhole_prefs: prefs };
  const root = {
    dataset: {},
    classList: {
      toggle(name, active) {
        if (active) root.mode = name;
      },
    },
    style: {
      setProperty(name, value) {
        root.style[name] = value;
      },
    },
  };
  vm.runInNewContext(script, {
    localStorage: { getItem: (key) => storage[key] ?? null },
    document: { documentElement: root, querySelector: () => ({}) },
  });
  return root;
}

test('inline theme whitelist matches the React registry and its color modes', () => {
  const source = fs.readFileSync(path.join(frontendDir, 'src/lib/theme.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2020,
    },
  });
  const registry = {};
  vm.runInNewContext(outputText, { exports: registry, require: createRequire(import.meta.url) });
  const themes = Object.fromEntries(registry.THEMES.map(({ id, mode }) => [id, mode]));
  assert.deepEqual(themes, {
    obsidian: 'dark',
    porcelain: 'light',
    wormhole: 'dark',
    'wormhole-void': 'dark',
  });
  assert.equal(registry.DEFAULT_THEME_ID, 'wormhole');
  const html = fs.readFileSync(path.join(frontendDir, 'index.html'), 'utf8');
  const whitelist = html.match(/var valid\s*=\s*({[^}]+})/)?.[1];
  assert.ok(whitelist);
  assert.deepEqual({ ...vm.runInNewContext(`(${whitelist})`) }, themes);
  for (const [id, mode] of Object.entries(themes)) {
    const root = runThemeScript(id);
    assert.equal(root.dataset.theme, id);
    assert.equal(root.mode, mode);
  }
  for (const removed of ['paper', 'blueprint', 'terminal', 'pine', 'constructor']) {
    assert.equal(runThemeScript(removed).dataset.theme, registry.DEFAULT_THEME_ID);
  }
});

test('inline wormhole preferences restore reading mode and bound the atmosphere', () => {
  for (const themeId of ['wormhole', 'wormhole-void']) {
    for (const [brightness, expected] of [
      [5, '0.1'],
      [35, '0.35'],
      [120, '1'],
    ]) {
      const root = runThemeScript(themeId, JSON.stringify({ mode: 'reading', brightness }));
      assert.equal(root.dataset.wormholeMode, 'reading');
      assert.equal(root.style['--wormhole-atmosphere'], expected);
    }
    assert.equal(runThemeScript(themeId, '{').dataset.theme, themeId);
  }
});

test('inline wormhole glass transparency is clamped and defaults by mode', () => {
  for (const themeId of ['wormhole', 'wormhole-void']) {
    for (const [glassTransparency, expected] of [
      [5, '0.1'],
      [78, '0.78'],
      [120, '0.95'],
    ]) {
      const root = runThemeScript(themeId, JSON.stringify({ mode: 'reading', glassTransparency }));
      assert.equal(root.style['--wormhole-glass-transparency'], expected);
    }
    for (const [mode, expected] of [
      ['reading', '0.2'],
      ['immersive', '0.78'],
    ]) {
      const root = runThemeScript(themeId, JSON.stringify({ mode }));
      assert.equal(root.style['--wormhole-glass-transparency'], expected);
    }
  }
});
