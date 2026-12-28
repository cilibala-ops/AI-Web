import type { LuffySpriteSpec } from './luffySprites';

// Coordinates in the original 150 × 180 strip. Feet alternate half a cycle
// apart, leaving 6% of the cycle on both feet at each transfer of weight.
const thighLength = 33;
const shinLength = 42;
const groundY = 166;
const soleDepth = 11.5;
const contact = 0.56;
const transfer = (contact - 0.5) / 2;
const tau = 2 * Math.PI;

function smooth(phase: number, from: number, to: number) {
  const t = Math.max(0, Math.min(1, (phase - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function walkingLeg(phase: number, stride: number) {
  const hipX = 75;
  // Stay tall as the free leg passes, then settle into double support.
  const rise = Math.sin((phase - transfer) * tau) ** 2;
  const hipY = groundY - 70.65 - 3.5 * (rise + 0.8 * rise ** 2 * (1 - rise));
  const start = (stride * contact) / 2;
  // Drift back at world speed throughout. During swing, recover one full
  // stride with zero added velocity at either end of the arc.
  const swing = Math.max(0, (phase - contact) / (1 - contact));
  const recovery = smooth(swing, 0, 1);
  const x = start - phase * stride + stride * recovery;
  const lift = Math.sin(Math.PI * swing) ** 2;
  const y = groundY - 8 * lift * (1.5 - 0.5 * lift);
  const flat = 0.1;
  const push = contact - 0.12;
  const heel = -0.1;
  const toe = 0.13;
  const pitch =
    phase <= contact
      ? heel * (1 - smooth(phase, 0, flat)) + toe * smooth(phase, push, contact)
      : toe + (heel - toe) * recovery + 0.06 * Math.sin(tau * swing) * Math.sin(Math.PI * swing);

  // Solve the two rigid segments on the forward-bending branch.
  const dy = y - hipY;
  const d = Math.hypot(x, dy);
  const along = (d * d + thighLength ** 2 - shinLength ** 2) / (2 * d);
  const across = Math.sqrt(Math.max(0, thighLength ** 2 - along ** 2));
  const kneeX = hipX + (x * along + dy * across) / d;
  const kneeY = hipY + (dy * along - x * across) / d;
  // The sole switches pivots while flat, then rolls back to the heel in swing.
  const roll = smooth(phase, flat, push);
  const pivot = -6 + 29 * (roll - recovery);
  return { hipX, hipY, kneeX, kneeY, ankleX: hipX + x, ankleY: y, pitch, pivot };
}

// Angles are relative to vertical. The elbow softens a little after the
// shoulder swings forward, then opens on the way back.
export function walkingArm(phase: number) {
  const angle = (phase - transfer) * tau;
  return {
    swing: 0.43 * Math.cos(angle),
    bend: 0.15 - 0.11 * Math.cos(angle - 0.04 * tau),
  };
}

// Draw the legs from frame 2 and the torso, head and jointed arms from frame 0.
const parts = {
  thigh:
    'M55 101 L80 101 L92 102 Q103 98 106 108 Q100 107 98 115 Q98 129 87 121 L62 119 Q51 116 55 101Z',
  shin: 'M97 114 Q101 103 107 110 L126 148 Q125 155 118 154 L109 138 L99 124Z',
  sandal: 'M116 151 Q120 147 124 147 L142 136 L150 147 L117 170Z',
  waist:
    'M35 76 L59 62 Q54 41 78 44 L91 49 Q101 49 96 69 L94 78 L102 99 L88 99 Q86 109 75 109 Q55 111 54 104 L52 114 L24 114 L26 95 L42 94Z',
  head: 'M51 0 H130 V45 L116 46 L94 50 L78 46 L75 41 L55 41Z',
  sleeve: 'M33 50 L54 44 C74 38 77 62 62 62 L37 61Z',
  forearm: 'M10 58 L36 51 Q46 51 43 59 L32 92 H10Z',
};
const paths = new Map<string, Path2D>();

export function paintWalk(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  spec: LuffySpriteSpec,
  step: number
) {
  const phase = (step / spec.frames) % 1;
  const scale = spec.height / spec.frameH;
  if (!spec.strideStepPx) return;
  const stride = (spec.frames * spec.strideStepPx) / scale;
  const near = walkingLeg(phase, stride);
  const far = walkingLeg((phase + 0.5) % 1, stride);
  const wave = Math.cos((phase - transfer) * tau);
  const part = (
    name: keyof typeof parts,
    frame: number,
    x: number,
    y: number,
    px: number,
    py: number,
    rotation: number
  ) => {
    let path = paths.get(name);
    if (!path) {
      path = new Path2D(parts[name]);
      paths.set(name, path);
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.translate(-px, -py);
    ctx.clip(path);
    ctx.drawImage(
      img,
      frame * spec.frameW,
      0,
      spec.frameW,
      spec.frameH,
      0,
      0,
      spec.frameW,
      spec.frameH
    );
    ctx.restore();
  };
  const leg = ({
    hipX,
    hipY,
    kneeX,
    kneeY,
    ankleX,
    ankleY,
    pitch,
    pivot,
  }: ReturnType<typeof walkingLeg>) => {
    const thigh = Math.atan2(kneeY - hipY, kneeX - hipX);
    const shin = Math.atan2(ankleY - kneeY, ankleX - kneeX);
    part('shin', 2, kneeX, kneeY, 100, 114, shin - Math.atan2(37, 21));
    ctx.save();
    ctx.translate(ankleX + pivot, ankleY + soleDepth);
    ctx.rotate(pitch);
    part('sandal', 2, -pivot, -soleDepth, 121, 151, 0.65);
    ctx.restore();
    part('thigh', 2, hipX, hipY, 67, 109, thigh - Math.atan2(5, 33));
  };
  const lean = -0.12 + 0.015 * wave;
  const torso = () => {
    ctx.translate(near.hipX, near.hipY);
    // Remove the forward lean baked into the source drawing.
    ctx.rotate(lean);
    ctx.translate(-68, -104);
  };
  const arm = (shoulderX: number, armPhase: number) => {
    ctx.save();
    ctx.translate(shoulderX, 54);
    ctx.scale(1.08, 1.08);
    const { swing, bend } = walkingArm(armPhase);
    const upper = swing - lean;
    // The sleeve runs 24 px left and 2 px down to the elbow in frame 0.
    const angle = upper - Math.atan2(24, 2);
    const elbowX = -24 * Math.cos(angle) - 2 * Math.sin(angle);
    const elbowY = -24 * Math.sin(angle) + 2 * Math.cos(angle);
    part('forearm', 0, elbowX, elbowY, 39, 55, upper - bend - Math.atan2(15, 28));
    part('sleeve', 0, 0, 0, 63, 53, angle);
    ctx.restore();
  };

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-near.hipX, -groundY - soleDepth);
  ctx.save();
  torso();
  arm(85 + 2 * wave, phase + 0.5);
  ctx.restore();
  leg(far);
  leg(near);
  torso();
  part('waist', 0, 68, 104, 68, 104, 0);
  const nod = 0.018 * Math.sin((phase - transfer) * 2 * tau - 0.65);
  part('head', 0, 82, 45, 82, 45, nod - 0.015 * wave);
  arm(66 - 2 * wave, phase);
  ctx.restore();
}

export { paintWalk as paintRun, walkingLeg as runningLeg };
