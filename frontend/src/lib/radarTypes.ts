export type RadarModuleKey =
  'regime' | 'dual' | 'ratio' | 'div_channel' | 'sg' | 'fed' | 'sentiment';

export interface RadarMetaConfig {
  title: string;
  subtitle: string;
  disclaimer: string;
}

export interface RadarModuleConfig {
  key: RadarModuleKey;
  title: string;
  subtitle: string;
  enabled: boolean;
  sortOrder: number;
}

export interface RadarRegimeMarketConfig {
  key: string;
  group: string;
  name: string;
  bench: string;
  code: string;
  sym: string;
  tz: 'cn' | 'hk' | 'us' | string;
  src: 'tencent' | 'sina' | string;
  enabled: boolean;
  sortOrder: number;
}

export interface RadarRegimeRuleConfig {
  maLong: number;
  midMa: number;
  slopeDays: number;
  slopeUp: number;
  slopeDn: number;
  hiWindow: number;
  bullDd: number;
  bearDeepDd: number;
  momDays: number;
  momBear: number;
  deepDd: number;
  volShort: number;
  volLong: number;
  volRatio: number;
}

export interface RadarRegimeConfig {
  rule: RadarRegimeRuleConfig;
  markets: RadarRegimeMarketConfig[];
}

export interface RadarDualETFConfig {
  code: string;
  name: string;
  market: string;
  qdii: boolean;
}

export interface RadarDualConfig {
  pool: RadarDualETFConfig[];
  defenseCode: string;
  defenseName: string;
  cashCode: string;
  cashName: string;
  cashMarket: string;
  maFast: number;
  maSlow: number;
  slopeDays: number;
  topN: number;
  volWin: number;
  switchThr: number;
  minHoldBull: number;
  minHoldBear: number;
  minHoldMa: number;
  cost: number;
  premLimit: number;
  volTarget: number;
  volWinBlend: number;
  volFloor: number;
}

export interface RadarFedConfig {
  minMoveBp: number;
  pauseDays: number;
  widthBp: number;
  noticeFreshDays: number;
  effrGraceUntil: string;
  fomcMeetings: string[];
}

export interface RadarRatioConfig {
  legASym: string;
  legAName: string;
  legACode: string;
  legBSym: string;
  legBName: string;
  legBCode: string;
  years: number;
  buyPct: number;
  sellPct: number;
}

export interface RadarDivChannelConfig {
  indexCode: string;
  indexName: string;
  fromDate: string;
  kSigma: number;
}

export interface RadarSGConfig {
  stockCode: string;
  stockName: string;
  bondCode: string;
  bondName: string;
  buyPct: number;
  sellPct: number;
}

export interface RadarConfig {
  meta: RadarMetaConfig;
  modules: RadarModuleConfig[];
  regime: RadarRegimeConfig;
  dual: RadarDualConfig;
  fed: RadarFedConfig;
  ratio: RadarRatioConfig;
  divChannel: RadarDivChannelConfig;
  sg: RadarSGConfig;
}

export interface RadarModuleHealth {
  key: RadarModuleKey;
  title: string;
  enabled: boolean;
  sortOrder: number;
  dataDate: string;
  fetchedAt: string;
  status: 'ok' | 'error' | 'pending' | string;
  errorMsg?: string;
  durationMs: number;
}

export interface RadarSyncLogEntry {
  id: number;
  module: string;
  trigger: string;
  status: 'ok' | 'error' | string;
  message: string;
  durationMs: number;
  createdAt: string;
}

export interface RadarRegimeMarketItem {
  key: string;
  group: string;
  name: string;
  bench: string;
  code: string;
  sym: string;
  tz: string;
  src: string;
  at: string;
  from: string;
  n: number;
  prev: number;
  chg1: number | null;
  close: number;
  ma250: number;
  ma60: number;
  gapMa250: number;
  slope: number;
  dd52: number;
  up52: number;
  hi52: number;
  lo52: number;
  mom60: number;
  vol20: number;
  vol250: number;
  volRatio: number;
  phase: '牛' | '震荡' | '熊' | string;
  verdict: string;
  stressHits: string[];
  stressLevel: number;
  realtime: boolean;
  rtTime?: string;
}

export interface RadarRegimeSnapshot {
  at: string;
  snapAt: string;
  rule: RadarRegimeRuleConfig;
  markets: RadarRegimeMarketItem[];
  missing: string[];
  bull: number;
  range: number;
  bear: number;
}

export interface RadarDualSignalRow {
  code: string;
  name: string;
  qdii: boolean;
  close: number;
  ma20: number;
  ma60: number;
  slope: number;
  vol: number;
  pass: boolean;
  rank: number | null;
  prem: number | null;
  blocked: boolean;
}

export interface RadarDualAdvice {
  type: 'HOLD' | 'BUY' | 'SELL' | 'SWITCH' | string;
  to: string;
  name: string;
  text: string;
}

export interface RadarDualMetrics {
  from: string;
  to: string;
  days: number;
  total: number;
  ann: number;
  sharpe: number;
  mdd: number;
  calmar: number;
  trades: number;
  delays: number;
}

export interface RadarDateValuePt {
  d: string;
  v: number;
}

export interface RadarDualBlendMetrics {
  volTarget: number;
  volWin: number;
  volFloor: number;
  avgW: number;
  curW: number;
  cashCode: string;
  cashName: string;
  total: number;
  ann: number;
  sharpe: number;
  mdd: number;
  calmar: number;
  nav: RadarDateValuePt[];
}

export interface RadarDualLegRecord {
  code: string;
  name: string;
  buyDate: string;
  sellDate?: string;
  buyPx: number;
  sellPx: number;
  ret: number;
  dayRet?: number;
  holdDays: number;
  endType?: string;
  open?: boolean;
}

export interface RadarDualTradeRecord {
  date: string;
  from: string;
  to: string;
  type: string;
  holdDays: number;
}

export interface RadarDualAccountStats {
  nLegs: number;
  wins: number;
  losses: number;
  winRate: number;
  avgLeg: number;
  bestLeg: number;
  worstLeg: number;
}

export interface RadarDualSnapshot {
  at: string;
  snapAt: string;
  params: RadarDualConfig;
  holdCode: string;
  holdName: string;
  holdSince: string;
  targetCode: string;
  targetName: string;
  advice: RadarDualAdvice;
  rows: RadarDualSignalRow[];
  premDate?: string;
  premSpot?: number | null;
  premNav?: number | null;
  backtest: RadarDualMetrics;
  blend: RadarDualBlendMetrics;
  account: RadarDualAccountStats;
  liveLeg: RadarDualLegRecord | null;
  legs: RadarDualLegRecord[];
  trades: RadarDualTradeRecord[];
  nav: RadarDateValuePt[];
}

export interface RadarRatioSnapshot {
  at: string;
  from: string;
  n: number;
  years: number;
  legAName: string;
  legACode: string;
  legAVal: number;
  legBName: string;
  legBCode: string;
  legBVal: number;
  current: number;
  prev: number;
  chg: number;
  chgPct: number;
  pct: number;
  below: number;
  chg20: number;
  min250: number;
  max250: number;
  low: number;
  lowDate: string;
  high: number;
  highDate: string;
  buyPct: number;
  sellPct: number;
  buyLine: number;
  sellLine: number;
  zone: string;
  verdict: string;
  series: RadarDateValuePt[];
}

export interface RadarDivChannelRow {
  d: string;
  c: number;
  m: number;
  u: number;
  l: number;
}

export interface RadarDivChannelSnapshot {
  code: string;
  name: string;
  source: string;
  from: string;
  to: string;
  days: number;
  first: number;
  last: number;
  chg: number;
  cagr: number;
  channelCagr: number;
  high: number;
  highAt: string;
  low: number;
  lowAt: string;
  avg: number;
  mdd: number;
  insidePct: number;
  sigma: number;
  kSigma: number;
  currentZ: number;
  deviationPct?: number;
  bandWidthPct?: number;
  rows: RadarDivChannelRow[];
}

export interface RadarSGSeriesPt {
  d: string;
  s: number;
  b: number;
}

export interface RadarSGWindowData {
  years: number;
  points: number;
  from: string;
  to: string;
  sampleFrom: string;
  sampleSize: number;
  gainStock: number;
  gainBond: number;
  annStock?: number;
  annBond?: number;
  cumSpread?: number;
  spread: number;
  pct: number;
  buyLine: number;
  sellLine: number;
  zone: string;
  verdict: string;
  negDays: number;
  negPct: number;
  lastNeg: string;
  series: RadarSGSeriesPt[];
}

export interface RadarSGSnapshot {
  at: string;
  from: string;
  totalDays: number;
  stockCode: string;
  stockName: string;
  stockLast: number;
  stockChg: number;
  bondCode: string;
  bondName: string;
  bondLast: number;
  bondChg: number;
  buyPct: number;
  sellPct: number;
  w5?: RadarSGWindowData | null;
  w10?: RadarSGWindowData | null;
}

export interface RadarFedMove {
  date: string;
  bp: number;
  to: number;
  upper: number;
  peak?: boolean;
}

export interface RadarFedCycle {
  type: '加息' | '降息' | string;
  status?: string;
  start: string;
  end?: string;
  from: number;
  to: number;
  bps: number;
  steps: number;
  days: number;
  since?: number;
  current: boolean;
  moves: RadarFedMove[];
}

export interface RadarEFFRQuote {
  date: string;
  rate: number;
  targetFrom: number;
  targetTo: number;
  state: 'in' | 'out' | string;
}

export interface RadarFedNotice {
  kinds: string[];
  detectedAt: string;
  summary: string;
}

export interface RadarFedSnapshot {
  at: string;
  from: string;
  rate: number;
  upper: number;
  range: string;
  current: RadarFedCycle;
  cycles: RadarFedCycle[];
  recentMoves: RadarFedMove[];
  span: string;
  hikeCount: number;
  hikeBps: number;
  cutCount: number;
  cutBps: number;
  peakLower: number;
  peakRange: string;
  nextMeeting: string;
  nextMeetingDays: number | null;
  effr?: RadarEFFRQuote | null;
  effrGraceUntil?: string;
  notice?: RadarFedNotice | null;
  noticeFreshDays: number;
}

export interface RadarSentimentBreadthPt {
  d: string;
  ma20: number;
  ma60: number;
  ma250: number;
}

export interface RadarHeatmapItem {
  code: string;
  name: string;
  group: string;
  price?: number;
  chg: number;
  chg5?: number;
  chg20?: number;
  turnoverYi: number;
  mktCapYi: number;
  netInflowYi?: number;
  upCount: number;
  totalCount: number;
  leaderCode?: string;
  leaderName?: string;
  leaderChg?: number;
  weight: number;
}

export interface RadarSentimentOverview {
  score: number;
  zone: string;
  verdict: string;
  upCount: number;
  downCount: number;
  totalCount: number;
  upRatio: number;
  limitUp: number;
  limitDown: number;
  strongUp: number;
  deepDown: number;
  medianChg: number;
  hs300Chg: number;
  divergence: number;
  turnoverYi: number;
  ma20Pct: number;
  ma60Pct: number;
  ma250Pct: number;
  breadthZone: string;
}

export interface RadarSentimentSnapshot {
  at: string;
  snapAt: string;
  overview: RadarSentimentOverview;
  industries: RadarHeatmapItem[];
  hkTech: RadarHeatmapItem[];
  usMega: RadarHeatmapItem[];
  breadthHistory: RadarSentimentBreadthPt[];
}

export interface RadarPublicDashboard {
  meta: RadarMetaConfig;
  modules: RadarModuleConfig[];
  health: Record<string, RadarModuleHealth>;
  regime?: RadarRegimeSnapshot | null;
  dual?: RadarDualSnapshot | null;
  ratio?: RadarRatioSnapshot | null;
  divChannel?: RadarDivChannelSnapshot | null;
  sg?: RadarSGSnapshot | null;
  fed?: RadarFedSnapshot | null;
  sentiment?: RadarSentimentSnapshot | null;
  lastUpdated: string;
  cooldownRemaining: number;
}

export interface RadarAdminOverview {
  config: RadarConfig;
  health: RadarModuleHealth[];
  logs: RadarSyncLogEntry[];
}
