import { apiRequest, createReadCache, type ReadCacheOptions } from './api';
import type {
  ETFAdminOverview,
  ETFConfig,
  ETFLiveRefreshResponse,
  ETFPublicDashboard,
} from './etfTypes';

const ETF_SWR_KEY = 'etf_dashboard_v1';

function isValidETFDashboard(data: ETFPublicDashboard | null): data is ETFPublicDashboard {
  return Boolean(data && Array.isArray(data.items) && data.verdict && data.coreSummary);
}

type EtfCacheHandle = ReturnType<typeof createReadCache<ETFPublicDashboard>>;

let etfCacheInstance: EtfCacheHandle | null = null;

function getEtfCache(): EtfCacheHandle {
  if (!etfCacheInstance) {
    etfCacheInstance = createReadCache<ETFPublicDashboard>(
      '/api/etf',
      isValidETFDashboard,
      ETF_SWR_KEY,
      'no-cache',
      {
        projectRead(data, ageMs) {
          const elapsedSec = Math.floor(ageMs / 1000);
          return {
            ...data,
            cooldownRemaining: Math.max(0, (data.cooldownRemaining || 0) - elapsedSec),
          };
        },
      }
    );
  }
  return etfCacheInstance;
}

export const etfApi = {
  readCached(): ETFPublicDashboard | null {
    return getEtfCache().read();
  },
  generation(): number {
    return getEtfCache().generation();
  },
  getDashboard(opts?: ReadCacheOptions): Promise<ETFPublicDashboard> {
    return getEtfCache().get(opts);
  },
  prefetch(): void {
    void getEtfCache()
      .get({ silent: true })
      .catch(() => {});
  },
  invalidate(): void {
    getEtfCache().invalidate();
  },
  async refreshLive(): Promise<ETFLiveRefreshResponse> {
    const cache = getEtfCache();
    const gen = cache.generation();
    const res = await apiRequest<ETFLiveRefreshResponse>('/api/etf/live-refresh', {
      method: 'POST',
      cache: 'no-store',
    });
    if (res?.dashboard) {
      cache.writeIfGeneration(gen, res.dashboard);
    }
    return res;
  },
  adminGetOverview(): Promise<ETFAdminOverview> {
    return apiRequest<ETFAdminOverview>('/api/admin/etf', { cache: 'no-store' });
  },
  async adminSync(
    mode: 'full' | 'live' | 'baseline' | 'backfill_sse'
  ): Promise<{ message: string; overview: ETFAdminOverview }> {
    const res = await apiRequest<{ message: string; overview: ETFAdminOverview }>(
      '/api/admin/etf/sync',
      {
        method: 'POST',
        cache: 'no-store',
        body: JSON.stringify({ mode }),
      }
    );
    getEtfCache().invalidate();
    return res;
  },
  async adminSaveConfig(
    config: ETFConfig,
    syncMode = ''
  ): Promise<{ config: ETFConfig; syncMessage: string; overview: ETFAdminOverview }> {
    const res = await apiRequest<{
      config: ETFConfig;
      syncMessage: string;
      overview: ETFAdminOverview;
    }>('/api/admin/etf/config', {
      method: 'PUT',
      cache: 'no-store',
      body: JSON.stringify({ config, syncMode }),
    });
    getEtfCache().invalidate();
    return res;
  },
  async adminResetConfig(): Promise<{ config: ETFConfig; overview: ETFAdminOverview }> {
    const res = await apiRequest<{ config: ETFConfig; overview: ETFAdminOverview }>(
      '/api/admin/etf/reset',
      {
        method: 'POST',
        cache: 'no-store',
      }
    );
    getEtfCache().invalidate();
    return res;
  },
  async adminClearCache(): Promise<{ message: string; overview: ETFAdminOverview }> {
    const res = await apiRequest<{ message: string; overview: ETFAdminOverview }>(
      '/api/admin/etf/cache',
      {
        method: 'DELETE',
        cache: 'no-store',
      }
    );
    getEtfCache().invalidate();
    return res;
  },
};
