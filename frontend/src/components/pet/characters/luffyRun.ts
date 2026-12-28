import type { LuffySpriteSpec } from './luffySprites';

// Coordinates in the original 150 × 180 strip. Feet alternate half a cycle
// apart, leaving 6% of the cycle on both feet at each transfer of weight.
const centerX = 75;
const lowHipY = 93;
const thighLength = 36;
const shinLength = 44;
const groundY = 166;
const soleDepth = 10;
const contact = 0.56;
const transfer = (contact - 0.5) / 2;
const tau = 2 * Math.PI;

function smooth(phase: number, from: number, to: number) {
  const t = Math.max(0, Math.min(1, (phase - from) / (to - from)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function walkingLeg(phase: number, stride: number) {
  // Pelvic rotation lets each hip follow its advancing thigh. Foot
  // placement stays relative to the travelling centre, not the socket.
  const hipX = centerX + 7.5 * Math.cos((phase - transfer) * tau);
  // Stay tall as the free leg passes, then settle into double support.
  const rise = Math.sin((phase - transfer) * tau) ** 4;
  const hipY = lowHipY - 3.5 * rise;
  const start = (stride * contact) / 2;
  // Drift back at world speed throughout. During swing, recover one full
  // stride with zero added velocity at either end of the arc.
  const swing = Math.max(0, (phase - contact) / (1 - contact));
  // Ease into recovery a little earlier and out a little later. This
  // limits ankle overtravel without changing stance speed or endpoints.
  const timing = swing + 0.45 * swing * (1 - swing) * (1 - 2 * swing);
  const recovery = smooth(timing, 0, 1);
  const ankleX = centerX + start - phase * stride + stride * recovery;
  const x = ankleX - hipX;
  const lift = Math.sin(Math.PI * swing) ** 3;
  const y = groundY - 7.6 * lift;
  const flat = 0.1;
  const push = contact - 0.12;
  const heel = -0.14;
  const toe = 0.17;
  const pitch =
    phase <= contact
      ? heel * (1 - smooth(phase, 0, flat)) + toe * smooth(phase, push, contact)
      : toe + (heel - toe) * recovery;

  // Solve the two rigid segments on the forward-bending branch.
  const dy = y - hipY;
  const d = Math.hypot(x, dy);
  const along = (d * d + thighLength ** 2 - shinLength ** 2) / (2 * d);
  const across = Math.sqrt(Math.max(0, thighLength ** 2 - along ** 2));
  const kneeX = hipX + (x * along + dy * across) / d;
  const kneeY = hipY + (dy * along - x * across) / d;
  // The sole switches pivots while flat, then rolls back to the heel in swing.
  const roll = smooth(phase, flat, push);
  const pivot = -6 + 24 * (roll - recovery);
  return { hipX, hipY, kneeX, kneeY, ankleX, ankleY: y, pitch, pivot };
}

// Angles are relative to vertical. The elbow softens a little after the
// shoulder swings forward, then opens on the way back.
export function walkingArm(phase: number) {
  const angle = (phase - transfer) * tau;
  return {
    swing: 0.43 * Math.cos(angle),
    bend: 0.21 - 0.095 * Math.cos(angle - 0.09 * tau),
  };
}

// Flat colours sampled from the run and idle strips. Keep the warm reflected
// light on the far side, but drop each material one value step.
const ink = '#38241e';
const nearColors = {
  skin: '#f5c99e',
  tan: '#cd8e61',
  red: '#c83835',
  wine: '#94221f',
  blue: '#5074ab',
  indigo: '#345074',
  fleece: '#eaeae8',
  grey: '#b8babc',
  leather: '#a4815c',
  sole: '#79593a',
};
const farColors = {
  skin: '#dda477',
  tan: '#aa6949',
  red: '#aa2825',
  wine: '#721c18',
  blue: '#3b5883',
  indigo: '#273d59',
  fleece: '#cccbca',
  grey: '#959ca8',
  leather: '#876447',
  sole: '#63432f',
};
const gold = '#eac759';
const ochre = '#b68935';
type Colors = typeof nearColors;
type Leg = ReturnType<typeof walkingLeg>;
type Context = CanvasRenderingContext2D;

// All SVG strings are static. Parse lazily so the idle pose also works
// without Path2D. The moving waist contour uses canvas commands instead.
const paths = new Map<string, Path2D>();
function path(d: string) {
  let p = paths.get(d);
  if (!p) {
    p = new Path2D(d);
    paths.set(d, p);
  }
  return p;
}

function line(ctx: Context, d: string, color = ink, width = 1.2) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(path(d));
}

// Ink first, then paint up to the contour, keeping fine details readable
// when the entire figure is reduced to 104 px.
function cel(ctx: Context, d: string, color: string, outline = 0) {
  if (outline) line(ctx, d, ink, outline);
  ctx.fillStyle = color;
  ctx.fill(path(d));
}

// Rotate the sole about the planted heel or toe. Express the shin in
// that same space so the ankle can flex without stretching either bone.
function lowerLeg(ctx: Context, leg: Leg, c: Colors) {
  const { kneeX, kneeY, ankleX, ankleY, pivot, pitch } = leg;
  ctx.save();
  ctx.translate(ankleX + pivot, ankleY + soleDepth);
  ctx.rotate(pitch);
  ctx.translate(-pivot, -soleDepth);
  const x = pivot * (1 - Math.cos(pitch)) - soleDepth * Math.sin(pitch);
  const y = soleDepth * (1 - Math.cos(pitch)) + pivot * Math.sin(pitch);
  const angle = Math.atan2(kneeX - ankleX, ankleY - kneeY) - pitch;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const shin = (u: number, v: number): [number, number] => {
    const length = (v * shinLength) / 42;
    return [x + u * cos - length * sin, y + u * sin + length * cos];
  };

  cel(ctx, 'M-7 5 Q-5 4 2 5 L17 5 Q22 5 21 8 Q21 9 18 9 H-6 Q-8 9 -7 5Z', c.sole, 2);
  cel(ctx, 'M-6 5 Q6 6 20 5 Q21 7 17 7 L-6 7Z', c.leather);
  ctx.beginPath();
  ctx.moveTo(-5, 2);
  ctx.quadraticCurveTo(-7, 6, -3, 6);
  ctx.lineTo(17, 6);
  ctx.quadraticCurveTo(21, 5, 18, 3);
  ctx.quadraticCurveTo(16, 2, 12, 2);
  ctx.bezierCurveTo(8, 1, ...shin(3, 0), ...shin(3, -4));
  ctx.bezierCurveTo(...shin(3, -11), ...shin(5, -23), ...shin(5, -36));
  ctx.quadraticCurveTo(...shin(7, -40), ...shin(5, -46));
  ctx.lineTo(...shin(-6, -46));
  ctx.quadraticCurveTo(...shin(-4, -35), ...shin(-6, -28));
  ctx.bezierCurveTo(...shin(-8, -19), ...shin(-2, -10), ...shin(-3, -4));
  ctx.quadraticCurveTo(...shin(-3, -1), -5, 2);
  ctx.closePath();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.fillStyle = c.skin;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(1, shinLength / 42);
  cel(
    ctx,
    'M-6 3 L-9 -46 L6 -45 L6 -38 Q0 -40 -2 -34 L-4 -35 Q-2 -31 -4 -27 C-6 -18 1 -10 -3 0Z',
    c.tan
  );
  cel(ctx, 'M2 -36 Q1 -33 4 -32 Q1 -32 0 -34Z M-2 -4 L-1 -1 L-3 -2Z', c.tan);
  ctx.restore();
  cel(ctx, 'M-5 2 Q-3 5 4 4 L18 5 Q10 7 -4 6 Q-6 5 -5 2', c.tan);
  line(ctx, 'M-5 2 L0 4 M3 6 Q7 -3 12 1 L14 5', '#493629', 2.4);
  line(ctx, 'M5 4 Q8 0 11 0 M16 3 L16 4', c.leather, 0.9);
  ctx.restore();
}

function shorts(ctx: Context, leg: Leg, c: Colors) {
  const near = c === nearColors;
  const angle = Math.atan2(leg.hipX - leg.kneeX, leg.kneeY - leg.hipY);
  ctx.save();
  ctx.translate(leg.hipX, leg.hipY);
  // The waist stays level. Only the lower end of each curved side seam
  // follows the thigh, with the near panel spanning the entire seat.
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const point = (x: number, y: number): [number, number] => [x * cos - y * sin, x * sin + y * cos];
  ctx.beginPath();
  const waist = centerX - leg.hipX;
  ctx.moveTo(waist + (near ? -10 : -8), -8);
  ctx.bezierCurveTo(waist + (near ? -15 : -10), 6, ...point(-8, 13), ...point(-9, 32));
  ctx.lineTo(...point(9, 32));
  ctx.bezierCurveTo(...point(9, 13), waist + 13, 5, waist + (near ? 13 : 10), -8);
  ctx.closePath();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.fillStyle = c.blue;
  ctx.fill();
  const alignCuff = () => {
    ctx.rotate(angle);
    ctx.scale(0.9, 1);
    ctx.translate(0, thighLength - 33);
  };
  ctx.save();
  ctx.clip();
  alignCuff();
  cel(
    ctx,
    'M-14 -6 L-6 2 Q-12 7 -3 10 L-7 9 Q-6 12 1 14 L-6 13 L-8 24 Q-4 27 7 26 L9 19 L12 29 H-15Z M6 12 Q10 7 23 4 L22 17 L8 19 L8 13 L1 17Z',
    c.indigo
  );
  line(ctx, 'M-6 15 Q-6 20 -7 24 M-6 6 Q-2 8 2 7', c.indigo, 0.9);
  ctx.restore();

  alignCuff();
  cel(
    ctx,
    'M-11 27 Q-10 24 -7 25 Q-4 24 -2 25 Q3 24 6 25 Q11 24 11 27 Q13 29 11 31 Q11 34 7 33 Q4 34 1 33 Q-3 34 -6 33 Q-10 34 -11 31 Q-13 29 -11 27Z',
    c.fleece,
    2.2
  );
  cel(
    ctx,
    'M-10 26 Q-7 25 -7 29 L-5 28 Q-5 32 4 31 L9 32 Q6 34 1 33 Q-4 34 -6 33 Q-11 34 -11 30 Q-13 29 -10 26',
    c.grey
  );
  ctx.restore();
}

function arm(ctx: Context, phase: number, c: Colors) {
  const { swing, bend } = walkingArm(phase);
  ctx.save();
  ctx.rotate(swing);
  ctx.scale(0.88, 1);
  ctx.save();
  ctx.translate(0, 24);
  ctx.rotate(-bend);
  // Keep the wrist narrow and leave space between thumb and fingertips.
  cel(
    ctx,
    'M-5 -4 C-7 5 -4 10 -3 22 Q-5 26 -4 30 L-2 34 Q0 36 1 34 Q4 36 4 33 L2 29 L2 27 Q5 32 6 29 L5 25 L3 22 C3 16 8 7 5 -4Z',
    c.skin,
    2.3
  );
  cel(
    ctx,
    'M-5 -3 C-7 5 -4 10 -3 22 Q-5 26 -4 30 L-2 34 Q0 36 1 34 L3 34 Q-1 31 -1 26 L-2 23 Q-1 16 -3 8 L-2 5 Q0 3 5 4 L5 -3Z',
    c.tan
  );
  line(ctx, 'M-2 30 L1 34 M0 29 L3 33 M2 27 L1 26', '#a3674e', 1);
  ctx.restore();

  // Leave the inside of the near shoulder open against the matching
  // cardigan fill. Only the far shoulder needs a full outline.
  const sleeve =
    'M8 2 Q9 5 8 8 L7 13 Q9 14 7 19 L7 23 L-7 24 L-8 14 Q-10 12 -8 10 C-9 4 -10 -5 -4 -7 Q-2 -8 0 -8';
  const cap = sleeve + ' Q8 -8 8 2Z';
  line(ctx, c === nearColors ? sleeve : cap, ink, 2.4);
  cel(ctx, cap, c.red);
  cel(
    ctx,
    'M-7 -4 Q-6 5 -4 10 L-1 13 L-7 11 L-3 15 L-6 16 Q-1 19 6 16 L7 22 H-7 L-8 14 L-7 13 Q-10 11 -8 10Z M8 7 L7 13 L2 16Z',
    c.wine
  );
  cel(ctx, 'M-8 18 Q-3 20 7 18 Q10 18 8 22 Q10 25 5 25 Q-2 27 -8 24 L-9 21Z', c.red, 2);
  cel(ctx, 'M-8 19 L-5 20 L-4 23 Q2 25 8 22 Q9 25 4 25 Q-4 26 -8 24Z', c.wine);
  line(ctx, 'M-4 -5 Q-1 -7 3 -5 M0 21 L5 20', '#de5445', 1.2);
  ctx.restore();
}

function sashTail(ctx: Context, phase: number) {
  ctx.save();
  ctx.translate(-12, -6);
  ctx.rotate(0.18 + 0.12 * Math.sin(tau * phase - 0.8));
  cel(ctx, 'M0 -3 C-13 4 -5 18 -22 27 L-17 27 L-18 31 Q-2 27 2 7 L6 2Z', gold, 2.2);
  cel(ctx, 'M0 -2 Q-4 19 -17 27 Q-6 24 -2 14 Q-4 23 -12 29 Q-2 25 3 7 L4 2Z', ochre);
  ctx.restore();
}

function torso(ctx: Context, wave: number) {
  const { skin, tan, red, wine } = nearColors;
  // Far placket and its folded hem sit behind the chest.
  cel(ctx, 'M5 -50 Q16 -46 19 -43 Q22 -40 20 -35 L20 -32 Q17 -21 22 -6 L16 -8 L10 -6Z', red, 2.4);
  cel(ctx, 'M9 -46 Q18 -43 17 -34 L20 -38 Q16 -29 20 -26 L17 -27 L21 -8 L12 -13Z', wine);
  cel(
    ctx,
    'M-3 -60 L7 -59 Q6 -51 9 -49 Q16 -44 15 -36 Q17 -32 14 -25 L13 -6 L-12 -6 L-14 -40 L-5 -48Z',
    skin,
    2.3
  );
  cel(
    ctx,
    'M-3 -59 L7 -58 L7 -51 Q0 -52 -4 -56Z M-9 -47 Q2 -36 -2 -29 L2 -30 Q-1 -27 0 -23 L-3 -24 L-4 -11 L-13 -8Z M14 -37 L15 -31 L12 -25 L13 -12 L10 -13Z',
    tan
  );
  line(
    ctx,
    'M1 -43 L7 -41 M10 -41 L12 -43 M8 -39 L8 -34 M6 -24 L8 -25 L10 -24 M5 -19 L8 -20 L10 -19 M8 -17 L8 -15',
    tan,
    1.15
  );
  cel(
    ctx,
    'M0 -38 L5 -35 L8 -33 L13 -37 L12 -33 L10 -31 L13 -26 L9 -28 L7 -29 L0 -25 L2 -29 L5 -31 L2 -34Z',
    '#cf8973'
  );
  line(ctx, 'M1 -37 L7 -32 L13 -36 M1 -26 L7 -30 L12 -27', '#a86b5a', 0.85);

  ctx.save();
  ctx.translate(0, -4);
  ctx.scale(1, 0.8);
  cel(
    ctx,
    'M-15 -14 Q-3 -10 13 -14 Q16 -12 15 -8 Q17 -6 15 -4 Q17 -2 14 0 Q-1 3 -15 -1 L-17 -5Z',
    gold,
    2.4
  );
  cel(
    ctx,
    'M-16 -13 Q-5 -7 11 -12 Q4 -8 -8 -8 Q1 -5 15 -9 Q9 -5 -4 -4 Q4 -1 15 -5 Q10 1 -14 -1Z',
    ochre
  );
  line(ctx, 'M-5 -2 Q4 0 12 -3', gold, 1.3);
  ctx.restore();

  // Small counter-rotation opens the cardigan as the shoulder moves back.
  ctx.save();
  ctx.translate(-2, -49);
  ctx.rotate(0.035 * wave);
  cel(
    ctx,
    'M-2 -1 Q-3 3 1 7 Q6 15 2 27 Q1 37 -5 44 L-11 42 L-17 44 L-21 41 Q-14 31 -16 20 L-18 11 Q-18 6 -13 5 Q-6 3 -2 -1Z',
    red,
    2.5
  );
  cel(
    ctx,
    'M-11 6 Q-5 10 -6 18 L-2 16 L-8 24 L-8 21 Q-15 26 -13 34 L-8 30 L-15 41 L-20 41 Q-13 31 -16 19Z M-2 27 L2 23 Q1 35 -5 43 L-9 42 Q-4 39 -2 27',
    wine
  );
  line(ctx, 'M-3 2 Q-5 6 0 10 M-13 37 L-9 34', wine, 1.4);
  ctx.restore();
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.translate(18 - i * 0.55, -37 + i * 8.4);
    cel(ctx, 'M-1.6 0 Q-1.5 -2 0 -2 Q1.6 -2 1.6 0 Q1.6 2 0 2 Q-1.6 2 -1.6 0Z', gold, 1.6);
    line(ctx, 'M-1 1 L1 1', ochre, 1);
    ctx.restore();
  }
}

function head(ctx: Context, img: HTMLImageElement, phase: number, hipRise: number) {
  ctx.save();
  // The neck absorbs most of the vertical travel. Keep the hat within
  // one sprite pixel of the idle crown as weight changes feet.
  ctx.translate(0, -58.45 + 0.75 * hipRise);
  ctx.scale(0.84, 0.84);
  ctx.rotate(-0.23 + 0.016 * Math.sin(2 * tau * phase - 0.65));
  ctx.translate(-82, -43);
  // Follow the nape, jaw and chin of frame zero, excluding the old collar.
  ctx.clip(path('M58 1 H120 V42 H101 Q97 49 92 50 Q87 49 82 44 L78 43 L77 41 H58Z'));
  ctx.drawImage(img, 58, 1, 62, 50, 58, 1, 62, 50);
  ctx.restore();
}

export function paintWalk(
  ctx: Context,
  img: HTMLImageElement,
  spec: LuffySpriteSpec,
  step: number
) {
  if (!spec.strideStepPx) return;
  const phase = (step / spec.frames) % 1;
  const scale = spec.height / spec.frameH;
  const stride = (spec.frames * spec.strideStepPx) / scale;
  const near = walkingLeg(phase, stride);
  const far = walkingLeg((phase + 0.5) % 1, stride);
  const wave = Math.cos((phase - transfer) * tau);
  const lean = 0.065 + 0.012 * wave;
  ctx.save();
  ctx.scale(scale, scale);
  // Match the two transparent rows under the idle strip's sandals.
  ctx.translate(-centerX, -groundY - soleDepth - 2);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.save();
  ctx.translate(centerX, near.hipY);
  ctx.rotate(lean);
  ctx.save();
  ctx.translate(10 + 1.5 * wave, -37);
  ctx.rotate(-lean);
  arm(ctx, phase + 0.5, farColors);
  ctx.restore();
  sashTail(ctx, phase);
  ctx.restore();

  // Project the two hip sockets a few pixels apart in the three-quarter view.
  ctx.save();
  ctx.translate(2, 0);
  lowerLeg(ctx, far, farColors);
  shorts(ctx, far, farColors);
  ctx.translate(-4, 0);
  lowerLeg(ctx, near, nearColors);
  shorts(ctx, near, nearColors);
  ctx.restore();

  ctx.translate(centerX, near.hipY);
  ctx.rotate(lean);
  ctx.save();
  ctx.scale(0.88, 1);
  torso(ctx, wave);
  ctx.restore();
  ctx.save();
  ctx.translate(-10 - 1.6 * wave, -37);
  ctx.rotate(-lean);
  arm(ctx, phase, nearColors);
  ctx.restore();
  head(ctx, img, phase, lowHipY - near.hipY);
  ctx.restore();
}

export { paintWalk as paintRun, walkingLeg as runningLeg };
