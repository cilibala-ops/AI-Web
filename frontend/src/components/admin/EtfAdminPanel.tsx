import {
  CheckCircle2,
  Clock,
  Database,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { etfApi } from '../../lib/etfApi';
import type { ETFAdminOverview, ETFConfig, ETFConfigItem } from '../../lib/etfTypes';

const inputCls =
  'w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none';
const monoInputCls =
  'w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none';

const MODE_LABELS: Record<string, string> = {
  baseline: '基线重算',
  backfill_sse: '沪市份额回补',
  live: '实时行情',
  full: '全量同步',
};

const TRIGGER_LABELS: Record<string, string> = {
  startup: '启动自检',
  schedule_close: '收盘定时',
  schedule_evening: '晚间份额复核',
  admin_full: '后台全量',
  admin_baseline: '后台基线',
  admin_backfill: '后台回补',
  admin_live: '后台实时',
  intraday: '盘中轮询',
};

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

export function EtfAdminPanel({
  showToast,
}: {
  showToast: (message: string, type?: 'ok' | 'error') => void;
}) {
  const [overview, setOverview] = useState<ETFAdminOverview | null>(null);
  const [draft, setDraft] = useState<ETFConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncingMode, setSyncingMode] = useState<string | null>(null);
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
      const res = await etfApi.adminGetOverview();
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setOverview(res);
      setDraft(res.config);
    } catch (e) {
      if (mountedRef.current && seq === reqSeqRef.current) {
        showToast(e instanceof Error ? e.message : '加载汪汪队 ETF 配置失败', 'error');
      }
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSync = async (mode: 'full' | 'live' | 'baseline' | 'backfill_sse') => {
    if (syncingMode) return;
    setSyncingMode(mode);
    try {
      const res = await etfApi.adminSync(mode);
      if (!mountedRef.current) return;
      setOverview(res.overview);
      setDraft(res.overview.config);
      showToast(res.message || '同步完成', 'ok');
    } catch (e) {
      if (mountedRef.current) {
        showToast(e instanceof Error ? e.message : '同步失败，请稍后重试', 'error');
      }
    } finally {
      if (mountedRef.current) setSyncingMode(null);
    }
  };

  const handleSave = async (syncMode = '') => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      const res = await etfApi.adminSaveConfig(draft, syncMode);
      if (!mountedRef.current) return;
      setOverview(res.overview);
      setDraft(res.config);
      showToast(res.syncMessage ? `配置已保存：${res.syncMessage}` : '配置已保存', 'ok');
    } catch (e) {
      if (mountedRef.current) {
        showToast(e instanceof Error ? e.message : '保存配置失败', 'error');
      }
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleReset = async () => {
    if (saving) return;
    if (!window.confirm('确定将汪汪队 ETF 阈值与 24 只默认名单恢复为初始配置吗？')) return;
    setSaving(true);
    try {
      const res = await etfApi.adminResetConfig();
      if (!mountedRef.current) return;
      setOverview(res.overview);
      setDraft(res.config);
      showToast('已恢复默认 24 只 ETF 名单与信号阈值', 'ok');
    } catch (e) {
      if (mountedRef.current) {
        showToast(e instanceof Error ? e.message : '恢复默认失败', 'error');
      }
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleClearCache = async () => {
    if (saving || syncingMode) return;
    if (!window.confirm('确定清理所有 20 日基线缓存吗？（已累积的每日份额历史会被保留）')) return;
    setSaving(true);
    try {
      const res = await etfApi.adminClearCache();
      if (!mountedRef.current) return;
      setOverview(res.overview);
      showToast(res.message || '基线缓存已清理', 'ok');
    } catch (e) {
      if (mountedRef.current) {
        showToast(e instanceof Error ? e.message : '清理缓存失败', 'error');
      }
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const updateItem = (idx: number, patch: Partial<ETFConfigItem>) => {
    if (!draft) return;
    setDraft({
      ...draft,
      items: draft.items.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    });
  };

  const addItem = () => {
    if (!draft) return;
    setDraft({
      ...draft,
      items: [
        ...draft.items,
        {
          code: '',
          market: 'sh',
          name: '',
          indexName: '',
          group: 'watch',
          huijinSharesYi: null,
          enabled: true,
          sortOrder: draft.items.length + 1,
        },
      ],
    });
  };

  const removeItem = (idx: number) => {
    if (!draft) return;
    setDraft({
      ...draft,
      items: draft.items.filter((_, i) => i !== idx),
    });
  };

  if (loading || !overview || !draft) {
    return (
      <div className="admin-card flex items-center justify-center gap-2 rounded-xl border border-line bg-surface py-16 text-xs text-ink-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>正在加载汪汪队 ETF 配置与运行状态…</span>
      </div>
    );
  }

  const health = overview.syncHealth;

  return (
    <div className="space-y-6">
      {/* Status & Quick Operations */}
      <section className="admin-card rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-ink">汪汪队 ETF 运行状态与同步控制</h2>
            <p className="mt-1 text-xs text-ink-muted">
              交易时段每 45 秒自动同步腾讯实时行情；收盘后自动重算 20 日均额、48
              点日内曲线并校准上交所官方份额。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['full', '全量同步'],
                ['live', '刷新实时行情'],
                ['baseline', '重算 20 日基线'],
                ['backfill_sse', '回补沪市份额'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                disabled={Boolean(syncingMode) || saving}
                onClick={() => void handleSync(mode)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                  mode === 'full'
                    ? 'border-accent bg-accent text-accent-ink hover:opacity-90'
                    : 'border-line bg-surface-2 text-ink hover:border-line-strong'
                }`}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncingMode === mode ? 'animate-spin' : ''}`}
                />
                <span>{syncingMode === mode ? '执行中…' : label}</span>
              </button>
            ))}
            <button
              type="button"
              disabled={Boolean(syncingMode) || saving}
              onClick={() => void handleClearCache()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-danger-border bg-danger-bg px-3 py-1.5 text-xs font-medium text-danger transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5" />
              <span>清理基线缓存</span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-line-subtle bg-surface-2/60 p-3.5">
            <div className="font-mono text-[11px] text-ink-dim">健康状态</div>
            <div className="mt-1.5 flex items-center gap-1.5 font-mono text-sm font-semibold text-ink">
              {health.status === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 text-status-open" />
              ) : (
                <Clock className="h-4 w-4 text-status-limited" />
              )}
              <span>
                {health.status === 'ok'
                  ? '运行正常'
                  : health.status === 'partial'
                    ? '部分就绪'
                    : '等待首轮同步'}
              </span>
            </div>
            <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-dim">
              基线 {health.baselineCount} · 行情 {health.quoteCount}
            </div>
          </div>

          <div className="rounded-lg border border-line-subtle bg-surface-2/60 p-3.5">
            <div className="font-mono text-[11px] text-ink-dim">最新基线交易日</div>
            <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-ink">
              {health.baselineDate || '—'}
            </div>
            <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-dim">
              更新 {fmtTime(health.lastBaselineAt)}
            </div>
          </div>

          <div className="rounded-lg border border-line-subtle bg-surface-2/60 p-3.5">
            <div className="font-mono text-[11px] text-ink-dim">最近实时刷新</div>
            <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-ink">
              {fmtTime(health.lastLiveAt)}
            </div>
            <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-dim">
              份额同步 {fmtTime(health.lastShareSyncAt)}
            </div>
          </div>

          <div className="rounded-lg border border-line-subtle bg-surface-2/60 p-3.5">
            <div className="font-mono text-[11px] text-ink-dim">历史份额覆盖</div>
            <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-ink">
              共 {overview.shareDatesTotal} 个交易日
            </div>
            <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-dim">
              沪市 {overview.sseDatesCount} 日 · 深市 {overview.szseDatesCount} 日
            </div>
          </div>
        </div>
      </section>

      {/* Signal Thresholds & Pool Editor */}
      <section className="admin-card rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ink">信号阈值与 ETF 跟踪名单</h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              仅「重点关注」分组计入「今日国家队上班了吗」信号研判与汇总行；「扩展观察」仅作明细对照。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleReset()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs text-ink-muted hover:border-line-strong hover:text-ink disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>恢复默认</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave('')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>仅保存配置</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave('baseline')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? '保存中…' : '保存并重算基线'}</span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted">强信号放大倍数阈值（×）</span>
            <input
              type="number"
              step="0.1"
              min="1.1"
              max="5.0"
              className={monoInputCls}
              value={draft.strongRatio}
              onChange={(e) =>
                setDraft({ ...draft, strongRatio: Number.parseFloat(e.target.value) || 1.8 })
              }
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted">温和放量阈值（×）</span>
            <input
              type="number"
              step="0.1"
              min="1.05"
              max="4.5"
              className={monoInputCls}
              value={draft.midRatio}
              onChange={(e) =>
                setDraft({ ...draft, midRatio: Number.parseFloat(e.target.value) || 1.3 })
              }
            />
          </label>
        </div>

        <div className="mt-5 flex items-center justify-between">
          <span className="font-mono text-xs text-ink-muted">
            跟踪标的清单（共 {draft.items.length} 只）
          </span>
          <button
            type="button"
            onClick={addItem}
            className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs text-ink hover:border-accent"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新增 ETF</span>
          </button>
        </div>

        <div className="mt-3 overflow-hidden rounded-lg border border-line">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line bg-surface-2/80 font-mono text-[11px] text-ink-dim">
                  <th className="px-3 py-2">启用</th>
                  <th className="px-3 py-2">代码</th>
                  <th className="px-3 py-2">市场</th>
                  <th className="px-3 py-2">名称</th>
                  <th className="px-3 py-2">跟踪指数</th>
                  <th className="px-3 py-2">分组</th>
                  <th className="px-3 py-2">汇金持仓(亿份)</th>
                  <th className="px-3 py-2 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {draft.items.map((item, idx) => (
                  <tr key={`${item.code}-${idx}`} className="border-t border-line-subtle">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={(e) => updateItem(idx, { enabled: e.target.checked })}
                        aria-label={`启用 ${item.name || item.code}`}
                        className="h-3.5 w-3.5 accent-accent"
                      />
                    </td>
                    <td className="w-24 px-2 py-1.5">
                      <input
                        className={monoInputCls}
                        value={item.code}
                        placeholder="510300"
                        onChange={(e) => updateItem(idx, { code: e.target.value.trim() })}
                      />
                    </td>
                    <td className="w-20 px-2 py-1.5">
                      <select
                        className={inputCls}
                        value={item.market}
                        onChange={(e) => updateItem(idx, { market: e.target.value })}
                      >
                        <option value="sh">沪市</option>
                        <option value="sz">深市</option>
                      </select>
                    </td>
                    <td className="min-w-[160px] px-2 py-1.5">
                      <input
                        className={inputCls}
                        value={item.name}
                        onChange={(e) => updateItem(idx, { name: e.target.value })}
                      />
                    </td>
                    <td className="min-w-[120px] px-2 py-1.5">
                      <input
                        className={inputCls}
                        value={item.indexName}
                        onChange={(e) => updateItem(idx, { indexName: e.target.value })}
                      />
                    </td>
                    <td className="w-28 px-2 py-1.5">
                      <select
                        className={inputCls}
                        value={item.group}
                        onChange={(e) =>
                          updateItem(idx, { group: e.target.value === 'core' ? 'core' : 'watch' })
                        }
                      >
                        <option value="core">重点关注</option>
                        <option value="watch">扩展观察</option>
                      </select>
                    </td>
                    <td className="w-28 px-2 py-1.5">
                      <input
                        type="number"
                        step="0.1"
                        className={monoInputCls}
                        value={item.huijinSharesYi ?? ''}
                        placeholder="—"
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const parsed = raw === '' ? null : Number.parseFloat(raw);
                          updateItem(idx, {
                            huijinSharesYi:
                              parsed !== null && Number.isFinite(parsed) ? parsed : null,
                          });
                        }}
                      />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        aria-label={`移除 ${item.name || item.code}`}
                        className="text-ink-faint transition-colors hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Sync Logs */}
      <section className="admin-card rounded-xl border border-line bg-surface p-5">
        <h3 className="text-sm font-semibold text-ink">最近同步记录</h3>
        {overview.logs.length === 0 ? (
          <p className="mt-3 text-xs text-ink-dim">暂无同步日志记录。</p>
        ) : (
          <div className="mt-3 overflow-hidden rounded-lg border border-line">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-surface-2/80 font-mono text-[11px] text-ink-dim">
                    <th className="px-3 py-2">状态</th>
                    <th className="px-3 py-2">模式</th>
                    <th className="px-3 py-2">触发来源</th>
                    <th className="px-3 py-2">耗时</th>
                    <th className="px-3 py-2">执行摘要</th>
                    <th className="px-3 py-2 text-right">时间</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.logs.map((lg) => (
                    <tr key={lg.id} className="border-t border-line-subtle">
                      <td className="px-3 py-2">
                        {lg.status === 'ok' ? (
                          <span className="inline-flex items-center gap-1 text-status-open">
                            <CheckCircle2 className="h-3.5 w-3.5" /> 成功
                          </span>
                        ) : lg.status === 'partial' ? (
                          <span className="inline-flex items-center gap-1 text-status-limited">
                            <Clock className="h-3.5 w-3.5" /> 部分
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-danger">
                            <XCircle className="h-3.5 w-3.5" /> 失败
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-ink-2">
                        {MODE_LABELS[lg.mode] || lg.mode}
                      </td>
                      <td className="px-3 py-2 text-ink-muted">
                        {TRIGGER_LABELS[lg.trigger] || lg.trigger}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-ink-muted">
                        {(lg.durationMs / 1000).toFixed(2)}s
                      </td>
                      <td className="px-3 py-2 text-ink-body">{lg.message}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-dim">
                        {fmtTime(lg.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
