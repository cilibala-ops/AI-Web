import { Info, ShieldAlert } from 'lucide-react';

export function EtfMethodologyFooter({
  strongRatio,
  midRatio,
}: {
  strongRatio: number;
  midRatio: number;
}) {
  return (
    <section
      id="etf-notes"
      aria-label="数据口径与合规说明"
      className="scroll-mt-20 px-6 py-8 sm:px-10 sm:py-10"
    >
      <div className="font-mono text-xs tracking-[0.18em] text-ink-dim">04 / 口径与说明</div>
      <h2 className="mt-1.5 text-xl font-semibold tracking-[-0.02em] text-ink sm:text-2xl">
        数据口径、新规背景与风险提示
      </h2>

      {/* Highlighted Policy Notice */}
      <div className="mt-5 flex items-start gap-3 rounded-xl border border-line-strong bg-surface-2/70 p-4 text-xs leading-relaxed text-ink-body">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-status-limited" />
        <div>
          <div className="font-semibold text-ink">重要说明 · 名单与信息披露新规</div>
          <p className="mt-1 text-ink-muted">
            自 2026 年 5 月 1 日起实施的基金信息披露新规不再强制披露前十大持有人名单，2026
            年中报与三季报均已不再点名。因此表格中的「汇金持仓（25
            年报）」仅作为历史公开披露的参考锚点；新规之后，
            <span className="text-ink-2">场内份额变动、盘中同时点放量倍数与尾盘成交占比</span>
            是少数仍公开可验证的资金进出线索。
          </p>
        </div>
      </div>

      {/* 2-Column Methodology Breakdown */}
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-line bg-surface/60 p-5 text-xs leading-relaxed text-ink-muted">
          <h3 className="text-sm font-semibold text-ink">数据口径与同时点对齐</h3>
          <p>
            <strong className="text-ink-2">近 20 日成交基准</strong>取最近 20
            个完整交易日，分别统计全天成交额、每 5
            分钟的累计成交占比和尾盘占比。每项去掉最高和最低各 10%
            的样本再求平均，减少单日突发放量或缩量的影响。
          </p>
          <p>
            <strong className="text-ink-2">盘中可比放大倍数：</strong>
            盘中直接用半日成交额除以全天 20 日均额没有可比性。本页改用同时点对齐口径：分母为{' '}
            <span className="font-mono text-ink-2">20 日均额 × 当前时点历史平均进度</span>
            （例如 11:30 通常约 47%–55%），分子为当前累计成交额；达到{' '}
            <span className="font-mono text-ink-2">{midRatio.toFixed(1)}×</span> 为温和放量，达到{' '}
            <span className="font-mono text-ink-2">{strongRatio.toFixed(1)}×</span> 为强信号。
          </p>
          <p>
            <strong className="text-ink-2">尾盘占比：</strong>
            每日收盘后统计 14:30–15:00 成交额占全天比例，并与近 20 日同时段均值对照（盘中不触发）。
          </p>
          <p>
            <strong className="text-ink-2">规模口径：</strong>
            表中规模按现价乘以场内份额估算。净申赎金额按份额变化乘以全天成交均价估算，盘中使用截至当前的成交均价。成交量缺失或均价偏离现价超过
            12% 时改用现价。
          </p>
        </div>

        <div className="space-y-3 rounded-xl border border-line bg-surface/60 p-5 text-xs leading-relaxed text-ink-muted">
          <h3 className="text-sm font-semibold text-ink">名单依据与后台自动更新</h3>
          <p>
            <strong className="text-ink-2">汪汪队重点关注（20 只）：</strong>
            依据 Wind 统计 2025 年报中央汇金投资 / 汇金资管进入前十大持有人的宽基 ETF
            名单，按历史持仓份额排序，涵盖沪深 300、上证 50、中证 1000、科创 50、创业板指与中证 500
            等核心标的。
          </p>
          <p>
            <strong className="text-ink-2">扩展观察（4 只）：</strong>
            包含规模或成交活跃的科创 50 华夏及 3 只中证 A500 宽基
            ETF，仅作横向对照，不计入「今日上班」信号总计。
          </p>
          <p>
            <strong className="text-ink-2">自动化巡检与份额回补：</strong>
            后端在交易时段每 45 秒自动同步最新实时行情并缓存共享；每个交易日收盘后自动重算 20
            日均额、48 点日内曲线与尾盘占比，并在晚间二次拉取上交所官方 ETF 日份额完成校准落库。
          </p>
          <p>
            <strong className="text-ink-2">份额曲线与加仓指数：</strong>
            日度份额变化统一记作公开场内净申赎观测口径（实际申赎可能来自任意机构或个人投资者）；加仓指数采用链式对齐口径（窗口首日
            = 100），平滑融合沪深两市份额历史并避免未日更源造成跳变。
          </p>
        </div>
      </div>

      {/* Compliance Disclaimer */}
      <div className="mt-6 flex items-start gap-2.5 border-t border-line-subtle pt-5 text-[11px] leading-relaxed text-ink-dim">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>
          免责声明：本页全部指标均基于公开市场行情与交易所公开份额数据自动推算，仅用于量化观察与个人投研记录，不代表任何机构真实交易行为，亦不构成任何投资建议。市场有风险，决策需谨慎。
        </p>
      </div>
    </section>
  );
}
