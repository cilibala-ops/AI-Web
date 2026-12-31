import { Mail, RefreshCw, Search, Send, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type AdminSubscribersPayload,
  type AdminUpdateSubscriberInput,
  api,
  type FundSubscriber,
  type SubscriptionScope,
  subscriptionScopes,
} from '../../lib/api';

type Filter = 'all' | 'active' | 'inactive';
type Props = { showToast: (message: string, type?: 'ok' | 'error') => void };

const control =
  'border border-line bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-accent disabled:opacity-50';
const action =
  'inline-flex items-center gap-1 whitespace-nowrap text-xs text-ink-muted hover:text-accent disabled:opacity-40';
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatSubscriberTime(value: string) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : dateFormat.format(d);
}

const formatTime = formatSubscriberTime;

export function SubscribersPanel({ showToast }: Props) {
  const [data, setData] = useState<AdminSubscribersPayload>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState<number>();
  const [deleting, setDeleting] = useState<number>();
  const [editing, setEditing] = useState<{ id: number; codes: string }>();
  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError('');
    setDeleting(undefined);
    setEditing(undefined);
    try {
      const next = await api.adminListSubscribers();
      if (mountedRef.current && seq === reqSeqRef.current) setData(next);
    } catch (err) {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setError((err as Error).message);
        setData(undefined);
      }
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function run(
    id: number,
    operation: () => Promise<unknown>,
    message: string,
    reload = true
  ) {
    setBusy(id);
    setDeleting(undefined);
    try {
      await operation();
      showToast(message);
      if (reload) await refresh();
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setBusy(undefined);
    }
  }

  function update(id: number, input: AdminUpdateSubscriberInput) {
    return run(id, () => api.adminUpdateSubscriber(id, input), '订阅已更新');
  }

  function selectScope(sub: FundSubscriber, scope: SubscriptionScope) {
    setDeleting(undefined);
    if (scope === 'watched') {
      setEditing({ id: sub.id, codes: sub.fundCodes.join(', ') });
    } else {
      setEditing(undefined);
      if (scope !== sub.scope) void update(sub.id, { scope });
    }
  }

  const locked = loading || busy !== undefined;
  const search = query.trim().toLowerCase();
  const rows =
    data?.subscribers.filter(
      (sub) =>
        sub.email.toLowerCase().includes(search) &&
        (filter === 'all' || sub.active === (filter === 'active'))
    ) ?? [];

  return (
    <div className="min-w-0 space-y-5 p-5 sm:p-8">
      <div className="flex flex-wrap items-center gap-3">
        <Mail className="h-4 w-4 text-ink-dim" />
        <h2 className="text-sm font-semibold text-ink">订阅管理</h2>
        {data && (
          <span className="admin-badge inline-flex items-center gap-1.5 border border-line bg-surface px-2.5 py-1 font-mono text-xs text-ink-muted">
            <span
              className={`h-1.5 w-1.5 rounded-full ${data.smtpEnabled ? 'bg-status-open' : 'bg-ink-dim'}`}
            />
            SMTP {data.smtpEnabled ? '已启用' : '未启用'}
          </span>
        )}
        {data && (
          <span className="admin-badge inline-flex items-center gap-1.5 border border-line bg-surface px-2.5 py-1 text-xs text-ink-muted">
            定时汇总 09:30 / 14:30 · 待发{' '}
            <strong className="font-mono font-semibold text-ink tabular-nums">
              {data.pendingDigestCount ?? 0}
            </strong>{' '}
            条
            {(data.pendingRetryCount ?? 0) > 0 && (
              <>
                {' '}
                · 待重试{' '}
                <strong className="font-mono font-semibold text-ink tabular-nums">
                  {data.pendingRetryCount}
                </strong>{' '}
                封
              </>
            )}
          </span>
        )}
        <button
          type="button"
          className={`${control} ml-auto inline-flex items-center gap-2 hover:border-accent`}
          onClick={refresh}
          disabled={locked}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> 刷新
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="border border-danger-border bg-danger-bg p-4 text-xs text-danger"
        >
          {error}
        </p>
      )}
      {loading && !data && <p className="py-10 text-center text-xs text-ink-dim">正在加载订阅…</p>}
      {data && (
        <>
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            {(
              [
                ['订阅总数', data.total],
                ['活跃', data.activeCount],
                ['已停用', data.inactiveCount],
              ] as const
            ).map(([label, count]) => (
              <div key={label} className="admin-card border border-line bg-surface p-3 sm:p-5">
                <span className="text-xs text-ink-muted">{label}</span>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-ink">
                  {count}
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-dim" />
              <input
                type="search"
                aria-label="搜索邮箱"
                placeholder="搜索邮箱"
                value={query}
                className={`${control} w-full pl-9`}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDeleting(undefined);
                }}
              />
            </label>
            <select
              aria-label="筛选订阅状态"
              value={filter}
              className={control}
              onChange={(e) => {
                setFilter(e.target.value as Filter);
                setDeleting(undefined);
              }}
            >
              <option value="all">全部状态</option>
              <option value="active">活跃</option>
              <option value="inactive">已停用</option>
            </select>
            <span className="font-mono text-xs text-ink-dim">{rows.length} 条</span>
          </div>
          <div className="admin-table overflow-x-auto border border-line">
            <table className="w-full text-left text-xs text-ink-2">
              <thead className="whitespace-nowrap bg-surface text-ink-muted">
                <tr>
                  {['邮箱', '订阅范围', '状态', '订阅时间', '最近推送', '操作'].map((label) => (
                    <th key={label} className="px-4 py-3 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((sub) => (
                  <tr key={sub.id} className="hover:bg-surface/60">
                    <td className="min-w-44 max-w-64 break-all px-4 py-4 font-medium text-ink">
                      {sub.email}
                    </td>
                    <td className="px-4 py-4">
                      <select
                        aria-label={`${sub.email} 订阅范围`}
                        disabled={locked}
                        value={editing?.id === sub.id ? 'watched' : sub.scope}
                        className={control}
                        onChange={(e) => selectScope(sub, e.target.value as SubscriptionScope)}
                      >
                        {Object.entries(subscriptionScopes).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                      {editing?.id === sub.id ? (
                        <form
                          className="mt-2 w-48 space-y-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const fundCodes = editing.codes.split(/[\s,，、]+/).filter(Boolean);
                            void update(sub.id, { scope: 'watched', fundCodes });
                          }}
                        >
                          <textarea
                            autoFocus
                            required
                            aria-label="关注基金代码"
                            rows={3}
                            value={editing.codes}
                            placeholder="六位基金代码，以逗号或换行分隔"
                            className={`${control} w-full font-mono`}
                            onChange={(e) => setEditing({ id: sub.id, codes: e.target.value })}
                          />
                          <div className="flex gap-3">
                            <button type="submit" className={action} disabled={locked}>
                              保存代码
                            </button>
                            <button
                              type="button"
                              className={action}
                              disabled={locked}
                              onClick={() => setEditing(undefined)}
                            >
                              取消
                            </button>
                          </div>
                        </form>
                      ) : (
                        sub.scope === 'watched' && (
                          <button
                            type="button"
                            disabled={locked}
                            title={sub.fundCodes.join(', ')}
                            className="mt-2 block font-mono text-xs text-ink-muted hover:text-accent"
                            onClick={() => selectScope(sub, 'watched')}
                          >
                            {sub.fundCodes.slice(0, 2).join(' · ')}
                            {sub.fundCodes.length > 2 && '…'}
                            <br />共 {sub.fundCodes.length} 只 · 编辑
                          </button>
                        )
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4">
                      <span
                        className={`rounded-full px-2 py-1 text-xs ${sub.active ? 'bg-ok-bg text-ok' : 'bg-surface-2 text-ink-dim'}`}
                      >
                        {sub.active ? '活跃' : '已停用'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 font-mono text-xs">
                      {formatTime(sub.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 font-mono text-xs">
                      {formatTime(sub.lastNotifiedAt)}
                    </td>
                    <td className="px-4 py-4">
                      {deleting === sub.id ? (
                        <div className="min-w-40 space-y-2">
                          <p className="break-all text-danger">永久删除 {sub.email} 的订阅？</p>
                          <div className="flex gap-3">
                            <button
                              disabled={locked}
                              className="text-danger"
                              onClick={() =>
                                run(sub.id, () => api.adminDeleteSubscriber(sub.id), '订阅已删除')
                              }
                            >
                              确认删除
                            </button>
                            <button className={action} onClick={() => setDeleting(undefined)}>
                              取消
                            </button>
                          </div>
                        </div>
                      ) : busy === sub.id ? (
                        <span className="whitespace-nowrap text-ink-dim">处理中…</span>
                      ) : (
                        <div className="flex items-center gap-4">
                          <button
                            className={action}
                            disabled={locked}
                            onClick={() => update(sub.id, { active: !sub.active })}
                          >
                            {sub.active ? '停用' : '启用'}
                          </button>
                          <button
                            className={action}
                            disabled={locked || !data.smtpEnabled || !sub.active}
                            title={!sub.active ? '请先启用该订阅' : undefined}
                            onClick={() =>
                              run(
                                sub.id,
                                () => api.adminSendSubscriberTestEmail(sub.id),
                                '测试邮件已发送',
                                false
                              )
                            }
                          >
                            <Send className="h-3 w-3" /> 测试邮件
                          </button>
                          <button
                            className={action}
                            disabled={locked}
                            onClick={() => {
                              setEditing(undefined);
                              setDeleting(sub.id);
                            }}
                          >
                            <Trash2 className="h-3 w-3" /> 删除
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <p className="py-12 text-center text-xs text-ink-dim">
                {data.total ? '没有匹配的订阅' : '暂无订阅'}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
