import { X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  api,
  type DCFBaseline,
  type QuarterlyOverview,
  type StockMatch,
  type StockXRayData,
} from '../../lib/api';
import { FloatingToc, type TocItem } from '../layout/FloatingToc';
import { pillButton } from '../layout/pillButton';
import { StockHeading, StockSearchInput, stockLink } from './StockPrimitives';
import { percent, tone } from './shared';
import { AnnualCharts, QuarterlyCharts, RiverChart } from './XRayCharts';
import {
  buildSensitivityMatrix,
  discountRates,
  growthVerdict,
  multiples,
  solveReverseDCF,
} from './xrayMath';

const popular = [
  ['sh600519', '贵州茅台'],
  ['sh600036', '招商银行'],
  ['sz300750', '宁德时代'],
  ['hk00700', '腾讯控股'],
  ['hk09988', '阿里巴巴'],
  ['usNVDA.OQ', '英伟达'],
  ['usAAPL.OQ', '苹果'],
  ['usTSLA.OQ', '特斯拉'],
];
const presets = [
  ['腾讯 vs 阿里', 'hk00700', 'hk09988'],
  ['英伟达 vs 超威', 'usNVDA.OQ', 'usAMD.OQ'],
  ['茅台 vs 五粮液', 'sh600519', 'sz000858'],
  ['宁德时代 vs 比亚迪', 'sz300750', 'sz002594'],
];
const markets = { sh: '沪股', sz: '深股', hk: '港股', us: '美股' };
const gradeStyles: Record<string, string> = {
  优等白马: 'pill-status-open',
  质地稳健: 'pill-accent-soft',
  存在分歧: 'pill-status-warn',
  风险警示: 'border-danger-border bg-danger-bg text-danger',
};
const lights = { green: '良好', amber: '关注', red: '警示', na: '未计分' };
const identity = (symbol: string) =>
  symbol
    .replace(/^(us|hk|sh|sz)/, '')
    .replace(/\.(OQ|N)$/i, '')
    .toUpperCase();
const knownNames: Record<string, string> = Object.fromEntries(
  [...popular, ['usAMD.OQ', '超威半导体'], ['sz000858', '五粮液'], ['sz002594', '比亚迪']].map(
    ([s, name]) => [identity(s), name]
  )
);
const decimal = (v: number | null) =>
  v?.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? '—';

function StockSearch({
  choose,
  disabled,
}: {
  choose: (symbol: string, name?: string) => void;
  disabled: boolean;
}) {
  const [input, setInput] = useState('');
  const [matches, setMatches] = useState<StockMatch[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const q = input.trim();
  useEffect(() => {
    if (!open || !q) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data = await api.searchStocks(q, controller.signal);
        if (controller.signal.aborted) return;
        setMatches(data);
        setMessage(data.length ? '' : '未找到匹配项，可输入完整代码回车查询');
      } catch {
        if (!controller.signal.aborted) setMessage('联想暂不可用，可输入完整代码回车查询');
      }
    }, 280);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [input, open]);

  function pick(symbol: string, name?: string) {
    setOpen(false);
    setInput('');
    setMatches([]);
    setActive(-1);
    choose(symbol, name);
  }

  return (
    <form
      className="relative min-w-0"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (!q || disabled) return;
        const exact = matches.find((m) => identity(m.symbol) === identity(q) || m.name === q);
        const direct =
          /^(?:(?:sh|sz)?\d{6}|(?:hk)?\d{5}|(?:us)?[a-z]{1,6}(?:-[a-z]|\.[ab])?(?:\.(?:oq|n))?)$/i.test(
            q
          );
        const target = matches[active] ?? exact ?? (/^[a-z]+$/i.test(q) ? matches[0] : undefined);
        const picked = target ?? (direct ? undefined : matches[0]);
        if (picked || direct) pick(picked?.symbol ?? q, picked?.name);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <div className="relative">
        <StockSearchInput
          aria-label="搜索沪深、港股、美股"
          autoComplete="off"
          maxLength={50}
          disabled={disabled}
          placeholder={disabled ? '已选满 3 只，请先移除一只' : '搜索股票名称、代码或拼音'}
          value={input}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setInput(e.target.value);
            setOpen(true);
            setActive(-1);
            setMatches([]);
            setMessage('搜索中…');
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape') setOpen(false);
            if (matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              setOpen(true);
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setActive(
                (i) => ((i < 0 && step < 0 ? 0 : i) + step + matches.length) % matches.length
              );
            }
          }}
        />
        <button
          type="submit"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-ink transition-colors"
          disabled={!q || disabled}
        >
          查询
        </button>
      </div>
      {open && q && (
        <div className="xr-dropdown">
          {message && (
            <p role="status" className="p-3 text-xs text-ink-muted">
              {message}
            </p>
          )}
          {matches.map((m, i) => (
            <button
              key={m.symbol}
              type="button"
              data-active={i === active}
              ref={(button) => {
                if (i === active) button?.scrollIntoView({ block: 'nearest' });
              }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(m.symbol, m.name)}
            >
              <span>{m.name}</span>
              <span className="font-mono text-xs text-ink-muted">
                {markets[m.market]} · {m.symbol}
              </span>
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

const XRAY_TOC_ITEMS: readonly TocItem[] = [
  { key: 'xray-overview', label: '行情与体检总览' },
  { key: 'xray-health', label: '10 项财务排雷' },
  { key: 'xray-quarterly', label: '近期业绩追踪' },
  { key: 'xray-annual', label: '多年财报趋势' },
  { key: 'xray-river', label: '近 3 年估值河流图' },
  { key: 'xray-dcf', label: '反向 DCF 估值沙盒' },
];

function Hero({ stock: s }: { stock: StockXRayData }) {
  const q = s.quote;
  return (
    <header id="xray-overview" className="xr-card xr-hero scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-semibold">{s.name}</h2>
            <span className="pill-accent-soft rounded-full border px-2.5 py-1 font-mono text-xs">
              {markets[s.market]} · {s.symbol}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-3 font-mono tabular-nums">
            <strong className="text-3xl tracking-tight">{decimal(q.price)}</strong>
            <span className="text-xs text-ink-muted">{s.dcf.currency}</span>
            <b className={tone(q.changePct)}>{percent(q.changePct)}</b>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div
            className="xr-score"
            style={{ background: `conic-gradient(var(--accent) ${s.healthScore}%, var(--line) 0)` }}
          >
            <strong className="font-mono">{s.healthScore}</strong>
          </div>
          <div>
            <p className="mb-1 text-xs text-ink-muted">体检得分 / 100</p>
            <b
              className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${gradeStyles[s.healthGrade] ?? 'pill-accent-soft'}`}
            >
              {s.healthGrade}
            </b>
            {s.healthPenalty < 0 && (
              <p className="mt-1 font-mono text-xs text-status-limited tabular-nums">
                基础 {s.healthBaseScore} · 季报承压 {s.healthPenalty}
              </p>
            )}
          </div>
        </div>
      </div>
      <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-5 sm:grid-cols-4 [&_dd]:font-mono">
        <div>
          <dt>总市值 · 亿 {s.dcf.currency}</dt>
          <dd>{decimal(q.marketCapYi)}</dd>
        </div>
        <div>
          <dt>滚动市盈率 PE</dt>
          <dd>
            {decimal(q.peTtm)}{' '}
            {s.band.pePct != null && (
              <span className="pill-accent-soft inline-block rounded-full border px-2 py-0.5 text-xs font-medium">
                {s.band.pePct.toFixed(0)}% 分位
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>市净率 PB</dt>
          <dd>{decimal(q.pb)}</dd>
        </div>
        <div>
          <dt>距 52 周高点</dt>
          <dd>{percent(s.drawdown52w)}</dd>
        </div>
      </dl>
    </header>
  );
}

function Sandbox({ dcf }: { dcf: DCFBaseline }) {
  const defaultRate = dcf.defaultWacc ?? 9;
  const [wacc, setWacc] = useState(defaultRate);
  const rates = discountRates(defaultRate);
  const [multiple, setMultiple] = useState(15);
  const { marketCap, histCagr, ttmEarnings, annualEarnings } = dcf;
  const [useAnnual, setUseAnnual] = useState(false);
  const canToggle = ttmEarnings != null && annualEarnings != null && ttmEarnings !== annualEarnings;
  const baseEarnings = canToggle ? (useAnnual ? annualEarnings : ttmEarnings) : dcf.baseEarnings;
  const basis = canToggle
    ? useAnnual
      ? '最新年报利润'
      : '滚动四季度利润'
    : (dcf.basisLabel ?? '最新年报利润');
  const implied = useMemo(
    () => solveReverseDCF(marketCap, baseEarnings, wacc, multiple),
    [marketCap, baseEarnings, wacc, multiple]
  );
  const matrix = useMemo(
    () => buildSensitivityMatrix(marketCap, baseEarnings, defaultRate),
    [marketCap, baseEarnings, defaultRate]
  );
  return (
    <section id="xray-dcf" className="xr-card scroll-mt-20">
      <h3>反向 DCF · 当前股价需要多快的利润增长？</h3>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        {canToggle ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="选择估值利润口径">
            {['滚动四季度利润', '最新年报利润'].map((label, index) => (
              <button
                key={label}
                type="button"
                className={pillButton(label === basis)}
                aria-pressed={label === basis}
                onClick={() => setUseAnnual(index === 1)}
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          basis
        )}
        {baseEarnings != null && (
          <span className="font-mono tabular-nums">
            {decimal(baseEarnings / 1e8)} 亿 {dcf.currency}
          </span>
        )}
      </div>
      {implied == null ? (
        <p className="stock-note">{growthVerdict(implied, histCagr)}</p>
      ) : (
        <div className="mt-5 grid grid-cols-1 items-center gap-7 lg:grid-cols-[1fr_1.1fr_1.2fr]">
          <div className="space-y-5 text-sm">
            <label className="block">
              折现率 WACC <b className="float-right">{wacc}%</b>
              <input
                type="range"
                min="6"
                max="14"
                step="0.5"
                value={wacc}
                onChange={(e) => setWacc(+e.target.value)}
              />
            </label>
            <label className="block">
              终值倍数 <b className="float-right">{multiple}×</b>
              <input
                type="range"
                min="8"
                max="30"
                step="1"
                value={multiple}
                onChange={(e) => setMultiple(+e.target.value)}
              />
            </label>
          </div>
          <div className="rounded-xl bg-surface-2 p-5 text-sm" aria-live="polite">
            <p>隐含未来 10 年年化增速</p>
            <strong className="my-2 block text-3xl text-accent">{percent(implied)}</strong>
            <p>
              历史年均利润增速 <b>{percent(histCagr)}</b>
            </p>
            <p className="mt-2 text-xs leading-5 text-ink-muted">
              {growthVerdict(implied, histCagr)}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="xr-sensitivity font-mono text-xs tabular-nums">
              <caption>敏感性分析 · 隐含年化增速</caption>
              <thead className="bg-surface-2/80 font-mono text-xs text-ink-dim">
                <tr>
                  <th>折现率</th>
                  {multiples.map((m) => (
                    <th key={m}>{m}×</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle text-xs">
                {matrix.map((row, i) => (
                  <tr key={i} className="hover:bg-surface-hover/70">
                    <th>{rates[i]}%</th>
                    {row.map((v, j) => (
                      <td key={j} data-best={rates[i] === wacc && multiples[j] === multiple}>
                        {percent(v, false)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="mt-4 text-xs leading-5 text-ink-muted">
        {dcf.reportCurrency && dcf.reportCurrency !== dcf.currency && (
          <>
            财报利润已按汇率从 {dcf.reportCurrency} 折算为市值币种 {dcf.currency}
            。估值图和模型使用同一汇率，行情缺失时采用参考汇率。
            {dcf.fxRate != null && (
              <span className="font-mono tabular-nums">
                1 {dcf.reportCurrency} ≈ {Number(dcf.fxRate.toPrecision(5))} {dcf.currency}。
              </span>
            )}
          </>
        )}
        用净利润估算可分配现金流，将未来十年盈利和第十年末的公司价值折算到今天。历史增速最多取五年，起点利润异常偏低时参考多年趋势。未考虑再投资和股本变化，仅供情景分析。
      </p>
    </section>
  );
}

function QuarterlySection({
  quarterly: q,
  currency,
}: {
  quarterly?: QuarterlyOverview;
  currency: string;
}) {
  if (!q?.reports.length)
    return (
      <section id="xray-quarterly" className="scroll-mt-20">
        <h3>近期业绩追踪</h3>
        <p className="stock-note">暂无该标的的近期季报数据，可参考下方多年年报趋势。</p>
      </section>
    );
  const latest = q.reports[q.reports.length - 1];
  const latestTip = latest?.fiscalLabel
    ? `报告期末 ${q.latestDate} · 公司口径 ${latest.fiscalLabel}`
    : '';
  return (
    <section id="xray-quarterly" className="scroll-mt-20 space-y-3">
      <h3 className="flex flex-wrap items-baseline gap-y-1">
        近期业绩追踪
        <small>
          {latestTip ? (
            <span className="stock-tip" tabIndex={0} data-tip={latestTip}>
              最新截至 {q.latestDate || q.latestLabel} · {q.basisLabel}
            </span>
          ) : (
            <>
              最新截至 {q.latestDate || q.latestLabel} · {q.basisLabel}
            </>
          )}
        </small>
      </h3>
      <div
        className="xr-card xr-qsummary flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"
        data-status={q.status}
      >
        <strong>{q.tag}</strong>
        <p className="min-w-[min(100%,16rem)] flex-1 leading-6">{q.summary}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {q.cards.map((c) => (
          <article key={c.title} className="xr-light xr-qcard" data-status={c.status}>
            <h4>
              <span role="img" aria-label={c.status === 'na' ? '数据不足' : lights[c.status]} />
              {c.title}
            </h4>
            <div className="mt-1 text-xs text-ink-muted">{c.subtitle}</div>
            <strong className="mt-3 block text-xl tabular-nums">{c.value}</strong>
            <p>{c.detail}</p>
          </article>
        ))}
      </div>
      <p className="text-xs leading-5 text-ink-muted">
        横轴按报告期末自然年月统一展示（悬停可查公司原财年口径）。同比是与去年同期相比，有助于避开淡旺季干扰。当近期季报出现亏损或连续明显下滑时，上方体检总分会自动下调预警。
      </p>
      {q.reports.length >= 2 ? (
        <QuarterlyCharts quarterly={q} currency={currency} />
      ) : (
        <p className="stock-note">目前只有一期数据，至少需要两期才能展示走势。</p>
      )}
    </section>
  );
}

function SingleReport({ stock }: { stock: StockXRayData }) {
  const currency = stock.dcf.reportCurrency || stock.dcf.currency;
  const latest = stock.reports[stock.reports.length - 1];
  return (
    <>
      <Hero stock={stock} />
      <section id="xray-health" className="scroll-mt-20">
        <h3>
          10 项财务排雷 <small>年报截至 {latest.date}</small>
        </h3>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {stock.healthChecks.map((c) => (
            <article key={c.title} className="xr-light" data-status={c.status}>
              <h4>
                <span aria-label={lights[c.status]} role="img" />
                {c.title}
              </h4>
              <p>{c.verdict}</p>
            </article>
          ))}
        </div>
        <div className="xr-legend mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-5 text-ink-muted">
          {(['green', 'amber', 'red', 'na'] as const).map((status) => (
            <div key={status} className="inline-flex items-center gap-2">
              <span data-status={status} />
              {lights[status]}
            </div>
          ))}
          <p>
            每项按指标表现计 0 至 10
            分，基础分按可用项折算为百分制。经营现金流缺失时按每股数据估算。
          </p>
          {stock.healthPenaltyNote && (
            <p className="text-status-limited">{stock.healthPenaltyNote}</p>
          )}
        </div>
      </section>
      <QuarterlySection quarterly={stock.quarterly} currency={currency} />
      <section id="xray-annual" className="scroll-mt-20">
        <h3 className="mb-4">
          多年财报趋势 <small>按报告期末自然年 · 最新截至 {latest.date}</small>
        </h3>
        <AnnualCharts reports={stock.reports} currency={currency} />
      </section>
      <RiverChart band={stock.band} />
      <Sandbox dcf={stock.dcf} />
      <p className="text-xs text-ink-muted">
        数据来源 · 东方财富、腾讯财经　快照 {stock.fetchedAt.slice(0, 16).replace('T', ' ')} UTC ·
        缓存 12 小时
      </p>
      <FloatingToc items={XRAY_TOC_ITEMS} ariaLabel="个股 X 光体检目录" />
    </>
  );
}

const annualMetrics = [
  ['ROE', 'roe'],
  ['毛利率', 'grossMargin'],
  ['净利率', 'netMargin'],
  ['营收增速', 'revenueYoY'],
  ['利润增速', 'profitYoY'],
  ['资产负债率', 'debtRatio'],
  ['PE-TTM', 'peTtm'],
  ['体检得分', 'healthScore'],
] as const;

const quarterlyMetrics = [
  ['最新季营收同比', 'revenueYoY'],
  ['最新季利润同比', 'profitYoY'],
] as const;

interface PeerRow {
  id: string;
  title: string;
  lower: boolean;
  values: (number | null)[];
  format: (v: number | null) => string | number;
  metas?: ({ label: string; title: string } | null)[];
  divider?: boolean;
}

function PeerComparison({
  stocks,
  inspect,
}: {
  stocks: StockXRayData[];
  inspect: (symbol: string) => void;
}) {
  const rows: PeerRow[] = [
    ...annualMetrics.map(([title, key]) => ({
      id: key,
      title,
      lower: key === 'debtRatio' || key === 'peTtm',
      values: stocks.map((s) => {
        if (key === 'healthScore') return s.healthScore;
        if (key === 'peTtm') return (s.quote.peTtm ?? 0) > 0 ? s.quote.peTtm : null;
        return s.reports[s.reports.length - 1][key];
      }),
      format: (v: number | null) =>
        key === 'peTtm' ? decimal(v) : key === 'healthScore' ? (v ?? '—') : percent(v, false),
    })),
    ...quarterlyMetrics.map(([title, key], index) => {
      const latestEntries = stocks.map((s) => {
        const q = s.quarterly;
        const latest = q?.reports[q.reports.length - 1];
        return { q, latest };
      });
      return {
        id: `quarterly-${key}`,
        title,
        lower: false,
        values: latestEntries.map(({ latest }) => latest?.[key] ?? null),
        format: (v: number | null) => percent(v),
        metas: latestEntries.map(({ q, latest }) =>
          latest
            ? {
                label: `${latest.reportName} · ${q?.basisLabel}`,
                title: latest.fiscalLabel
                  ? `截至 ${latest.date}（${latest.fiscalLabel}）`
                  : `截至 ${latest.date}`,
              }
            : null
        ),
        divider: index === 0,
      };
    }),
  ];

  return (
    <section>
      <h3>
        同行横评 <small>点击公司名查看单股体检</small>
      </h3>
      <div className="stock-table mt-4">
        <table className="xr-peers">
          <thead className="bg-surface-2/80 font-mono text-xs text-ink-dim">
            <tr>
              <th>最新年报</th>
              {stocks.map((s) => (
                <th key={s.symbol}>
                  <button className={stockLink} onClick={() => inspect(s.symbol)}>
                    {s.name} ↗
                  </button>
                  <div className="mt-1 text-xs">{s.reports[s.reports.length - 1].date}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle text-xs">
            {rows.map(({ id, title, lower, values, format, metas, divider }) => {
              const valid = values.filter((v): v is number => v != null);
              const best =
                valid.length > 0 ? (lower ? Math.min(...valid) : Math.max(...valid)) : null;
              const max = Math.max(...valid, 0);
              const min = Math.min(...valid, 0);
              const span = max - min || 1;
              const position = (v: number) => (100 * (v - min)) / span;
              const zero = position(0);
              const hasBothSigns = min < 0 && max > 0;
              return (
                <tr
                  key={id}
                  className={`hover:bg-surface-hover/50${divider ? ' xr-peer-divider' : ''}`}
                >
                  <td>
                    {title}
                    <span className="xr-dir" aria-hidden>
                      {lower ? '↓' : '↑'}
                    </span>
                  </td>
                  {values.map((v, i) => {
                    const isBest = valid.length > 1 && best === v;
                    const meta = metas?.[i];
                    return (
                      <td
                        key={stocks[i].symbol}
                        className="font-mono tabular-nums"
                        data-best={isBest}
                      >
                        <span className="xr-peer-val">{format(v)}</span>
                        {v != null && (
                          <svg
                            aria-hidden
                            viewBox="0 0 100 4"
                            className="xr-peer-bar mt-1.5 ml-auto w-20 sm:w-24"
                          >
                            <rect width="100" height="4" rx="2" className="xr-peer-track" />
                            <rect
                              x={position(Math.min(v, 0))}
                              width={Math.abs(position(v) - zero)}
                              height="4"
                              rx="2"
                              className="xr-peer-fill"
                            />
                            {hasBothSigns && (
                              <rect
                                x={Math.max(0, Math.min(99, zero - 0.5))}
                                width="1"
                                height="4"
                                className="xr-peer-zero"
                              />
                            )}
                          </svg>
                        )}
                        {meta && (
                          <div className="xr-peer-meta">
                            <span
                              className="stock-tip"
                              tabIndex={0}
                              data-tip={meta.title}
                              data-tip-align="end"
                            >
                              {meta.label}
                            </span>
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs leading-5 text-ink-muted">
        箭头表示比较方向，圆点与高亮条标示组内最优值。各行按独立尺度绘制，非正市盈率不参与排名。财年截止日、最新季报期数与统计口径可能不同。
      </p>
    </section>
  );
}

function Results({
  code,
  compare,
  inspect,
  onLoaded,
}: {
  code: string;
  compare: boolean;
  inspect: (s: string) => void;
  onLoaded?: (rows: StockXRayData[]) => void;
}) {
  const [data, setData] = useState(() => {
    if (compare) return api.readCachedStockComparison(code.split(','));
    const stock = api.readCachedStockXRay(code);
    return stock ? [stock] : null;
  });
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    const options = { silent: true, force: retry > 0 };
    const load = compare
      ? api.compareStocks(code.split(','), options)
      : api.getStockXRay(code, options).then((s) => [s]);
    load
      .then((rows) => {
        if (!alive) return;
        setData(rows);
        onLoaded?.(rows);
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : '暂时无法获取数据');
      });
    return () => {
      alive = false;
    };
  }, [code, compare, retry, onLoaded]);
  if (error)
    return (
      <p role="alert" className="stock-note">
        {error}
        <button
          className="ml-3 text-accent"
          onClick={() => {
            setError('');
            setRetry((v) => v + 1);
          }}
        >
          重试
        </button>
      </p>
    );
  if (!data?.length)
    return (
      <p className="stock-note" role="status">
        正在读取 {code} 的财报与行情…
      </p>
    );
  return compare ? (
    <PeerComparison stocks={data} inspect={inspect} />
  ) : (
    <SingleReport stock={data[0]} />
  );
}

export function StockXRay() {
  const [params, setParams] = useSearchParams();
  const [resolvedNames, setResolvedNames] = useState<Record<string, string>>({});
  const compare = params.has('peers');
  const symbol = params.get('symbol') || popular[0][0];
  const peers = (params.get('peers') ?? '').split(',').filter(Boolean).slice(0, 3);
  const code = compare ? peers.join(',') : symbol;
  const full = compare && peers.length >= 3;
  const inspect = (symbol: string) => setParams({ tab: 'xray', symbol });
  const compareWith = (symbols: string[]) => setParams({ tab: 'xray', peers: symbols.join(',') });
  const includes = (s: string) => peers.some((p) => identity(p) === identity(s));
  const rememberNames = useCallback((items: ReadonlyArray<{ symbol: string; name?: string }>) => {
    setResolvedNames((prev) => {
      let next: Record<string, string> | null = null;
      for (const item of items) {
        const name = item.name?.trim();
        if (!name) continue;
        const key = identity(item.symbol);
        if (prev[key] === name) continue;
        next ??= { ...prev };
        next[key] = name;
      }
      return next ?? prev;
    });
  }, []);
  function choose(s: string, name?: string) {
    if (name) rememberNames([{ symbol: s, name }]);
    if (!compare) inspect(s);
    else if (!full && !includes(s)) compareWith([...peers, s]);
  }
  const cachedPeers = compare && peers.length ? api.readCachedStockComparison(peers) : null;
  function peerLabel(s: string, index: number) {
    const key = identity(s);
    const matched =
      cachedPeers?.find((item) => identity(item.symbol) === key) ??
      (cachedPeers?.length === peers.length ? cachedPeers[index] : undefined);
    const single = matched ? null : api.readCachedStockXRay(s);
    return (
      matched?.name?.trim() || single?.name?.trim() || resolvedNames[key] || knownNames[key] || s
    );
  }

  return (
    <div className="xr space-y-6">
      <section>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <StockHeading eyebrow="深度体检" title="个股 X 光机" />
          <div className="flex flex-wrap gap-2">
            <button
              className={pillButton(!compare)}
              aria-pressed={!compare}
              onClick={() => compare && inspect(peers[0] || symbol)}
            >
              单股 X 光体检
            </button>
            <button
              className={pillButton(compare)}
              aria-pressed={compare}
              onClick={() => !compare && compareWith([symbol])}
            >
              同行横评（最多 3 只）
            </button>
          </div>
        </div>
        <StockSearch key={code + compare} choose={choose} disabled={full} />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {popular.map(([s, name]) => {
            const selected = compare ? includes(s) : identity(s) === identity(symbol);
            return (
              <button
                key={s}
                className={pillButton(selected)}
                aria-pressed={selected}
                disabled={compare && (full || selected)}
                onClick={() => choose(s, name)}
              >
                {name}
              </button>
            );
          })}
        </div>
        {compare && (
          <>
            <div className="my-4 flex flex-wrap gap-2">
              {presets.map(([label, a, b]) => (
                <button key={label} className={pillButton()} onClick={() => compareWith([a, b])}>
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              已选 {peers.length} / 3
              {peers.map((s, i) => {
                const label = peerLabel(s, i);
                return (
                  <button
                    type="button"
                    className="pill-accent-soft inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium"
                    key={`${s}-${i}`}
                    title={s}
                    aria-label={`移除 ${label}`}
                    onClick={() => compareWith(peers.filter((_, index) => i !== index))}
                  >
                    {label}
                    <X size={14} />
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>
      {code ? (
        <Results
          key={code + compare}
          code={code}
          compare={compare}
          inspect={inspect}
          onLoaded={rememberNames}
        />
      ) : (
        <p className="stock-note">搜索添加股票，或选择上面的同行组合。</p>
      )}
    </div>
  );
}
