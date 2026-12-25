#!/usr/bin/env node
import assert from 'node:assert/strict';

const siteUrl = (process.env.SITE_URL || 'https://kaopu.yellven.top').replace(/\/+$/, '');
const preDeployTotalRaw = process.env.PRE_DEPLOY_TOTAL_FUNDS;
const preDeployTotal =
  preDeployTotalRaw !== undefined && preDeployTotalRaw !== '' && Number.isFinite(Number(preDeployTotalRaw))
    ? Number(preDeployTotalRaw)
    : null;
const minTotalFunds = Number(process.env.MIN_TOTAL_FUNDS || '60');

async function fetchWithTimeout(url, timeoutMs = 10_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'observatory-verify/1.0' } });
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

  const boot304 = await fetch(`${siteUrl}/api/bootstrap`, {
    headers: { 'User-Agent': 'observatory-verify/1.0', 'If-None-Match': bootEtag },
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

  console.log(`HTTPS /           -> 200 (title: ${title}, assets verified: ${new Set(assetMatches).size})`);
  console.log(`HTTPS /api/health -> ${JSON.stringify(health)}`);
  console.log(
    `HTTPS /api/boot   -> ${boot.site.brand} | funds ${summary.purchasableCount}/${summary.totalFunds} | notes ${boot.notes.length} | projects ${boot.projects.length}`
  );
  if (preDeployTotal !== null) {
    console.log(`Invariant check   -> totalFunds ${preDeployTotal} -> ${summary.totalFunds} (OK)`);
  }
}

main().catch((err) => {
  console.error(`❌ Production verification failed: ${err?.message || err}`);
  process.exit(1);
});
