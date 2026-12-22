import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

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
  assert.ok(appSrc.includes('document.title = resolveDocumentTitle('), 'App.tsx must sync document.title');
  assert.ok(appSrc.includes('bootstrap?.site?.brand'), 'App.tsx must derive title from live site.brand');
});
