import {
  Activity,
  BarChart3,
  Briefcase,
  ChevronDown,
  Eye,
  FileText,
  FolderKanban,
  LineChart,
  type LucideIcon,
  Mail,
  Newspaper,
  Orbit,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  UserCircle,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { prefetchAdminChangelog } from '../../lib/changelogRoute';

export type AdminTab =
  | 'notes'
  | 'projects'
  | 'site'
  | 'funds'
  | 'radar'
  | 'etf'
  | 'intel'
  | 'stocks'
  | 'subscribers'
  | 'visitors'
  | 'monitor'
  | 'changelog';

export interface AdminTabMeta {
  id: AdminTab;
  label: string;
  title: string;
  group: 'content' | 'operations';
  groupLabel: string;
  icon: LucideIcon;
  countKey?: 'notes' | 'projects' | 'funds';
}

export const ADMIN_TABS: readonly AdminTabMeta[] = [
  {
    id: 'notes',
    label: '笔记',
    title: '笔记管理',
    group: 'content',
    groupLabel: '内容管理',
    icon: FileText,
    countKey: 'notes',
  },
  {
    id: 'projects',
    label: '作品',
    title: '作品管理',
    group: 'content',
    groupLabel: '内容管理',
    icon: FolderKanban,
    countKey: 'projects',
  },
  {
    id: 'site',
    label: '个人资料',
    title: '个人资料与站点配置',
    group: 'content',
    groupLabel: '内容管理',
    icon: UserCircle,
  },
  {
    id: 'changelog',
    label: '改动日志',
    title: '改动日志',
    group: 'content',
    groupLabel: '内容管理',
    icon: Orbit,
  },
  {
    id: 'funds',
    label: 'QDII 基金池',
    title: 'QDII 基金池',
    group: 'operations',
    groupLabel: '数据与监控',
    icon: LineChart,
    countKey: 'funds',
  },
  {
    id: 'radar',
    label: '市场雷达',
    title: '市场雷达管理',
    group: 'operations',
    groupLabel: '数据与监控',
    icon: Radar,
  },
  {
    id: 'stocks',
    label: '个股与训练',
    title: '个股研报与训练管理',
    group: 'operations',
    groupLabel: '数据与监控',
    icon: Briefcase,
  },
  {
    id: 'etf',
    label: '汪汪队 ETF 跟踪器',
    title: '汪汪队 ETF 跟踪器管理',
    group: 'operations',
    groupLabel: '数据与监控',
    icon: BarChart3,
  },
  {
    id: 'intel',
    label: '每日情报',
    title: '每日情报管理',
    group: 'operations',
    groupLabel: '数据与监控',
    icon: Newspaper,
  },
  {
    id: 'subscribers',
    label: '订阅管理',
    title: '订阅管理',
    group: 'operations',
    groupLabel: '数据与监控',
    icon: Mail,
  },
  {
    id: 'visitors',
    label: '访客记录',
    title: '访客记录',
    group: 'operations',
    groupLabel: '数据与监控',
    icon: Eye,
  },
  {
    id: 'monitor',
    label: '服务器监控',
    title: '服务器监控',
    group: 'operations',
    groupLabel: '数据与监控',
    icon: Activity,
  },
] as const;

const NAV_GROUPS: readonly { key: 'content' | 'operations'; label: string }[] = [
  { key: 'content', label: '内容管理' },
  { key: 'operations', label: '数据与监控' },
];

type GroupKey = 'content' | 'operations';
const SIDEBAR_GROUPS_KEY = 'admin_sidebar_groups';

function readInitialGroupState(): Record<GroupKey, boolean> {
  try {
    const raw = localStorage.getItem(SIDEBAR_GROUPS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<GroupKey, boolean>>;
      return {
        content: parsed.content !== false,
        operations: parsed.operations !== false,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { content: true, operations: true };
}

export function isAdminTab(value: string | null): value is AdminTab {
  return !!value && ADMIN_TABS.some((item) => item.id === value);
}

export function getAdminTabMeta(tab: AdminTab): AdminTabMeta {
  return ADMIN_TABS.find((item) => item.id === tab) ?? ADMIN_TABS[0];
}

interface AdminSidebarProps {
  brand: string;
  activeTab: AdminTab;
  counts: {
    notes?: number;
    projects?: number;
    funds?: number;
  };
  collapsed: boolean;
  mobileOpen: boolean;
  onSelectTab: (tab: AdminTab) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
}

export function AdminSidebar({
  brand,
  activeTab,
  counts,
  collapsed,
  mobileOpen,
  onSelectTab,
  onToggleCollapse,
  onCloseMobile,
}: AdminSidebarProps) {
  const [openGroups, setOpenGroups] = useState<Record<GroupKey, boolean>>(readInitialGroupState);

  const toggleGroup = (key: GroupKey) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const renderNavItems = (isCollapsed: boolean, closeAfterSelect: boolean) => (
    <nav className="flex-1 overflow-y-auto py-4" aria-label="后台导航">
      <div className="space-y-4">
        {NAV_GROUPS.map((group, groupIndex) => {
          const items = ADMIN_TABS.filter((item) => item.group === group.key);
          const isOpen = isCollapsed ? true : openGroups[group.key];
          const hasActiveItem = items.some((item) => item.id === activeTab);

          return (
            <div key={group.key}>
              {isCollapsed ? (
                groupIndex > 0 && <div className="mx-3 mb-3 border-t border-line-subtle" />
              ) : (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  aria-expanded={isOpen}
                  className="mx-2 mb-1 flex w-[calc(100%-1rem)] items-center justify-between rounded-sm px-2.5 py-2 text-xs font-medium tracking-wide text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
                >
                  <span className="flex items-center gap-2">
                    <span>{group.label}</span>
                    {!isOpen && hasActiveItem && (
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
                    )}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-ink-faint transition-transform duration-200 ${
                      isOpen ? 'rotate-0' : '-rotate-90'
                    }`}
                  />
                </button>
              )}

              <div
                className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                  isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                }`}
              >
                <div className="overflow-hidden">
                  <div className="space-y-0.5 px-2">
                    {items.map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      const count = item.countKey ? counts[item.countKey] : undefined;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          tabIndex={isOpen ? 0 : -1}
                          title={
                            isCollapsed
                              ? `${item.label}${count !== undefined ? ` (${count})` : ''}`
                              : undefined
                          }
                          aria-current={active ? 'page' : undefined}
                          onPointerEnter={
                            item.id === 'changelog' ? prefetchAdminChangelog : undefined
                          }
                          onFocus={item.id === 'changelog' ? prefetchAdminChangelog : undefined}
                          onClick={() => {
                            onSelectTab(item.id);
                            if (closeAfterSelect) onCloseMobile();
                          }}
                          className={`group relative flex w-full items-center rounded-sm transition-colors ${
                            isCollapsed ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-3 py-2.5'
                          } ${
                            active
                              ? 'bg-surface-2 font-semibold text-ink'
                              : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
                          }`}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-y-1.5 left-0 w-[2px] bg-accent"
                            />
                          )}
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-accent' : 'text-ink-dim group-hover:text-ink-2'
                            }`}
                          />
                          {!isCollapsed && (
                            <>
                              <span className="truncate text-sm">{item.label}</span>
                              {count !== undefined && (
                                <span
                                  className={`admin-badge ml-auto shrink-0 border px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums ${
                                    active
                                      ? 'border-line-strong bg-bg text-ink'
                                      : 'border-line-subtle bg-bg text-ink-dim'
                                  }`}
                                >
                                  {count}
                                </span>
                              )}
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-line bg-surface transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col ${
          collapsed ? 'w-[64px]' : 'w-[228px]'
        }`}
      >
        <div
          className={`flex h-14 shrink-0 items-center border-b border-line ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <Link
            to="/admin"
            onClick={(e) => {
              e.preventDefault();
              onSelectTab('notes');
            }}
            className="flex min-w-0 items-center gap-2.5"
            title={`${brand} · 管理后台`}
          >
            <span className="admin-badge flex h-7 w-7 shrink-0 items-center justify-center border border-line-strong bg-bg font-mono text-[11px] font-semibold text-accent">
              {brand.slice(0, 1).toUpperCase()}
            </span>
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold tracking-[0.08em] text-ink">
                  {brand}
                </div>
                <div className="text-xs text-ink-dim">管理后台</div>
              </div>
            )}
          </Link>
        </div>

        {renderNavItems(collapsed, false)}

        <div className="shrink-0 border-t border-line p-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? '展开侧边栏' : '收起侧边栏'}
            aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
            className={`flex w-full items-center rounded-sm py-2 text-sm text-ink-dim transition-colors hover:bg-surface-hover hover:text-ink ${
              collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            }`}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4 shrink-0" />
            ) : (
              <>
                <PanelLeftClose className="h-4 w-4 shrink-0" />
                <span className="truncate">收起侧边栏</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Slide-over Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="后台菜单"
        >
          <div
            className="fixed inset-0 bg-overlay backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-[248px] max-w-[82vw] flex-col border-r border-line bg-surface shadow-2xl">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="admin-badge flex h-7 w-7 shrink-0 items-center justify-center border border-line-strong bg-bg font-mono text-[11px] font-semibold text-accent">
                  {brand.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold tracking-[0.08em] text-ink">
                    {brand}
                  </div>
                  <div className="text-xs text-ink-dim">管理后台</div>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="关闭菜单"
                className="flex h-8 w-8 items-center justify-center border border-line text-ink-muted hover:border-line-strong hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {renderNavItems(false, true)}
          </aside>
        </div>
      )}
    </>
  );
}
