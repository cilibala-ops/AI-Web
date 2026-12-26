export type HoldingAction = 'NEW' | 'ADD' | 'TRIM' | 'HOLD' | 'EXIT';

export interface StocksManager {
  cik: string;
  name: string;
  fund: string;
  style: string;
  reportDate: string;
  filingDate: string;
  priorDate: string;
  fetchedAt: string;
  status: 'ok' | 'pending' | 'error';
  totalValueUSD: number;
  holdingCount: number;
}

interface Security {
  name: string;
  ticker: string;
  cusip: string;
}

export interface StocksHolding extends Security {
  issuer: string;
  class: string;
  putCall: string;
  valueUSD: number;
  shares: number;
  weightPct: number;
  shareChangePct: number | null;
  weightDeltaPct?: number;
  splitAdjusted?: boolean;
  avgEstPrice: number | null;
  action: HoldingAction;
}

export interface StocksManagerDetail extends StocksManager {
  priorTotalValueUSD?: number;
  holdings: StocksHolding[];
  exited: StocksHolding[];
}

export interface ConsensusItem extends Security {
  holderCount: number;
  avgWeightPct: number;
  buyCount: number;
  convictionScore: number;
  totalValueUSD: number;
  holders: { cik: string; name: string; weightPct: number; action: HoldingAction }[];
}

export interface Stocks13F {
  managers: StocksManager[];
  synced: number;
  consensus: ConsensusItem[];
}

export interface ChainNode {
  symbol: string;
  name: string;
  tier: 'overseas' | 'midstream' | 'domestic';
  price: number | null;
  change1d: number | null;
  change5d: number | null;
  change20d: number | null;
  vol20d?: number;
  quoteDate: string;
  barDate: string;
}

export interface SupplyChain {
  id: string;
  name: string;
  nodes: ChainNode[];
  edges: { from: string; to: string; relation: string }[];
  overseasAvg1d: number | null;
  hkAvg1d: number | null;
  hkAvg5d: number | null;
  domesticAvg1d: number | null;
  overseasAvg5d: number | null;
  domesticAvg5d: number | null;
  spread1d: number | null;
  spread5d: number | null;
  verdict: string;
}

export interface StocksChains {
  chains: SupplyChain[];
  updatedAt: string;
  historyAt: string;
  refreshAfter: string;
}

export interface StocksEarnings {
  updatedAt: string;
  items: {
    symbol: string;
    name: string;
    quarter: string;
    fiscalQuarter?: string;
    windowStart: string;
    windowEnd: string;
    daysUntil: number;
    barDate: string;
    postEarningsAvgAbs: number | null;
    sampleCount: number;
    jumpRatio?: number;
    winCount: number;
    volatility20d: number | null;
    maxAbs1y: number | null;
  }[];
}

export interface StockMatch {
  symbol: string;
  market: 'sh' | 'sz' | 'hk' | 'us';
  name: string;
}

export interface AnnualReport {
  noticeDate?: string;
  roic?: number;
  date: string;
  revenue: number | null;
  revenueYoY: number | null;
  profit: number | null;
  profitYoY: number | null;
  adjustedProfit: number | null;
  roe: number | null;
  grossMargin: number | null;
  netMargin: number | null;
  debtRatio: number | null;
  eps: number | null;
  bps: number | null;
  ocf: number | null;
  ocfToProfit: number | null;
}

export interface HealthCheck {
  title: string;
  status: 'green' | 'amber' | 'red' | 'na';
  verdict: string;
}

export interface QuarterlyReport {
  noticeDate?: string;
  date: string;
  label: string;
  reportName: string;
  fiscalLabel?: string;
  periodType: 'single' | 'cumulative' | 'semiannual';
  revenue: number | null;
  revenueYoY: number | null;
  profit: number | null;
  profitYoY: number | null;
  grossMargin: number | null;
  netMargin: number | null;
}

export interface QuarterlyCard {
  title: string;
  subtitle: string;
  value: string;
  detail: string;
  status: HealthCheck['status'];
}

export interface QuarterlyOverview {
  basis: QuarterlyReport['periodType'];
  basisLabel: string;
  latestLabel: string;
  latestDate: string;
  status: QuarterlyCard['status'];
  tag: string;
  summary: string;
  cards: QuarterlyCard[];
  reports: QuarterlyReport[];
}

export interface ValuationBand {
  points: {
    date: string;
    price: number;
    pe: number | null;
    p20: number | null;
    p50: number | null;
    p80: number | null;
  }[];
  peMin: number | null;
  peMax: number | null;
  peMedian: number | null;
  pePct: number | null;
}

export interface DCFBaseline {
  marketCap: number | null;
  baseEarnings: number | null;
  histCagr: number | null;
  currency: 'CNY' | 'HKD' | 'USD';
  reportCurrency: string;
  defaultWacc: number;
  annualEarnings?: number;
  ttmEarnings?: number;
  basisLabel?: string;
  fxRate?: number;
  impliedGrowth10y: number | null;
}

export interface StockXRayData extends StockMatch {
  quote: {
    price: number;
    prevClose: number | null;
    changePct: number | null;
    peTtm: number | null;
    marketCapYi: number | null;
    pb: number | null;
  };
  reports: AnnualReport[];
  quarterly?: QuarterlyOverview;
  drawdown52w: number | null;
  healthChecks: HealthCheck[];
  healthScore: number;
  healthBaseScore: number;
  healthPenalty: number;
  healthPenaltyNote?: string;
  healthGrade: string;
  band: ValuationBand;
  dcf: DCFBaseline;
  fetchedAt: string;
}
