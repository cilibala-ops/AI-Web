import { useState } from 'react';
import { BellRing, CalendarClock, CheckCircle2, ChevronDown, ChevronUp, AlertTriangle } from 'lucide-react';
import type { RadarFedSnapshot, RadarModuleHealth } from '../../lib/api';
import { FedStepTimelineChart, ModuleShell } from './RadarChartPrimitives';

export function FedCycleSection({
  indexLabel,
  title,
  subtitle,
  data,
  health,
}: {
  indexLabel: string;
  title: string;
  subtitle?: string;
  data?: RadarFedSnapshot | null;
  health?: RadarModuleHealth;
}) {
  const [showAllMoves, setShowAllMoves] = useState(false);

  if (!data) {
    return (
      <ModuleShell
        id="radar-fed"
        indexLabel={indexLabel}
        title={title}
        subtitle={subtitle}
        staleDate={health?.dataDate}
        errorMsg={health?.errorMsg}
      >
        <div className="border border-line bg-surface p-8 text-center font-mono text-xs text-ink-muted">
          正在等待美联储利率周期数据同步…
        </div>
      </ModuleShell>
    );
  }

  const isHike = data.current.type === '加息';
  const curColor = isHike ? 'text-gain' : 'text-loss';
  const paused = data.current.status === '暂停中';
  const cycleText = `${data.current.type}周期 · 进行中${paused ? `（暂缓 ${data.current.since ?? 0} 天）` : ''}`;

  const movesDesc = [...data.recentMoves].reverse();
  const visibleMoves = showAllMoves ? movesDesc : movesDesc.slice(0, 8);

  return (
    <ModuleShell
      id="radar-fed"
      indexLabel={indexLabel}
      title={title}
      subtitle={subtitle}
      staleDate={data.at}
      errorMsg={health?.errorMsg}
      rightSlot={
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <span className={`border border-line-strong bg-surface px-2.5 py-1 font-semibold ${curColor}`}>
            当前 {data.range} · {cycleText}
          </span>
        </div>
      }
      methodology={
        <>
          <p>
            <b className="text-ink-2">周期切分口径</b>：基于 FRED 联邦基金利率目标区间下限日频序列（DFEDTARL，生效日口径，通常晚于 FOMC 决议日 1 天）。连续同向调整（≥25bp）归为同一周期，反向调整自动切换周期。
          </p>
          <p>
            <b className="text-ink-2">EFFR 旁证校验</b>：直连纽约联储 Markets API 获取最新有效联邦基金利率（EFFR），允许 ±5bp 边缘容差，用于交叉验证目标区间是否已发生新变动。数据截止 {data.at}。
          </p>
        </>
      }
    >
      <div className="space-y-4">
        {/* Recent change notice banner */}
        {data.notice && (
          <div className="flex flex-wrap items-center gap-2 border border-line-strong bg-surface-2 px-4 py-2.5 text-xs">
            <BellRing className="h-3.5 w-3.5 text-status-limited" />
            <span className="font-mono font-semibold text-ink">
              最近决议变更：{data.notice.kinds.join(' + ')}
            </span>
            <span className="text-ink-muted">{data.notice.summary}</span>
            <span className="ml-auto font-mono text-[11px] text-ink-dim">
              检测于 {data.notice.detectedAt}
            </span>
          </div>
        )}

        {/* Top Summary Row + Timeline */}
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="flex flex-col justify-between space-y-4 border border-line bg-surface p-5 lg:col-span-5">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="border border-line-subtle bg-surface-2/60 p-3">
                <div className="font-mono text-[10.5px] text-ink-dim">近十年加息</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-gain">
                  {data.hikeCount} 次
                </div>
                <div className="font-mono text-[10.5px] text-ink-muted">+{data.hikeBps}bp</div>
              </div>
              <div className="border border-line-subtle bg-surface-2/60 p-3">
                <div className="font-mono text-[10.5px] text-ink-dim">近十年降息</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-loss">
                  {data.cutCount} 次
                </div>
                <div className="font-mono text-[10.5px] text-ink-muted">-{data.cutBps}bp</div>
              </div>
              <div className="border border-line-subtle bg-surface-2/60 p-3">
                <div className="font-mono text-[10.5px] text-ink-dim">峰值区间</div>
                <div className="mt-1 font-mono text-sm font-bold tabular-nums text-status-limited">
                  {data.peakRange}
                </div>
                <div className="font-mono text-[10.5px] text-ink-muted">{data.span}</div>
              </div>
            </div>

            <div className="space-y-2 border-t border-line-subtle pt-3.5 font-mono text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-dim">
                  <CalendarClock className="h-3.5 w-3.5" /> 下次 FOMC 议息
                </span>
                <span className="font-semibold text-ink">
                  {data.nextMeeting || '待维护'}
                  {data.nextMeetingDays !== null && (
                    <span className="ml-1.5 text-ink-muted">
                      ({data.nextMeetingDays === 0 ? '今天' : `${data.nextMeetingDays} 天后`})
                    </span>
                  )}
                </span>
              </div>
              {data.effr && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-dim">纽约联储 EFFR ({data.effr.date})</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-ink">
                    {data.effr.rate.toFixed(2)}%
                    {data.effr.state === 'in' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-loss" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-status-limited" />
                    )}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Step Rate Timeline */}
          <div className="border border-line bg-surface p-5 lg:col-span-7">
            <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-ink-dim">
              <span>近十年联邦基金目标利率上限阶梯（悬停节点查看动作）</span>
              <span>共 {data.recentMoves.length} 次动作</span>
            </div>
            <FedStepTimelineChart moves={data.recentMoves} />
          </div>
        </div>

        {/* Policy Actions Table */}
        <div className="border border-line bg-surface">
          <div className="flex items-center justify-between border-b border-line-subtle px-4 py-2.5">
            <span className="font-mono text-xs font-semibold text-ink">
              近十年利率调整明细（最新在前）
            </span>
            {movesDesc.length > 8 && (
              <button
                type="button"
                onClick={() => setShowAllMoves((v) => !v)}
                className="inline-flex items-center gap-1 font-mono text-xs text-ink-muted transition-colors hover:text-ink"
              >
                {showAllMoves ? (
                  <>
                    收起 <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    展开全部 {movesDesc.length} 次 <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-line-subtle bg-surface-2/60 text-[11px] text-ink-dim">
                  <th className="px-4 py-2 text-left font-medium">#</th>
                  <th className="px-3 py-2 text-left font-medium">生效日期</th>
                  <th className="px-3 py-2 text-left font-medium">方向</th>
                  <th className="px-3 py-2 text-right font-medium">调整幅度</th>
                  <th className="px-4 py-2 text-right font-medium">调整后目标区间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {visibleMoves.map((m, idx) => {
                  const up = m.bp > 0;
                  const seq = data.recentMoves.length - idx;
                  return (
                    <tr key={`${m.date}-${seq}`} className="hover:bg-surface-hover">
                      <td className="px-4 py-2 text-ink-dim">{seq}</td>
                      <td className="px-3 py-2 text-ink-2">{m.date}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-block border px-1.5 py-0.5 text-[10.5px] font-semibold ${
                            up
                              ? 'border-gain/40 bg-gain/10 text-gain'
                              : 'border-loss/40 bg-loss/10 text-loss'
                          }`}
                        >
                          {up ? '加息' : '降息'}
                        </span>
                      </td>
                      <td className={`px-3 py-2 text-right font-semibold ${up ? 'text-gain' : 'text-loss'}`}>
                        {up ? `+${m.bp}bp` : `${m.bp}bp`}
                      </td>
                      <td className="px-4 py-2 text-right text-ink">
                        {m.to.toFixed(2)}%-{m.upper.toFixed(2)}%
                        {m.peak && (
                          <span className="ml-2 border border-gain/40 bg-gain/15 px-1.5 py-0.5 text-[10px] font-semibold text-gain">
                            峰值
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ModuleShell>
  );
}
