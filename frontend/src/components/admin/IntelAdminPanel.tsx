import { RefreshCw, Save, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { intelApi } from '../../lib/intelApi';
import { categories, categoryLabel, formatIntelTime, sourceStatus } from '../../lib/intelState';
import type { IntelAdminOverview, IntelConfigUpdate, IntelSyncMode } from '../../lib/intelTypes';
import { Skeleton } from '../layout/MotionPrimitives';
import { pillButton } from '../layout/pillButton';

const card = 'admin-card min-w-0 space-y-4 rounded-xl border border-line bg-surface p-4 sm:p-5';
const input =
  'mt-1.5 block w-full min-w-0 rounded-lg border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-accent focus:outline-none';
const mono = input + ' font-mono tabular-nums';
const button = pillButton() + ' disabled:opacity-50';
const actions = [
  ['all', '立即全量同步'],
  ['sources', '仅刷新数据源'],
  ['briefing', '重新生成今日综述'],
] as const;

function modelFields(fields: FormData) {
  return {
    baseUrl: String(fields.get('llmBaseUrl') ?? '').trim(),
    model: String(fields.get('llmModel') ?? '').trim(),
    apiKey: String(fields.get('llmApiKey') ?? '').trim(),
  };
}

function configUpdate(form: HTMLFormElement, overview: IntelAdminOverview): IntelConfigUpdate {
  const fields = new FormData(form);
  const words = (name: string) =>
    String(fields.get(name) ?? '')
      .split(/[,，\n]/)
      .map((word) => word.trim())
      .filter(Boolean);
  const { baseUrl, model, apiKey } = modelFields(fields);
  return {
    enabledSources: Object.fromEntries(overview.sources.map(({ id }) => [id, fields.has(id)])),
    categoryLimits: {
      tech: Number(fields.get('tech')),
      ai: Number(fields.get('ai')),
      finance: Number(fields.get('finance')),
    },
    syncIntervalMinutes: Number(fields.get('syncIntervalMinutes')),
    showOnHome: fields.has('showOnHome'),
    focusKeywords: words('focusKeywords'),
    muteKeywords: words('muteKeywords'),
    llmBaseUrl: baseUrl,
    llmModel: model,
    llmApiKey: apiKey,
    clearLlmApiKey: fields.has('clearLlmApiKey'),
  };
}

type ActionResult = { overview?: IntelAdminOverview; message?: string; saved?: boolean };

export function IntelAdminPanel({
  showToast,
}: {
  showToast: (message: string, type?: 'ok' | 'error') => void;
}) {
  const [overview, setOverview] = useState<IntelAdminOverview | null>(null);
  const [busy, setBusy] = useState('加载早报配置');
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [clearKey, setClearKey] = useState(false);
  const [revision, setRevision] = useState(0);
  const mountedRef = useRef(false);
  const reqSeqRef = useRef(0);

  const run = useCallback(
    async (action: string, request: () => Promise<ActionResult>) => {
      const seq = ++reqSeqRef.current;
      const current = () => mountedRef.current && seq === reqSeqRef.current;
      setBusy(action);
      setNotice(null);
      try {
        const result = await request();
        if (!current()) return;
        if (result.overview) setOverview(result.overview);
        if (result.saved) {
          setRevision((value) => value + 1);
          setClearKey(false);
        }
        if (result.message) {
          setNotice({ text: result.message, error: false });
          showToast(result.message, 'ok');
        }
      } catch (error) {
        if (!current()) return;
        const text =
          error instanceof Error && /[\u4E00-\u9FFF]/.test(error.message)
            ? error.message
            : action + '失败，请稍后重试';
        setNotice({ text, error: true });
        showToast(text, 'error');
      } finally {
        if (current()) setBusy('');
      }
    },
    [showToast]
  );

  const reload = useCallback(
    () => run('加载早报配置', async () => ({ overview: await intelApi.adminGetOverview() })),
    [run]
  );
  useEffect(() => {
    mountedRef.current = true;
    void reload();
    return () => {
      mountedRef.current = false;
      ++reqSeqRef.current;
    };
  }, [reload]);

  if (!overview)
    return busy ? (
      <Skeleton className="h-64 w-full rounded-xl" />
    ) : (
      <div role="alert" className="space-x-3 text-sm text-danger">
        {notice?.text}
        <button type="button" className={button} onClick={reload}>
          重试
        </button>
      </div>
    );

  const { config, sources } = overview;
  const sync = (mode: IntelSyncMode) => void run('同步早报', () => intelApi.adminSync(mode));
  const clear = (scope: 'all' | 'briefing') => {
    if (
      !window.confirm(
        scope === 'all'
          ? '确定清空所有日期的情报、综述与数据源状态吗？此操作无法撤销。'
          : '确定清空所有日期的综述吗？情报条目将保留。'
      )
    )
      return;
    void run('清理缓存', () => intelApi.adminClearCache(scope));
  };
  const keySource =
    config.llmKeySource === 'db'
      ? '后台配置'
      : config.llmKeySource === 'env'
        ? '环境变量'
        : '未配置';

  return (
    <form
      className="space-y-5 text-xs text-ink-muted [overflow-wrap:anywhere]"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        const payload = configUpdate(event.currentTarget, overview);
        void run('保存配置', async () => {
          const result = await intelApi.adminSaveConfig(payload);
          return { overview: result.overview, message: '早报配置已保存', saved: true };
        });
      }}
    >
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-ink">早报运行状态</h2>
          <span className="font-mono tabular-nums">
            已归档 {overview.totalArchivedItems} 条 · 最近同步{' '}
            {formatIntelTime(overview.lastSyncAt)}
          </span>
          <button type="button" className={button} disabled={!!busy} onClick={reload}>
            刷新状态
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {actions.map(([mode, label]) => (
            <button
              type="button"
              key={mode}
              disabled={!!busy || overview.syncing}
              className={pillButton(mode === 'all') + ' disabled:opacity-50'}
              onClick={() => sync(mode)}
            >
              <RefreshCw size={13} />
              {label}
            </button>
          ))}
          {(['briefing', 'all'] as const).map((scope) => (
            <button
              key={scope}
              type="button"
              disabled={!!busy || overview.syncing}
              className={button + ' hover:text-danger'}
              onClick={() => clear(scope)}
            >
              <Trash2 size={13} />
              {scope === 'all' ? '清空全部缓存' : '清空综述'}
            </button>
          ))}
        </div>
        <p>{overview.syncing ? '正在同步，请稍后刷新状态。' : '手动同步使用已保存的配置。'}</p>
        {overview.latestBriefing && (
          <p className="leading-5">
            <span className="font-mono tabular-nums">{overview.latestBriefing.dateKey}</span> ·{' '}
            {overview.latestBriefing.headline}
          </p>
        )}
        {busy && <p role="status">正在{busy}…</p>}
        {notice && (
          <p
            role={notice.error ? 'alert' : 'status'}
            className={
              'rounded-lg border px-3 py-2 font-mono tabular-nums ' +
              (notice.error
                ? 'border-danger-border bg-danger-bg text-danger'
                : 'border-ok-border bg-ok-bg text-ok')
            }
          >
            {notice.text}
          </p>
        )}
      </section>
      {/* Only a successful save replaces the draft, including the password input. */}
      <fieldset key={revision} disabled={!!busy} className="min-w-0 space-y-5">
        <section className={card}>
          <h2 className="text-sm font-semibold text-ink">数据源健康矩阵</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {sources.map((src) => {
              const status = sourceStatus(src);
              return (
                <div
                  key={src.id}
                  className="min-w-0 space-y-2 rounded-lg border border-line-subtle bg-surface-2/50 p-3"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 font-medium text-ink">
                      <input
                        type="checkbox"
                        name={src.id}
                        defaultChecked={config.enabledSources[src.id]}
                        className="accent-accent"
                      />
                      {src.name}
                    </label>
                    <span className="inline-flex items-center gap-1.5">
                      <span className={'size-2 rounded-full ' + status.color} />
                      {status.label}
                    </span>
                    <button
                      type="button"
                      className={button + ' ml-auto'}
                      disabled={!src.enabled || overview.syncing}
                      onClick={() => sync(src.id)}
                    >
                      单独刷新
                    </button>
                  </div>
                  <p className="font-mono leading-5 tabular-nums">
                    最近同步 {formatIntelTime(src.lastSyncAt)} · {src.itemCount} 条 · 连续失败{' '}
                    {src.consecutiveFailures} 次
                  </p>
                  {src.lastError && (
                    <p className="text-danger" title={src.lastError}>
                      {src.lastError}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
        <section className={card}>
          <h2 className="text-sm font-semibold text-ink">精编与降噪规则</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {categories.map((cat) => (
              <label key={cat}>
                {categoryLabel(cat)}每日上限
                <input
                  className={mono}
                  name={cat}
                  type="number"
                  required
                  min={1}
                  max={20}
                  defaultValue={config.categoryLimits[cat]}
                />
              </label>
            ))}
            <label>
              同步间隔（分钟）
              <input
                className={mono}
                name="syncIntervalMinutes"
                type="number"
                required
                min={15}
                max={360}
                defaultValue={config.syncIntervalMinutes}
              />
            </label>
          </div>
          <label className="flex items-center gap-2">
            <input
              className="accent-accent"
              type="checkbox"
              name="showOnHome"
              defaultChecked={config.showOnHome}
            />
            首页展示「今日情报速递」入口
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            {(['focusKeywords', 'muteKeywords'] as const).map((key) => (
              <label key={key}>
                {key === 'focusKeywords' ? '关注关键词' : '屏蔽关键词'}（逗号或换行分隔）
                <textarea
                  className={input}
                  name={key}
                  rows={3}
                  defaultValue={config[key].join('，')}
                />
              </label>
            ))}
          </div>
        </section>
        <section className={card}>
          <h2 className="text-sm font-semibold text-ink">可选大模型综述配置（OpenAI 兼容）</h2>
          <p>
            {config.llmEnabled ? '已启用智能提炼' : '当前使用规则精选'} ·{' '}
            {config.llmApiKeyConfigured ? '密钥来自' + keySource : '尚未配置密钥'}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              服务地址
              <input
                className={mono}
                type="url"
                name="llmBaseUrl"
                defaultValue={config.llmBaseUrl}
              />
            </label>
            <label>
              模型名称
              <input className={mono} name="llmModel" defaultValue={config.llmModel} />
            </label>
          </div>
          <label className="block">
            API 密钥
            <input
              className={mono}
              type="password"
              name="llmApiKey"
              autoComplete="new-password"
              disabled={clearKey}
              placeholder={
                config.llmApiKeyConfigured
                  ? '已配置 (' + config.llmApiKeyMasked + ')，留空保持不变'
                  : '填写密钥以启用智能提炼'
              }
            />
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="clearLlmApiKey"
                className="accent-accent"
                disabled={config.llmKeySource !== 'db'}
                checked={clearKey}
                onChange={(e) => setClearKey(e.target.checked)}
              />
              清除已存密钥
            </label>
            <button
              type="button"
              className={button}
              disabled={clearKey}
              onClick={(e) => {
                const fields = modelFields(new FormData(e.currentTarget.form!));
                void run('测试连通性', async () => {
                  const result = await intelApi.adminTestLLM(fields);
                  return {
                    message: '连接成功 · ' + result.model + ' · 延迟 ' + result.latencyMs + ' ms',
                  };
                });
              }}
            >
              测试连通性
            </button>
          </div>
        </section>
        <button type="submit" className={pillButton(true) + ' disabled:opacity-50'}>
          <Save size={14} />
          保存配置
        </button>
      </fieldset>
    </form>
  );
}
