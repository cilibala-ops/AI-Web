export type NavIconKey =
  | 'funds'
  | 'radar'
  | 'etf'
  | 'stocks'
  | 'notes'
  | 'projects'
  | 'globe'
  | 'ndx'
  | 'glass'
  | 'kline'
  | 'changelog';

export interface NavSubChip {
  to: string;
  tab: string;
  label: string;
}

export interface NavGroupItem {
  to: string;
  icon: NavIconKey;
  label: string;
  shortDesc: string;
  desc: string;
  tab?: string;
  defaultTab?: string;
  chips?: readonly NavSubChip[];
}

export interface NavGroupDef {
  id: 'invest' | 'create' | 'lab';
  label: string;
  eyebrow: string;
  hubTo?: string;
  hubLabel?: string;
  defaultTab?: string;
  columns: 1 | 2;
  items: readonly NavGroupItem[];
}

export type NavTopEntry =
  | {
      type: 'link';
      id: 'home' | 'changelog';
      to: string;
      label: string;
    }
  | {
      type: 'group';
      id: NavGroupDef['id'];
      group: NavGroupDef;
    };

export interface MobileNavCardItem {
  to: string;
  icon: NavIconKey;
  label: string;
  shortDesc: string;
  featured?: boolean;
}

export interface MobileNavSection {
  id: string;
  eyebrow: string;
  columns: 2 | 3;
  items: readonly MobileNavCardItem[];
}

export const INVEST_GROUP: NavGroupDef = {
  id: 'invest',
  label: '投研',
  eyebrow: '01 / 投研观测',
  columns: 1,
  items: [
    {
      to: '/funds',
      icon: 'funds',
      label: 'QDII 限购',
      shortDesc: '每日限额',
      desc: '场外美股指数基金每日限额与直销套利追踪',
    },
    {
      to: '/radar',
      icon: 'radar',
      label: '市场雷达',
      shortDesc: '宏观温度',
      desc: '宏观周期、股债利差与双动量温度计',
    },
    {
      to: '/etf',
      icon: 'etf',
      label: '汪汪队 ETF',
      shortDesc: '资金动向',
      desc: '宽基 ETF 同时点放量倍数、主动净买入与场内份额追踪',
    },
    {
      to: '/stocks',
      icon: 'stocks',
      label: '个股研报',
      shortDesc: '13F与X光',
      desc: '跨市场机构调仓与深度财务透视',
      defaultTab: '13f',
      chips: [
        { to: '/stocks?tab=13f', tab: '13f', label: '13F 持仓' },
        { to: '/stocks?tab=chain', tab: 'chain', label: '产业链' },
        { to: '/stocks?tab=xray', tab: 'xray', label: '个股 X 光机' },
      ],
    },
  ],
};

export const CREATE_GROUP: NavGroupDef = {
  id: 'create',
  label: '创作',
  eyebrow: '02 / 内容创作',
  columns: 1,
  items: [
    {
      to: '/notes',
      icon: 'notes',
      label: '笔记',
      shortDesc: '知识星图',
      desc: '投研思考、工程沉淀与三维立体知识星图',
    },
    {
      to: '/projects',
      icon: 'projects',
      label: '作品',
      shortDesc: '开源归档',
      desc: '独立构建的工具、监控终端与交互作品集',
    },
  ],
};

export const LAB_GROUP: NavGroupDef = {
  id: 'lab',
  label: '实验室',
  eyebrow: '03 / 观测站实验室',
  hubTo: '/lab',
  hubLabel: '进入工作台',
  defaultTab: 'globe',
  columns: 2,
  items: [
    {
      to: '/lab?tab=globe',
      tab: 'globe',
      icon: 'globe',
      label: '访客星球',
      shortDesc: '全球足迹',
      desc: '三维实时地球与全球访客足迹脉冲',
    },
    {
      to: '/lab?tab=ndx',
      tab: 'ndx',
      icon: 'ndx',
      label: '纳指时光机',
      shortDesc: '定投回放',
      desc: '历史长周期定投与回撤模拟回放',
    },
    {
      to: '/lab?tab=glass',
      tab: 'glass',
      icon: 'glass',
      label: '液态玻璃',
      shortDesc: '光学折射',
      desc: '光学边缘折射贴图实时调参实验室',
    },
    {
      to: '/lab?tab=kline',
      tab: 'kline',
      icon: 'kline',
      label: 'K线盲测',
      shortDesc: '历史竞技',
      desc: '真实历史行情随机盲测与竞技榜单',
    },
  ],
};

/**
 * 桌面端顶栏 5 项结构：首页 · 投研 ▾ · 创作 ▾ · 实验室 ▾ · 改动日志
 */
export const NAV_ENTRIES: readonly NavTopEntry[] = [
  { type: 'link', id: 'home', to: '/', label: '首页' },
  { type: 'group', id: 'invest', group: INVEST_GROUP },
  { type: 'group', id: 'create', group: CREATE_GROUP },
  { type: 'group', id: 'lab', group: LAB_GROUP },
  { type: 'link', id: 'changelog', to: '/changelog', label: '改动日志' },
];

/**
 * 移动端抽屉分组卡片布局（按三大领域集中呈现全部频道）
 */
export const MOBILE_NAV_SECTIONS: readonly MobileNavSection[] = [
  {
    id: 'invest',
    eyebrow: '01 / 投研观测',
    columns: 2,
    items: INVEST_GROUP.items.map(({ to, icon, label, shortDesc }) => ({
      to,
      icon,
      label,
      shortDesc,
    })),
  },
  {
    id: 'create',
    eyebrow: '02 / 内容创作',
    columns: 2,
    items: CREATE_GROUP.items.map(({ to, icon, label, shortDesc }) => ({
      to,
      icon,
      label,
      shortDesc,
    })),
  },
  {
    id: 'explore',
    eyebrow: '03 / 探索与演进',
    columns: 2,
    items: [
      {
        to: '/changelog',
        icon: 'changelog',
        label: '改动日志',
        shortDesc: '星轨演进档案',
        featured: true,
      },
      {
        to: '/lab',
        icon: 'globe',
        label: '实验室',
        shortDesc: '4 项交互实验',
      },
    ],
  },
];

export function stripQuery(to: string): string {
  const idx = to.indexOf('?');
  return idx === -1 ? to : to.slice(0, idx);
}

export function isNavPathActive(pathname: string, targetTo: string): boolean {
  const base = stripQuery(targetTo);
  if (base === '/') return pathname === '/';
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function isNavEntryActive(pathname: string, entry: NavTopEntry): boolean {
  if (entry.type === 'link') {
    return isNavPathActive(pathname, entry.to);
  }
  if (entry.group.hubTo && isNavPathActive(pathname, entry.group.hubTo)) {
    return true;
  }
  return entry.group.items.some((item) => isNavPathActive(pathname, item.to));
}

function resolveQueryTab(
  search: string,
  validTabs: readonly string[],
  fallbackTab: string
): string {
  const raw = new URLSearchParams(search).get('tab');
  return raw && validTabs.includes(raw) ? raw : fallbackTab;
}

export function isGroupItemActive(
  pathname: string,
  search: string,
  item: NavGroupItem,
  group: NavGroupDef
): boolean {
  if (!isNavPathActive(pathname, item.to)) return false;
  if (!item.tab) return true;
  const validTabs = group.items.flatMap((candidate) => (candidate.tab ? [candidate.tab] : []));
  const activeTab = resolveQueryTab(search, validTabs, group.defaultTab ?? item.tab);
  return activeTab === item.tab;
}

export function isSubChipActive(
  pathname: string,
  search: string,
  chip: NavSubChip,
  parentItem: NavGroupItem
): boolean {
  if (!isNavPathActive(pathname, parentItem.to)) return false;
  const validTabs = (parentItem.chips ?? []).map((c) => c.tab);
  const activeTab = resolveQueryTab(search, validTabs, parentItem.defaultTab ?? chip.tab);
  return activeTab === chip.tab;
}
