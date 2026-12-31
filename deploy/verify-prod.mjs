#!/usr/bin/env node
import assert from 'node:assert/strict';

const siteUrl = (process.env.SITE_URL || 'https://kaopu.yellven.top').replace(/\/+$/, '');
const preDeployTotalRaw = process.env.PRE_DEPLOY_TOTAL_FUNDS;
const preDeployTotal =
  preDeployTotalRaw !== undefined && preDeployTotalRaw !== '' && Number.isFinite(Number(preDeployTotalRaw))
    ? Number(preDeployTotalRaw)
    : null;
const minTotalFunds = Number(process.env.MIN_TOTAL_FUNDS || '60');

async function fetchWithTimeout(url, { headers, timeoutMs = 10_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'observatory-verify/1.0', ...headers } });
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  // 1. Homepage HTML + static assets
  const homeRes = await fetchWithTimeout(`${siteUrl}/`);
  assert.equal(homeRes.status, 200, `Homepage returned HTTP ${homeRes.status}`);
  const html = await homeRes.text();
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  assert.ok(titleMatch, 'Homepage HTML missing <title>');
  const title = titleMatch[1].trim();
  assert.equal(/YELLVEN/i.test(title), false, `Homepage <title> contains stale brand: ${title}`);

  const assetMatches = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(assetMatches.length > 0, 'Homepage HTML missing built /assets/* references');
  for (const assetPath of new Set(assetMatches)) {
    const assetRes = await fetchWithTimeout(`${siteUrl}${assetPath}`);
    assert.equal(assetRes.status, 200, `Static asset ${assetPath} returned HTTP ${assetRes.status}`);
  }

  // 2. Backend health
  const healthRes = await fetchWithTimeout(`${siteUrl}/api/health`);
  assert.equal(healthRes.status, 200, `/api/health returned HTTP ${healthRes.status}`);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok', `/api/health status is ${health.status}`);

  // 3. Bootstrap payload + weak ETag 304 conditional revalidation
  const bootRes = await fetchWithTimeout(`${siteUrl}/api/bootstrap`);
  assert.equal(bootRes.status, 200, `/api/bootstrap returned HTTP ${bootRes.status}`);
  const bootEtag = bootRes.headers.get('etag') || '';
  assert.ok(bootEtag.startsWith('W/"'), `/api/bootstrap missing weak ETag: ${bootEtag}`);
  const boot = await bootRes.json();
  assert.ok(boot?.site?.brand && boot.site.brand.trim().length > 0, '/api/bootstrap missing site.brand');
  assert.ok(Array.isArray(boot.notes) && boot.notes.length > 0, '/api/bootstrap notes list is empty');
  assert.ok(Array.isArray(boot.projects) && boot.projects.length > 0, '/api/bootstrap projects list is empty');

  assert.ok(Object.hasOwn(boot, 'intelPreview'), '/api/bootstrap missing intelPreview');
  const intelPage = await fetchWithTimeout(`${siteUrl}/intel`);
  assert.equal(intelPage.status, 200, '/intel page unavailable');
  assert.ok((await intelPage.text()).includes('id="root"'), '/intel missing app root');
  const intelRes = await fetchWithTimeout(`${siteUrl}/api/intel`);
  assert.equal(intelRes.status, 200);
  const intelTag = intelRes.headers.get('etag') || '';
  assert.ok(intelTag.startsWith('W/"'), '/api/intel missing weak ETag');
  const intel = await intelRes.json();
  assert.ok(Array.isArray(intel.items) && intel.sources.length === 4 && intel.availableDates.length <= 14);
  assert.equal((await fetchWithTimeout(`${siteUrl}/api/intel`, { headers: { 'If-None-Match': intelTag } })).status, 304);
  assert.equal((await fetchWithTimeout(`${siteUrl}/api/admin/intel`)).status, 401);

  const boot304 = await fetchWithTimeout(`${siteUrl}/api/bootstrap`, {
    headers: { 'If-None-Match': bootEtag },
  });
  assert.equal(boot304.status, 304, `/api/bootstrap If-None-Match expected 304, got ${boot304.status}`);

  // 4. Funds payload & invariants
  const fundsRes = await fetchWithTimeout(`${siteUrl}/api/funds`);
  assert.equal(fundsRes.status, 200, `/api/funds returned HTTP ${fundsRes.status}`);
  const cacheControl = (fundsRes.headers.get('cache-control') || '').toLowerCase();
  assert.ok(
    cacheControl.includes('no-cache') || cacheControl.includes('no-store'),
    `/api/funds missing no-cache/no-store Cache-Control: ${cacheControl}`
  );
  const fundsEtag = fundsRes.headers.get('etag') || '';
  assert.ok(fundsEtag.startsWith('W/"'), `/api/funds missing weak ETag: ${fundsEtag}`);

  const fundsPayload = await fundsRes.json();
  const summary = fundsPayload?.summary;
  const funds = fundsPayload?.funds;
  assert.ok(summary && Array.isArray(funds), '/api/funds missing summary or funds array');
  assert.ok(
    summary.totalFunds >= minTotalFunds,
    `totalFunds dropped below floor (${summary.totalFunds} < ${minTotalFunds})`
  );
  if (preDeployTotal !== null && preDeployTotal > 0) {
    assert.ok(
      summary.totalFunds >= preDeployTotal - 1,
      `totalFunds dropped unexpectedly after deploy: ${preDeployTotal} -> ${summary.totalFunds}`
    );
  }

  const validStatuses = new Set(['open', 'limited', 'suspended', 'pending']);
  assert.equal(summary.totalFunds, summary.purchasableCount + summary.suspendedCount + summary.pendingCount);
  assert.ok(boot.topPurchasable.every(f => !('note' in f) && ['open', 'limited'].includes(f.status)),
    'Invalid public fund preview');
  const auth = await (await fetchWithTimeout(`${siteUrl}/api/auth/status`)).json();
  assert.ok(auth.protected && (auth.googleEnabled || auth.secretEnabled), 'Admin login is not configured');
  for (const f of funds) {
    assert.ok(!('note' in f), 'Unexpected private note in public fund');
    if (f.status === 'pending') assert.ok(f.stale && !f.fetchedAt);
    assert.match(String(f.code || ''), /^\d{6}$/, `Invalid fund code: ${f.code}`);
    assert.ok(validStatuses.has(f.status), `Invalid status for ${f.code}: ${f.status}`);
    // Guard against the exact regression where an undisclosed limited share with direct=0 flaps out of suspended.
    assert.equal(
      f.status === 'limited' && f.effectiveDailyLimit === null && f.directDailyLimit === 0,
      false,
      `Unreconciled limited share with directDailyLimit=0 detected: ${f.code} (${f.name})`
    );
  }

  // 5. Core public read-only APIs (Radar, ETF, Stocks, K-line, NDX, Changelog, Visitors Globe)
  const [radarRes, etfRes, stocks13fRes, stocksChainsRes, klineStatsRes, klineBoardRes, ndxRes, changelogRes, globeRes, adminGuardRes, adminEtfGuardRes] =
    await Promise.all([
      fetchWithTimeout(`${siteUrl}/api/radar`),
      fetchWithTimeout(`${siteUrl}/api/etf`),
      fetchWithTimeout(`${siteUrl}/api/stocks/13f`),
      fetchWithTimeout(`${siteUrl}/api/stocks/chains`),
      fetchWithTimeout(`${siteUrl}/api/kline/stats`),
      fetchWithTimeout(`${siteUrl}/api/kline/leaderboard`),
      fetchWithTimeout(`${siteUrl}/api/ndx/history`),
      fetchWithTimeout(`${siteUrl}/api/changelog`),
      fetchWithTimeout(`${siteUrl}/api/visitors/globe`),
      fetchWithTimeout(`${siteUrl}/api/admin/server-metrics`),
      fetchWithTimeout(`${siteUrl}/api/admin/etf`),
    ]);

  assert.equal(radarRes.status, 200, `/api/radar returned HTTP ${radarRes.status}`);
  const radar = await radarRes.json();
  assert.ok(Array.isArray(radar?.modules) && radar.modules.length > 0, '/api/radar modules missing');
  assert.ok(radar?.health && typeof radar.health === 'object', '/api/radar health missing');

  assert.equal(etfRes.status, 200, `/api/etf returned HTTP ${etfRes.status}`);
  const etfEtag = etfRes.headers.get('etag') || '';
  assert.ok(etfEtag.startsWith('W/"'), `/api/etf missing weak ETag: ${etfEtag}`);
  const etf = await etfRes.json();
  assert.ok(Array.isArray(etf?.items) && etf.items.length >= 20, '/api/etf items missing or incomplete');
  assert.ok(etf?.verdict && typeof etf.verdict === 'object', '/api/etf verdict missing');
  assert.ok(etf?.coreSummary && typeof etf.coreSummary === 'object', '/api/etf coreSummary missing');

  assert.equal(stocks13fRes.status, 200, `/api/stocks/13f returned HTTP ${stocks13fRes.status}`);
  const stocks13f = await stocks13fRes.json();
  assert.ok(Array.isArray(stocks13f?.managers), '/api/stocks/13f managers missing');

  assert.equal(stocksChainsRes.status, 200, `/api/stocks/chains returned HTTP ${stocksChainsRes.status}`);
  const stocksChains = await stocksChainsRes.json();
  assert.ok(Array.isArray(stocksChains?.chains) && stocksChains.chains.length > 0, '/api/stocks/chains missing chains');

  assert.equal(klineStatsRes.status, 200, `/api/kline/stats returned HTTP ${klineStatsRes.status}`);
  const klineStats = await klineStatsRes.json();
  assert.equal(typeof klineStats?.synced, 'number', '/api/kline/stats synced missing');
  assert.ok(typeof klineStats?.total === 'number' && klineStats.total > 0, '/api/kline/stats total invalid');

  assert.equal(klineBoardRes.status, 200, `/api/kline/leaderboard returned HTTP ${klineBoardRes.status}`);
  const klineBoard = await klineBoardRes.json();
  assert.ok(Array.isArray(klineBoard?.entries), '/api/kline/leaderboard entries missing');

  assert.equal(ndxRes.status, 200, `/api/ndx/history returned HTTP ${ndxRes.status}`);
  const ndx = await ndxRes.json();
  assert.ok(Array.isArray(ndx?.points), '/api/ndx/history points missing');

  assert.equal(changelogRes.status, 200, `/api/changelog returned HTTP ${changelogRes.status}`);
  const changelog = await changelogRes.json();
  assert.ok(Array.isArray(changelog?.entries) && changelog.entries.length > 0, '/api/changelog entries empty');
  assert.equal(changelog?.summary?.total, changelog.entries.length, '/api/changelog summary total mismatch');

  assert.equal(globeRes.status, 200, `/api/visitors/globe returned HTTP ${globeRes.status}`);
  const globeText = await globeRes.text();
  const globe = JSON.parse(globeText);
  assert.ok(globe && typeof globe === 'object', '/api/visitors/globe invalid payload');
  assert.equal(/"ip"\s*:/.test(globeText), false, '/api/visitors/globe leaked private ip field');

  assert.equal(adminGuardRes.status, 401, `/api/admin/server-metrics expected 401 without auth, got ${adminGuardRes.status}`);
  assert.equal(adminEtfGuardRes.status, 401, `/api/admin/etf expected 401 without auth, got ${adminEtfGuardRes.status}`);

  console.log(`HTTPS /           -> 200 (title: ${title}, assets verified: ${new Set(assetMatches).size})`);
  console.log(`HTTPS /api/health -> ${JSON.stringify(health)}`);
  console.log(
    `HTTPS /api/boot   -> ${boot.site.brand} | funds ${summary.purchasableCount}/${summary.totalFunds} | notes ${boot.notes.length} | projects ${boot.projects.length}`
  );
  console.log(
    `HTTPS domains     -> radar ${radar.modules.length} mods | etf ${etf.items.length} items | 13f ${stocks13f.managers.length} mgrs | chains ${stocksChains.chains.length} | kline ${klineStats.synced}/${klineStats.total} | changelog ${changelog.entries.length} | admin 401`
  );
  if (preDeployTotal !== null) {
    console.log(`Invariant check   -> totalFunds ${preDeployTotal} -> ${summary.totalFunds} (OK)`);
  }
}

main().catch((err) => {
  console.error(`❌ Production verification failed: ${err?.message || err}`);
  process.exit(1);
});
