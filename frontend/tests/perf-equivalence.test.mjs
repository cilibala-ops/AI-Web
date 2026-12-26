import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

async function loadTsModule(relPath) {
  const code = fs.readFileSync(new URL('../src/' + relPath, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
}

// Reference unoptimized Liquid Glass displacement loop (pixel-by-pixel ground truth)
function referenceLiquidDisplacementPixels(w, h, radius, bevel) {
  const data = new Uint8ClampedArray(w * h * 4);
  const bx = w / 2 - radius;
  const by = h / 2 - radius;

  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - h / 2;
    const qy = Math.max(Math.abs(py) - by, 0);
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2;
      const qx = Math.max(Math.abs(px) - bx, 0);
      const idx = (y * w + x) * 4;
      data[idx] = data[idx + 1] = 128;
      data[idx + 3] = 255;
      if (!qx && !qy && bevel <= radius) continue;

      const length = Math.hypot(qx, qy);
      const dx = w / 2 - Math.abs(px);
      const dy = h / 2 - Math.abs(py);
      const depth = length ? radius - length : Math.min(dx, dy);
      if (depth >= bevel) continue;

      const t = Math.max(0, depth) / bevel;
      const slope = 1 - t * t * (3 - 2 * t);
      if (!length) {
        if (dx < dy) data[idx] = 128 - Math.sign(px) * 127 * slope;
        else data[idx + 1] = 128 - Math.sign(py) * 127 * slope;
        continue;
      }
      const offset = (127 * slope) / length;
      data[idx] = 128 - Math.sign(px) * qx * offset;
      data[idx + 1] = 128 - Math.sign(py) * qy * offset;
    }
  }
  return data;
}

// Reference unoptimized Wormhole Field worker pixel renderer (byte-for-byte ground truth)
function referenceWormholeFieldPixels(scene, scale, gates, isWarm, pseudo) {
  const w = Math.max(1, Math.round(scene.width * scale));
  const h = Math.max(1, Math.round(scene.height * scale));
  const p = new Uint8ClampedArray(w * h * 4);
  const X = (scene.cx * w) / scene.width;
  const Y = (scene.cy * h) / scene.height;
  const U = (scene.unit * w) / scene.width;
  const rnd = pseudo(217);
  const grid = Float32Array.from({ length: 65536 }, rnd);
  const { sin, cos, atan2, log, exp, sqrt, floor } = Math;

  function noise(x, y) {
    const a = floor(x),
      b = floor(y),
      i = (b & 255) << 8,
      j = ((b + 1) & 255) << 8,
      k = a & 255,
      l = (a + 1) & 255;
    x -= a;
    y -= b;
    x *= x * (3 - 2 * x);
    y *= y * (3 - 2 * y);
    return (
      (1 - y) * ((1 - x) * grid[i + k] + x * grid[i + l]) +
      y * ((1 - x) * grid[j + k] + x * grid[j + l])
    );
  }

  function fb(x, y) {
    let a = 0,
      b = 0.52;
    for (let m = 0; m < 6; m++) {
      a += b * noise(x, y);
      const q = 1.64 * x + 1.22 * y;
      y = 1.64 * y - 1.22 * x + 18;
      x = q + 59;
      b *= 0.514;
    }
    return a - 0.5;
  }

  const G = (x) => 1 / (1 + x * x);
  const sat = (x) => Math.min(1, Math.max(0, x));
  let i = 0;
  for (let j = 0; j < h; j++) {
    for (let k = 0; k < w; k++) {
      const dx = (k - X) / U,
        dy = (j - Y) / U;
      let x = 0.955 * dx - 0.297 * dy,
        y = (0.297 * dx + 0.955 * dy) * 1.34;
      let r = sqrt(x * x + y * y) + 0.0001;
      x += 0.19 * (r - 0.26);
      y -= 0.054 * sin(r * 4 - 1.04);
      r = sqrt(x * x + y * y) + 0.0001;
      const a = atan2(y, x),
        t = log(r),
        b = a - 1.72 * t;
      const u = cos(b) * 2.45 + r * 0.74,
        v = sin(b) * 2.45;
      const f = fb(u, v),
        n = fb(u * 2.4 + f * 3, v * 2.4 + f * 3),
        d = fb(u * 6 + 3 * n, v * 6 + f * 4);
      const warp = fb(x * 3 + f * 0.84, y * 3 + n * 0.84),
        smoke = fb(7 * x + warp * 3.5 + f * 2, 7 * y + warp * 2.8 + n);
      const mist = fb(12 * x + warp * 5 + smoke * 2, 12 * y + warp * 6 + smoke * 2);
      const fog = G((r - 0.72) / 0.66),
        depth = sat((r - 0.202) * 10);
      const cloud =
        (0.5 + f * 0.84 + n * 0.63 + d * 0.52 + warp * 0.78 + smoke * 1.06 + mist * 0.55) ** 2;
      const dust = fb(r * 52 + f * 2 + n * 0.6, cos(a) * 1.7 + sin(a) * 2.9 + r * 6);
      const streak = fb(100 * r + f * 2, 4 * sin(a) + cos(a) * 3 + r * 8);
      const base = (0.17 + cloud * (1 + dust * 0.93) + dust * 0.46 + streak * 0.43) * fog * depth;
      const hue = 0.5 + 0.5 * sin(3 * b + f * 5);

      let cold = 0,
        warm = 0,
        white = 0;
      for (let m = 0; m < gates.length; m++) {
        const z = r / gates[m] - 1;
        const intensity =
          (0.585 + 0.432 * cos(3 * a + m * 2.4)) * (1 + d * 1.06 + dust * 0.38 + smoke * 0.78);
        const light =
          intensity *
          (G(z * 10) * 0.4 + G(z * 43) * 0.74 + G(z * 172) * 1.42 + 0.32 * G((z + 0.021) * 241));
        if (isWarm(m)) {
          warm += light * 1.21;
          white += 0.45 * G(z * 220) * intensity;
        } else cold += light * 0.45;
      }

      const phase =
        a -
        1.95 * t +
        0.15 * sin(5 * r + 2 * a) +
        0.15 * f +
        0.054 * n +
        0.03 * d +
        0.044 * smoke +
        0.06 * warp +
        0.018 * mist;
      const dist = sin(1.5 * phase),
        pulse = 0.76 + 0.57 * sin(3.1 * r + 2 * a);
      const plasma = pulse * fog * depth * (1.06 + smoke * 0.85 + mist * 0.65);
      cold +=
        plasma *
        (G(dist * 3) * 0.66 +
          G(dist * 13) * 1.14 +
          G(dist * 55) * 1.88 +
          G(sin(1.5 * (phase + 0.078 + n * 0.145)) * 100) * 0.86 +
          G(sin(1.5 * (phase - 0.156 + 0.065 * warp)) * 85) * 0.46);
      white += plasma * G(dist * 102) * 2.1;
      const fil = G((r - 1.39) / 0.8) * (0.5 + 0.44 * sin(a * 4 - r));
      cold +=
        fil *
        (0.18 * G(80 * sin(2 * phase + 0.88 + f * 0.5)) +
          0.4 * G(160 * sin(phase * 2 - 0.35 + f * 0.16))) *
        depth;

      let left = scene.mobile ? 1 : sat((k - X) / U + 1.445);
      left = left * left * (3 - 2 * left);
      let fade = (0.114 + 0.886 * left) * (0.5 + 0.5 * G((r - 0.75) / 1.2));
      if (scene.mobile) fade *= 0.92;
      const spill =
        (0.38 + 0.62 * depth) * (0.65 + sin(1.8 * y - x) * 0.43) * (0.63 + warp + smoke * 0.5) ** 2;
      const red = 0.1 * spill + (0.135 + 0.32 * hue) * base + 0.15 * cold + warm + white;
      const green =
        0.2 * spill + (0.23 + 0.13 * (1 - hue)) * base + 0.72 * cold + 0.47 * warm + white;
      const blue = 0.58 * spill + (0.88 + 0.3 * hue) * base + 1.7 * cold + 0.195 * warm + white;
      const s = rnd(),
        grain = (s > 0.996 ? (s - 0.996) * 210 : 0) * 148 + (rnd() - 0.5) * 5;
      p[i++] = 4 + grain + 251 * (1 - exp(-red * fade));
      p[i++] = 8 + grain + 247 * (1 - exp(-green * fade));
      p[i++] = 23 + grain + 232 * (1 - exp(-blue * fade));
      p[i++] = 255;
    }
  }
  return p;
}

test('fillLiquidDisplacementPixels matches original pixel-by-pixel across all bevel/radius geometries', async () => {
  const { fillLiquidDisplacementPixels } = await loadTsModule('components/lab/liquidGlassMath.ts');
  const cases = [
    [1240, 64, 32, 16], // Wormhole desktop navbar
    [350, 152, 76, 24], // Studio iOS 27 pill
    [351, 153, 26, 16], // Odd dimensions
    [220, 96, 12, 36], // Wide bevel > radius reaching into rectangular core
    [48, 48, 24, 24], // Full circle / full bevel
    [33, 19, 6, 4], // Small odd widget
  ];
  for (const [w, h, radius, bevel] of cases) {
    const expected = referenceLiquidDisplacementPixels(w, h, radius, bevel);
    const actual = fillLiquidDisplacementPixels(
      new Uint8ClampedArray(w * h * 4),
      w,
      h,
      radius,
      bevel
    );
    assert.equal(
      Buffer.compare(Buffer.from(actual.buffer), Buffer.from(expected.buffer)),
      0,
      `pixel mismatch for ${w}x${h} r=${radius} bevel=${bevel}`
    );
  }
});

test('computeWormholeFieldPixels matches original worker RGBA buffer byte-for-byte on desktop & mobile', async () => {
  const sceneMod = await loadTsModule('components/three/wormholeScene.ts');
  const workerSrc = fs
    .readFileSync(
      new URL('../src/components/three/wormholeField.worker.ts', import.meta.url),
      'utf8'
    )
    .replace("import { gates, isWarm, type Scene } from './wormholeScene';", '');
  const { outputText } = ts.transpileModule(workerSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exportsObj = {};
  const fn = new Function('exports', 'gates', 'isWarm', outputText);
  fn(exportsObj, sceneMod.gates, sceneMod.isWarm);

  const scenes = [
    { width: 320, height: 180, cx: 245, cy: 82, unit: 92, ratio: 1, mobile: false },
    { width: 181, height: 263, cx: 101, cy: 112, unit: 84, ratio: 1, mobile: true },
  ];
  for (const scene of scenes) {
    for (const scale of [0.35, 0.7]) {
      const expected = referenceWormholeFieldPixels(
        scene,
        scale,
        sceneMod.gates,
        sceneMod.isWarm,
        sceneMod.pseudo
      );
      const { data: actual } = exportsObj.computeWormholeFieldPixels(scene, scale);
      assert.equal(
        Buffer.compare(Buffer.from(actual.buffer), Buffer.from(expected.buffer)),
        0,
        `RGBA buffer mismatch for mobile=${scene.mobile} scale=${scale}`
      );
    }
  }
});

test('computeGenesisState leads with soft cosmic mist before focusing sharp nebula to exact rest', async () => {
  const { computeGenesisState } = await loadTsModule('components/three/wormholeReveal.ts');
  const start = computeGenesisState(0);
  assert.equal(start.mistEase, 0);
  assert.equal(start.sharpEase, 0);
  assert.equal(start.mistAlpha, 0);
  assert.equal(start.sharpAlpha, 0);

  const mid = computeGenesisState(0.35);
  assert.ok(
    mid.mistEase > mid.sharpEase,
    `expected leading mist (${mid.mistEase}) ahead of sharp focus (${mid.sharpEase})`
  );
  assert.ok(
    mid.mistScale >= 1 && mid.sharpScale >= 1,
    'scales must stay >= 1 so viewport edges never expose borders'
  );
  assert.equal(mid.mistRotation, 0);
  assert.equal(mid.sharpRotation, 0);

  const end = computeGenesisState(1);
  assert.equal(end.sharpEase, 1);
  assert.equal(end.sharpAlpha, 1);
  assert.equal(end.sharpScale, 1);
  assert.equal(end.sharpRotation, 0);
});

test('genesis fades mist and unmasks the farthest corner continuously before full resolution', async () => {
  const { computeGenesisState } = await loadTsModule('components/three/wormholeReveal.ts');
  // Both corner samples stay between the same two Gaussian stops during the final 480 ms.
  const cornerMask = (radius) => {
    const distance = 1 / radius;
    assert.ok(distance >= 0.36 && distance <= 0.58);
    return 0.92 - ((distance - 0.36) / 0.22) * 0.34;
  };
  let previous;
  for (let frame = 0; frame <= 30; frame++) {
    const state = computeGenesisState(0.85 + frame / 200);
    const { mistAlpha, sharpMaskStrength, norm } = state;
    const mist = mistAlpha * cornerMask(0.04 + 1.85 * state.mistEase);
    const mask = cornerMask(0.03 + 2.15 * state.sharpEase);
    const sharp = state.sharpAlpha * (1 - sharpMaskStrength * (1 - mask));
    const corner = sharp + (1 - sharp) * mist;
    if (previous) {
      assert.ok(mistAlpha <= previous.mistAlpha && previous.mistAlpha - mistAlpha < 0.04);
      assert.ok(sharp >= previous.sharp && sharp - previous.sharp < 0.02);
      assert.ok(corner >= previous.corner && corner - previous.corner < 0.01, `corner at ${norm}`);
    } else {
      assert.ok(mistAlpha > 0.6 && sharp < 0.8);
    }
    if (norm >= 0.99) {
      assert.equal(mistAlpha, 0);
      assert.equal(sharpMaskStrength, 0);
      assert.equal(corner, 1);
    }
    previous = { mistAlpha, sharp, corner };
  }
});

test('bootstrap preload request stays header-clean and public caches deduplicate + invalidate on write', async (t) => {
  for (const name of ['localStorage', 'sessionStorage']) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, name);
    const data = new Map([['aether_admin_secret', 'stored-secret']]);
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: (key) => data.delete(key),
      },
    });
    t.after(() => {
      if (prev) Object.defineProperty(globalThis, name, prev);
      else delete globalThis[name];
    });
  }

  const calls = [];
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init });
    if (url === '/api/bootstrap') {
      return Response.json({
        site: { brand: '靠谱档案' },
        summary: {},
        topPurchasable: [],
        notes: [],
        projects: [],
      });
    }
    if (url === '/api/funds') {
      return Response.json({ funds: [{ code: '000001' }], summary: { totalFunds: 1 }, events: [] });
    }
    if (url.startsWith('/api/notes/')) {
      return Response.json({
        note: { slug: 'hello', title: 'Hello', content: '', toc: [], tags: [] },
        related: [],
      });
    }
    return Response.json({ ok: true });
  });

  const { api } = await import('../src/lib/api.ts?perf-preload');

  // 1. Initial getBootstrap must NOT send X-Admin-Secret or cache:'no-store' so <link rel="preload"> hits
  await api.getBootstrap();
  assert.equal(calls[0].url, '/api/bootstrap');
  assert.equal(calls[0].init.cache, undefined);
  assert.equal(calls[0].init.headers.get('X-Admin-Secret'), null);

  // 2. revalidateBootstrap uses cache:'no-cache' to allow If-None-Match -> 304
  await api.revalidateBootstrap(0);
  assert.equal(calls[1].url, '/api/bootstrap');
  assert.equal(calls[1].init.cache, 'no-cache');
  assert.equal(calls[1].init.headers.get('X-Admin-Secret'), null);

  // 3. Admin GET still receives X-Admin-Secret
  await api.adminGetFunds();
  assert.equal(calls[2].init.headers.get('X-Admin-Secret'), 'stored-secret');

  // 4. Concurrent prefetchFunds + getFunds share a single fetch and reuse fresh snapshot
  const beforeFunds = fetchMock.mock.callCount();
  const [, d1, d2] = await Promise.all([api.prefetchFunds(), api.getFunds(), api.getFunds()]);
  assert.equal(fetchMock.mock.callCount(), beforeFunds + 1);
  assert.equal(d1, d2);
  assert.equal(api.readCachedFunds(), d1);

  // 5. Mutation immediately invalidates the cached snapshot
  await api.updateFund('000001', { starred: true });
  assert.equal(api.readCachedFunds(), null);

  // 6. Keyed note detail prefetch hydrates readCachedNote synchronously
  await api.prefetchNote('hello');
  assert.equal(api.readCachedNote('hello')?.note?.slug, 'hello');
  await api.adminDeleteNote('hello');
  assert.equal(api.readCachedNote('hello'), null);
});

test('cache coherence guards: force no-store, slow-prefetch ordering, 404 eviction, radar generation & cooldown decay, silent loading upgrade', async (t) => {
  const store = new Map([['aether_admin_secret', 'stored-secret']]);
  for (const name of ['localStorage', 'sessionStorage']) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, value),
        removeItem: (key) => store.delete(key),
      },
    });
    t.after(() => {
      if (prev) Object.defineProperty(globalThis, name, prev);
      else delete globalThis[name];
    });
  }

  let nowMs = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => nowMs);

  const pendingNotes = [];
  let pendingLiveRefresh = null;
  let note404 = false;
  let pendingGlobe = null;
  const calls = [];

  t.mock.method(globalThis, 'fetch', (url, init) => {
    calls.push({ url, init });
    if (url === '/api/notes/race') {
      if (note404) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'not found' }), { status: 404 })
        );
      }
      return new Promise((resolve) => pendingNotes.push(resolve));
    }
    if (url === '/api/radar/live-refresh') {
      return new Promise((resolve) => {
        pendingLiveRefresh = resolve;
      });
    }
    if (url === '/api/admin/radar/reset') {
      return Promise.resolve(Response.json({ config: {}, overview: {} }));
    }
    if (url === '/api/radar') {
      return Promise.resolve(Response.json({ modules: [], cooldownRemaining: 45 }));
    }
    if (url === '/api/visitors/globe') {
      return new Promise((resolve) => {
        pendingGlobe = resolve;
      });
    }
    if (url.startsWith('/api/admin/visitors')) {
      return Promise.resolve(Response.json({ ok: true, deleted: 1 }));
    }
    return Promise.resolve(Response.json({ ok: true }));
  });

  const { api, subscribeLoading } = await import('../src/lib/api.ts?perf-coherence');

  // 1. Keyed cache: force:true sends cache:'no-store' and older slow prefetch cannot overwrite newer force response
  const slowPrefetch = api.getNote('race', { silent: true });
  const forcedLoad = api.getNote('race', { force: true });
  assert.equal(calls[0].init.cache, undefined);
  assert.equal(calls[1].init.cache, 'no-store');

  pendingNotes[1](
    Response.json({
      note: { slug: 'race', title: 'Fresh Forced', content: 'v2', toc: [], tags: [] },
      related: [],
    })
  );
  await forcedLoad;
  assert.equal(api.readCachedNote('race')?.note.title, 'Fresh Forced');

  pendingNotes[0](
    Response.json({
      note: { slug: 'race', title: 'Stale Prefetch', content: 'v1', toc: [], tags: [] },
      related: [],
    })
  );
  await slowPrefetch;
  assert.equal(api.readCachedNote('race')?.note.title, 'Fresh Forced');

  // 2. 404 on forced reload evicts stale entry
  note404 = true;
  await assert.rejects(() => api.getNote('race', { force: true }));
  assert.equal(api.readCachedNote('race'), null);

  // 3. refreshRadarLive does not resurrect stale dashboard if adminResetRadarConfig invalidated in between
  const livePromise = api.refreshRadarLive();
  await api.adminResetRadarConfig('all');
  pendingLiveRefresh(
    Response.json({
      executed: true,
      dashboard: {
        modules: [{ key: 'stale', title: 'Stale', subtitle: '', enabled: true }],
        cooldownRemaining: 60,
      },
    })
  );
  await livePromise;
  assert.equal(api.readCachedRadar(), null);

  // 4. Radar cooldownRemaining decays accurately by elapsed seconds on readCachedRadar()
  await api.getRadar();
  assert.equal(api.readCachedRadar()?.cooldownRemaining, 45);
  nowMs += 12_400;
  assert.equal(api.readCachedRadar()?.cooldownRemaining, 33);

  // 5. Non-silent getVisitorGlobe joining an in-flight silent prefetch bumps loading bar, and adminDeleteVisitors invalidates globe cache
  const loadingCounts = [];
  const unsub = subscribeLoading((c) => loadingCounts.push(c));
  const silentGlobe = api.getVisitorGlobe({ silent: true });
  assert.equal(loadingCounts[loadingCounts.length - 1], 0);
  const foregroundGlobe = api.getVisitorGlobe({ silent: false });
  assert.equal(loadingCounts[loadingCounts.length - 1], 1);
  pendingGlobe(
    Response.json({
      home: { city: '上海', country: '中国', lat: 31.2, lon: 121.4, visits: 0, uniqueIps: 0 },
      points: [{ city: '北京', country: '中国', lat: 39.9, lon: 116.4, visits: 1, uniqueIps: 1 }],
      totalVisits: 1,
      uniqueIps: 1,
    })
  );
  await Promise.all([silentGlobe, foregroundGlobe]);
  unsub();
  assert.equal(loadingCounts[loadingCounts.length - 1], 0);
  assert.equal(api.readCachedVisitorGlobe()?.points.length, 1);

  await api.adminDeleteVisitors({ ip: '1.2.3.4' });
  assert.equal(api.readCachedVisitorGlobe(), null);
});

test('buildLiquidDisplacementMap guards zero size, caches LRU results and reuses canvas', async (t) => {
  const { buildLiquidDisplacementMap } = await loadTsModule('components/lab/liquidGlassMath.ts');
  const prevDoc = globalThis.document;
  let createCount = 0;
  let encodeCount = 0;
  t.after(() => {
    if (prevDoc) globalThis.document = prevDoc;
    else delete globalThis.document;
  });
  globalThis.document = {
    createElement() {
      createCount++;
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            putImageData() {},
          };
        },
        toDataURL() {
          encodeCount++;
          return `data:image/png;base64,frame-${encodeCount}`;
        },
      };
    },
  };

  assert.equal(buildLiquidDisplacementMap(0, 152, 20, 16), '');
  assert.equal(buildLiquidDisplacementMap(350, 0, 20, 16), '');
  assert.equal(createCount, 0);

  const a = buildLiquidDisplacementMap(350, 152, 26, 16);
  const b = buildLiquidDisplacementMap(350, 152, 26, 16);
  const c = buildLiquidDisplacementMap(350, 152, 76, 24);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(createCount, 1);
  assert.equal(encodeCount, 2);
});

test('remainingSeconds computes clean ceiling countdowns without negative or NaN values', () => {
  const code = fs.readFileSync(
    new URL('../src/components/layout/CooldownTicker.tsx', import.meta.url),
    'utf8'
  );
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, {
    exports: mod.exports,
    module: mod,
    require: createRequire(import.meta.url),
  });
  const { remainingSeconds } = mod.exports;
  assert.equal(remainingSeconds(0, 10_000), 0);
  assert.equal(remainingSeconds(NaN, 10_000), 0);
  assert.equal(remainingSeconds(9_500, 10_000), 0);
  assert.equal(remainingSeconds(10_001, 10_000), 1);
  assert.equal(remainingSeconds(25_200, 10_000), 16);
});

test('wormhole anti-flash compositing invariants: viewport-capped leaf blur, released entrance filters, isolated optical styles', () => {
  const readSrc = (rel) => fs.readFileSync(new URL('../src/' + rel, import.meta.url), 'utf8');
  const css = readSrc('index.css');
  const appTsx = readSrc('App.tsx');
  const adminTsx = readSrc('pages/AdminPage.tsx');
  const opticalTsx = readSrc('components/layout/WormholeLiquidGlassFilters.tsx');

  // 1. Pure-leaf glass underlay caps live backdrop-filter strictly to <= 100lvh while static tint spans inset: 0
  assert.match(css, /\.wormhole-panel-glass\s*\{[^}]*overflow:\s*clip;/s);
  assert.match(
    css,
    /\.wormhole-panel-glass::after\s*\{[^}]*inset:\s*0;[^}]*background:\s*var\(--glass-content-fill\);/s
  );
  assert.match(
    css,
    /\.wormhole-panel-blur\s*\{[^}]*position:\s*sticky;[^}]*height:\s*100lvh;[^}]*max-height:\s*100%;[^}]*backdrop-filter:\s*blur\(var\(--glass-content-blur\)\);/s
  );
  // Never revert tall reading panels back to full-document inset:0 backdrop-filter pseudo-elements
  assert.doesNotMatch(css, /\.mx-auto[^{]*::before\s*\{[^}]*backdrop-filter/s);
  assert.doesNotMatch(css, /\.wormhole-admin-stage::before\s*\{[^}]*backdrop-filter/s);

  // 2. Wormhole backdrop retains GPU layer locks and <main> keeps positive z-index on all wormhole routes
  assert.match(
    css,
    /\.wormhole-backdrop\s*\{[^}]*transform:\s*translateZ\(0\);[^}]*backface-visibility:\s*hidden;/s
  );
  assert.match(appTsx, /WormholePanelGlass/);
  assert.match(adminTsx, /WormholePanelGlass/);

  // 3. Entrance animations & reveal transitions release filter/transform back to none after completion
  assert.doesNotMatch(css, /filter:\s*blur\(0(?:px)?\)/);
  assert.match(
    css,
    /@keyframes fadeUp\s*\{[\s\S]*?to\s*\{[^}]*transform:\s*none;[^}]*filter:\s*none;/
  );
  assert.match(css, /\.reveal-visible\s*\{[^}]*transform:\s*none;[^}]*filter:\s*none;/s);

  // 4. Hero decorative glows avoid GPU filter:blur(64px) RenderPasses over panel rounded corners
  for (const page of [
    'pages/RadarPage.tsx',
    'pages/FundsPage.tsx',
    'pages/EtfPage.tsx',
    'pages/StocksPage.tsx',
  ]) {
    assert.doesNotMatch(readSrc(page), /\bblur-3xl\b/);
  }

  // 5. Optical backdrop rules mount one <style> per surface so popovers never rewrite .site-navbar's style tag
  assert.match(opticalTsx, /data-wormhole-optical=\{id\}/);
  assert.doesNotMatch(opticalTsx, /\.join\('\\n'\)/);
});
