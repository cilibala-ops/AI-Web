export type * from './radarTypes';
export type * from './stocksTypes';

import type { IntelHomePreview } from './intelTypes';
import type { RadarAdminOverview, RadarConfig, RadarPublicDashboard } from './radarTypes';
import type {
  StockMatch,
  Stocks13F,
  StocksChains,
  StocksEarnings,
  StocksManager,
  StocksManagerDetail,
  StockXRayData,
} from './stocksTypes';

export interface SocialLink {
  label: string;
  url: string;
  icon: string;
}

export interface TimelineItem {
  period: string;
  role: string;
  org: string;
  description: string;
  tags: string[];
}

export interface HomeSections {
  fundsTitle: string;
  fundsSubtitle: string;
  projectsTitle: string;
  notesTitle: string;
  profileTitle: string;
}

export const DEFAULT_HOME_SECTIONS: HomeSections = {
  fundsTitle: '美股场外限购雷达',
  fundsSubtitle: '纳斯达克 100 · 标普 500 场外限购实时概览',
  projectsTitle: '精选作品',
  notesTitle: '笔记与文章',
  profileTitle: '个人简介',
};

export interface SiteConfig {
  brand: string;
  brandSub: string;
  ownerName: string;
  role: string;
  location: string;
  status: string;
  tagline: string;
  heroTitle: string;
  heroDesc: string;
  bio: string;
  skills: string[];
  socials: SocialLink[];
  timeline: TimelineItem[];
  homeSections?: HomeSections;
  footerNote: string;
}

export type ChangelogLevel = 'milestone' | 'major' | 'minor';

export interface SaveChangelogPayload {
  date: string;
  sortOrder: number;
  level: ChangelogLevel;
  version: string;
  title: string;
  summary: string;
  details: string[];
  tags: string[];
  commitRef: string;
}

export interface ChangelogEntry extends SaveChangelogPayload {
  id: string;
  source: 'release' | 'manual';
  createdAt: string;
  updatedAt: string;
}

export interface ChangelogSummary {
  total: number;
  milestoneCount: number;
  majorCount: number;
  minorCount: number;
}

export interface ChangelogPayload {
  entries: ChangelogEntry[];
  summary: ChangelogSummary;
}

export interface FundItem {
  code: string;
  indexType: 'nasdaq100' | 'sp500' | 'other' | string;
  shareClass: 'A' | 'C' | 'D' | 'E' | 'F' | 'I' | 'T' | 'USD' | 'OTHER' | string;
  note?: string;
  starred: boolean;
  createdAt: string;
  updatedAt: string;
  name: string;
  company: string;
  manager: string;
  status: 'open' | 'limited' | 'suspended' | 'pending';
  rawStatus: string;
  statusRemark: string;
  effectiveDailyLimit: number | null;
  directDailyLimit: number | null;
  minSubscribe: number | null;
  feeRate: string;
  nav: number | null;
  navDate: string;
  dailyChange: number | null;
  return1m: number | null;
  return6m: number | null;
  return1y: number | null;
  return3y: number | null;
  returnYtd: number | null;
  returnSince: number | null;
  inceptionDate: string;
  fundSize: number | null;
  fundSizeDate: string;
  managementFee: string;
  custodyFee: string;
  salesServiceFee: string;
  trackingError: number | null;
  history: LimitEvent[];
  fetchedAt: string;
  stale: boolean;
}

export interface LimitEvent {
  id: number;
  code: string;
  fundName: string;
  prevStatus: string;
  newStatus: string;
  prevLimit: number | null;
  newLimit: number | null;
  limitChannel?: 'agency' | 'direct';
  changeType:
    | 'added'
    | 'direct_relaxed'
    | 'direct_tightened'
    | 'relaxed'
    | 'tightened'
    | 'suspended'
    | 'reopened'
    | 'changed'
    | string;
  detectedAt: string;
}

export interface FundSummary {
  totalFunds: number;
  purchasableCount: number;
  openCount: number;
  limitedCount: number;
  suspendedCount: number;
  pendingCount: number;
  totalDailyQuota: number;
  totalDirectQuota: number;
  hasUnlimited: boolean;
  nasdaqTotal: number;
  nasdaqPurchasable: number;
  sp500Total: number;
  sp500Purchasable: number;
  lastUpdated: string;
  cacheTtlSeconds: number;
}

export interface FundsDashboard {
  funds: FundItem[];
  summary: FundSummary;
  events: LimitEvent[];
}

export const subscriptionScopes = {
  all: '全部人民币基金',
  nasdaq100: '仅纳斯达克 100',
  sp500: '仅标普 500',
  watched: '仅当前关注列表',
} as const;

export type SubscriptionScope = keyof typeof subscriptionScopes;

export interface FundSubscriptionInput {
  email: string;
  code: string;
  scope: SubscriptionScope;
  fundCodes: string[];
}

export interface FundSubscriber extends Omit<FundSubscriptionInput, 'code'> {
  id: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastNotifiedAt: string;
}

export interface AdminSubscribersPayload {
  subscribers: FundSubscriber[];
  total: number;
  activeCount: number;
  inactiveCount: number;
  smtpEnabled: boolean;
  pendingDigestCount?: number;
  pendingRetryCount?: number;
  nextDigestAt?: string;
}

export type AdminUpdateSubscriberInput = Partial<
  Pick<FundSubscriber, 'scope' | 'fundCodes' | 'active'>
>;

export interface VisitorSummary {
  totalVisits: number;
  uniqueIps: number;
  todayVisits: number;
  todayUniqueIps: number;
  last7dVisits: number;
}

export interface VisitorIPItem {
  ip: string;
  visitCount: number;
  country: string;
  region: string;
  city: string;
  location: string;
  firstSeenAt: string;
  lastSeenAt: string;
  lastPath: string;
  lastReferrer: string;
  lastUserAgent: string;
}

export interface VisitorLogItem {
  id: number;
  ip: string;
  location: string;
  path: string;
  referrer: string;
  userAgent: string;
  visitedAt: string;
}

export interface AdminVisitorsPayload {
  summary: VisitorSummary;
  view: 'ips' | 'logs';
  total: number;
  page: number;
  pageSize: number;
  ips: VisitorIPItem[];
  logs: VisitorLogItem[];
}

export interface AdminVisitorsQuery {
  view?: 'ips' | 'logs';
  ip?: string;
  q?: string;
  range?: '24h' | '7d' | '30d' | 'all';
  sort?: 'last_seen' | 'visit_count';
  page?: number;
  pageSize?: number;
}

export interface TOCItem {
  id: string;
  text: string;
  level: number;
}

export interface NoteMeta {
  slug: string;
  title: string;
  date: string;
  category: string;
  tags: string[];
  summary: string;
  related: string[];
  readingTime: number;
  featured: boolean;
  views: number;
  likes: number;
}

export interface NoteDetail extends NoteMeta {
  metricId?: string;
  content: string;
  toc: TOCItem[];
}

export interface GraphNode {
  id: string;
  label: string;
  type: 'note' | 'tag';
  category?: string;
  slug?: string;
  weight: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: 'tag' | 'related';
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface ProjectMeta {
  slug: string;
  title: string;
  subtitle: string;
  date: string;
  status: string;
  accent: 'cyan' | 'amber' | 'violet' | string;
  tags: string[];
  summary: string;
  highlights: string[];
  demoUrl: string;
  repoUrl: string;
  featured: boolean;
  views: number;
  likes: number;
}

export interface ProjectDetail extends ProjectMeta {
  metricId?: string;
  content: string;
  toc: TOCItem[];
}

export interface BootstrapMilestone {
  id: string;
  date: string;
  title: string;
  level: ChangelogLevel;
}

export interface BootstrapPayload {
  site: SiteConfig;
  summary: FundSummary;
  topPurchasable: FundItem[];
  notes: NoteMeta[];
  projects: ProjectMeta[];
  milestones?: BootstrapMilestone[];
  intelPreview?: IntelHomePreview | null;
}

export interface AuthUser {
  email: string;
  name: string;
  picture: string;
  exp: number;
}

export interface AuthMe {
  authenticated: boolean;
  protected: boolean;
  googleEnabled: boolean;
  secretEnabled: boolean;
  user: AuthUser | null;
  viaCookie: boolean;
}

export interface SaveNotePayload {
  slug: string;
  title: string;
  date: string;
  category: string;
  tags: string[];
  summary: string;
  related: string[];
  featured: boolean;
  content: string;
}

export interface SaveProjectPayload {
  slug: string;
  title: string;
  subtitle: string;
  date: string;
  status: string;
  accent: string;
  tags: string[];
  summary: string;
  highlights: string[];
  demoUrl: string;
  repoUrl: string;
  featured: boolean;
  content: string;
}

export interface ServerCPUMetrics {
  cores: number;
  usagePercent: number;
  load1: number;
  load5: number;
  load15: number;
  available: boolean;
}

export interface ServerMemoryMetrics {
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usagePercent: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  available: boolean;
}

export interface ServerDiskMetrics {
  mount: string;
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usagePercent: number;
  available: boolean;
}

export interface ServerNetworkMetrics {
  rxMbps: number;
  txMbps: number;
  totalMbps: number;
  peakMbps: number;
  bandwidthLimitMbps: number;
  rxTotalBytes: number;
  txTotalBytes: number;
  interfaces: string[];
  available: boolean;
}

export interface ServerProcessMetrics {
  pid: number;
  uptimeSeconds: number;
  goroutines: number;
  memAllocBytes: number;
  memSysBytes: number;
  dbSizeBytes: number;
}

export interface ServerMetricsSnapshot {
  timestamp: string;
  hostname: string;
  os: string;
  arch: string;
  uptimeSeconds: number;
  cpu: ServerCPUMetrics;
  memory: ServerMemoryMetrics;
  disk: ServerDiskMetrics;
  network: ServerNetworkMetrics;
  process: ServerProcessMetrics;
}

export interface ServerMetricsHistoryPoint {
  timestamp: string;
  cpuPercent: number;
  memPercent: number;
  rxMbps: number;
  txMbps: number;
}

export interface ServerMetricsReport {
  current: ServerMetricsSnapshot;
  history: ServerMetricsHistoryPoint[];
  sampleIntervalSeconds: number;
}

const ADMIN_KEY_STORAGE = 'aether_admin_secret';
const CACHE_PREFIX = 'yellven_swr_v2:';
// Older public snapshots could include personal fund notes.
try {
  for (const key of ['bootstrap', 'funds']) localStorage.removeItem('yellven_swr_v1:' + key);
} catch {
  /* Storage is optional. */
}

// Global in-flight request counter for the top progressive shimmer bar
let inflightCount = 0;
const loadingListeners = new Set<(count: number) => void>();

export function subscribeLoading(fn: (count: number) => void): () => void {
  loadingListeners.add(fn);
  fn(inflightCount);
  return () => {
    loadingListeners.delete(fn);
  };
}

function bumpLoading(delta: number) {
  inflightCount = Math.max(0, inflightCount + delta);
  loadingListeners.forEach((fn) => fn(inflightCount));
}

const swrParseMemo = new Map<string, { raw: string; ts: number; data: unknown }>();

function readSWRCacheWithAge<T>(
  key: string,
  maxAgeMs = 1000 * 60 * 30
): { data: T; ageMs: number } | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) {
      swrParseMemo.delete(key);
      return null;
    }
    const memo = swrParseMemo.get(key);
    if (memo && memo.raw === raw) {
      const ageMs = Math.max(0, Date.now() - memo.ts);
      if (ageMs > maxAgeMs) return null;
      return { data: memo.data as T, ageMs };
    }
    const parsed = JSON.parse(raw) as { ts: number; data: T };
    if (!parsed || typeof parsed.ts !== 'number') return null;
    if (swrParseMemo.size >= 24 && !swrParseMemo.has(key)) {
      const oldest = swrParseMemo.keys().next().value;
      if (oldest !== undefined) swrParseMemo.delete(oldest);
    }
    swrParseMemo.set(key, { raw, ts: parsed.ts, data: parsed.data });
    const ageMs = Math.max(0, Date.now() - parsed.ts);
    if (ageMs > maxAgeMs) return null;
    return { data: parsed.data, ageMs };
  } catch {
    return null;
  }
}

export function readSWRCache<T>(key: string, maxAgeMs = 1000 * 60 * 30): T | null {
  return readSWRCacheWithAge<T>(key, maxAgeMs)?.data ?? null;
}

export function writeSWRCache<T>(key: string, data: T): void {
  try {
    const ts = Date.now();
    const raw = JSON.stringify({ ts, data });
    localStorage.setItem(CACHE_PREFIX + key, raw);
    swrParseMemo.set(key, { raw, ts, data });
  } catch {
    // ignore storage quota errors
  }
}

export function clearSWRCache(key?: string): void {
  try {
    if (key) {
      swrParseMemo.delete(key);
      localStorage.removeItem(CACHE_PREFIX + key);
      return;
    }
    swrParseMemo.clear();
    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith(CACHE_PREFIX)) localStorage.removeItem(k);
    });
  } catch {
    // ignore
  }
}

export function getStoredAdminSecret(): string {
  try {
    return localStorage.getItem(ADMIN_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setStoredAdminSecret(secret: string): void {
  try {
    if (secret) {
      localStorage.setItem(ADMIN_KEY_STORAGE, secret);
    } else {
      localStorage.removeItem(ADMIN_KEY_STORAGE);
    }
  } catch {
    // ignore storage quota errors
  }
}

export async function apiRequest<T>(
  path: string,
  init?: RequestInit & { silent?: boolean }
): Promise<T> {
  const { silent, ...fetchInit } = init ?? {};
  const headers = new Headers(fetchInit.headers);
  if (!headers.has('Content-Type') && fetchInit.body) {
    headers.set('Content-Type', 'application/json');
  }
  const method = (fetchInit.method || 'GET').toUpperCase();
  const needsAdminSecret =
    (method !== 'GET' &&
      !path.startsWith('/api/kline/') &&
      path !== '/api/stocks/chains/refresh') ||
    path.startsWith('/api/admin/') ||
    path.startsWith('/api/auth/');
  const secret = needsAdminSecret ? getStoredAdminSecret() : '';
  if (secret) {
    headers.set('X-Admin-Secret', secret);
  }

  if (!silent) bumpLoading(1);
  try {
    const res = await fetch(path, { ...fetchInit, headers, credentials: 'include' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `请求失败 (${res.status})`) as Error & {
        status?: number;
        needAuth?: boolean;
      };
      err.status = res.status;
      err.needAuth = Boolean(data.needAuth);
      throw err;
    }
    return data as T;
  } finally {
    if (!silent) bumpLoading(-1);
  }
}

const request = apiRequest;

let bootstrapPromise: Promise<BootstrapPayload> | null = null;
let bootstrapInFlight: Promise<BootstrapPayload> | null = null;
let lastBootstrapFetchedAt = 0;
let bootstrapReqSeq = 0;
const bootstrapListeners = new Set<(data: BootstrapPayload) => void>();

function fetchBootstrap(silent: boolean, revalidate = false) {
  const seq = ++bootstrapReqSeq;
  const init: RequestInit & { silent?: boolean } = revalidate
    ? { cache: 'no-cache', silent }
    : { silent };
  bootstrapInFlight = request<BootstrapPayload>('/api/bootstrap', init)
    .then((data) => {
      if (seq !== bootstrapReqSeq) return data;
      lastBootstrapFetchedAt = Date.now();
      bootstrapPromise = Promise.resolve(data);
      writeSWRCache('bootstrap', data);
      bootstrapListeners.forEach((fn) => fn(data));
      return data;
    })
    .finally(() => {
      if (seq === bootstrapReqSeq) bootstrapInFlight = null;
    });
  return bootstrapInFlight;
}

export function subscribeBootstrap(fn: (data: BootstrapPayload) => void): () => void {
  bootstrapListeners.add(fn);
  // A remount can reuse the in-memory result even when localStorage is unavailable.
  const cached = bootstrapPromise;
  if (cached) {
    void cached.then((data) => {
      if (cached === bootstrapPromise && bootstrapListeners.has(fn)) fn(data);
    });
  }
  return () => {
    bootstrapListeners.delete(fn);
  };
}

type ChangelogOptions = { silent?: boolean; force?: boolean };
const CHANGELOG_FRESH_MS = 15_000;

function validChangelog(data: ChangelogPayload | null): data is ChangelogPayload {
  const strings = (items: unknown) =>
    Array.isArray(items) && items.every((item) => typeof item === 'string');
  return (
    Array.isArray(data?.entries) &&
    data.summary?.total === data.entries.length &&
    data.entries.every(
      (e) =>
        e &&
        typeof e.id === 'string' &&
        typeof e.title === 'string' &&
        typeof e.date === 'string' &&
        ['milestone', 'major', 'minor'].includes(e.level) &&
        typeof e.summary === 'string' &&
        typeof e.commitRef === 'string' &&
        strings(e.details) &&
        strings(e.tags)
    )
  );
}

function createChangelogCache(
  path: string,
  storageKey?: string,
  defaultCache: RequestCache = 'no-cache'
) {
  let snapshot: ChangelogPayload | null = null;
  let fetchedAt = 0;
  let generation = 0;
  let inFlight: Promise<ChangelogPayload> | null = null;

  function read() {
    if (snapshot || !storageKey) return snapshot;
    // A persisted snapshot can hydrate the panel, but never satisfies a live GET.
    const stored = readSWRCache<ChangelogPayload>(storageKey);
    return validChangelog(stored) ? stored : null;
  }

  function get({ silent, force }: ChangelogOptions = {}) {
    if (!force) {
      if (inFlight) return inFlight;
      if (snapshot && Date.now() - fetchedAt < CHANGELOG_FRESH_MS) return Promise.resolve(snapshot);
    }
    const current = ++generation;
    const cacheMode: RequestCache = force ? 'no-store' : defaultCache;
    inFlight = request<ChangelogPayload>(path, { cache: cacheMode, silent })
      .then((data) => {
        if (generation === current && validChangelog(data)) {
          snapshot = data;
          fetchedAt = Date.now();
          if (storageKey) writeSWRCache(storageKey, data);
        }
        return data;
      })
      .finally(() => {
        if (generation === current) inFlight = null;
      });
    return inFlight;
  }

  function invalidate() {
    ++generation;
    snapshot = null;
    inFlight = null;
    if (storageKey) clearSWRCache(storageKey);
  }

  function hasSession() {
    return snapshot !== null;
  }

  return {
    read,
    hasSession,
    get,
    invalidate,
    prefetch: () => get({ silent: true }).catch(() => {}),
  };
}

const publicChangelog = createChangelogCache('/api/changelog', 'changelog', 'no-cache');
const adminChangelog = createChangelogCache('/api/admin/changelog', undefined, 'no-store');

export type ReadCacheOptions = { silent?: boolean; force?: boolean };
const READ_FRESH_MS = 15_000;

export function createReadCache<T>(
  path: string,
  valid: (data: T | null) => data is T,
  storageKey?: string,
  defaultCache?: RequestCache,
  options?: {
    projectRead?: (data: T, ageMs: number) => T;
    onInvalidate?: () => void;
  }
) {
  let snapshot: T | null = null;
  let fetchedAt = 0;
  let generation = 0;
  let inFlight: Promise<T> | null = null;
  let inFlightSilent = false;

  function read(): T | null {
    if (snapshot) {
      const ageMs = Math.max(0, Date.now() - fetchedAt);
      return options?.projectRead ? options.projectRead(snapshot, ageMs) : snapshot;
    }
    if (!storageKey) return null;
    const stored = readSWRCacheWithAge<T>(storageKey);
    if (!stored || !valid(stored.data)) return null;
    return options?.projectRead ? options.projectRead(stored.data, stored.ageMs) : stored.data;
  }

  function get({ silent, force }: ReadCacheOptions = {}): Promise<T> {
    if (!force) {
      if (inFlight) {
        if (!silent && inFlightSilent) {
          inFlightSilent = false;
          bumpLoading(1);
          void inFlight.finally(() => bumpLoading(-1));
        }
        return inFlight;
      }
      if (snapshot && Date.now() - fetchedAt < READ_FRESH_MS) {
        const ageMs = Math.max(0, Date.now() - fetchedAt);
        return Promise.resolve(
          options?.projectRead ? options.projectRead(snapshot, ageMs) : snapshot
        );
      }
    }
    const current = ++generation;
    const cacheMode = force ? 'no-store' : defaultCache;
    const init: RequestInit & { silent?: boolean } = cacheMode
      ? { cache: cacheMode, silent }
      : { silent };
    inFlightSilent = Boolean(silent);
    const req = request<T>(path, init)
      .then((data) => {
        if (generation === current && valid(data)) {
          snapshot = data;
          fetchedAt = Date.now();
          if (storageKey) writeSWRCache(storageKey, data);
        }
        return data;
      })
      .finally(() => {
        if (generation === current) {
          inFlight = null;
          inFlightSilent = false;
        }
      });
    inFlight = req;
    return req;
  }

  function writeIfGeneration(expectedGen: number, data: T) {
    if (generation !== expectedGen || !valid(data)) return;
    ++generation;
    inFlight = null;
    inFlightSilent = false;
    snapshot = data;
    fetchedAt = Date.now();
    if (storageKey) writeSWRCache(storageKey, data);
  }

  function mutate(updater: (current: T) => T) {
    if (snapshot) {
      const next = updater(snapshot);
      if (valid(next)) {
        snapshot = next;
        if (storageKey) writeSWRCache(storageKey, next);
      }
      return;
    }
    if (storageKey) {
      const stored = readSWRCacheWithAge<T>(storageKey);
      if (stored && valid(stored.data)) {
        const next = updater(stored.data);
        if (valid(next)) writeSWRCache(storageKey, next);
      }
    }
  }

  function invalidate() {
    ++generation;
    snapshot = null;
    inFlight = null;
    inFlightSilent = false;
    if (storageKey) clearSWRCache(storageKey);
    options?.onInvalidate?.();
  }

  return {
    read,
    get,
    mutate,
    writeIfGeneration,
    invalidate,
    generation: () => generation,
    prefetch: () => get({ silent: true }).catch(() => {}),
  };
}

export function createKeyedReadCache<T>(
  buildPath: (key: string) => string,
  valid: (data: T | null) => data is T
) {
  const entries = new Map<string, { snapshot: T; fetchedAt: number }>();
  const inFlight = new Map<string, { promise: Promise<T>; silent: boolean }>();
  const keySeq = new Map<string, number>();
  let generation = 0;

  function read(key: string): T | null {
    return entries.get(key)?.snapshot ?? null;
  }

  function get(key: string, { silent, force }: ReadCacheOptions = {}): Promise<T> {
    if (!force) {
      const pending = inFlight.get(key);
      if (pending) {
        if (!silent && pending.silent) {
          pending.silent = false;
          bumpLoading(1);
          void pending.promise.finally(() => bumpLoading(-1));
        }
        return pending.promise;
      }
      const hit = entries.get(key);
      if (hit && Date.now() - hit.fetchedAt < READ_FRESH_MS) {
        return Promise.resolve(hit.snapshot);
      }
    }
    const current = generation;
    const seq = (keySeq.get(key) ?? 0) + 1;
    keySeq.set(key, seq);
    const init: RequestInit & { silent?: boolean } = force
      ? { cache: 'no-store', silent }
      : { silent };
    const req = request<T>(buildPath(key), init)
      .then((data) => {
        if (generation === current && keySeq.get(key) === seq && valid(data)) {
          if (!entries.has(key) && entries.size >= 48) {
            const oldest = entries.keys().next().value;
            if (oldest !== undefined) entries.delete(oldest);
          }
          entries.delete(key);
          entries.set(key, { snapshot: data, fetchedAt: Date.now() });
        }
        return data;
      })
      .catch((err) => {
        if (
          generation === current &&
          keySeq.get(key) === seq &&
          (err as { status?: number })?.status === 404
        ) {
          entries.delete(key);
        }
        throw err;
      })
      .finally(() => {
        if (inFlight.get(key)?.promise === req) inFlight.delete(key);
      });
    inFlight.set(key, { promise: req, silent: Boolean(silent) });
    return req;
  }

  function mutate(key: string, updater: (current: T) => T) {
    const hit = entries.get(key);
    if (!hit) return;
    const next = updater(hit.snapshot);
    if (valid(next)) {
      entries.set(key, { snapshot: next, fetchedAt: hit.fetchedAt });
    }
  }

  function invalidate(key?: string) {
    ++generation;
    if (key !== undefined) {
      entries.delete(key);
      inFlight.delete(key);
      keySeq.set(key, (keySeq.get(key) ?? 0) + 1);
    } else {
      entries.clear();
      inFlight.clear();
      keySeq.clear();
    }
  }

  return {
    read,
    get,
    mutate,
    invalidate,
    prefetch: (key: string) => get(key, { silent: true }).catch(() => {}),
  };
}

const fundsCache = createReadCache<FundsDashboard>(
  '/api/funds',
  (d): d is FundsDashboard => Boolean(d && Array.isArray(d.funds) && d.summary),
  'funds',
  'no-cache'
);
const stockXRay = createKeyedReadCache<StockXRayData>(
  (symbol) => `/api/stocks/xray?symbol=${encodeURIComponent(symbol)}`,
  (v): v is StockXRayData =>
    Boolean(v?.reports?.length && v.quote && v.band && v.dcf && v.quarterly)
);
const stockComparisons = createKeyedReadCache<StockXRayData[]>(
  (symbols) => `/api/stocks/compare?symbols=${encodeURIComponent(symbols)}`,
  (v): v is StockXRayData[] =>
    Array.isArray(v) && v.every((x) => x?.reports?.length && Boolean(x.quarterly))
);
const stocks13F = createReadCache<Stocks13F>(
  '/api/stocks/13f',
  (v): v is Stocks13F => Boolean(v && Array.isArray(v.managers) && Array.isArray(v.consensus)),
  'stocks_13f_v1',
  'no-cache'
);
const stocksManagers = createKeyedReadCache<StocksManagerDetail>(
  (cik) => `/api/stocks/13f/${encodeURIComponent(cik)}`,
  (v): v is StocksManagerDetail =>
    Boolean(v && Array.isArray(v.holdings) && Array.isArray(v.exited))
);
const stocksChains = createReadCache<StocksChains>(
  '/api/stocks/chains',
  (v): v is StocksChains => Boolean(v && Array.isArray(v.chains)),
  'stocks_chains_v1',
  'no-cache'
);
const stocksEarnings = createReadCache<StocksEarnings>(
  '/api/stocks/earnings',
  (v): v is StocksEarnings => Boolean(v && Array.isArray(v.items)),
  'stocks_earnings_v1',
  'no-cache'
);

const radarCache = createReadCache<RadarPublicDashboard>(
  '/api/radar',
  (d): d is RadarPublicDashboard => Boolean(d && Array.isArray(d.modules)),
  'radar_dashboard_v1',
  'no-cache',
  {
    projectRead: (data, ageMs) => {
      if (!data.cooldownRemaining) return data;
      const elapsedSec = Math.max(0, Math.floor(ageMs / 1000));
      if (elapsedSec === 0) return data;
      return {
        ...data,
        cooldownRemaining: Math.max(0, data.cooldownRemaining - elapsedSec),
      };
    },
  }
);
const notesListCache = createReadCache<{ notes: NoteMeta[]; graph: KnowledgeGraph }>(
  '/api/notes',
  (d): d is { notes: NoteMeta[]; graph: KnowledgeGraph } =>
    Boolean(d && Array.isArray(d.notes) && d.graph && Array.isArray(d.graph.nodes)),
  'notes'
);
const noteDetailCache = createKeyedReadCache<{ note: NoteDetail; related: NoteMeta[] }>(
  (slug) => `/api/notes/${encodeURIComponent(slug)}`,
  (d): d is { note: NoteDetail; related: NoteMeta[] } =>
    Boolean(d && typeof d.note?.slug === 'string' && Array.isArray(d.related))
);
const projectsListCache = createReadCache<{ projects: ProjectMeta[] }>(
  '/api/projects',
  (d): d is { projects: ProjectMeta[] } => Boolean(d && Array.isArray(d.projects)),
  'projects_v2',
  undefined,
  {
    onInvalidate: () => clearSWRCache('projects'),
  }
);
const projectDetailCache = createKeyedReadCache<{ project: ProjectDetail }>(
  (slug) => `/api/projects/${encodeURIComponent(slug)}`,
  (d): d is { project: ProjectDetail } => Boolean(d && typeof d.project?.slug === 'string')
);
const globeCache = createReadCache<VisitorGlobeData>(
  '/api/visitors/globe',
  (d): d is VisitorGlobeData => Boolean(d && Array.isArray(d.points))
);
const ndxCache = createReadCache<NdxHistoryResponse>(
  '/api/ndx/history',
  (d): d is NdxHistoryResponse => Boolean(d && Array.isArray(d.points)),
  undefined,
  'no-cache'
);

function invalidateNotesAll() {
  notesListCache.invalidate();
  noteDetailCache.invalidate();
}

function invalidateProjectsAll() {
  projectsListCache.invalidate();
  projectDetailCache.invalidate();
}

function invalidateChangelog() {
  publicChangelog.invalidate();
  adminChangelog.invalidate();
}

function changelogMutation<T>(path: string, init: RequestInit) {
  // Also discard any reads started while the write was pending.
  invalidateChangelog();
  return request<T>(path, init).finally(invalidateChangelog);
}

function adminLogout() {
  return changelogMutation<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }).then((res) => {
    clearSWRCache('auth_me');
    return res;
  });
}

export interface GlobePoint {
  city: string;
  country: string;
  lat: number;
  lon: number;
  visits: number;
  uniqueIps: number;
}

export interface NdxHistoryResponse {
  points: { month: string; close: number; rate: number; asOfDate: string }[];
  latestDate: string;
  updatedAt: string;
  source: string;
}

export interface VisitorGlobeData {
  home: GlobePoint;
  points: GlobePoint[];
  totalVisits: number;
  uniqueIps: number;
}

export interface PingEvent {
  id: string;
  label: string;
  x: number;
  y: number;
}

export interface SystemNeofetch {
  os: string;
  arch: string;
  goVersion: string;
  uptimeSeconds: number;
  memAllocMB: number;
  memSysMB: number;
  dbSizeMB: number;
  goroutines: number;
  notesCount: number;
  projectsCount: number;
  fundsCount: number;
  totalVisits: number;
  onlineCount: number;
}

export type KlineMarket = 'all' | 'cn' | 'hk' | 'us';
export type KlineRounds = 60 | 90 | 120;
export interface BlindBar {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}
export interface TradeAction {
  barIdx: number;
  type: 'buy' | 'sell';
  ratio: number;
}
export interface KlineSession {
  sessionId: string;
  rounds: KlineRounds;
  warmupCount: number;
  bars: BlindBar[];
  futureBars?: BlindBar[];
  fallback: boolean;
}
export interface KlineStep {
  barIdx: number;
  days: 1 | 5;
  action?: TradeAction;
}
export interface KlineReveal {
  symbol: string;
  displayCode: string;
  name: string;
  market: Exclude<KlineMarket, 'all'>;
  startDate: string;
  endDate: string;
  dates: string[];
  periodLabel: string;
  fallback: boolean;
  submitted: boolean;
  totalReturn: number;
  benchmarkReturn: number;
  alpha: number;
  maxDrawdown: number;
  winRate: number;
  tradesCount: number;
  rankTitle: string;
  equityCurve: number[];
}
export interface KlineEntry
  extends Pick<KlineReveal, 'market' | 'alpha' | 'totalReturn' | 'periodLabel' | 'rankTitle'> {
  nickname: string;
  revealedName: string;
  rounds: number;
  rank: number;
}
export interface KlineStats {
  synced: number;
  total: number;
}
export type StocksSyncScope = 'all' | '13f' | 'chains';

export interface AdminStocksOverview {
  managers: (StocksManager & { errorMsg: string })[];
  chainsUpdatedAt: string;
  chainsHistoryAt: string;
  earningsUpdatedAt: string;
  chainCount: number;
  earningsCount: number;
  xrayCache: {
    count: number;
    capacity: number;
    ttlHours: number;
    items: (StockMatch & { fetchedAt: string })[];
  };
}

export interface AdminKlineEntry extends KlineEntry {
  id: number;
  maxDrawdown: number;
  tradesCount: number;
  revealedSymbol: string;
  createdAt: string;
}

export interface AdminKlineOverview {
  stats: KlineStats & { latestDate: string; totalBars: number };
  syncing: boolean;
  entryCount: number;
  entries: AdminKlineEntry[];
}

function invalidateStocks() {
  stocks13F.invalidate();
  stocksManagers.invalidate();
  stocksChains.invalidate();
  stocksEarnings.invalidate();
  stockXRay.invalidate();
  stockComparisons.invalidate();
}

const klineStatsCache = createReadCache<KlineStats>(
  '/api/kline/stats',
  (d): d is KlineStats => typeof d?.synced === 'number' && typeof d?.total === 'number'
);

const klineLeaderboardCache = createKeyedReadCache<{ entries: KlineEntry[] }>(
  (key) => {
    const [marketFilter = 'all', limit = '10'] = key.split(':');
    return `/api/kline/leaderboard?marketFilter=${encodeURIComponent(marketFilter)}&limit=${encodeURIComponent(limit)}`;
  },
  (d): d is { entries: KlineEntry[] } => Boolean(d && Array.isArray(d.entries))
);

let authMeInFlight: Promise<AuthMe> | null = null;
function fetchAuthMe(silent = false): Promise<AuthMe> {
  if (authMeInFlight) return authMeInFlight;
  const req = request<AuthMe>('/api/auth/me', { silent }).finally(() => {
    if (authMeInFlight === req) authMeInFlight = null;
  });
  authMeInFlight = req;
  return req;
}

function syncContentMetrics(
  type: ContentType,
  slug: string,
  counts: { views: number; likes: number },
  exactLikes = false
) {
  const merge = <M extends { views: number; likes: number }>(item: M): M => ({
    ...item,
    views: Math.max(item.views ?? 0, counts.views),
    likes: exactLikes ? counts.likes : Math.max(item.likes ?? 0, counts.likes),
  });
  if (type === 'note') {
    notesListCache.mutate((cur) => ({
      ...cur,
      notes: cur.notes.map((n) => (n.slug === slug ? merge(n) : n)),
    }));
    noteDetailCache.mutate(slug, (cur) => ({
      ...cur,
      note: merge(cur.note),
      related: cur.related.map((r) => (r.slug === slug ? merge(r) : r)),
    }));
  } else {
    projectsListCache.mutate((cur) => ({
      ...cur,
      projects: cur.projects.map((p) => (p.slug === slug ? merge(p) : p)),
    }));
    projectDetailCache.mutate(slug, (cur) => ({
      ...cur,
      project: merge(cur.project),
    }));
  }
}

export const api = {
  createKlineSession: (marketFilter: KlineMarket, rounds: KlineRounds) =>
    request<KlineSession>('/api/kline/sessions', {
      method: 'POST',
      body: JSON.stringify({ marketFilter, rounds }),
      silent: true,
    }),
  stepKlineSession: (id: string, step: KlineStep) =>
    request<{ bars: BlindBar[] }>(`/api/kline/sessions/${encodeURIComponent(id)}/step`, {
      method: 'POST',
      body: JSON.stringify(step),
      silent: true,
    }),
  revealKlineSession: (
    id: string,
    body: {
      endIdx: number;
      actions: TradeAction[];
      nickname?: string;
      submitLeaderboard?: boolean;
    }
  ) =>
    request<KlineReveal>(`/api/kline/sessions/${encodeURIComponent(id)}/reveal`, {
      method: 'POST',
      body: JSON.stringify(body),
      silent: true,
    }).then((res) => {
      if (body.submitLeaderboard || res.submitted) klineLeaderboardCache.invalidate();
      return res;
    }),
  getKlineLeaderboard: (
    marketFilter: KlineMarket = 'all',
    limit = 10,
    options?: ReadCacheOptions
  ) => klineLeaderboardCache.get(`${marketFilter}:${limit}`, { silent: true, ...options }),
  prefetchKlineLeaderboard: (marketFilter: KlineMarket = 'all', limit = 10) =>
    klineLeaderboardCache.prefetch(`${marketFilter}:${limit}`),
  readCachedKlineLeaderboard: (marketFilter: KlineMarket = 'all', limit = 10) =>
    klineLeaderboardCache.read(`${marketFilter}:${limit}`),
  getKlineStats: (force = false) => klineStatsCache.get({ silent: true, force }),
  prefetchKlineStats: klineStatsCache.prefetch,
  getNdxHistory: (options?: { silent?: boolean; force?: boolean }) =>
    ndxCache.get({ silent: options?.silent ?? true, force: options?.force }),
  prefetchNdxHistory: ndxCache.prefetch,
  getVisitorGlobe: (options?: { silent?: boolean; force?: boolean }) =>
    globeCache.get({ silent: options?.silent ?? true, force: options?.force }),
  prefetchVisitorGlobe: globeCache.prefetch,
  readCachedVisitorGlobe: globeCache.read,
  getSystemNeofetch: () => request<SystemNeofetch>('/api/system/neofetch', { silent: true }),
  sendPresencePing: (x?: number, y?: number) =>
    request<PingEvent>('/api/presence/ping', {
      method: 'POST',
      body: JSON.stringify({ x, y }),
      silent: true,
    }),
  invalidateBootstrap: () => {
    ++bootstrapReqSeq;
    bootstrapPromise = null;
    bootstrapInFlight = null;
    lastBootstrapFetchedAt = 0;
    fundsCache.invalidate();
    radarCache.invalidate();
    invalidateNotesAll();
    invalidateProjectsAll();
    globeCache.invalidate();
    clearSWRCache();
    if (bootstrapListeners.size > 0) {
      void fetchBootstrap(false, true).catch(() => {});
    }
  },
  getBootstrap: (options?: { silent?: boolean }) =>
    bootstrapPromise ?? bootstrapInFlight ?? fetchBootstrap(Boolean(options?.silent), false),
  revalidateBootstrap: async (minIntervalMs = 15_000) => {
    if (bootstrapInFlight || Date.now() - lastBootstrapFetchedAt < minIntervalMs) return;
    await fetchBootstrap(true, true).catch(() => {});
  },
  getSite: () => request<SiteConfig>('/api/site'),
  getAuthMe: () => fetchAuthMe(false),
  prefetchAuthMe: () => fetchAuthMe(true).catch(() => {}),
  getAuthStatus: () =>
    request<{ protected: boolean; googleEnabled: boolean; secretEnabled: boolean }>(
      '/api/auth/status'
    ),
  verifyAuth: (secret: string) =>
    request<{ ok: boolean }>('/api/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ secret }),
    }),
  logout: adminLogout,
  adminLogout,

  adminCreateNote: (payload: SaveNotePayload) => {
    invalidateNotesAll();
    return request<{ note: NoteDetail }>('/api/admin/notes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).finally(invalidateNotesAll);
  },
  adminUpdateNote: (targetSlug: string, payload: SaveNotePayload) => {
    invalidateNotesAll();
    return request<{ note: NoteDetail }>(`/api/admin/notes/${encodeURIComponent(targetSlug)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }).finally(invalidateNotesAll);
  },
  adminDeleteNote: (slug: string) => {
    invalidateNotesAll();
    return request<{ ok: boolean }>(`/api/admin/notes/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
    }).finally(invalidateNotesAll);
  },
  adminCreateProject: (payload: SaveProjectPayload) => {
    invalidateProjectsAll();
    return request<{ project: ProjectDetail }>('/api/admin/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).finally(invalidateProjectsAll);
  },
  adminUpdateProject: (targetSlug: string, payload: SaveProjectPayload) => {
    invalidateProjectsAll();
    return request<{ project: ProjectDetail }>(
      `/api/admin/projects/${encodeURIComponent(targetSlug)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ).finally(invalidateProjectsAll);
  },
  adminDeleteProject: (slug: string) => {
    invalidateProjectsAll();
    return request<{ ok: boolean }>(`/api/admin/projects/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
    }).finally(invalidateProjectsAll);
  },
  adminSaveSite: (payload: SiteConfig) =>
    request<{ site: SiteConfig }>('/api/admin/site', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminGetChangelog: adminChangelog.get,
  prefetchAdminChangelog: adminChangelog.prefetch,
  readCachedAdminChangelog: adminChangelog.read,
  adminCreateChangelog: (payload: SaveChangelogPayload) =>
    changelogMutation<ChangelogEntry>('/api/admin/changelog', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminUpdateChangelog: (id: string, payload: SaveChangelogPayload) =>
    changelogMutation<ChangelogEntry>(`/api/admin/changelog/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminDeleteChangelog: (id: string) =>
    changelogMutation<{ ok: boolean }>(`/api/admin/changelog/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminGetServerMetrics: (silent = false) =>
    request<ServerMetricsReport>('/api/admin/server-metrics', {
      cache: 'no-store',
      silent,
    }),

  adminListVisitors: (params?: AdminVisitorsQuery) => {
    const qs = new URLSearchParams();
    if (params?.view) qs.set('view', params.view);
    if (params?.ip) qs.set('ip', params.ip);
    if (params?.q) qs.set('q', params.q);
    if (params?.range && params.range !== 'all') qs.set('range', params.range);
    if (params?.sort) qs.set('sort', params.sort);
    if (params?.page && params.page > 1) qs.set('page', String(params.page));
    if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<AdminVisitorsPayload>(`/api/admin/visitors${suffix}`, { cache: 'no-store' });
  },
  adminDeleteVisitors: (params: { ip?: string; olderThanDays?: number }) => {
    const qs = new URLSearchParams();
    if (params.ip) qs.set('ip', params.ip);
    if (params.olderThanDays) qs.set('olderThanDays', String(params.olderThanDays));
    globeCache.invalidate();
    return request<{ ok: boolean; deleted: number }>(`/api/admin/visitors?${qs.toString()}`, {
      method: 'DELETE',
    }).finally(() => globeCache.invalidate());
  },

  recordVisit: (path: string, referrer = '') => {
    void fetch('/api/metrics/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, referrer }),
      keepalive: true,
    }).catch(() => {});
  },

  adminListSubscribers: () =>
    request<AdminSubscribersPayload>('/api/admin/subscribers', { cache: 'no-store' }),
  adminUpdateSubscriber: (id: number, payload: AdminUpdateSubscriberInput) =>
    request<FundSubscriber>(`/api/admin/subscribers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminDeleteSubscriber: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/subscribers/${id}`, { method: 'DELETE' }),
  adminSendSubscriberTestEmail: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/subscribers/${id}/test-email`, { method: 'POST' }),

  getFundSubscriptionConfig: () =>
    request<{ enabled: boolean }>('/api/funds/subscriptions/config', {
      cache: 'no-store',
      silent: true,
    }),
  sendFundSubscriptionCode: (email: string) =>
    request<{ ok: boolean }>('/api/funds/subscriptions/send-code', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  verifyFundSubscription: (payload: FundSubscriptionInput) =>
    request<{ ok: boolean }>('/api/funds/subscriptions/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  unsubscribeFunds: (token: string) =>
    request<{ ok: boolean }>('/api/funds/subscriptions/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),

  adminGetFunds: () => request<FundsDashboard>('/api/admin/funds', { cache: 'no-store' }),
  getFunds: (options?: { silent?: boolean; force?: boolean }) => fundsCache.get(options),
  prefetchFunds: fundsCache.prefetch,
  readCachedFunds: fundsCache.read,
  fundsGeneration: fundsCache.generation,
  refreshFunds: () => {
    fundsCache.invalidate();
    return request<{ dashboard: FundsDashboard; skipped: boolean }>('/api/funds/refresh', {
      method: 'POST',
    }).finally(() => fundsCache.invalidate());
  },
  addFund: (payload: {
    code: string;
    indexType: string;
    shareClass: string;
    note: string;
    starred: boolean;
  }) => {
    fundsCache.invalidate();
    return request<{ fund: FundItem }>('/api/funds', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).finally(() => fundsCache.invalidate());
  },
  updateFund: (
    code: string,
    payload: {
      indexType?: string;
      shareClass?: string;
      note?: string;
      starred?: boolean;
    }
  ) => {
    fundsCache.invalidate();
    return request<{ ok: boolean }>(`/api/funds/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }).finally(() => fundsCache.invalidate());
  },
  deleteFund: (code: string) => {
    fundsCache.invalidate();
    return request<{ ok: boolean }>(`/api/funds/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    }).finally(() => fundsCache.invalidate());
  },

  searchStocks: (q: string, signal?: AbortSignal) =>
    request<StockMatch[]>(`/api/stocks/search?q=${encodeURIComponent(q)}`, {
      silent: true,
      signal,
    }),
  getStockXRay: stockXRay.get,
  prefetchStockXRay: stockXRay.prefetch,
  readCachedStockXRay: stockXRay.read,
  compareStocks: (symbols: string[], options?: ReadCacheOptions) =>
    stockComparisons.get(symbols.join(','), options),
  prefetchStockComparison: (symbols: string[]) => stockComparisons.prefetch(symbols.join(',')),
  readCachedStockComparison: (symbols: string[]) => stockComparisons.read(symbols.join(',')),
  getStocks13F: stocks13F.get,
  prefetchStocks13F: stocks13F.prefetch,
  readCachedStocks13F: stocks13F.read,
  getStocks13FManager: stocksManagers.get,
  readCachedStocks13FManager: stocksManagers.read,
  getStocksChains: stocksChains.get,
  prefetchStocksChains: stocksChains.prefetch,
  readCachedStocksChains: stocksChains.read,
  getStocksEarnings: stocksEarnings.get,
  prefetchStocksEarnings: stocksEarnings.prefetch,
  readCachedStocksEarnings: stocksEarnings.read,
  refreshStocksChainsLive: async () => {
    stocksChains.invalidate();
    const gen = stocksChains.generation();
    const res = await request<{ dashboard: StocksChains; executed: boolean; warning?: string }>(
      '/api/stocks/chains/refresh',
      { method: 'POST' }
    );
    stocksChains.writeIfGeneration(gen, res.dashboard);
    return res;
  },
  getRadar: (options?: { silent?: boolean; force?: boolean }) => radarCache.get(options),
  prefetchRadar: radarCache.prefetch,
  readCachedRadar: radarCache.read,
  radarGeneration: radarCache.generation,
  refreshRadarLive: () => {
    radarCache.invalidate();
    const gen = radarCache.generation();
    return request<{ dashboard: RadarPublicDashboard; executed: boolean; warning?: string }>(
      '/api/radar/live-refresh',
      { method: 'POST' }
    ).then((res) => {
      if (res?.dashboard) radarCache.writeIfGeneration(gen, res.dashboard);
      return res;
    });
  },
  adminGetStocksOverview: () =>
    request<AdminStocksOverview>('/api/admin/stocks', { cache: 'no-store' }),
  adminSyncStocks: (scope: StocksSyncScope = 'all') => {
    invalidateStocks();
    return request<{ scope: StocksSyncScope; status: 'ok' }>('/api/admin/stocks/sync', {
      method: 'POST',
      body: JSON.stringify({ scope }),
    }).finally(invalidateStocks);
  },
  adminDeleteXRayCache: (symbol?: string) => {
    invalidateStocks();
    const suffix = symbol ? `/${encodeURIComponent(symbol)}` : '';
    return request<{ deleted: number }>(`/api/admin/stocks/xray-cache${suffix}`, {
      method: 'DELETE',
    }).finally(invalidateStocks);
  },
  adminGetKlineOverview: (market: KlineMarket = 'all', limit = 100) =>
    request<AdminKlineOverview>(
      `/api/admin/kline?market=${encodeURIComponent(market)}&limit=${limit}`,
      { cache: 'no-store' }
    ),
  adminSyncKline: () => {
    klineStatsCache.invalidate();
    return request<{ status: 'ok' }>('/api/admin/kline/sync', { method: 'POST' }).finally(() =>
      klineStatsCache.invalidate()
    );
  },
  adminDeleteKlineEntry: (id: number) => {
    klineLeaderboardCache.invalidate();
    return request<{ deleted: boolean }>(`/api/admin/kline/leaderboard/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }).finally(() => klineLeaderboardCache.invalidate());
  },
  adminClearKlineBoard: () => {
    klineLeaderboardCache.invalidate();
    return request<{ deleted: number }>('/api/admin/kline/leaderboard', {
      method: 'DELETE',
    }).finally(() => klineLeaderboardCache.invalidate());
  },
  adminGetRadar: () => request<RadarAdminOverview>('/api/admin/radar', { cache: 'no-store' }),
  adminSaveRadarConfig: (config: RadarConfig, syncModules: string[] = []) => {
    radarCache.invalidate();
    return request<{
      config: RadarConfig;
      syncResults: Record<string, string>;
      overview: RadarAdminOverview;
    }>('/api/admin/radar/config', {
      method: 'PUT',
      body: JSON.stringify({ config, syncModules }),
    }).finally(() => radarCache.invalidate());
  },
  adminSyncRadar: (module: string = 'all') => {
    radarCache.invalidate();
    return request<{ results: Record<string, string>; overview: RadarAdminOverview }>(
      '/api/admin/radar/sync',
      { method: 'POST', body: JSON.stringify({ module }) }
    ).finally(() => radarCache.invalidate());
  },
  adminResetRadarConfig: (section: string = 'all') => {
    radarCache.invalidate();
    return request<{ config: RadarConfig; overview: RadarAdminOverview }>(
      '/api/admin/radar/reset',
      { method: 'POST', body: JSON.stringify({ section }) }
    ).finally(() => radarCache.invalidate());
  },

  getNotes: (options?: { silent?: boolean; force?: boolean }) => notesListCache.get(options),
  prefetchNotes: notesListCache.prefetch,
  readCachedNotes: notesListCache.read,
  getNote: (slug: string, options?: { silent?: boolean; force?: boolean }) =>
    noteDetailCache.get(slug, options),
  prefetchNote: noteDetailCache.prefetch,
  readCachedNote: noteDetailCache.read,

  getProjects: (options?: { silent?: boolean; force?: boolean }) => projectsListCache.get(options),
  prefetchProjects: projectsListCache.prefetch,
  readCachedProjects: () =>
    projectsListCache.read()?.projects ?? readSWRCache<ProjectMeta[]>('projects'),
  getProject: (slug: string, options?: { silent?: boolean; force?: boolean }) =>
    projectDetailCache.get(slug, options),
  prefetchProject: projectDetailCache.prefetch,
  readCachedProject: projectDetailCache.read,
  getChangelog: publicChangelog.get,
  prefetchChangelog: publicChangelog.prefetch,
  readCachedChangelog: publicChangelog.read,
  hasSessionChangelog: publicChangelog.hasSession,

  bumpView: (type: ContentType, slug: string) =>
    request<{ views: number; likes: number }>(
      `/api/metrics/${encodeURIComponent(type)}/${encodeURIComponent(slug)}/view`,
      {
        method: 'POST',
        silent: true,
      }
    ).then((res) => {
      syncContentMetrics(type, slug, res, false);
      return res;
    }),
  bumpLike: (type: ContentType, slug: string) =>
    request<{ views: number; likes: number }>(
      `/api/metrics/${encodeURIComponent(type)}/${encodeURIComponent(slug)}/like`,
      {
        method: 'POST',
      }
    ).then((res) => {
      syncContentMetrics(type, slug, res, true);
      return res;
    }),
};

type ContentType = 'note' | 'project';

export async function recordViewOnce(type: ContentType, slug: string, metricId?: string) {
  const key = `yellven_viewed:${type}:${metricId ? 'id:' + metricId : slug}`;
  try {
    if (sessionStorage.getItem(key)) return null;
    sessionStorage.setItem(key, '1');
  } catch {
    // The server also deduplicates requests when storage is blocked.
  }
  try {
    return await api.bumpView(type, slug);
  } catch {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Storage is optional.
    }
    return null;
  }
}

export function hasLiked(type: ContentType, slug: string, metricId?: string): boolean {
  try {
    return Boolean(
      localStorage.getItem(`yellven_liked:${type}:${metricId ? 'id:' + metricId : slug}`)
    );
  } catch {
    return false;
  }
}

export async function recordLike(type: ContentType, slug: string, metricId?: string) {
  const counts = await api.bumpLike(type, slug);
  try {
    localStorage.setItem(`yellven_liked:${type}:${metricId ? 'id:' + metricId : slug}`, '1');
  } catch {
    // Keep the successful like in page state even when storage is blocked.
  }
  return counts;
}

export function isSafeInternalPath(url: string): boolean {
  return Boolean(
    url &&
      url.startsWith('/') &&
      !url.startsWith('//') &&
      !url.startsWith('/\\') &&
      !/[\r\n\t]/.test(url)
  );
}

export function sanitizeExternalUrl(url: string): string | null {
  const value = url?.trim();
  if (!/^(https?:\/\/|mailto:)/i.test(value)) return null;
  try {
    new URL(value);
    return value;
  } catch {
    return null;
  }
}

export function formatCurrencyCompact(value: number | null | undefined): string {
  if (value === null || value === undefined) return '不限额';
  if (value <= 0) return '¥0';
  if (value >= 10000) {
    const wan = value / 10000;
    return `¥${Number.isInteger(wan) ? wan : wan.toFixed(1)}万`;
  }
  return `¥${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
}

export function formatLimitByStatus(status: string, limit: number | null | undefined): string {
  if (status === 'pending') return '等待同步';
  if (status === 'suspended') return '暂停申购';
  if (status === 'open') return '不限额';
  if (limit === null || limit === undefined) return '限额见直销/公告';
  return `${formatCurrencyCompact(limit)} / 日`;
}

export function formatFundSize(value: number | null | undefined): string {
  if (!value || value <= 0) return '--';
  const yi = value / 1e8;
  return `${yi.toFixed(2)} 亿`;
}

export function formatProjectStatus(status: string | undefined): string {
  const s = (status || '').trim();
  if (!s) return '运行中';
  switch (s.toUpperCase()) {
    case 'ONLINE':
      return '已上线';
    case 'ACTIVE':
      return '运行中';
    case 'LIVE':
      return '在线运行';
    case 'PROTOTYPE':
      return '原型实验';
    case 'BETA':
      return '内测中';
    case 'ARCHIVED':
      return '已归档';
    default:
      return s;
  }
}

export function slugifyHeading(text: string): string {
  const s = text.trim().toLowerCase();
  let out = '';
  let prevDash = false;
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    const isAlphaNum =
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      (code >= 0x4e00 && code <= 0x9fff);
    if (isAlphaNum) {
      out += ch;
      prevDash = false;
    } else if (!prevDash && out.length > 0) {
      out += '-';
      prevDash = true;
    }
  }
  return out.replace(/^-+|-+$/g, '') || 'section';
}
