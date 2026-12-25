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
  avgEstPrice: number | null;
  action: HoldingAction;
}

export interface StocksManagerDetail extends StocksManager {
  holdings: StocksHolding[];
  exited: StocksHolding[];
}

export interface ConsensusItem extends Security {
  holderCount: number;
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
    windowStart: string;
    windowEnd: string;
    daysUntil: number;
    barDate: string;
    postEarningsAvgAbs: number | null;
    sampleCount: number;
    volatility20d: number | null;
    maxAbs1y: number | null;
  }[];
}
