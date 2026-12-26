import assert from 'node:assert/strict';
import test from 'node:test';
import {
  api,
  hasLiked,
  isSafeInternalPath,
  recordLike,
  recordViewOnce,
  sanitizeExternalUrl,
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
  for (const url of [
    '',
    '//host',
    '/\\host',
    '/\t/host',
    'javascript:alert(1)',
    'data:text/html,test',
    'ftp://host',
  ]) {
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
  assert.deepEqual(
    fetchMock.mock.calls.map(({ arguments: [url, init] }) => {
      assert.equal(init.credentials, 'include');
      if (url.startsWith('/api/admin/')) assert.deepEqual(JSON.parse(init.body), payload);
      return [init.method ?? 'GET', url];
    }),
    [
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
    ]
  );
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

test('fund subscription requests preserve leading zeroes and use the protected management routes', async (t) => {
  const fetchMock = mockBrowser(t);
  const email = 'reader@example.org';
  const scope = { scope: 'watched', fundCodes: ['000001', '100002'] };
  const verification = { email, code: '001234', ...scope };
  await api.getFundSubscriptionConfig();
  await api.sendFundSubscriptionCode(email);
  await api.verifyFundSubscription(verification);
  await api.unsubscribeFunds('test-token');
  await api.adminListSubscribers();
  await api.adminUpdateSubscriber(12, { ...scope, active: false });
  await api.adminSendSubscriberTestEmail(12);
  await api.adminDeleteSubscriber(12);
  assert.deepEqual(
    fetchMock.mock.calls.map(({ arguments: [url, init] }) => {
      assert.equal(init.credentials, 'include');
      if (init.body) assert.equal(init.headers.get('Content-Type'), 'application/json');
      return [init.method ?? 'GET', url, init.body && JSON.parse(init.body)];
    }),
    [
      ['GET', '/api/funds/subscriptions/config', undefined],
      ['POST', '/api/funds/subscriptions/send-code', { email }],
      ['POST', '/api/funds/subscriptions/verify', verification],
      ['POST', '/api/funds/subscriptions/unsubscribe', { token: 'test-token' }],
      ['GET', '/api/admin/subscribers', undefined],
      ['PATCH', '/api/admin/subscribers/12', { ...scope, active: false }],
      ['POST', '/api/admin/subscribers/12/test-email', undefined],
      ['DELETE', '/api/admin/subscribers/12', undefined],
    ]
  );
});

test('changelog CRUD uses the private routes, uncached reads and encoded entry IDs', async (t) => {
  const fetchMock = mockBrowser(t);
  const entry = {
    title: '新改动',
    level: 'major',
    date: '2026-12-23',
    sortOrder: 20,
    details: ['说明'],
    tags: [],
  };
  const update = { ...entry, title: '已编辑' };
  await api.getChangelog();
  await api.adminGetChangelog();
  await api.adminCreateChangelog(entry);
  await api.adminUpdateChangelog('id ?#', update);
  await api.adminDeleteChangelog('id ?#');
  assert.deepEqual(
    fetchMock.mock.calls.map(({ arguments: [url, init] }) => {
      assert.equal(init.credentials, 'include');
      if (!init.method) {
        assert.equal(init.cache, url === '/api/changelog' ? 'no-cache' : 'no-store');
      }
      return [init.method ?? 'GET', url, init.body && JSON.parse(init.body)];
    }),
    [
      ['GET', '/api/changelog', undefined],
      ['GET', '/api/admin/changelog', undefined],
      ['POST', '/api/admin/changelog', entry],
      ['PUT', '/api/admin/changelog/id%20%3F%23', update],
      ['DELETE', '/api/admin/changelog/id%20%3F%23', undefined],
    ]
  );
});

function changelogPayload(id) {
  return {
    entries: [
      {
        id,
        title: id,
        level: 'major',
        date: '2026-12-23',
        sortOrder: 10,
        details: ['detail'],
        tags: [],
        version: '',
        summary: '',
        commitRef: '',
        createdAt: '',
        updatedAt: '',
        source: 'manual',
      },
    ],
    summary: { total: 1, majorCount: 1, minorCount: 0, milestoneCount: 0 },
  };
}

test('changelog intent and navigation share silent GETs, with separate fresh snapshots', async (t) => {
  const fetchMock = mockBrowser(t);
  const { api, subscribeLoading, readSWRCache } = await import('../src/lib/api.ts?dedup');
  const writes = t.mock.method(localStorage, 'setItem');
  const loading = [];
  t.after(subscribeLoading((n) => loading.push(n)));
  const clock = t.mock.method(Date, 'now', () => 1_000_000);
  fetchMock.mock.mockImplementation(async (path, init) => {
    assert.equal(init.cache, path === '/api/changelog' ? 'no-cache' : 'no-store');
    return Response.json(changelogPayload(path));
  });
  const [, , pub, admin] = await Promise.all([
    api.prefetchChangelog(),
    api.prefetchAdminChangelog(),
    api.getChangelog(),
    api.adminGetChangelog(),
  ]);
  assert.deepEqual(loading, [0]);
  assert.equal(fetchMock.mock.callCount(), 2);
  assert.deepEqual(pub, changelogPayload('/api/changelog'));
  assert.deepEqual(admin, changelogPayload('/api/admin/changelog'));
  assert.equal(api.readCachedChangelog(), pub);
  assert.equal(api.readCachedAdminChangelog(), admin);
  assert.equal(await api.getChangelog(), pub);
  assert.equal(await api.adminGetChangelog(), admin);
  assert.equal(fetchMock.mock.callCount(), 2);
  assert.equal(writes.mock.callCount(), 1);
  assert.deepEqual(readSWRCache('changelog'), pub);

  clock.mock.mockImplementation(() => 1_060_000);
  await Promise.all([api.getChangelog({ silent: true }), api.adminGetChangelog({ silent: true })]);
  assert.equal(fetchMock.mock.callCount(), 4);
  assert.deepEqual(loading, [0]);
  await api.adminGetChangelog({ force: true });
  assert.deepEqual(loading, [0, 1, 0]);
  assert.equal(fetchMock.mock.callCount(), 5);
});

test('only valid public SWR snapshots hydrate, and a failed prefetch permits retry', async (t) => {
  const fetchMock = mockBrowser(t);
  const { api, writeSWRCache, readSWRCache } = await import('../src/lib/api.ts?swr');
  writeSWRCache('changelog', { entries: [{}], summary: { total: 1 } });
  assert.equal(api.readCachedChangelog(), null);
  const malformed = changelogPayload('invalid');
  malformed.entries[0].details = [{}];
  writeSWRCache('changelog', malformed);
  assert.equal(api.readCachedChangelog(), null);
  const stored = changelogPayload('stored');
  writeSWRCache('changelog', stored);
  assert.deepEqual(api.readCachedChangelog(), stored);
  assert.equal(api.readCachedAdminChangelog(), null);
  fetchMock.mock.mockImplementationOnce(async () => Response.json({}, { status: 500 }));
  await api.prefetchChangelog();
  assert.deepEqual(api.readCachedChangelog(), stored);
  fetchMock.mock.mockImplementation(async () => Response.json(changelogPayload('live')));
  assert.deepEqual(await api.getChangelog(), changelogPayload('live'));
  assert.deepEqual(readSWRCache('changelog'), changelogPayload('live'));
  assert.equal(fetchMock.mock.callCount(), 2);
});

test('changelog writes and logout invalidate both snapshots and supersede pending reads', async (t) => {
  const fetchMock = mockBrowser(t);
  const { api, readSWRCache } = await import('../src/lib/api.ts?invalidate');
  const payload = changelogPayload('current');
  const entry = payload.entries[0];
  fetchMock.mock.mockImplementation(async () => Response.json(payload));
  assert.equal(api.logout, api.adminLogout);
  for (const mutate of [
    () => api.adminCreateChangelog(entry),
    () => api.adminUpdateChangelog(entry.id, entry),
    () => api.adminDeleteChangelog(entry.id),
    () => api.logout(),
  ]) {
    await Promise.all([api.getChangelog(), api.adminGetChangelog()]);
    assert.deepEqual(api.readCachedChangelog(), payload);
    assert.deepEqual(api.readCachedAdminChangelog(), payload);
    const stale = Promise.withResolvers();
    const first = fetchMock.mock.callCount();
    for (const index of [first, first + 1]) {
      fetchMock.mock.mockImplementationOnce(
        () => stale.promise.then(() => Response.json(payload)),
        index
      );
    }
    const reads = [api.getChangelog({ force: true }), api.adminGetChangelog({ force: true })];
    const write = mutate();
    assert.equal(api.readCachedChangelog(), null);
    assert.equal(api.readCachedAdminChangelog(), null);
    assert.equal(readSWRCache('changelog'), null);
    await write;
    stale.resolve();
    await Promise.all(reads);
    assert.equal(api.readCachedChangelog(), null);
    assert.equal(api.readCachedAdminChangelog(), null);
    assert.equal(readSWRCache('changelog'), null);
  }
});

test('forced changelog refresh wins even when an older request finishes last', async (t) => {
  const fetchMock = mockBrowser(t);
  const { api, readSWRCache } = await import('../src/lib/api.ts?force');
  const slow = Promise.withResolvers();
  fetchMock.mock.mockImplementation(async () => Response.json(changelogPayload('new')));
  fetchMock.mock.mockImplementationOnce(() => slow.promise);
  const old = api.prefetchChangelog();
  const fresh = await api.getChangelog({ force: true });
  slow.resolve(Response.json(changelogPayload('old')));
  await old;
  assert.equal(fetchMock.mock.callCount(), 2);
  assert.equal(api.readCachedChangelog(), fresh);
  assert.deepEqual(readSWRCache('changelog'), changelogPayload('new'));
});

test('a read started during a write cannot clear or overwrite the post-save request', async (t) => {
  const fetchMock = mockBrowser(t);
  const { api } = await import('../src/lib/api.ts?overlap');
  const write = Promise.withResolvers();
  const during = Promise.withResolvers();
  const after = Promise.withResolvers();
  const requests = [write, during, after];
  fetchMock.mock.mockImplementation(() => requests.shift().promise);
  const saving = api.adminDeleteChangelog('old');
  const speculative = api.prefetchAdminChangelog();
  write.resolve(Response.json({ ok: true }));
  await saving;
  const refresh = api.adminGetChangelog();
  during.resolve(Response.json(changelogPayload('old')));
  await speculative;
  assert.equal(api.readCachedAdminChangelog(), null);
  assert.equal(api.adminGetChangelog(), refresh);
  after.resolve(Response.json(changelogPayload('new')));
  assert.deepEqual(await refresh, changelogPayload('new'));
  assert.equal(fetchMock.mock.callCount(), 3);
});

test('likes and views follow content identity across renames and reset on slug reuse', async (t) => {
  const calls = mockBrowser(t);
  await recordLike('note', 'sample', 'first');
  assert.ok(hasLiked('note', 'renamed', 'first'));
  assert.equal(hasLiked('note', 'sample', 'second'), false);
  await recordViewOnce('note', 'sample', 'first');
  await recordViewOnce('note', 'renamed', 'first');
  await recordViewOnce('note', 'sample', 'second');
  assert.equal(calls.mock.callCount(), 3);
});

test('bumpView and bumpLike update list and detail SWR snapshots in-place without destroying caches', async (t) => {
  const fetchMock = mockBrowser(t);
  const { api, readSWRCache } = await import('../src/lib/api.ts?inplace-metrics');
  fetchMock.mock.mockImplementation(async (url) => {
    if (url === '/api/notes') {
      return Response.json({
        notes: [
          {
            slug: 'perf',
            title: 'Perf',
            date: '2026-12-25',
            category: '架构',
            tags: ['Go'],
            summary: 's',
            related: [],
            readingTime: 3,
            featured: true,
            views: 10,
            likes: 2,
          },
        ],
        graph: { nodes: [], edges: [] },
      });
    }
    if (url === '/api/notes/perf') {
      return Response.json({
        note: {
          slug: 'perf',
          title: 'Perf',
          date: '2026-12-25',
          category: '架构',
          tags: ['Go'],
          summary: 's',
          related: [],
          readingTime: 3,
          featured: true,
          views: 10,
          likes: 2,
          content: '## Hi',
          toc: [],
        },
        related: [],
      });
    }
    if (url === '/api/metrics/note/perf/view') {
      return Response.json({ views: 11, likes: 2 });
    }
    if (url === '/api/metrics/note/perf/like') {
      return Response.json({ views: 11, likes: 3 });
    }
    return Response.json({ ok: true });
  });

  await api.getNotes();
  await api.getNote('perf');
  await api.bumpView('note', 'perf');
  assert.equal(api.readCachedNotes()?.notes[0]?.views, 11);
  assert.equal(api.readCachedNote('perf')?.note.views, 11);
  assert.equal(readSWRCache('notes')?.notes[0]?.views, 11);
  // Repeated readSWRCache hits reuse memoized object reference without re-parsing
  assert.equal(readSWRCache('notes'), readSWRCache('notes'));

  await api.bumpLike('note', 'perf');
  assert.equal(api.readCachedNotes()?.notes[0]?.likes, 3);
  assert.equal(api.readCachedNote('perf')?.note.likes, 3);
  assert.equal(readSWRCache('notes')?.notes[0]?.likes, 3);
});

test('exported apiRequest and read-cache primitives wire loading progress and admin secret for domain modules', async (t) => {
  const fetchMock = mockBrowser(t);
  const {
    apiRequest,
    createKeyedReadCache,
    createReadCache,
    setStoredAdminSecret,
    subscribeLoading,
  } = await import('../src/lib/api.ts?shared-primitives');

  const loadingCounts = [];
  const unsubscribe = subscribeLoading((n) => loadingCounts.push(n));
  setStoredAdminSecret('sec-123');

  let seenSecret = '';
  fetchMock.mock.mockImplementation(async (url, init) => {
    const headers = new Headers(init?.headers);
    if (String(url).startsWith('/api/admin/')) {
      seenSecret = headers.get('X-Admin-Secret') || '';
    }
    return Response.json({ count: 1, key: String(url) });
  });

  const domainCache = createReadCache(
    '/api/demo-domain',
    (d) => Boolean(d && typeof d.count === 'number'),
    'demo_domain',
    'no-cache'
  );
  const keyedCache = createKeyedReadCache(
    (id) => `/api/demo-domain/${encodeURIComponent(id)}`,
    (d) => Boolean(d && typeof d.count === 'number')
  );

  const data = await domainCache.get();
  assert.equal(data.count, 1);
  domainCache.mutate((cur) => ({ ...cur, count: 2 }));
  assert.equal(domainCache.read()?.count, 2);

  await keyedCache.get('a/b');
  keyedCache.mutate('a/b', (cur) => ({ ...cur, count: 5 }));
  assert.equal(keyedCache.read('a/b')?.count, 5);

  await apiRequest('/api/admin/demo-action', {
    method: 'POST',
    body: JSON.stringify({ ok: true }),
  });
  assert.equal(seenSecret, 'sec-123');
  assert.ok(loadingCounts.includes(1) && loadingCounts.at(-1) === 0);
  unsubscribe();
});
