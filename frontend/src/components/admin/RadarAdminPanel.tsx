import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  type RadarAdminOverview,
  type RadarConfig,
  type RadarDualETFConfig,
  type RadarRegimeMarketConfig,
} from '../../lib/api';
import { RADAR_MODULE_NAMES, RADAR_TRIGGER_LABELS } from '../radar/radarLocale';

type SubTab = 'overview' | 'regime' | 'dual' | 'fed' | 'thermometers';

const inputCls =
  'w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none';
const monoInputCls =
  'w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none';

function fmtTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function RadarAdminPanel({
  showToast,
}: {
  showToast: (message: string, type?: 'ok' | 'error') => void;
}) {
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [overview, setOverview] = useState<RadarAdminOverview | null>(null);
  const [draft, setDraft] = useState<RadarConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncingMod, setSyncingMod] = useState<string | null>(null);
  const [newMeetingDate, setNewMeetingDate] = useState('');
  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    try {
      const res = await api.adminGetRadar();
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setOverview(res);
      setDraft(res.config);
    } catch (e) {
      if (mountedRef.current && seq === reqSeqRef.current) {
        showToast(e instanceof Error ? e.message : '加载市场雷达配置失败', 'error');
      }
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSync = async (mod: string) => {
    if (syncingMod) return;
    setSyncingMod(mod);
    try {
      const res = await api.adminSyncRadar(mod);
      setOverview(res.overview);
      const failed = Object.entries(res.results).filter(([, v]) => v !== 'ok');
      if (failed.length > 0) {
        showToast(
          `部分模块同步失败：${failed.map(([k, v]) => `${RADAR_MODULE_NAMES[k] || k}（${v}）`).join('；')}`,
          'error'
        );
      } else {
        showToast(
          mod === 'all'
            ? `全部 ${Object.keys(res.results).length} 个市场雷达模块同步完成`
            : `「${RADAR_MODULE_NAMES[mod] || mod}」同步完成`
        );
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : '同步失败', 'error');
    } finally {
      setSyncingMod(null);
    }
  };

  const handleSave = async (syncModules: string[] = []) => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      const res = await api.adminSaveRadarConfig(draft, syncModules);
      setOverview(res.overview);
      setDraft(res.config);
      const failed = Object.entries(res.syncResults || {}).filter(([, v]) => v !== 'ok');
      if (failed.length > 0) {
        showToast(
          `配置已保存，但部分重算失败：${failed.map(([k]) => RADAR_MODULE_NAMES[k] || k).join('、')}`,
          'error'
        );
      } else {
        showToast(syncModules.length > 0 ? '配置已保存并完成重算同步' : '配置已保存');
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async (section: string, label: string) => {
    if (saving) return;
    if (!window.confirm(`确定将「${label}」恢复为默认配置吗？`)) return;
    setSaving(true);
    try {
      const res = await api.adminResetRadarConfig(section);
      setOverview(res.overview);
      setDraft(res.config);
      showToast(`已恢复「${label}」默认配置`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : '恢复默认失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !overview || !draft) {
    return (
      <div className="admin-card flex items-center justify-center gap-2 rounded-xl border border-line bg-surface py-16 text-xs text-ink-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>正在加载市场雷达配置与运行状态…</span>
      </div>
    );
  }

  const moveModule = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= draft.modules.length) return;
    const list = [...draft.modules];
    [list[idx], list[nextIdx]] = [list[nextIdx], list[idx]];
    setDraft({
      ...draft,
      modules: list.map((m, i) => ({ ...m, sortOrder: i + 1 })),
    });
  };

  const moveMarket = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= draft.regime.markets.length) return;
    const list = [...draft.regime.markets];
    [list[idx], list[nextIdx]] = [list[nextIdx], list[idx]];
    setDraft({
      ...draft,
      regime: {
        ...draft.regime,
        markets: list.map((m, i) => ({ ...m, sortOrder: i + 1 })),
      },
    });
  };

  const updateMarket = (idx: number, patch: Partial<RadarRegimeMarketConfig>) => {
    setDraft({
      ...draft,
      regime: {
        ...draft.regime,
        markets: draft.regime.markets.map((m, i) => (i === idx ? { ...m, ...patch } : m)),
      },
    });
  };

  const updateETF = (idx: number, patch: Partial<RadarDualETFConfig>) => {
    setDraft({
      ...draft,
      dual: {
        ...draft.dual,
        pool: draft.dual.pool.map((etf, i) => (i === idx ? { ...etf, ...patch } : etf)),
      },
    });
  };

  const subTabs: { id: SubTab; label: string }[] = [
    { id: 'overview', label: '同步与模块总览' },
    { id: 'regime', label: '市场状态标的与规则' },
    { id: 'dual', label: '双动量策略配置' },
    { id: 'fed', label: '美联储与议息日程' },
    { id: 'thermometers', label: '温度计 · 通道 · 文案' },
  ];

  return (
    <div className="space-y-5">
      {/* Sub-navigation & global sync action */}
      <div className="admin-card flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`rounded-full border px-3.5 py-1.5 text-xs transition-colors ${
                subTab === t.id
                  ? 'border-accent bg-accent font-semibold text-accent-ink'
                  : 'border-line bg-bg text-ink-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={Boolean(syncingMod)}
          onClick={() => handleSync('all')}
          className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-bg px-3.5 py-1.5 font-mono text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent disabled:opacity-55"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncingMod === 'all' ? 'animate-spin' : ''}`} />
          {syncingMod === 'all' ? '全量同步中…' : '一键全量同步'}
        </button>
      </div>

      {/* SUBTAB 1: Overview, Visibility, Ordering & Logs */}
      {subTab === 'overview' && (
        <div className="space-y-5">
          <div className="admin-card rounded-xl border border-line bg-surface p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">模块显隐、排序与数据健康</h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  调整前台市场雷达页各模块的展示顺序、开关及标题，并可针对单个数据源立即触发同步。
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave([])}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                保存模块编排
              </button>
            </div>

            <div className="space-y-2.5">
              {draft.modules.map((mod, idx) => {
                const h = overview.health.find((x) => x.key === mod.key);
                const isSyncing = syncingMod === mod.key || syncingMod === 'all';
                return (
                  <div
                    key={mod.key}
                    className="grid items-center gap-3 rounded-xl border border-line bg-bg/60 p-3 lg:grid-cols-[auto_1fr_1.4fr_auto_auto]"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={mod.enabled}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            modules: draft.modules.map((m, i) =>
                              i === idx ? { ...m, enabled: e.target.checked } : m
                            ),
                          })
                        }
                        aria-label={`启用 ${mod.title}`}
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                      <span className="min-w-[10.5rem] whitespace-nowrap font-mono text-xs text-ink-dim">
                        {RADAR_MODULE_NAMES[mod.key] || mod.key}
                      </span>
                    </div>

                    <input
                      className={inputCls}
                      value={mod.title}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          modules: draft.modules.map((m, i) =>
                            i === idx ? { ...m, title: e.target.value } : m
                          ),
                        })
                      }
                      placeholder="模块标题"
                    />

                    <input
                      className={inputCls}
                      value={mod.subtitle}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          modules: draft.modules.map((m, i) =>
                            i === idx ? { ...m, subtitle: e.target.value } : m
                          ),
                        })
                      }
                      placeholder="模块副标题"
                    />

                    <div className="font-mono text-xs">
                      <div className="flex items-center gap-1.5">
                        {h?.status === 'ok' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-status-open" />
                        ) : h?.status === 'error' ? (
                          <XCircle className="h-3.5 w-3.5 text-danger" />
                        ) : (
                          <Clock className="h-3.5 w-3.5 text-ink-dim" />
                        )}
                        <span className="text-ink-2">
                          {h?.dataDate ? `数据 ${h.dataDate}` : '未同步'}
                        </span>
                        {h && h.durationMs > 0 && (
                          <span className="text-ink-dim">{h.durationMs} 毫秒</span>
                        )}
                      </div>
                      {h?.errorMsg && (
                        <div
                          className="mt-0.5 max-w-[220px] truncate text-[11px] text-danger"
                          title={h.errorMsg}
                        >
                          {h.errorMsg}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveModule(idx, -1)}
                        title="上移"
                        className="rounded-lg border border-line p-1.5 text-ink-muted hover:text-ink disabled:opacity-35"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.modules.length - 1}
                        onClick={() => moveModule(idx, 1)}
                        title="下移"
                        className="rounded-lg border border-line p-1.5 text-ink-muted hover:text-ink disabled:opacity-35"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(syncingMod)}
                        onClick={() => handleSync(mod.key)}
                        className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 font-mono text-xs text-ink-muted hover:border-accent hover:text-ink disabled:opacity-45"
                      >
                        <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
                        同步
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sync Logs */}
          <div className="admin-card rounded-xl border border-line bg-surface p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">最近同步记录（最新 50 条）</h3>
            <div className="overflow-hidden rounded-xl border border-line-subtle">
              <div className="max-h-72 overflow-auto overscroll-contain">
                <table className="w-full border-collapse font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-line-subtle bg-surface-2 text-xs text-ink-dim">
                      <th className="px-3 py-2 text-left font-normal">时间</th>
                      <th className="px-3 py-2 text-left font-normal">模块</th>
                      <th className="px-3 py-2 text-left font-normal">触发方式</th>
                      <th className="px-3 py-2 text-left font-normal">状态</th>
                      <th className="px-3 py-2 text-right font-normal">耗时</th>
                      <th className="px-3 py-2 text-left font-normal">详情</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {overview.logs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-6 text-center text-ink-dim">
                          暂无同步日志
                        </td>
                      </tr>
                    ) : (
                      overview.logs.map((lg) => (
                        <tr key={lg.id} className="hover:bg-surface-hover">
                          <td className="whitespace-nowrap px-3 py-2 text-ink-dim">
                            {fmtTime(lg.createdAt)}
                          </td>
                          <td className="px-3 py-2 font-sans text-ink">
                            {RADAR_MODULE_NAMES[lg.module] || lg.module}
                          </td>
                          <td className="px-3 py-2 font-sans text-ink-muted">
                            {RADAR_TRIGGER_LABELS[lg.trigger] || lg.trigger}
                          </td>
                          <td className="px-3 py-2 font-sans">
                            <span
                              className={lg.status === 'ok' ? 'text-status-open' : 'text-danger'}
                            >
                              {lg.status === 'ok' ? '成功' : '失败'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right text-ink-dim">
                            {lg.durationMs} 毫秒
                          </td>
                          <td
                            className="max-w-xs truncate px-3 py-2 font-sans text-ink-2"
                            title={lg.message}
                          >
                            {lg.message}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: Regime Markets & Rules */}
      {subTab === 'regime' && (
        <div className="space-y-5">
          <div className="admin-card rounded-xl border border-line bg-surface p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">跨市场监测标的池</h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  支持腾讯财经指数（如沪深300、纳斯达克100、恒生科技）与新浪期货主力连续合约。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      regime: {
                        ...draft.regime,
                        markets: [
                          ...draft.regime.markets,
                          {
                            key: `custom_${Date.now().toString().slice(-4)}`,
                            group: 'A股',
                            name: '新标的',
                            bench: '自定义指数',
                            code: '000001',
                            sym: 'sh000001',
                            tz: 'cn',
                            src: 'tencent',
                            enabled: true,
                            sortOrder: draft.regime.markets.length + 1,
                          },
                        ],
                      },
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-xs text-ink hover:border-accent"
                >
                  <Plus className="h-3.5 w-3.5" /> 新增标的
                </button>
                <button
                  type="button"
                  onClick={() => handleReset('regime', '市场状态标的与规则')}
                  className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> 恢复默认
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(['regime'])}
                  className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  保存并同步
                </button>
              </div>
            </div>

            <div className="overflow-x-auto pb-1">
              <div className="space-y-2 md:min-w-[920px]">
                {draft.regime.markets.map((m, idx) => (
                  <div
                    key={`${m.key}-${idx}`}
                    className="grid items-center gap-2 rounded-xl border border-line bg-bg/60 p-2.5 md:grid-cols-[auto_84px_72px_96px_minmax(110px,1fr)_88px_104px_78px_78px_auto]"
                  >
                    <input
                      type="checkbox"
                      checked={m.enabled}
                      onChange={(e) => updateMarket(idx, { enabled: e.target.checked })}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    <input
                      className={monoInputCls}
                      value={m.key}
                      onChange={(e) => updateMarket(idx, { key: e.target.value })}
                      placeholder="唯一标识"
                    />
                    <input
                      className={inputCls}
                      value={m.group}
                      onChange={(e) => updateMarket(idx, { group: e.target.value })}
                      placeholder="分组"
                    />
                    <input
                      className={inputCls}
                      value={m.name}
                      onChange={(e) => updateMarket(idx, { name: e.target.value })}
                      placeholder="简称"
                    />
                    <input
                      className={inputCls}
                      value={m.bench}
                      onChange={(e) => updateMarket(idx, { bench: e.target.value })}
                      placeholder="基准全称"
                    />
                    <input
                      className={monoInputCls}
                      value={m.code}
                      onChange={(e) => updateMarket(idx, { code: e.target.value })}
                      placeholder="代码"
                    />
                    <input
                      className={monoInputCls}
                      value={m.sym}
                      onChange={(e) => updateMarket(idx, { sym: e.target.value })}
                      placeholder="上游符号"
                    />
                    <select
                      className={monoInputCls}
                      value={m.tz}
                      onChange={(e) => updateMarket(idx, { tz: e.target.value })}
                    >
                      <option value="cn">沪深</option>
                      <option value="hk">港股</option>
                      <option value="us">美股</option>
                    </select>
                    <select
                      className={monoInputCls}
                      value={m.src}
                      onChange={(e) => updateMarket(idx, { src: e.target.value })}
                    >
                      <option value="tencent">腾讯</option>
                      <option value="sina">新浪</option>
                    </select>
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => moveMarket(idx, -1)}
                        disabled={idx === 0}
                        className="rounded-lg border border-line p-1 text-ink-muted hover:text-ink disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveMarket(idx, 1)}
                        disabled={idx === draft.regime.markets.length - 1}
                        className="rounded-lg border border-line p-1 text-ink-muted hover:text-ink disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            regime: {
                              ...draft.regime,
                              markets: draft.regime.markets.filter((_, i) => i !== idx),
                            },
                          })
                        }
                        className="rounded-lg border border-line p-1 text-ink-muted hover:text-danger"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Regime Rules */}
          <div className="admin-card rounded-xl border border-line bg-surface p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">牛熊判定与价格压力阈值</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ['maLong', '年线周期 (日)'],
                  ['midMa', '中期均线 (日)'],
                  ['slopeDays', '年线斜率窗口 (日)'],
                  ['slopeUp', '牛市斜率下限 (%)'],
                  ['slopeDn', '熊市斜率上限 (%)'],
                  ['bullDd', '牛市最大允许回撤 (%)'],
                  ['bearDeepDd', '熊市深跌门槛 (%)'],
                  ['momDays', '动量窗口 (日)'],
                  ['momBear', '动量崩塌阈值 (%)'],
                  ['deepDd', '深度回撤压力阈值 (%)'],
                  ['volShort', '短期波动窗口 (日)'],
                  ['volRatio', '波动放大倍数阈值'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="space-y-1 text-xs text-ink-muted">
                  <span>{label}</span>
                  <input
                    type="number"
                    step="any"
                    className={monoInputCls}
                    value={draft.regime.rule[field]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        regime: {
                          ...draft.regime,
                          rule: { ...draft.regime.rule, [field]: Number(e.target.value) },
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: Dual Momentum Strategy */}
      {subTab === 'dual' && (
        <div className="space-y-5">
          <div className="admin-card rounded-xl border border-line bg-surface p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  双动量场内基金候选池与防守/现金腿
                </h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  保存后会立即拉取后复权历史日线并在服务端重算全部回测指标、波动率目标净值曲线与今日信号。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      dual: {
                        ...draft.dual,
                        pool: [
                          ...draft.dual.pool,
                          { code: '510300', name: '沪深300基金', market: 'sh', qdii: false },
                        ],
                      },
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-xs text-ink hover:border-accent"
                >
                  <Plus className="h-3.5 w-3.5" /> 新增标的
                </button>
                <button
                  type="button"
                  onClick={() => handleReset('dual', '双动量策略配置')}
                  className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> 恢复默认
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(['dual'])}
                  className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  保存并重算回测
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {draft.dual.pool.map((etf, idx) => (
                <div
                  key={`${etf.code}-${idx}`}
                  className="grid items-center gap-2 rounded-xl border border-line bg-bg/60 p-2.5 sm:grid-cols-[110px_1fr_90px_110px_auto]"
                >
                  <input
                    className={monoInputCls}
                    value={etf.code}
                    onChange={(e) => updateETF(idx, { code: e.target.value })}
                    placeholder="代码"
                  />
                  <input
                    className={inputCls}
                    value={etf.name}
                    onChange={(e) => updateETF(idx, { name: e.target.value })}
                    placeholder="名称"
                  />
                  <select
                    className={monoInputCls}
                    value={etf.market}
                    onChange={(e) => updateETF(idx, { market: e.target.value })}
                  >
                    <option value="sh">上交所</option>
                    <option value="sz">深交所</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                    <input
                      type="checkbox"
                      checked={etf.qdii}
                      onChange={(e) => updateETF(idx, { qdii: e.target.checked })}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    跨境溢价风控
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        dual: { ...draft.dual, pool: draft.dual.pool.filter((_, i) => i !== idx) },
                      })
                    }
                    className="rounded-lg border border-line p-1.5 text-ink-muted hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-4 grid gap-3 border-t border-line-subtle pt-4 sm:grid-cols-2 lg:grid-cols-5">
              <label className="space-y-1 text-xs text-ink-muted">
                <span>防守腿代码</span>
                <input
                  className={monoInputCls}
                  value={draft.dual.defenseCode}
                  onChange={(e) =>
                    setDraft({ ...draft, dual: { ...draft.dual, defenseCode: e.target.value } })
                  }
                />
              </label>
              <label className="space-y-1 text-xs text-ink-muted">
                <span>防守腿名称</span>
                <input
                  className={inputCls}
                  value={draft.dual.defenseName}
                  onChange={(e) =>
                    setDraft({ ...draft, dual: { ...draft.dual, defenseName: e.target.value } })
                  }
                />
              </label>
              <label className="space-y-1 text-xs text-ink-muted">
                <span>国债/现金腿代码</span>
                <input
                  className={monoInputCls}
                  value={draft.dual.cashCode}
                  onChange={(e) =>
                    setDraft({ ...draft, dual: { ...draft.dual, cashCode: e.target.value } })
                  }
                />
              </label>
              <label className="space-y-1 text-xs text-ink-muted">
                <span>现金腿名称</span>
                <input
                  className={inputCls}
                  value={draft.dual.cashName}
                  onChange={(e) =>
                    setDraft({ ...draft, dual: { ...draft.dual, cashName: e.target.value } })
                  }
                />
              </label>
              <label className="space-y-1 text-xs text-ink-muted">
                <span>现金腿市场</span>
                <select
                  className={monoInputCls}
                  value={draft.dual.cashMarket}
                  onChange={(e) =>
                    setDraft({ ...draft, dual: { ...draft.dual, cashMarket: e.target.value } })
                  }
                >
                  <option value="sh">上交所</option>
                  <option value="sz">深交所</option>
                </select>
              </label>
            </div>
          </div>

          <div className="admin-card rounded-xl border border-line bg-surface p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">轮动与波动率目标参数</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ['maFast', '快均线周期（20日）'],
                  ['maSlow', '慢均线周期（60日）'],
                  ['slopeDays', '斜率周期（日）'],
                  ['topN', '动量候选前几名'],
                  ['volWin', '低波评选窗口（日）'],
                  ['switchThr', '低波切换降幅（0.15=15%）'],
                  ['minHoldBull', '进攻市最小持仓（日）'],
                  ['minHoldBear', '防守市最小持仓（日）'],
                  ['cost', '单边交易成本（0.0005）'],
                  ['premLimit', '跨境溢价上限（0.15=15%）'],
                  ['volTarget', '目标年化波动率（0.20）'],
                  ['volFloor', '最低策略仓位下限（0.20）'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="space-y-1 text-xs text-ink-muted">
                  <span>{label}</span>
                  <input
                    type="number"
                    step="any"
                    className={monoInputCls}
                    value={draft.dual[field]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        dual: { ...draft.dual, [field]: Number(e.target.value) },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: Fed & Meeting Calendar */}
      {subTab === 'fed' && (
        <div className="admin-card space-y-5 rounded-xl border border-line bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-ink">美联储周期规则与议息日程</h3>
              <p className="mt-0.5 text-xs text-ink-muted">
                利率走势自动同步美联储圣路易斯分行公开数据并由纽约联储有效利率交叉校验；未来议息日程在此维护。
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleReset('fed', '美联储与议息日程配置')}
                className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
              >
                <RotateCcw className="h-3.5 w-3.5" /> 恢复默认
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(['fed'])}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                保存并同步
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="space-y-1 text-xs text-ink-muted">
              <span>最小变动识别（基点）</span>
              <input
                type="number"
                className={monoInputCls}
                value={draft.fed.minMoveBp}
                onChange={(e) =>
                  setDraft({ ...draft, fed: { ...draft.fed, minMoveBp: Number(e.target.value) } })
                }
              />
            </label>
            <label className="space-y-1 text-xs text-ink-muted">
              <span>暂缓判定天数</span>
              <input
                type="number"
                className={monoInputCls}
                value={draft.fed.pauseDays}
                onChange={(e) =>
                  setDraft({ ...draft, fed: { ...draft.fed, pauseDays: Number(e.target.value) } })
                }
              />
            </label>
            <label className="space-y-1 text-xs text-ink-muted">
              <span>目标区间宽度（基点）</span>
              <input
                type="number"
                className={monoInputCls}
                value={draft.fed.widthBp}
                onChange={(e) =>
                  setDraft({ ...draft, fed: { ...draft.fed, widthBp: Number(e.target.value) } })
                }
              />
            </label>
            <label className="space-y-1 text-xs text-ink-muted">
              <span>新决议醒目天数</span>
              <input
                type="number"
                className={monoInputCls}
                value={draft.fed.noticeFreshDays}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    fed: { ...draft.fed, noticeFreshDays: Number(e.target.value) },
                  })
                }
              />
            </label>
            <label className="space-y-1 text-xs text-ink-muted">
              <span>有效利率宽限截止日（选填）</span>
              <input
                className={monoInputCls}
                placeholder="例如 2026-12-31"
                value={draft.fed.effrGraceUntil}
                onChange={(e) =>
                  setDraft({ ...draft, fed: { ...draft.fed, effrGraceUntil: e.target.value } })
                }
              />
            </label>
          </div>

          <div className="space-y-3 border-t border-line-subtle pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-ink">议息日程列表（年-月-日）</span>
              <input
                type="date"
                className="rounded-lg border border-line bg-bg px-2.5 py-1 font-mono text-xs text-ink"
                value={newMeetingDate}
                onChange={(e) => setNewMeetingDate(e.target.value)}
              />
              <button
                type="button"
                onClick={() => {
                  if (!newMeetingDate) return;
                  if (draft.fed.fomcMeetings.includes(newMeetingDate)) return;
                  setDraft({
                    ...draft,
                    fed: {
                      ...draft.fed,
                      fomcMeetings: [...draft.fed.fomcMeetings, newMeetingDate].sort(),
                    },
                  });
                  setNewMeetingDate('');
                }}
                className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 text-xs text-ink hover:border-accent"
              >
                <Plus className="h-3.5 w-3.5" /> 添加议息日
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {draft.fed.fomcMeetings.map((d) => (
                <span
                  key={d}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-bg px-3 py-1 font-mono text-xs text-ink-2"
                >
                  {d}
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        fed: {
                          ...draft.fed,
                          fomcMeetings: draft.fed.fomcMeetings.filter((x) => x !== d),
                        },
                      })
                    }
                    className="text-ink-dim hover:text-danger"
                    aria-label={`移除 ${d}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 5: Thermometers, Channel & Copywriting */}
      {subTab === 'thermometers' && (
        <div className="space-y-5">
          <div className="admin-card space-y-4 rounded-xl border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">
                红利比价 · 股债收益差 · 长期通道参数
              </h3>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(['ratio', 'sg', 'div_channel'])}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                保存并重算这三项
              </button>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              {/* Ratio */}
              <div className="space-y-2.5 rounded-xl border border-line bg-bg/60 p-3.5">
                <div className="font-mono text-xs font-semibold text-ink">红利比价温度计</div>
                <label className="block space-y-1 text-xs text-ink-muted">
                  <span>历史窗口年数</span>
                  <input
                    type="number"
                    className={monoInputCls}
                    value={draft.ratio.years}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        ratio: { ...draft.ratio, years: Number(e.target.value) },
                      })
                    }
                  />
                </label>
                <label className="block space-y-1 text-xs text-ink-muted">
                  <span>买入参考分位 (%)（越高红利越便宜）</span>
                  <input
                    type="number"
                    className={monoInputCls}
                    value={draft.ratio.buyPct}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        ratio: { ...draft.ratio, buyPct: Number(e.target.value) },
                      })
                    }
                  />
                </label>
                <label className="block space-y-1 text-xs text-ink-muted">
                  <span>卖出参考分位 (%)</span>
                  <input
                    type="number"
                    className={monoInputCls}
                    value={draft.ratio.sellPct}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        ratio: { ...draft.ratio, sellPct: Number(e.target.value) },
                      })
                    }
                  />
                </label>
              </div>

              {/* SG */}
              <div className="space-y-2.5 rounded-xl border border-line bg-bg/60 p-3.5">
                <div className="font-mono text-xs font-semibold text-ink">股债收益差温度计</div>
                <label className="block space-y-1 text-xs text-ink-muted">
                  <span>权益指数代码 (中证)</span>
                  <input
                    className={monoInputCls}
                    value={draft.sg.stockCode}
                    onChange={(e) =>
                      setDraft({ ...draft, sg: { ...draft.sg, stockCode: e.target.value } })
                    }
                  />
                </label>
                <label className="block space-y-1 text-xs text-ink-muted">
                  <span>债券指数代码 (中证)</span>
                  <input
                    className={monoInputCls}
                    value={draft.sg.bondCode}
                    onChange={(e) =>
                      setDraft({ ...draft, sg: { ...draft.sg, bondCode: e.target.value } })
                    }
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-xs text-ink-muted">
                    <span>买入分位 ≤%</span>
                    <input
                      type="number"
                      className={monoInputCls}
                      value={draft.sg.buyPct}
                      onChange={(e) =>
                        setDraft({ ...draft, sg: { ...draft.sg, buyPct: Number(e.target.value) } })
                      }
                    />
                  </label>
                  <label className="space-y-1 text-xs text-ink-muted">
                    <span>卖出分位 ≥%</span>
                    <input
                      type="number"
                      className={monoInputCls}
                      value={draft.sg.sellPct}
                      onChange={(e) =>
                        setDraft({ ...draft, sg: { ...draft.sg, sellPct: Number(e.target.value) } })
                      }
                    />
                  </label>
                </div>
              </div>

              {/* DivChannel */}
              <div className="space-y-2.5 rounded-xl border border-line bg-bg/60 p-3.5">
                <div className="font-mono text-xs font-semibold text-ink">红利指数长期通道</div>
                <label className="block space-y-1 text-xs text-ink-muted">
                  <span>中证指数代码</span>
                  <input
                    className={monoInputCls}
                    value={draft.divChannel.indexCode}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        divChannel: { ...draft.divChannel, indexCode: e.target.value },
                      })
                    }
                  />
                </label>
                <label className="block space-y-1 text-xs text-ink-muted">
                  <span>回归起始日期</span>
                  <input
                    className={monoInputCls}
                    value={draft.divChannel.fromDate}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        divChannel: { ...draft.divChannel, fromDate: e.target.value },
                      })
                    }
                  />
                </label>
                <label className="block space-y-1 text-xs text-ink-muted">
                  <span>通道宽度倍数（标准差）</span>
                  <input
                    type="number"
                    step="0.1"
                    className={monoInputCls}
                    value={draft.divChannel.kSigma}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        divChannel: { ...draft.divChannel, kSigma: Number(e.target.value) },
                      })
                    }
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Page Meta Copywriting */}
          <div className="admin-card space-y-3 rounded-xl border border-line bg-surface p-5">
            <h3 className="text-sm font-semibold text-ink">前台页面标题与风险免责声明</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-ink-muted">
                <span>页面主标题</span>
                <input
                  className={inputCls}
                  value={draft.meta.title}
                  onChange={(e) =>
                    setDraft({ ...draft, meta: { ...draft.meta, title: e.target.value } })
                  }
                />
              </label>
              <label className="space-y-1 text-xs text-ink-muted">
                <span>页面副标题</span>
                <input
                  className={inputCls}
                  value={draft.meta.subtitle}
                  onChange={(e) =>
                    setDraft({ ...draft, meta: { ...draft.meta, subtitle: e.target.value } })
                  }
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs text-ink-muted">
              <span>页脚数据口径与风险提示</span>
              <textarea
                rows={2}
                className={inputCls}
                value={draft.meta.disclaimer}
                onChange={(e) =>
                  setDraft({ ...draft, meta: { ...draft.meta, disclaimer: e.target.value } })
                }
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
