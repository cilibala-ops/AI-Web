import assert from 'node:assert/strict';
import test from 'node:test';
import {
  api, hasLiked, isSafeInternalPath, recordLike, recordViewOnce, sanitizeExternalUrl,
} from '../src/lib/api.ts';

function mockBrowser(t) {
  for (const name of ['localStorage', 'sessionStorage']) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    const data = new Map();
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: (key) => data.delete(key),
      },
    });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  return t.mock.method(globalThis, 'fetch', async () => Response.json({ views: 1, likes: 1 }));
}

test('links accept site paths and explicit web or mail schemes only', () => {
  assert.ok(isSafeInternalPath('/funds?code=123456'));
  for (const url of ['', '//host', '/\\host', '/\t/host', 'javascript:alert(1)', 'data:text/html,test', 'ftp://host']) {
    assert.equal(isSafeInternalPath(url), false, url);
    assert.equal(sanitizeExternalUrl(url), null, url);
  }
  for (const url of ['HTTPS://example.org', 'http://localhost:8080', 'MailTo:me@example.org']) {
    assert.equal(isSafeInternalPath(url), false);
    assert.equal(sanitizeExternalUrl(' ' + url + ' '), url);
  }
  assert.equal(sanitizeExternalUrl('https://'), null);
});

test('dynamic segments are encoded and updates target the original slug', async (t) => {
  const fetchMock = mockBrowser(t);
  const slug = 'a/b ?#';
  const segment = 'a%2Fb%20%3F%23';
  const payload = { slug: 'new' };
  await api.getNote(slug);
  await api.getProject(slug);
  await api.updateFund(slug, {});
  await api.deleteFund(slug);
  await api.bumpView('note', slug);
  await api.bumpLike('project', slug);
  await api.adminCreateNote(payload);
  await api.adminUpdateNote(slug, payload);
  await api.adminCreateProject(payload);
  await api.adminUpdateProject(slug, payload);
  assert.deepEqual(fetchMock.mock.calls.map(({ arguments: [url, init] }) => {
    assert.equal(init.credentials, 'include');
    if (url.startsWith('/api/admin/')) assert.deepEqual(JSON.parse(init.body), payload);
    return [init.method ?? 'GET', url];
  }), [
    ['GET', `/api/notes/${segment}`],
    ['GET', `/api/projects/${segment}`],
    ['PATCH', `/api/funds/${segment}`],
    ['DELETE', `/api/funds/${segment}`],
    ['POST', `/api/metrics/note/${segment}/view`],
    ['POST', `/api/metrics/project/${segment}/like`],
    ['POST', '/api/admin/notes'],
    ['PUT', `/api/admin/notes/${segment}`],
    ['POST', '/api/admin/projects'],
    ['PUT', `/api/admin/projects/${segment}`],
  ]);
});

test('views deduplicate in flight and during a tab session, likes persist by type and slug', async (t) => {
  const fetchMock = mockBrowser(t);
  await Promise.all([recordViewOnce('note', 'a'), recordViewOnce('note', 'a')]);
  await recordViewOnce('note', 'a');
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(sessionStorage.getItem('yellven_viewed:note:a'), '1');
  await recordViewOnce('project', 'a');
  assert.equal(fetchMock.mock.callCount(), 2);
  assert.equal(hasLiked('project', 'a'), false);
  await recordLike('project', 'a');
  assert.equal(localStorage.getItem('yellven_liked:project:a'), '1');
  assert.equal(hasLiked('project', 'a'), true);
  assert.equal(hasLiked('note', 'a'), false);
  assert.equal(hasLiked('project', 'b'), false);
});

test('failed requests do not suppress future attempts', async (t) => {
  const fetchMock = mockBrowser(t);
  fetchMock.mock.mockImplementation(async () => Response.json({}, { status: 500 }));
  await recordViewOnce('note', 'a');
  await recordViewOnce('note', 'a');
  assert.equal(fetchMock.mock.callCount(), 2);
  await assert.rejects(recordLike('note', 'a'));
  assert.equal(hasLiked('note', 'a'), false);
});
