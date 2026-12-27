import type { punchMotion } from './luffyPunch';
import type { LuffySpriteKey, LuffySpriteSpec } from './luffySprites';

type Strike = NonNullable<ReturnType<typeof punchMotion>>;
interface Point {
  x: number;
  y: number;
}
export interface BodyPose {
  hip: number;
  crouch: number;
  spine: number;
  neck: number;
  shoulder: number;
  elbow: number;
  knee: number;
  lift: number;
}

const unit = (x: number) => Math.max(0, Math.min(1, x));
function ramp(x: number, a: number, b: number) {
  const u = unit((x - a) / (b - a));
  return u * u * (3 - 2 * u);
}
const tau = Math.PI * 2;

// Hips lead the shoulder. The head and trailing arm follow through after contact.
// Angles are radians, translations are in the pet's 78-unit coordinate space.
export function strikePose(t: number, motion: Strike): BodyPose {
  const { rig, cycle, windup, impact, reach, active } = motion;
  if (motion.frozen) t = rig.hit;
  const load = windup * (1 - 0.06 * Math.cos(t * tau * 4));
  const phase = cycle - Math.floor(cycle);
  const drive = rig.beats
    ? reach
    : ramp(t, rig.start - 0.06, rig.hit - 0.03) * (1 - ramp(t, rig.hit + 0.04, 0.83));
  const follow = rig.beats
    ? reach
    : ramp(t, rig.start, rig.hit) * (1 - ramp(t, rig.hit + 0.08, 0.86));
  const kick =
    !motion.frozen && active && impact > 0 && impact < 1
      ? Math.sin(impact * tau) * (1 - impact) ** 2
      : 0;
  const lag =
    rig.beats && active
      ? Math.sin(phase * tau) * ramp(cycle, 0, 0.4) * (1 - ramp(cycle, rig.beats - 0.4, rig.beats))
      : 0;
  const settle = Math.sin(
    Math.PI * unit((t - (rig.beats ? 0.88 : 0.84)) / (rig.beats ? 0.12 : 0.16))
  );
  return {
    hip: 4 * drive - 3 * load - 1.8 * settle,
    crouch: (rig.slam ? -3 : 7) * load + (rig.slam ? 5 : -2) * drive + 3 * settle + 2 * kick,
    spine: -0.14 * load + (rig.slam ? 0.23 : 0.14) * follow - 0.085 * kick - 0.05 * settle,
    neck: 0.1 * load - 0.12 * follow + 0.12 * kick - 0.055 * lag,
    shoulder: (rig.twin ? 6 : 4) * reach - 2.6 * load - 2 * kick,
    elbow: 0.28 * load - 0.24 * reach + 0.12 * lag,
    knee: 3.5 * load + 2.5 * settle - 2 * drive,
    lift: (rig.slam ? 8 : 3) * follow,
  };
}

export function actionPose(key: LuffySpriteKey, t: number, step: number): BodyPose | undefined {
  const pose = { hip: 0, crouch: 0, spine: 0, neck: 0, shoulder: 0, elbow: 0, knee: 0, lift: 0 };
  const wave = Math.sin(tau * step);
  const pulse = Math.sin(t * Math.PI);
  switch (key) {
    case 'f1-idle':
    case 'f2-idle':
    case 'f3-idle': {
      const breath = Math.sin(step * 2.6);
      pose.hip = breath * 0.95;
      pose.spine = 0.028 * breath;
      pose.neck = 0.052 * Math.sin(step * 2.6 - 1.2);
      pose.elbow = 0.07 * Math.sin(step * 2.6 - 0.6);
      if (key === 'f2-idle') {
        const hop = Math.cos(step * tau * 1.7);
        pose.crouch = 4 * hop;
        pose.elbow = 0.28 * hop;
        pose.knee = 2.8 * hop;
        pose.shoulder = 2 * hop;
      } else if (key === 'f3-idle') {
        pose.elbow = 0.18 * Math.sin(step * 3.6);
        pose.knee = 2 * Math.cos(step * 3.6);
        pose.lift = 2 * wave;
      }
      return pose;
    }
    case 'f1-run':
    case 'f2-bound':
    case 'f3-run':
      pose.hip = 1.5 * wave;
      pose.crouch = 2.4 * Math.cos(tau * step * 2);
      pose.spine = 0.06 * wave;
      pose.neck = 0.085 * Math.sin(tau * step - 1.2);
      pose.elbow = 0.22 * Math.cos(tau * step);
      pose.knee = 3 * wave;
      pose.lift = 3 * (1 - Math.cos(tau * step));
      return pose;
    case 'f1-g2-steam': {
      const press = Math.sin(Math.PI * unit((t - 0.14) / 0.63));
      const pump = Math.sin(5 * tau * t) * press;
      pose.crouch = 5 * pump + 2 * press;
      pose.spine = 0.08 * pump;
      pose.hip = -2.5 * pump;
      pose.neck = 0.14 * Math.sin(5 * tau * t - 0.85) * press;
      pose.shoulder = 3.2 * pump;
      pose.knee = 3 * pump;
      pose.elbow = -0.12 * pump;
      return pose;
    }
    case 'f1-eat-meat':
    case 'f1-g3-balloon':
    case 'f3-drums':
    case 'f3-toon-pop': {
      const beat = Math.sin(tau * t * (key === 'f1-eat-meat' ? 6 : 4)) * pulse;
      pose.neck = 0.13 * beat;
      pose.crouch = 3 * beat;
      pose.spine = 0.06 * Math.cos(t * tau * 4) * pulse;
      pose.shoulder = 3 * beat;
      pose.elbow = -0.17 * beat;
      pose.knee = 2.8 * beat;
      return pose;
    }
    case 'f3-lightning': {
      const release = ramp(t, 0.57, 0.68) * (1 - ramp(t, 0.72, 0.9));
      pose.hip = 3 * release;
      pose.crouch = 4 * release;
      pose.knee = 4 * pulse;
      pose.lift = 6 * release;
      return pose;
    }
    default:
      return;
  }
}

// Linear blend skinning around the pelvis, neck, shoulders and knees. The
// wrist uses the same coordinates as the body mesh, including during recoil.
export function bodyPoint(
  x: number,
  y: number,
  top: number,
  height: number,
  pose: BodyPose
): Point {
  const v = (y - top) / height;
  const torso = 1 - ramp(v, 0.55, 0.94);
  const upper = 1 - ramp(v, 0.48, 0.66);
  const head = 1 - ramp(v, 0.23, 0.37);
  const side = Math.sign(x);
  const arm = ramp(Math.abs(x), 12, 34) * ramp(v, 0.19, 0.38) * (1 - ramp(v, 0.5, 0.68));
  const knee = ramp(v, 0.58, 0.77) * (1 - ramp(v, 0.77, 0.97));
  const heel = x < 0 ? ramp(v, 0.78, 0.99) : 0;
  const angle = pose.spine * upper;
  const offset = (v - 0.57) * height;
  const leanX = x * (Math.cos(angle) - 1) - offset * Math.sin(angle);
  // Clamp moment arms to anatomy. Wide frames also contain steam and
  // speed marks, which must not fold the last column over the elbow.
  const shoulderX = side * Math.min(Math.abs(x), 32);
  const leanY = shoulderX * Math.sin(angle) + offset * (Math.cos(angle) - 1);
  const neck = pose.neck * head;
  const elbow = pose.elbow * arm * side;
  return {
    x:
      x +
      pose.hip * torso +
      leanX -
      neck * (v - 0.31) * height +
      pose.shoulder * side * arm -
      elbow * (v - 0.35) * height +
      side * pose.knee * knee,
    y:
      y +
      pose.crouch * torso +
      leanY +
      neck * side * Math.min(20, Math.abs(x)) +
      elbow * (shoulderX - side * 13) -
      pose.lift * heel,
  };
}

// Isolate the original arm once, before skinning. Otherwise a straight clip
// in screen space would slice through a turning shoulder or the front boot.
const sleeves = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
function strikeTexture(img: HTMLImageElement, spec: LuffySpriteSpec, rig: Strike['rig']) {
  const cached = sleeves.get(img);
  if (cached) return cached;
  const sheet = document.createElement('canvas');
  const { frameW: w, frameH: h } = spec;
  sheet.width = w;
  sheet.height = h;
  const ctx = sheet.getContext('2d');
  if (!ctx) return;
  const scale = h / spec.height;
  ctx.beginPath();
  ctx.rect(0, 0, rig.cut, h);
  if (rig.beats && !rig.skin) ctx.rect(rig.cut, 0, 9, 44);
  if (!rig.slam) ctx.rect(rig.cut, rig.wristY + 32 * scale, (rig.giant ? 28 : 18) * scale, h);
  ctx.clip();
  ctx.drawImage(img, rig.body * w, 0, w, h, 0, 0, w, h);
  sleeves.set(img, sheet);
  return sheet;
}

// Two triangles per cell. Extend only the clip edges by a fraction of a
// pixel so antialiasing doesn't expose hairlines between adjacent patches.
const cols = 5;
const rows = 7;
function triangle(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  offset: number,
  x: number,
  y: number,
  dx: number,
  dy: number,
  a: Point,
  b: Point,
  c: Point
) {
  const mx = (a.x + b.x + c.x) / 3;
  const my = (a.y + b.y + c.y) / 3;
  const pad = 1.095;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(mx + (a.x - mx) * pad, my + (a.y - my) * pad);
  ctx.lineTo(mx + (b.x - mx) * pad, my + (b.y - my) * pad);
  ctx.lineTo(mx + (c.x - mx) * pad, my + (c.y - my) * pad);
  ctx.closePath();
  ctx.clip();
  ctx.transform((b.x - a.x) / dx, (b.y - a.y) / dx, (c.x - a.x) / dy, (c.y - a.y) / dy, a.x, a.y);
  const sx = Math.min(0, dx) - Math.min(2, Math.max(0, Math.min(x, x + dx)));
  const sy = Math.min(0, dy) - Math.min(2, Math.max(0, Math.min(y, y + dy)));
  const w =
    Math.max(0, dx) - sx + Math.min(2, Math.max(0, Math.abs(dx) * cols - Math.max(x, x + dx)));
  const h =
    Math.max(0, dy) - sy + Math.min(2, Math.max(0, Math.abs(dy) * rows - Math.max(y, y + dy)));
  ctx.drawImage(source, offset + x + sx, y + sy, w, h, sx, sy, w, h);
  ctx.restore();
}

export function paintBody(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  spec: LuffySpriteSpec,
  frame: number,
  pose: BodyPose,
  rig?: Strike['rig']
) {
  const source = rig ? strikeTexture(img, spec, rig) : img;
  if (!source) return;
  const { frameW: w, frameH: h, height } = spec;
  const scale = height / h;
  const left = -w * (spec.anchorX ?? 0.5) * scale;
  const top = -height + (spec.floorOffset ?? 0);
  const offset = rig ? 0 : frame * w;

  const dx = w / cols;
  const dy = h / rows;
  const previous: Point[] = [];
  for (let row = 0; row <= rows; row++) {
    let aboveLeft: Point | undefined;
    for (let col = 0; col <= cols; col++) {
      const above = previous[col];
      const point = bodyPoint(left + col * dx * scale, top + row * dy * scale, top, height, pose);
      if (aboveLeft && (!rig || (col - 1) * dx < rig.cut + 32 / scale)) {
        const lowerLeft = previous[col - 1];
        triangle(
          ctx,
          source,
          offset,
          (col - 1) * dx,
          (row - 1) * dy,
          dx,
          dy,
          aboveLeft,
          above,
          lowerLeft
        );
        triangle(ctx, source, offset, col * dx, row * dy, -dx, -dy, point, lowerLeft, above);
      }
      previous[col] = point;
      aboveLeft = above;
    }
  }
}
