import { useMemo, useState } from 'react';
import { ShieldAlert, ShieldCheck, TrendingDown, TrendingUp, Activity } from 'lucide-react';
import type { RadarModuleHealth, RadarRegimeMarketItem, RadarRegimeSnapshot } from '../../lib/api';
import { chgTone, fmtNum, fmtSigned, ModuleShell } from './RadarChartPrimitives';

const STRESS_LABELS = ['正常', '关注', '警戒', '高危', '危机'];
const HIT_READABLE: Record<string, string> = {
  趋势破坏: '跌破年线',
  动量崩塌: '3个月跌超12%',
  深度回撤: '距高点跌超20%',
  波动放大: '波动率放大',
};

function phaseStyle(phase: string) {
  if (phase === '牛') {
    return {
      label: '牛市',
      badge: 'border-gain/40 bg-gain/12 text-gain',
      accent: 'border-l-gain',
      Icon: TrendingUp,
    };
  }
  if (phase === '熊') {
    return {
      label: '熊市',
      badge: 'border-loss/40 bg-loss/12 text-loss',
      accent: 'border-l-loss',
      Icon: TrendingDown,
    };
  }
  return {
    label: '震荡',
    badge: 'border-status-limited/40 bg-status-limited/12 text-status-limited',
    accent: 'border-l-status-limited',
    Icon: Activity,
  };
}

function RangeBar52W({ item }: { item: RadarRegimeMarketItem }) {
  const span = item.hi52 - item.lo52;
  const posPct = span > 0 ? Math.max(0, Math.min(100, ((item.close - item.lo52) / span) * 100)) : 50;
  const maPosPct = span > 0 ? Math.max(0, Math.min(100, ((item.ma250 - item.lo52) / span) * 100)) : 50;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between font-mono text-[10.5px] text-ink-dim">
        <span>52W 低 {fmtNum(item.lo52, item.lo52 >= 1000 ? 0 : 2)}</span>
        <span className={item.gapMa250 >= 0 ? 'text-gain' : 'text-loss'}>
          年线 {fmtSigned(item.gapMa250, 1)}
        </span>
        <span>52W 高 {fmtNum(item.hi52, item.hi52 >= 1000 ? 0 : 2)}</span>
      </div>
      <div className="relative h-2 w-full bg-surface-2">
        <div
          className="h-full bg-ink-dim/30"
          style={{ width: `${posPct}%` }}
        />
        {/* MA250 tick */}
        <span
          title={`年线 ${fmtNum(item.ma250, 2)}`}
          className="absolute top-[-3px] bottom-[-3px] w-[2px] bg-status-limited"
          style={{ left: `${maPosPct}%` }}
        />
        {/* Current close dot */}
        <span
          title={`最新 ${fmtNum(item.close, 2)}`}
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-bg bg-ink"
          style={{ left: `${posPct}%` }}
        />
      </div>
    </div>
  );
}

export function RegimeMatrixSection({
  indexLabel,
  title,
  subtitle,
  data,
  health,
}: {
  indexLabel: string;
  title: string;
  subtitle?: string;
  data?: RadarRegimeSnapshot | null;
  health?: RadarModuleHealth;
}) {
  const [groupFilter, setGroupFilter] = useState<string>('全部');

  const groups = useMemo(() => {
    const list = ['全部'];
    if (!data?.markets) return list;
    for (const m of data.markets) {
      if (m.group && !list.includes(m.group)) list.push(m.group);
    }
    return list;
  }, [data]);

  const filtered = useMemo(() => {
    if (!data?.markets) return [];
    if (groupFilter === '全部') return data.markets;
    return data.markets.filter((m) => m.group === groupFilter);
  }, [data, groupFilter]);

  const rightSlot = (
    <div className="flex flex-wrap items-center gap-1.5">
      {groups.map((g) => (
        <button
          key={g}
          type="button"
          onClick={() => setGroupFilter(g)}
          className={`border px-2.5 py-1 font-mono text-xs transition-colors ${
            groupFilter === g
              ? 'border-accent bg-accent font-semibold text-accent-ink'
              : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
          }`}
        >
          {g}
        </button>
      ))}
    </div>
  );

  if (!data || data.markets.length === 0) {
    return (
      <ModuleShell
        id="radar-regime"
        indexLabel={indexLabel}
        title={title}
        subtitle={subtitle}
        staleDate={health?.dataDate}
        errorMsg={health?.errorMsg}
      >
        <div className="border border-line bg-surface p-8 text-center font-mono text-xs text-ink-muted">
          正在等待市场状态雷达首次同步数据…
        </div>
      </ModuleShell>
    );
  }

  const R = data.rule;

  return (
    <ModuleShell
      id="radar-regime"
      indexLabel={indexLabel}
      title={title}
      subtitle={subtitle}
      rightSlot={rightSlot}
      staleDate={data.at}
      errorMsg={health?.errorMsg}
      methodology={
        <>
          <p>
            <b className="text-ink-2">牛熊三因子判定</b>：牛市 = 收盘 &gt; 年线({R.maLong}日) 且 {R.midMa}日线 &gt; 年线 且 收盘 &gt; {R.midMa}日线 且 年线{R.slopeDays}日斜率 &gt; {R.slopeUp}% 且 52周回撤 &gt; {R.bullDd}%；熊市 = 空头排列且（年线斜率 &lt; {R.slopeDn}% 或 52周回撤 &lt; {R.bearDeepDd}%）；其余为震荡市。
          </p>
          <p>
            <b className="text-ink-2">四项价格压力体检（0~4 级）</b>：跌破年线、近 {R.momDays} 日涨跌 &lt; {R.momBear}%、距 52 周高点回撤 &lt; {R.deepDd}%、{R.volShort}日波动÷{R.volLong}日波动 &gt; {R.volRatio}。盘中实时行情仅覆盖最新价与当日涨跌，不扰动收盘趋势结论。
          </p>
          <p>
            <b className="text-ink-2">口径边界</b>：纯价格衍生代理指标，不代表含信用利差/流动性在内的五维金融危机判定。快照时间：{data.snapAt}。
          </p>
        </>
      }
    >
      {/* Top Cross-Market Pulse Tape */}
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 border border-line bg-surface px-4 py-2.5 font-mono text-xs">
        <span className="text-ink-dim">跨市场脉搏</span>
        <span className="inline-flex items-center gap-1.5 text-gain">
          <span className="h-1.5 w-1.5 rounded-full bg-gain" /> 牛市 {data.bull}
        </span>
        <span className="inline-flex items-center gap-1.5 text-status-limited">
          <span className="h-1.5 w-1.5 rounded-full bg-status-limited" /> 震荡 {data.range}
        </span>
        <span className="inline-flex items-center gap-1.5 text-loss">
          <span className="h-1.5 w-1.5 rounded-full bg-loss" /> 熊市 {data.bear}
        </span>
        <span className="ml-auto text-[11px] text-ink-dim">
          最新收盘 {data.at} · 涨红跌绿
        </span>
      </div>

      {data.missing && data.missing.length > 0 && (
        <div className="mb-4 border border-line-strong bg-surface-2 px-3.5 py-2 text-xs text-status-limited">
          本次同步未拉取到：{data.missing.join('、')}
        </div>
      )}

      {/* 3-column Observatory Matrix */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((item) => {
          const ps = phaseStyle(item.phase);
          const PhaseIcon = ps.Icon;
          const hits = (item.stressHits || []).map((h) => HIT_READABLE[h] || h);

          return (
            <article
              key={item.key}
              className={`flex flex-col justify-between border border-line border-l-2 bg-surface p-4 transition-colors hover:border-line-strong ${ps.accent}`}
            >
              <div>
                {/* Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="border border-line-subtle bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-dim">
                        {item.group}
                      </span>
                      <h3 className="truncate text-sm font-semibold text-ink">{item.name}</h3>
                      <span className="truncate font-mono text-[11px] text-ink-dim">{item.code}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 font-mono text-[11px] text-ink-dim">
                      <span className="truncate">{item.bench}</span>
                      {item.realtime ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-status-limited/40 bg-status-limited/10 px-1.5 py-0 text-[10px] font-semibold text-status-limited">
                          <span className="h-1.5 w-1.5 rounded-full bg-status-limited" />
                          实时 {item.rtTime}
                        </span>
                      ) : (
                        <span>{item.at}</span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 border px-2 py-0.5 font-mono text-xs font-semibold ${ps.badge}`}
                  >
                    <PhaseIcon className="h-3 w-3" />
                    {ps.label}
                  </span>
                </div>

                {/* Price & Daily Change */}
                <div className="mt-3 flex items-baseline justify-between gap-2 border-b border-line-subtle pb-3">
                  <div className={`font-mono text-2xl font-bold tabular-nums tracking-tight ${chgTone(item.chg1)}`}>
                    {fmtSigned(item.chg1, 2)}
                  </div>
                  <div className="text-right font-mono text-xs tabular-nums text-ink-muted">
                    <div>收 {fmtNum(item.close, item.close >= 1000 ? 0 : 2)}</div>
                    <div className="text-[11px] text-ink-dim">
                      近3月 <span className={chgTone(item.mom60)}>{fmtSigned(item.mom60, 1)}</span>
                    </div>
                  </div>
                </div>

                {/* Visual 52W Range & MA250 Position */}
                <div className="mt-3">
                  <RangeBar52W item={item} />
                </div>

                {/* Compact secondary telemetry */}
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line-subtle pt-2.5 font-mono text-[11px] tabular-nums">
                  <div>
                    <div className="text-ink-dim">距52W高</div>
                    <div className={item.dd52 > -0.01 ? 'font-semibold text-gain' : 'text-ink-2'}>
                      {item.dd52 > -0.01 ? '新高' : `${item.dd52.toFixed(1)}%`}
                    </div>
                  </div>
                  <div>
                    <div className="text-ink-dim">年线斜率</div>
                    <div className={chgTone(item.slope)}>{fmtSigned(item.slope, 2)}</div>
                  </div>
                  <div>
                    <div className="text-ink-dim">波动比</div>
                    <div className={item.volRatio > R.volRatio ? 'font-semibold text-status-limited' : 'text-ink-2'}>
                      {fmtNum(item.volRatio, 2)}×
                    </div>
                  </div>
                </div>
              </div>

              {/* Verdict & 4-dot Stress Meter */}
              <div className="mt-3 space-y-2 border-t border-line-subtle pt-2.5">
                <p className="text-[11.5px] leading-relaxed text-ink-muted">{item.verdict}</p>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {item.stressLevel === 0 ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-loss" />
                    ) : (
                      <ShieldAlert
                        className={`h-3.5 w-3.5 ${
                          item.stressLevel >= 3 ? 'text-gain' : 'text-status-limited'
                        }`}
                      />
                    )}
                    <span className="font-mono text-[11px] text-ink-dim">
                      压力 {STRESS_LABELS[item.stressLevel] ?? '—'} {item.stressLevel}/4
                    </span>
                  </div>
                  <div className="flex items-center gap-1" aria-label={`价格压力 ${item.stressLevel}/4`}>
                    {[0, 1, 2, 3].map((dot) => (
                      <span
                        key={dot}
                        className={`h-1.5 w-4 ${
                          dot < item.stressLevel
                            ? item.stressLevel >= 3
                              ? 'bg-gain'
                              : 'bg-status-limited'
                            : 'bg-surface-2'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                {hits.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {hits.map((h) => (
                      <span
                        key={h}
                        className="border border-line-subtle bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-muted"
                      >
                        {h}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </ModuleShell>
  );
}
