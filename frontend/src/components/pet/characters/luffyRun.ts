import type { LuffySpriteSpec } from './luffySprites';

// Coordinates in the original 150 × 180 strip. Feet alternate half a cycle
// apart, leaving 6% of the cycle on both feet at each transfer of weight.
const thighLength = 33;
const shinLength = 42;
const groundY = 166;
const soleDepth = 11;
const contact = 0.56;
const transfer = (contact - 0.5) / 2;
const tau = 2 * Math.PI;

function smooth(phase: number, from: number, to: number) {
  const t = Math.max(0, Math.min(1, (phase - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function walkingLeg(phase: number, stride: number) {
  const hipX = 75;
  const hipY = 96.7 + 1.7 * Math.cos((phase - transfer) * 2 * tau);
  const start = (stride * contact) / 2;
  // Drift back at world speed throughout. During swing, recover one full
  // stride with zero added velocity at either end of the arc.
  const swing = Math.max(0, (phase - contact) / (1 - contact));
  const recovery = smooth(swing, 0, 1);
  const x = start - phase * stride + stride * recovery;
  const y = groundY - 11 * Math.sin(Math.PI * swing) ** 2;
  const flat = 0.1;
  const push = contact - 0.12;
  const heel = -0.14;
  const toe = 0.16;
  const pitch =
    phase <= contact
      ? heel * (1 - smooth(phase, 0, flat)) + toe * smooth(phase, push, contact)
      : toe + (heel - toe) * recovery + 0.21 * Math.sin(tau * swing) * Math.sin(Math.PI * swing);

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

// Draw the legs from frame 2 and the torso, head and jointed arms from frame 0.
const parts = {
  thigh:
    'M55 100 L79 100 L92 102 Q103 98 106 108 Q109 114 103 119 Q97 126 87 121 L62 119 Q51 116 55 100Z',
  shin: 'M95 115 Q101 103 107 110 L125 147 Q125 154 118 153 L109 138 L99 125Z',
  sandal: 'M116 150 Q119 145 124 147 L142 136 L150 147 L117 170Z',
  waist:
    'M35 76 L59 62 Q54 41 78 44 L91 49 Q101 49 96 69 L94 78 L102 99 L88 99 Q86 110 74 109 L56 107 L50 114 L24 114 L26 95 L42 94Z',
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
  const stride = (spec.frames * (spec.strideStepPx ?? 10)) / scale;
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
    part('sandal', 2, -pivot, -soleDepth, 121, 151, 0.6);
    ctx.restore();
    part('thigh', 2, hipX, hipY, 67, 109, thigh - Math.atan2(5, 33));
  };
  const torso = () => {
    ctx.translate(near.hipX, near.hipY);
    // Remove the forward lean baked into the source drawing.
    ctx.rotate(-0.24 + 0.022 * wave);
    ctx.translate(-68, -104);
  };
  const arm = (shoulderX: number, side: number) => {
    const angle = -1.31 + side * 0.42 * wave;
    const elbowX = shoulderX - 24 * Math.cos(angle) - 2 * Math.sin(angle);
    const elbowY = 54 - 24 * Math.sin(angle) + 2 * Math.cos(angle);
    const follow = Math.cos((phase - transfer - 0.035) * tau);
    part('forearm', 0, elbowX, elbowY, 39, 55, -0.61 + side * 0.46 * follow);
    part('sleeve', 0, shoulderX, 54, 63, 53, angle);
  };

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-near.hipX, -groundY - soleDepth);
  ctx.save();
  torso();
  arm(93 + 2 * wave, -1);
  ctx.restore();
  leg(far);
  leg(near);
  torso();
  part('waist', 0, 68, 104, 68, 104, 0);
  const nod = 0.025 * Math.sin((phase - transfer) * 2 * tau - 0.65);
  part('head', 0, 82, 45, 82, 45, nod - 0.015 * wave);
  arm(65 - 2 * wave, 1);
  ctx.restore();
}

export { paintWalk as paintRun, walkingLeg as runningLeg };
