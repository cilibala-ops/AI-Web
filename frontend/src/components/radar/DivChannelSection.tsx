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
          {positionTag}（偏离 {fmtSigned(data.currentZ, 2, ' 倍标准差')}）
        </span>
      }
      methodology={
        <>
          <p>
            <b className="text-ink-2">线性回归通道</b>：基于{localizeRadarText(data.source)}
            ，统计区间 {data.from} ~ {data.to}（共 {data.days}{' '}
            个交易日）。中轨为指数点位的最小二乘线性拟合线（拟合年化 {data.channelCagr.toFixed(2)}
            %），上/下轨为中轨 ± {data.kSigma} 倍残差标准差（标准差 = {data.sigma.toFixed(1)}）。
          </p>
          <p>
            <b className="text-ink-2">定位意义</b>：历史约 {data.insidePct.toFixed(1)}%
            交易日位于通道内。通道刻画的是长期红利再投资的统计波动区间，而非确定性买卖信号。
          </p>
        </>
      }
    >
      <div className="space-y-4">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-[11px] text-ink-dim">
              {data.name}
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
              ±{data.kSigma} 倍标准差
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
          <InteractiveChannelChart rows={data.rows} kSigma={data.kSigma} highAt={data.highAt} />
        </div>
      </div>
    </ModuleShell>
  );
}
