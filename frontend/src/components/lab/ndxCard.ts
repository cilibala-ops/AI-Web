import type { Result } from '../../lib/ndxHistory';

export const money = (n: number) => '¥' + Math.round(n).toLocaleString('zh-CN');
export const percent = (n: number) => (n * 100).toFixed(1) + '%';
export const cutoff = '2026 年 12 月暂用 23 日指数、18 日汇率';
export const metrics = (r: Result) => [
  ['期末市值', money(r.value)],
  ['累计收益率', percent(r.totalReturn)],
  [r.mode === 'dca' ? '定投年化收益' : '年化收益率', percent(r.annualized ?? r.cagr)],
  [r.mode === 'dca' ? '账户最大回撤' : '最大回撤', percent(-(r.accountDrawdown ?? r.drawdown))],
];

export function chart(r: Result, w: number, h: number) {
  const max = Math.max(...r.points.map((p) => Math.max(p.value, p.principal))) * 1.08;
  const x = (i: number) => (i * w) / (r.points.length - 1);
  const y = (n: number) => h * (1 - n / max);
  return { max, x, y };
}

export interface CardThemeOptions {
  themeId?: string;
  themeName?: string;
  headline?: string;
  mode?: 'dark' | 'light';
  milestoneDates?: readonly string[];
}

function readVar(name: string, fallback: string): string {
  if (
    typeof window === 'undefined' ||
    typeof getComputedStyle !== 'function' ||
    !document.documentElement
  ) {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function downloadCard(
  r: Result,
  theme: CardThemeOptions,
  strategy: string,
  cutoffLabel = cutoff
) {
  const canvas = document.createElement('canvas');
  canvas.width = 1440;
  canvas.height = 1120;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');
  ctx.scale(2, 2);

  const themeId = theme.themeId || 'wormhole';
  const wormhole = themeId === 'wormhole' || themeId === 'wormhole-void';
  const voidWormhole = themeId === 'wormhole-void';
  const light = theme.mode === 'light' || themeId === 'porcelain';

  const bg = voidWormhole
    ? '#000000'
    : wormhole
      ? '#060c1b'
      : readVar('--bg', light ? '#f8f5ed' : '#0b0e14');
  const surface = voidWormhole
    ? 'rgba(15, 17, 23, 0.78)'
    : wormhole
      ? 'rgba(13, 21, 41, 0.74)'
      : readVar('--surface', light ? '#ffffff' : '#121722');
  const ink = readVar('--ink', light ? '#191915' : '#f4f8ff');
  const accent = readVar('--accent', light ? '#c63e21' : '#79ecff');
  const muted = readVar('--ink-muted', light ? '#615e56' : '#9fb3cf');
  const dim = readVar('--ink-dim', light ? '#8c867a' : '#7388a6');
  const line = wormhole
    ? 'rgba(154, 198, 255, 0.18)'
    : readVar('--line', light ? '#ded9cb' : '#253752');

  // 1. Backdrop matching current site theme
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 720, 560);

  if (wormhole) {
    if (!voidWormhole) {
      const g1 = ctx.createRadialGradient(590, 95, 0, 590, 95, 360);
      g1.addColorStop(0, 'rgba(56, 152, 255, 0.34)');
      g1.addColorStop(0.55, 'rgba(34, 62, 138, 0.16)');
      g1.addColorStop(1, 'rgba(6, 12, 27, 0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, 720, 560);

      const g2 = ctx.createRadialGradient(130, 470, 0, 130, 470, 320);
      g2.addColorStop(0, 'rgba(104, 86, 214, 0.24)');
      g2.addColorStop(1, 'rgba(6, 12, 27, 0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, 720, 560);
    }

    ctx.fillStyle = 'rgba(182, 224, 255, 0.42)';
    for (let i = 0; i < 140; i++) {
      const sx = (i * 197 + 31) % 720;
      const sy = (i * i * 71 + 17) % 560;
      const sr = i % 7 === 0 ? 1.5 : 1;
      ctx.fillRect(sx, sy, sr, sr);
    }
  }

  function text(
    value: string,
    x: number,
    y: number,
    size = 14,
    color = ink,
    bold = false,
    align: CanvasTextAlign = 'left',
    limit = 640
  ) {
    ctx!.fillStyle = color;
    ctx!.textAlign = align;
    ctx!.font = `${bold ? 700 : 400} ${size}px -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif`;
    ctx!.fillText(value, x, y, limit);
    ctx!.textAlign = 'left';
  }

  // 2. Top Header
  const startMonth = r.points[0].month;
  const endMonth = r.points[r.points.length - 1].month;
  text('02  /  纳指 100 时光机', 36, 40, 11, muted, true);
  if (theme.themeName) {
    text(`靠谱档案 · ${theme.themeName}`, 684, 40, 11, dim, false, 'right');
  }
  text(theme.headline || '纳指 100 · 时光机报告', 36, 76, 26, ink, true);
  text(`${startMonth}  →  ${endMonth}   ·   ${strategy}`, 36, 102, 13, muted);

  // 3. Inner Glass / Surface Card mirroring the live UI
  const cardX = 36,
    cardY = 122,
    cardW = 648,
    cardH = 362;
  roundedRect(ctx, cardX, cardY, cardW, cardH, wormhole ? 16 : 0);
  ctx.fillStyle = surface;
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.stroke();

  if (wormhole) {
    // Subtle top specular rim like Liquid Glass
    const rim = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY);
    rim.addColorStop(0, 'rgba(255,255,255,0.02)');
    rim.addColorStop(0.5, 'rgba(210,242,255,0.32)');
    rim.addColorStop(1, 'rgba(255,255,255,0.02)');
    ctx.strokeStyle = rim;
    ctx.beginPath();
    ctx.moveTo(cardX + 16, cardY + 0.5);
    ctx.lineTo(cardX + cardW - 16, cardY + 0.5);
    ctx.stroke();
  }

  // 4. KPI Metrics Row
  metrics(r).forEach(([title, value], i) => {
    const left = cardX + 26 + i * 154;
    text(title, left, cardY + 34, 12, muted);
    text(value, left, cardY + 62, 22, i ? ink : accent, true, 'left', 144);
  });

  // Divider below metrics
  ctx.fillStyle = line;
  ctx.fillRect(cardX + 24, cardY + 82, cardW - 48, 1);

  // 5. Legend row (Month — Principal — Nasdaq-100)
  const legendY = cardY + 112;
  text(endMonth, cardX + 26, legendY, 12, ink, true);
  text('┄ 本金 ' + money(r.principal), cardX + cardW / 2, legendY, 12, muted, false, 'center');
  text('● 纳指 100 ' + money(r.value), cardX + cardW - 26, legendY, 12, accent, true, 'right');

  // 6. Chart area (grid + gradient area fill + principal dashed line + accent curve + milestones)
  const plotX = cardX + 26;
  const plotY = cardY + 132;
  const plotW = cardW - 52;
  const plotH = 168;
  const { x, y } = chart(r, plotW, plotH);

  ctx.save();
  ctx.translate(plotX, plotY);

  // Horizontal gridlines
  ctx.fillStyle = line;
  for (let i = 0; i <= 4; i++) ctx.fillRect(0, i * (plotH / 4), plotW, 1);

  // Gradient area fill under NDX curve
  const area = ctx.createLinearGradient(0, 0, 0, plotH);
  area.addColorStop(0, accent);
  area.addColorStop(1, 'transparent');
  ctx.beginPath();
  ctx.moveTo(0, plotH);
  r.points.forEach((p, i) => ctx.lineTo(x(i), y(p.value)));
  ctx.lineTo(plotW, plotH);
  ctx.closePath();
  ctx.fillStyle = area;
  ctx.globalAlpha = 0.24;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Principal dashed line
  ctx.beginPath();
  ctx.strokeStyle = muted;
  ctx.setLineDash([5, 6]);
  ctx.lineWidth = 1.4;
  r.points.forEach((p, i) =>
    i ? ctx.lineTo(x(i), y(p.principal)) : ctx.moveTo(x(i), y(p.principal))
  );
  ctx.stroke();

  // NDX solid curve
  ctx.beginPath();
  ctx.strokeStyle = accent;
  ctx.setLineDash([]);
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  r.points.forEach((p, i) => (i ? ctx.lineTo(x(i), y(p.value)) : ctx.moveTo(x(i), y(p.value))));
  ctx.stroke();

  // Milestone circles along curve
  for (const date of theme.milestoneDates ?? []) {
    const idx = r.points.findIndex((p) => p.month === date);
    if (idx < 0) continue;
    ctx.beginPath();
    ctx.arc(x(idx), y(r.points[idx].value), 4.2, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  // Final point dot
  const lastIdx = r.points.length - 1;
  ctx.beginPath();
  ctx.arc(x(lastIdx), y(r.points[lastIdx].value), 5.2, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();

  ctx.restore();

  // Axis range & bottom profit summary inside card
  text(startMonth, plotX, plotY + plotH + 20, 11, dim);
  text(endMonth + ' *', plotX + plotW, plotY + plotH + 20, 11, dim, false, 'right');

  const profit = r.value - r.principal;
  text(
    `累计收益  ${profit >= 0 ? '+' : ''}${money(profit)}`,
    plotX + plotW / 2,
    plotY + plotH + 44,
    13,
    ink,
    true,
    'center'
  );

  // 7. Footer disclaimer
  text('纳斯达克 100 × 美元兑人民币   ·   ' + cutoffLabel, 36, 514, 11.5, muted);
  text('月度人民币净值模拟，未计股息、税费及跟踪误差。历史表现不代表未来收益。', 36, 536, 11, dim);

  const link = document.createElement('a');
  link.href = canvas.toDataURL('image/png');
  link.download = `NDX-${startMonth}-${themeId}.png`;
  link.click();
}
