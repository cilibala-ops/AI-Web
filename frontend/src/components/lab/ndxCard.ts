import type { Result } from '../../lib/ndxHistory';

export const money = (n: number) => '¥' + Math.round(n).toLocaleString('zh-CN');
export const percent = (n: number) => (n * 100).toFixed(1) + '%';
export const cutoff = '2026 年 12 月暂用 23 日指数、18 日汇率';
export const metrics = (r: Result) => [
  ['期末市值', money(r.value)], ['累计收益率', percent(r.totalReturn)],
  ['净值 CAGR', percent(r.cagr)], ['最大回撤', percent(-r.drawdown)],
];

export function chart(r: Result, w: number, h: number) {
  const max = Math.max(...r.points.map(p => Math.max(p.value, p.principal))) * 1.08;
  const x = (i: number) => i * w / (r.points.length - 1);
  const y = (n: number) => h * (1 - n / max);
  return { max, x, y };
}

export function downloadCard(r: Result, paper: boolean, strategy: string, cutoffLabel = cutoff) {
  const canvas = document.createElement('canvas');
  canvas.width = 1440;
  canvas.height = 1120;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');
  ctx.scale(2, 2);
  const ink = paper ? '#191915' : '#f4f8ff';
  const accent = paper ? '#c63e21' : '#79ecff';
  const muted = paper ? '#615e56' : '#aec0da';
  const grid = paper ? '#ded9cb' : '#253752';
  ctx.fillStyle = paper ? '#f8f5ed' : '#071124';
  ctx.fillRect(0, 0, 720, 560);
  if (!paper) {
    const glow = ctx.createRadialGradient(570, 50, 0, 570, 50, 340);
    glow.addColorStop(0, '#18396a'); glow.addColorStop(1, '#07112400');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 720, 560);
    ctx.fillStyle = '#a0cbff88';
    for (let i = 0; i < 200; i++) ctx.fillRect((i * 197) % 720, (i * i * 71) % 559, 1.4, 1.4);
  }
  function text(value: string, x: number, y: number, size = 14, color = ink, bold = false, limit = 640) {
    ctx!.fillStyle = color;
    ctx!.font = `${bold ? 700 : 400} ${size}px system-ui, sans-serif`;
    ctx!.fillText(value, x, y, limit);
  }
  text('OBSERVATORY    /    NDX     +     03', 40, 44, 13, accent, true);
  text('纳指 100  ·  时光机报告', 40, 91, 32, ink, true);
  text(r.points[0].month + '  →  ' + r.points[r.points.length - 1].month + '     /     ' + strategy, 40, 126, 16, muted);
  metrics(r).forEach(([title, value], i) => {
    const left = [40, 247, 402, 551][i];
    text(title, left, 176, 14, muted);
    text(value, left, 212, 25, i ? ink : accent, true, i ? 128 : 195);
  });
  const { x, y } = chart(r, 640, 160);
  ctx.save();
  ctx.translate(40, 233);
  ctx.fillStyle = grid;
  for (let i = 0; i <= 4; i++) ctx.fillRect(0, i * 40, 640, 1);
  for (const key of ['principal', 'value'] as const) {
    ctx.beginPath();
    ctx.strokeStyle = key === 'principal' ? muted : accent;
    ctx.setLineDash(key === 'principal' ? [5, 6] : []);
    ctx.lineWidth = key === 'principal' ? 1.6 : 3;
    r.points.forEach((p, i) => ctx.lineTo(x(i), y(p[key])));
    ctx.stroke();
  }
  ctx.restore();
  text('虚线  /  累计本金  ' + money(r.principal), 40, 430, 15, muted, false, 310);
  text('累计收益  ' + (r.value >= r.principal ? '+' : '') + money(r.value - r.principal), 390, 430, 16, ink, true, 288);
  ctx.fillStyle = accent;
  ctx.fillRect(40, 458, 47, 4);
  text('NASDAQ-100 × 美元兑人民币   ·   ' + cutoffLabel, 40, 497, 13, muted);
  text('月度人民币净值模拟，未计股息、税费及跟踪误差。历史表现不代表未来收益。', 40, 524, 13, muted);
  const link = document.createElement('a');
  link.href = canvas.toDataURL('image/png');
  link.download = `NDX-${r.points[0].month}-${paper ? 'paper' : 'space'}.png`;
  link.click();
}
