import {
  api,
  apiRequest,
  createKeyedReadCache,
  createReadCache,
  type ReadCacheOptions,
} from './api';
import type {
  IntelAdminConfigView,
  IntelAdminOverview,
  IntelConfigUpdate,
  IntelLLMTestResult,
  IntelPublicPayload,
  IntelSyncMode,
} from './intelTypes';

export function isIntelPayload(data: IntelPublicPayload | null): data is IntelPublicPayload {
  return Boolean(
    data &&
      typeof data.date === 'string' &&
      Array.isArray(data.items) &&
      Array.isArray(data.sources) &&
      Array.isArray(data.availableDates) &&
      (!data.briefing || Array.isArray(data.briefing.highlights))
  );
}

function createCaches() {
  const archives = createKeyedReadCache<IntelPublicPayload>(
    (date) => '/api/intel?date=' + encodeURIComponent(date),
    isIntelPayload
  );
  const latest = createReadCache<IntelPublicPayload>(
    '/api/intel',
    isIntelPayload,
    'intel_daily_v1',
    'no-cache',
    { onInvalidate: () => archives.invalidate() }
  );
  return { latest, archives };
}

let instance: ReturnType<typeof createCaches> | undefined;
function caches() {
  return (instance ??= createCaches());
}

function invalidate() {
  caches().latest.invalidate();
}

type AdminResult = { message: string; overview: IntelAdminOverview };

async function mutate<T = AdminResult>(
  path: string,
  method: 'POST' | 'PUT' | 'DELETE',
  payload?: unknown
) {
  const result = await apiRequest<T>('/api/admin/intel/' + path, {
    method,
    cache: 'no-store',
    body: JSON.stringify(payload),
  });
  invalidate();
  void api.revalidateBootstrap(0);
  return result;
}

export const intelApi = {
  readCached: () => caches().latest.read(),
  generation: () => caches().latest.generation(),
  getLatest: (opts?: ReadCacheOptions) => caches().latest.get(opts),
  getByDate(date: string, opts?: ReadCacheOptions) {
    return caches().archives.get(date, opts);
  },
  prefetch: () => caches().latest.prefetch(),
  invalidate,
  adminGetOverview() {
    return apiRequest<IntelAdminOverview>('/api/admin/intel', { cache: 'no-store' });
  },
  adminSaveConfig(payload: IntelConfigUpdate) {
    return mutate<{ config: IntelAdminConfigView; overview: IntelAdminOverview }>(
      'config',
      'PUT',
      payload
    );
  },
  adminSync(mode: IntelSyncMode) {
    return mutate('sync', 'POST', { mode });
  },
  adminTestLLM(payload: { baseUrl: string; model: string; apiKey: string }) {
    return apiRequest<IntelLLMTestResult>('/api/admin/intel/test-llm', {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify(payload),
    });
  },
  adminClearCache(scope: 'briefing' | 'all') {
    return mutate('cache?scope=' + scope, 'DELETE');
  },
};
