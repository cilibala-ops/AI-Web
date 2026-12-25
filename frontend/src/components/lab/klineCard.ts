import type { KlineReveal } from '../../lib/api';
import { curveScale, pct } from './klineEngine';

export function downloadKlineCard(
  r: KlineReveal,
  benchmark: number[],
  theme: { id: string; mode: 'light' | 'dark'; name: string }
) {
  const canvas = document.createElement('canvas');
  canvas.width = 1440;
  canvas.height = 1120;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');
  ctx.scale(2, 2);
  const glass = theme.id === 'wormhole' || theme.id === 'wormhole-void';
  const light = theme.mode === 'light';
  const css =
    typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const color = (key: string, fallback: string) =>
    css?.getPropertyValue('--' + key).trim() || fallback;
  const ink = color('ink', light ? '#232323' : '#fafaff');
  const muted = color('ink-muted', light ? '#686560' : '#a9b4ce');
  const accent = color('accent', light ? '#b44a25' : '#80d7ff');
  const gain = color('gain', light ? '#c81e1e' : '#f87171');
  const loss = color('loss', light ? '#0f766e' : '#34d399');
  const line = color('line', light ? '#ddd9ce' : '#354153');
  ctx.fillStyle = glass
    ? theme.id === 'wormhole'
      ? '#060c1b'
      : '#000000'
    : color('bg', light ? '#f8f5ed' : '#101620');
  ctx.fillRect(0, 0, 720, 560);
  if (glass) {
    if (theme.id === 'wormhole') {
      const glow = ctx.createRadialGradient(570, 80, 0, 570, 80, 480);
      glow.addColorStop(0, '#2851a6');
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 720, 560);
    }
    ctx.fillStyle = '#ccedff66';
    for (let i = 1; i < 130; i++) ctx.fillRect((i * 127) % 720, (i * i * 37) % 560, 1.4, 1.4);
  }

  const text = (
    s: string,
    x: number,
    y: number,
    size = 13,
    fill = ink,
    weight = 500,
    align: CanvasTextAlign = 'left'
  ) => {
    ctx.font = weight + ' ' + size + 'px -apple-system, system-ui, sans-serif';
    ctx.fillStyle = fill;
    ctx.textAlign = align;
    ctx.fillText(s, x, y);
  };
  const box = (x: number, y: number, w: number, h: number, fill: string, stroke: string) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, glass ? 15 : 0);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.stroke();
  };
  text('04   /   观测站实验室     ·     K 线双盲实盘训练营', 36, 41, 12, muted);
  text(theme.name, 684, 41, 12, muted, 500, 'right');
  text(r.name + '   ' + r.displayCode, 36, 83, 28, ink, 700);
  text(r.periodLabel + '    ·    ' + (benchmark.length - 1) + ' 个交易日', 36, 109, 14, muted);
  box(539, 62, 145, 43, 'transparent', accent);
  text(r.rankTitle, 611, 90, 18, accent, 700, 'center');
  box(
    36,
    134,
    648,
    346,
    glass ? 'rgba(16,23,38,.76)' : color('surface', light ? '#fff' : '#161d28'),
    line
  );
  [r.totalReturn, r.benchmarkReturn, r.alpha].forEach((v, i) => {
    const x = 64 + i * 208;
    text(['你的收益', '同期躺平', '超额 Alpha'][i], x, 170, 13, muted);
    text(pct(v), x, 210, 29, v > 0 ? gain : v < 0 ? loss : ink, 700);
  });
  text('━  账户权益', 64, 256, 12, accent);
  text('┄  同期躺平', 170, 256, 12, muted);
  const scale = curveScale(r.equityCurve, benchmark, 592, 108);
  ctx.fillStyle = line;
  for (let i = 0; i <= 3; i++) ctx.fillRect(64, 278 + i * 36, 592, 1);
  for (const series of [benchmark, r.equityCurve]) {
    ctx.beginPath();
    ctx.setLineDash(series === benchmark ? [5, 5] : []);
    ctx.strokeStyle = series === benchmark ? muted : accent;
    ctx.lineWidth = series === benchmark ? 1.6 : 2.8;
    series.forEach((v, i) => {
      const x = 64 + scale.x(i),
        y = 278 + scale.y(v);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();
  }
  text(r.startDate, 64, 409, 11, muted);
  text(r.endDate, 656, 409, 11, muted, 500, 'right');
  text(
    '最大回撤   ' +
      pct(-r.maxDrawdown) +
      '          交易   ' +
      r.tradesCount +
      ' 笔          卖出胜率   ' +
      (r.winRate * 100).toFixed(1) +
      '%',
    64,
    452,
    14
  );
  text(
    (r.fallback ? '内置模拟行情 · 日期为模拟时间' : '历史行情回放') +
      '    /    初始资产 100,000    /    双向佣金万五',
    36,
    518,
    12,
    muted
  );
  text('模拟交易仅供练习，过往表现不代表未来收益。', 36, 540, 11, muted);
  const link = document.createElement('a');
  link.href = canvas.toDataURL('image/png');
  link.download = `Kline-${r.displayCode}-${r.endDate}-${theme.id}.png`;
  link.click();
}
