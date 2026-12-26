import type { RadarDivChannelSnapshot, RadarModuleHealth } from '../../lib/api';
import {
  chgTone,
  fmtNum,
  fmtSigned,
  InteractiveChannelChart,
  ModuleShell,
} from './RadarChartPrimitives';
import { formatNumericCode, localizeRadarText } from './radarLocale';

export function DivChannelSection({
  indexLabel,
  title,
  subtitle,
  data,
  health,
}: {
  indexLabel: string;
  title: string;
  subtitle?: string;
  data?: RadarDivChannelSnapshot | null;
  health?: RadarModuleHealth;
}) {
  if (!data) {
    return (
      <ModuleShell
        id="radar-div_channel"
        indexLabel={indexLabel}
        title={title}
        subtitle={subtitle}
        staleDate={health?.dataDate}
        errorMsg={health?.errorMsg}
      >
        <div className="rounded-xl border border-line bg-surface/80 p-8 text-center font-mono text-xs text-ink-muted">
          正在等待红利指数长期通道数据同步…
        </div>
      </ModuleShell>
    );
  }

  const latest = data.rows[data.rows.length - 1];
  const devPct = data.deviationPct ?? (latest?.m > 0 ? (data.last / latest.m - 1) * 100 : 0);
  const widthPct = data.bandWidthPct ?? (latest?.m > 0 ? (latest.u / latest.m - 1) * 100 : 0);
  const posMeta =
    data.currentZ <= -0.8
      ? { cls: 'border-loss/40 bg-loss/12 text-loss', dot: 'bg-loss' }
      : data.currentZ >= 0.8
        ? { cls: 'border-gain/40 bg-gain/12 text-gain', dot: 'bg-gain' }
        : { cls: 'pill-status-warn', dot: 'bg-status-limited' };
  const positionTag =
    data.currentZ <= -1.0
      ? '贴近下轨偏低'
      : data.currentZ >= 1.0
        ? '贴近上轨偏高'
        : '运行于通道中段';
  const numCode = formatNumericCode(data.code);

  return (
    <ModuleShell
      id="radar-div_channel"
      indexLabel={indexLabel}
      title={title}
      subtitle={subtitle}
      staleDate={data.to}
      errorMsg={health?.errorMsg}
      rightSlot={
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-medium ${posMeta.cls}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${posMeta.dot}`} />
          {positionTag}（较长期中轨 {fmtSigned(devPct, 1)}）
        </span>
      }
      methodology={
        <>
          <p>
            <b className="text-ink-2">对数复利回归通道</b>根据{localizeRadarText(data.source)}，用
            {data.from} 至 {data.to} 的收盘点位估算长期复利走势。中轨年化增长
            {fmtSigned(data.channelCagr, 2)}，上轨用中轨乘以固定倍数，下轨用中轨除以同一倍数。
            点位越高，轨道间的点数差越大，相对宽度保持不变。
          </p>
          <p>
            过去有 {data.insidePct.toFixed(1)}%
            的交易日落在通道内。偏离幅度描述当前点位与长期走势的距离，不能单独用来判断买卖时机。
          </p>
        </>
      }
    >
      <div className="space-y-4">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-[11px] text-ink-dim">
              {localizeRadarText(data.name)}
              {numCode ? ` · ${numCode}` : ''}
            </div>
            <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-ink">
              {data.last.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-ink-dim">{data.to}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-[11px] text-ink-dim">累计涨跌 / 实际年化</div>
            <div
              className={`mt-1.5 font-mono text-base font-semibold tabular-nums ${chgTone(data.chg)}`}
            >
              {fmtSigned(data.chg, 1)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
              年化 {data.cagr.toFixed(2)}%
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-[11px] text-ink-dim">中轨年化 / 宽度</div>
            <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-status-limited">
              {data.channelCagr.toFixed(2)}%
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
              ±{fmtNum(widthPct, 1)}% 等比宽度
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-[11px] text-ink-dim">区间最高 / 最低</div>
            <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-ink">
              {fmtNum(data.high, 0)} / {fmtNum(data.low, 0)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-ink-dim">高点 {data.highAt}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-[11px] text-ink-dim">最大回撤</div>
            <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-loss">
              {data.mdd.toFixed(2)}%
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-ink-dim">统计区间内</div>
          </div>
          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-[11px] text-ink-dim">通道内占比</div>
            <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-ink">
              {data.insidePct.toFixed(1)}%
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-ink-dim">共 {data.days} 交易日</div>
          </div>
        </div>

        {/* Full-width Channel Chart */}
        <div className="rounded-xl border border-line bg-surface/80 p-5">
          <InteractiveChannelChart rows={data.rows} highAt={data.highAt} />
        </div>
      </div>
    </ModuleShell>
  );
}
