import type { LuffySpriteSpec } from './luffySprites';

// Joint coordinates refer to the 150 x 180 run sheet. The support foot moves
// opposite the actor at exactly the actor's speed. The other foot follows
// two cubic arcs, first kicking up, then reaching for the next contact.
const thighLength = 33;
const shinLength = 42;
const contact = 0.34;
const cubic = (a: number, b: number, c: number, d: number, t: number) =>
  a * (1 - t) ** 3 + 3 * b * t * (1 - t) ** 2 + 3 * c * t * t * (1 - t) + d * t ** 3;

export function runningLeg(phase: number, stride: number) {
  const hipX = 68;
  const hipY = 103 + 4.8 * Math.cos((phase - 0.16) * 4 * Math.PI);
  let x: number;
  let y: number;
  let pitch: number;
  const start = stride * 0.13;
  const push = start - contact * stride;
  if (phase < contact) {
    x = start - phase * stride;
    y = 166;
    pitch = 0;
  } else if (phase < 0.64) {
    const t = (phase - contact) / 0.3;
    x = cubic(push, push - stride * 0.1, -54, -26, t);
    y = cubic(166, 166, 118, 121, t);
    pitch = 1.12 * Math.sin(t * Math.PI * 0.7);
  } else {
    const t = (phase - 0.64) / 0.36;
    x = cubic(-26, 9, start + stride * 0.12, start, t);
    y = cubic(121, 125, 166, 166, t);
    pitch = cubic(1.12 * Math.sin(Math.PI * 0.7), 0.4, -0.48, 0, t);
  }
  const dy = y - hipY;
  const d = Math.hypot(x, dy);
  const along = (d * d + thighLength ** 2 - shinLength ** 2) / (2 * d);
  const across = Math.sqrt(Math.max(0, thighLength ** 2 - along ** 2));
  const kneeX = hipX + (x * along + dy * across) / d;
  const kneeY = hipY + (dy * along - x * across) / d;
  return { hipX, hipY, kneeX, kneeY, ankleX: hipX + x, ankleY: y, pitch };
}

// Separate layers preserve occlusion when the two legs pass each other.
// The shorts, shin and sandal come from drawing 2, the upper body from 0.
const parts = {
  thigh: 'M53 100 L74 100 L92 102 Q107 98 107 113 L98 126 L81 121 L62 118 L53 110Z',
  shin: 'M93 112 Q102 103 108 112 L124 146 L122 155 L117 156 L109 138 L99 125 L94 120Z',
  sandal: 'M114 148 L120 144 L126 145 L142 137 L149 147 L118 166Z',
  waist:
    'M39 76 L60 62 L60 51 L75 44 L91 51 L100 58 L95 76 L102 100 L86 100 L84 105 L55 105 L50 114 L17 114 L22 95 L42 94Z',
  head: 'M51 0 H130 V45 L116 46 L102 51 L75 47 L55 42Z',
  nearArm: 'M13 47 L55 45 Q72 45 68 57 L59 63 L47 67 L34 92 H10Z',
};
const paths = new Map<string, Path2D>();

export function paintRun(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  spec: LuffySpriteSpec,
  step: number
) {
  const phase = (step / spec.frames) % 1;
  const scale = spec.height / spec.frameH;
  const stride = (spec.frames * (spec.strideStepPx ?? 9.5)) / scale;
  const near = runningLeg(phase, stride);
  const far = runningLeg((phase + 0.5) % 1, stride);
  const wave = Math.cos((phase - 0.04) * Math.PI * 2);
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
  }: ReturnType<typeof runningLeg>) => {
    const thigh = Math.atan2(kneeY - hipY, kneeX - hipX);
    const shin = Math.atan2(ankleY - kneeY, ankleX - kneeX);
    part('sandal', 2, ankleX, ankleY, 121, 151, pitch + 0.6);
    part('shin', 2, kneeX, kneeY, 100, 114, shin - Math.atan2(37, 21));
    part('thigh', 2, hipX, hipY, 67, 109, thigh - Math.atan2(5, 33));
  };
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-75, -180);
  ctx.save();
  ctx.translate(68, near.hipY);
  ctx.rotate(0.05 * wave);
  ctx.translate(-68, -104);
  part('nearArm', 0, 80 + 8 * wave, 59, 62, 54, -1.15 - 1.44 * wave);
  ctx.restore();
  leg(far);
  leg(near);
  ctx.translate(68, near.hipY);
  ctx.rotate(0.05 * wave);
  ctx.translate(-68, -104);
  part('waist', 0, 68, 104, 68, 104, 0);
  part('head', 0, 82, 45, 82, 45, 0.066 * Math.sin(phase * 4 * Math.PI - 0.9) - 0.04 * wave);
  part('nearArm', 0, 62, 54, 62, 54, -1.16 + 1.32 * wave);
  ctx.restore();
}
