export type ETFGroup = 'core' | 'watch';
export type ETFMarketState = 'live' | 'lunch' | 'preopen' | 'closed';
export type ETFVerdictLevel = 'hot' | 'mid' | 'cool';
export type ETFChartRange = '3m' | '6m' | '1y';
export type ETFSortKey = 'default' | 'turnover' | 'ratio' | 'netBuy' | 'scale';
export type ETFScopeFilter = 'all' | 'core' | 'watch';

export interface ETFConfigItem {
  code: string;
  market: 'sh' | 'sz' | string;
  name: string;
  indexName: string;
  group: ETFGroup;
  huijinSharesYi?: number | null;
  enabled: boolean;
  sortOrder: number;
}

export interface ETFConfig {
  strongRatio: number;
  midRatio: number;
  items: ETFConfigItem[];
}

export interface ETFThresholds {
  strongRatio: number;
  midRatio: number;
}

export interface ETFVerdict {
  level: ETFVerdictLevel;
  title: string;
  summary: string;
  ratioLabel: string;
  ratio: number;
  rawDailyRatio: number;
  expectedProgressPct: number;
  totalTurnoverYi: number;
  avg20TurnoverYi: number;
  totalNetBuyYi: number;
  weightedChangePct: number;
  totalScaleYi: number;
  tailPct?: number | null;
  tail20AvgPct?: number | null;
}

export interface ETFShareChartPoint {
  date: string;
  deltaYiFen: number;
  dailyRate: number;
  indexBase100: number;
  totalSharesYiFen: number;
  coveredCoreCount: number;
  shStale?: boolean;
  szStale?: boolean;
}

export interface ETFShareCharts {
  startDate: string;
  endDate: string;
  tradingDays: number;
  sseDays: number;
  szseDays: number;
  coverageNote: string;
  daily: ETFShareChartPoint[];
}

export interface ETFSparkPoint {
  date: string;
  turnoverYi: number;
}

export interface PublicETFItem {
  code: string;
  market: 'sh' | 'sz' | string;
  symbol: string;
  name: string;
  indexName: string;
  group: ETFGroup;
  huijinSharesYi?: number | null;
  price: number;
  prevClose: number;
  changePct: number;
  scaleYi: number;
  turnoverYi: number;
  avg20TurnoverYi: number;
  ratio: number;
  rawDailyRatio: number;
  activeNetBuyYi: number;
  sharesYi: number;
  prevShareDate?: string;
  shareDeltaYiFen?: number | null;
  shareFlowYi?: number | null;
  shareSource: 'sse' | 'qt' | string;
  shareStale: boolean;
  sparkline: ETFSparkPoint[];
}

export interface ETFCoreSummary {
  count: number;
  scaleYi: number;
  turnoverYi: number;
  avg20TurnoverYi: number;
  ratio: number;
  rawDailyRatio: number;
  activeNetBuyYi: number;
  weightedChangePct: number;
  totalSharesYi: number;
  shareDeltaYiFen?: number | null;
  shareFlowYi?: number | null;
  huijinTotalYi: number;
}

export interface ETFSyncHealth {
  status: 'ok' | 'partial' | 'pending' | string;
  baselineDate: string;
  baselineCount: number;
  quoteCount: number;
  lastLiveAt: string;
  lastBaselineAt: string;
  lastShareSyncAt: string;
  hasWarning: boolean;
}

export interface ETFPublicDashboard {
  marketState: ETFMarketState;
  marketLabel: string;
  tradeDate: string;
  tradeDateLabel: string;
  quoteTime: string;
  baselineUpdatedAt: string;
  liveUpdatedAt: string;
  cooldownRemaining: number;
  thresholds: ETFThresholds;
  verdict: ETFVerdict;
  shareCharts: ETFShareCharts;
  items: PublicETFItem[];
  coreSummary: ETFCoreSummary;
  syncHealth: ETFSyncHealth;
}

export interface ETFLiveRefreshResponse {
  dashboard: ETFPublicDashboard;
  executed: boolean;
  warning?: string;
}

export interface ETFSyncLog {
  id: number;
  mode: string;
  trigger: string;
  status: string;
  message: string;
  durationMs: number;
  createdAt: string;
}

export interface ETFAdminOverview {
  config: ETFConfig;
  syncHealth: ETFSyncHealth;
  shareDatesTotal: number;
  sseDatesCount: number;
  szseDatesCount: number;
  logs: ETFSyncLog[];
}
