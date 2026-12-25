import type { RadarModuleKey } from '../../lib/api';

export const RADAR_MODULE_EYEBROW: Record<RadarModuleKey, string> = {
  regime: '跨市场状态',
  dual: '动量轮动',
  ratio: '风格比价',
  sg: '股债收益差',
  div_channel: '长期通道',
  fed: '利率周期',
  sentiment: '情绪宽度',
};

export const RADAR_MODULE_NAMES: Record<string, string> = {
  regime: '市场状态矩阵',
  dual: '双动量低波轮动',
  ratio: '风格温度计 · 红利比价',
  sg: '股债收益差温度计',
  div_channel: '红利指数长期通道',
  fed: '美联储利率周期',
  sentiment: '市场情绪与板块热力图',
  all: '全部模块',
};

export const RADAR_TRIGGER_LABELS: Record<string, string> = {
  startup: '启动自检',
  schedule: '定时巡检',
  intraday: '盘中巡检',
  live: '前台实时',
  admin_manual: '后台手动',
  admin_config: '配置重算',
  manual: '后台手动',
  config: '配置重算',
};

export function radarAdviceMeta(type?: string): {
  label: string;
  pillCls: string;
  dotCls: string;
} {
  switch (type) {
    case 'BUY':
      return {
        label: '建议买入',
        pillCls: 'border-gain/40 bg-gain/12 text-gain',
        dotCls: 'bg-gain',
      };
    case 'SELL':
      return {
        label: '退出转防守',
        pillCls: 'border-loss/40 bg-loss/12 text-loss',
        dotCls: 'bg-loss',
      };
    case 'SWITCH':
      return {
        label: '切换标的',
        pillCls: 'pill-status-warn',
        dotCls: 'bg-status-limited',
      };
    default:
      return {
        label: '维持持有',
        pillCls: 'border-line-strong bg-surface-2 text-ink',
        dotCls: 'bg-accent',
      };
  }
}

/**
 * Normalizes legacy English abbreviations that may remain in cached DB configs or snapshots
 * so every visible piece of Market Radar copy stays consistently Chinese.
 */
export function localizeRadarText(text?: string | null): string {
  if (!text) return '';
  return text
    .replace(/perf\/index-perf\s*[A-Za-z0-9]*\s*/gi, '全收益日频数据 ')
    .replace(/FRED\s*DFEDTARL/gi, '美联储圣路易斯分行官方利率序列')
    .replace(/\bFRED\b/gi, '美联储圣路易斯分行')
    .replace(/\bDFEDTARL\b/gi, '联邦基金目标利率下限序列')
    .replace(/纽约联储\s*Markets\s*API/gi, '纽约联储官方接口')
    .replace(/Markets\s*API/gi, '官方接口')
    .replace(/\bEFFR\b/gi, '有效联邦基金利率')
    .replace(/\bFOMC\b/gi, '美联储议息会议')
    .replace(/\bQDII\s*溢价/gi, '跨境溢价')
    .replace(/\bQDII\b/gi, '跨境基金')
    .replace(/([一-龥0-9]+)ETF/gi, '$1基金')
    .replace(/\bETF\b/gi, '场内基金')
    .replace(/±\s*([0-9.]+)\s*σ/g, '±$1 倍标准差')
    .replace(/([+-])\s*([0-9.]+)\s*σ/g, '$1$2 倍标准差')
    .replace(/30年国债期货\s*TL0/gi, '30年国债期货主力')
    .replace(/沪金主力\s*AU0/gi, '沪金主力连续')
    .replace(/\b52W\b/gi, '52周')
    .replace(/Treemap/gi, '行业热力图')
    .replace(/MA250\b/gi, '年线')
    .replace(/\bMA(\d+)\b/gi, '$1日均线')
    .replace(/\bpp\b/gi, '百分点')
    .replace(/\bbp\b/gi, '基点')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Returns numeric exchange code only (hides English ticker symbols like NDX/INX/HSTECH/AU0). */
export function formatNumericCode(code?: string | null): string | null {
  if (!code) return null;
  const trimmed = code.trim();
  return /^\d+$/.test(trimmed) ? trimmed : null;
}
