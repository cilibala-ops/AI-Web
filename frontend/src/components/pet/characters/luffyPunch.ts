import { type BodyPose, bodyPoint, paintBody } from './luffyBody';
import type { LuffySpriteKey, LuffySpriteSpec } from './luffySprites';

// Sheet measurements are in source pixels, before scale, mirror and body tilt.
// Keep the original sleeve, then articulate the wrist and knuckles independently.
interface Rig {
  body: number;
  cut: number;
  wristY: number;
  hand: [frame: number, x: number, y: number, width: number, height: number];
  size: number;
  reach: number;
  start: number;
  hit: number;
  beats?: number;
  twin?: boolean;
  bend?: boolean;
  slam?: boolean;
  skin?: boolean;
  giant?: boolean;
}

const rigs: Partial<Record<LuffySpriteKey, Rig>> = {
  'f1-g2-jet-pistol': {
    body: 1,
    cut: 105,
    wristY: 54,
    hand: [1, 146, 47, 21, 19],
    size: 21,
    reach: 186,
    start: 0.13,
    hit: 0.18,
    beats: 9,
    skin: true,
  },
  'f1-g3-gigant-pistol': {
    body: 3,
    cut: 120,
    wristY: 63,
    hand: [3, 153, 51, 47, 45],
    size: 64,
    reach: 215,
    start: 0.43,
    hit: 0.55,
    giant: true,
  },
  'f2-kong-gun': {
    body: 3,
    cut: 99,
    wristY: 57,
    hand: [3, 138, 45, 31, 28],
    size: 43,
    reach: 233,
    start: 0.34,
    hit: 0.44,
  },
  'f2-kong-organ': {
    body: 1,
    cut: 90,
    wristY: 60,
    hand: [1, 127, 48, 26, 24],
    size: 30,
    reach: 201,
    start: 0.15,
    hit: 0.2,
    beats: 7,
  },
  'f2-culverin': {
    body: 1,
    cut: 110,
    wristY: 65,
    hand: [1, 148, 55, 26, 24],
    size: 29,
    reach: 232,
    start: 0.18,
    hit: 0.56,
    bend: true,
  },
  'f2-leo-bazooka': {
    body: 2,
    cut: 95,
    wristY: 58,
    hand: [2, 117, 30, 27, 28],
    size: 36,
    reach: 222,
    start: 0.34,
    hit: 0.45,
    twin: true,
  },
  'f3-bajrang': {
    body: 3,
    cut: 91,
    wristY: 82,
    hand: [4, 87, 89, 54, 53],
    size: 84,
    reach: 163,
    start: 0.39,
    hit: 0.61,
    slam: true,
  },
};

const unit = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => unit(x) ** 2 * (3 - 2 * unit(x));

export function punchMotion(key: LuffySpriteKey, t: number) {
  const rig = rigs[key];
  if (!rig) return;
  const { start, hit, beats } = rig;
  const release = beats ? 0.88 : 0.84;
  const windup = ease(t / start) * (1 - ease((t - start) / (hit - start)));
  const active = t >= start && t < release;
  const cycle = ((t - start) / (release - start)) * (beats ?? 1);
  const phase = cycle - Math.floor(cycle);
  const hold = rig.slam ? 0.055 : 0.07;
  // Stop the body for 50–65 ms on heavy hits, while ink and air keep moving.
  const stop = beats ? 0 : rig.slam ? 0.023 : 0.021;
  const age = t - hit;
  const frozen = !beats && age >= 0 && age < stop;
  const shake =
    beats || age < stop || age >= 0.105
      ? 0
      : Math.sin((age - stop) * 175) *
        (1 - unit((age - stop) / 0.084)) ** 2 *
        (rig.slam ? 4.6 : 2.7);
  const extension = beats
    ? ease(phase / 0.38) * (1 - ease((phase - 0.46) / 0.54))
    : ease((t - start) / (hit - start)) * (1 - ease((t - hit - hold) / (release - hit - hold)));
  // Bajrang hangs overhead before the drop. On release it pulls straight
  // into the shoulder instead of replaying the entire overhead swing.
  const reach = active ? (rig.slam && t < hit ? extension ** 2 : extension) : 0;
  const returning = t > hit + hold;
  const impact = beats ? (phase - 0.38) / 0.58 : (t - hit) / 0.19;
  const recoil =
    active && impact > 0 && impact < 1 && !frozen
      ? Math.sin(impact * Math.PI * 2) * (1 - impact)
      : 0;
  return { rig, active, windup, reach, impact, recoil, cycle, returning, frozen, shake, time: t };
}

type Motion = NonNullable<ReturnType<typeof punchMotion>>;
type Point = [number, number];

export function armPath(
  rig: Rig,
  x: number,
  y: number,
  span: number,
  extension: number,
  lane: number,
  returning = false
): Point[] {
  const end = Math.max(x + 12, Math.min(span - rig.size * 0.6, rig.reach));
  const atRest = Math.min(end, x + rig.size * 0.8);
  const travel = Math.max(0, end - atRest);
  if (rig.bend) {
    // Trace each corner in order. Retraction traverses the same path backwards.
    const path: Point[] = [[x, y]];
    const before = Math.min(1, extension * 2.5);
    const up = unit((extension - 0.4) / 0.26);
    const after = unit((extension - 0.66) / 0.34);
    const corner = atRest + travel * 0.44;
    path.push([atRest + travel * 0.44 * before, y]);
    if (up > 0) path.push([corner - 13 * up, y - 50 * up]);
    if (after > 0) path.push([corner - 13 + (end - corner + 13) * after, y - 50]);
    return path;
  }
  if (rig.slam) {
    // Sweep the fist over the shoulder, then drive down into the ground.
    if (returning)
      return [
        [x, y],
        [x + 22 + (end - x - 22) * extension, y + 36 * extension],
      ];
    const swing = Math.sin(Math.PI * extension);
    return [
      [x, y],
      [
        x + 28 + (end - x - 28) * extension + Math.min(18, (end - x) * 0.16) * swing,
        y - 75 + 111 * extension - 31 * swing,
      ],
    ];
  }
  const dy = rig.twin ? lane * 17 : rig.beats ? lane * 28 : -6;
  return [
    [x, y + (rig.twin ? lane * 6 : 0)],
    [atRest + travel * extension, y + dy * extension],
  ];
}

export interface Ink {
  rim: string;
  gold: string;
  dark: string;
  light: string;
  skin: string;
  skinHi: string;
  shadow: string;
  haki: string;
  edge: string;
}

export function readInk(canvas: HTMLCanvasElement): Ink {
  const css = getComputedStyle(canvas);
  const color = (key: string) => css.getPropertyValue('--pet-luffy-' + key).trim();
  return {
    rim: color('crimson'),
    gold: color('nika-gold'),
    dark: color('outline'),
    light: color('cloud-light'),
    skin: color('skin'),
    skinHi: color('skin-hi'),
    shadow: color('cloud-stroke'),
    haki: color('haki'),
    edge: color('haki-edge'),
  };
}

function impactBurst(ctx: CanvasRenderingContext2D, ink: Ink, r: number, p: number) {
  if (p < 0 || p >= 1) return;
  ctx.save();
  ctx.globalAlpha *= (1 - p) ** 1.5;
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = ink.dark;
  for (let i = 0; i < 13; i++) {
    ctx.rotate((Math.PI * 2) / 13);
    const inner = r * (0.35 + p);
    const outer = r * (1 + ((i * 7) % 5) * 0.32 + p * 1.35);
    ctx.fillStyle = i % 3 === 0 ? ink.rim : i % 2 ? ink.gold : ink.light;
    ctx.beginPath();
    ctx.moveTo(inner, -r * 0.13);
    ctx.lineTo(outer, 0);
    ctx.lineTo(inner, r * 0.08);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(0, 0, r * (0.36 + p), r * (1.24 + p * 1.45), -0.22, 0, 2 * Math.PI);
  ctx.strokeStyle = ink.light;
  ctx.lineWidth = 3.5 * (1 - p);
  ctx.stroke();
  ctx.restore();
}

function drawArm(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  spec: LuffySpriteSpec,
  ink: Ink,
  motion: Motion,
  points: Point[],
  extension: number
) {
  const { rig } = motion;
  const [hx, hy] = points[points.length - 1];
  const [px, py] = points[points.length - 2];
  const angle = Math.atan2(hy - py, hx - px);
  // Ease the fist around each corner instead of snapping its orientation.
  const bearing = rig.bend
    ? -1.82 * ease((extension - 0.36) / 0.09) * (1 - ease((extension - 0.62) / 0.09))
    : angle;
  const size =
    rig.size *
    (rig.slam
      ? motion.returning
        ? 0.36 + 0.64 * extension
        : 0.77 + 0.23 * extension
      : rig.giant
        ? 0.52 + 0.48 * ease(extension * 1.6)
        : 0.73 + extension * 0.27);
  const thickness = size * (rig.skin ? 0.48 : rig.twin ? 0.52 : 0.58);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Tapered speed lines sit behind the arm and follow its final tangent.
  if (extension > 0.12) {
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(angle);
    ctx.globalAlpha *= extension * 0.85;
    for (let i = 0; i < 8; i++) {
      const y = (i % 2 ? -1 : 1) * (size * 0.47 + i * 2);
      const length = Math.min(Math.hypot(hx - px, hy - py), (44 + ((i * 19) % 74)) * extension);
      ctx.fillStyle = i % 3 ? ink.light : ink.rim;
      ctx.beginPath();
      ctx.moveTo(-size * 0.36, y);
      ctx.lineTo(-length, y * 0.83);
      ctx.lineTo(-size * 0.68, y + 1.8);
      ctx.fill();
    }
    ctx.restore();
  }
  if (!rig.bend) {
    // The sleeve follows the torso. A thin elastic midsection fattens into
    // the wrist, with a moving bend and cel-shaded highlight on the return.
    const length = Math.hypot(hx - px, hy - py);
    const radius = Math.min(10, thickness * 0.48);
    const wrist = size * 0.29;
    const bow = Math.sin(Math.PI * extension) * (rig.slam ? -22 : rig.beats ? -5 : 11);
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(-2, -radius);
    ctx.bezierCurveTo(
      length * 0.36,
      bow - radius * 0.35,
      length * 0.68,
      bow - wrist * 0.28,
      length * 0.89,
      -wrist
    );
    ctx.lineTo(length, -wrist * 0.8);
    ctx.lineTo(length, wrist * 0.8);
    ctx.bezierCurveTo(
      length * 0.65,
      bow + wrist * 0.64,
      length * 0.32,
      bow + radius * 0.4,
      -2,
      radius
    );
    ctx.quadraticCurveTo(-radius - 3, 0, -2, -radius);
    ctx.fillStyle = rig.skin ? ink.skin : ink.haki;
    ctx.strokeStyle = ink.dark;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.fill();
    ctx.strokeStyle = rig.skin ? ink.skinHi : ink.rim;
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.42);
    ctx.bezierCurveTo(
      length * 0.3,
      bow - radius * 0.31,
      length * 0.64,
      bow - wrist * 0.09,
      length * 0.98,
      -wrist * 1.13
    );
    ctx.quadraticCurveTo(length * 0.75, bow + radius * 0.1, length * 0.48, bow * 0.7);
    ctx.lineTo(length * 0.6, bow * 0.8 - radius * 0.23);
    ctx.quadraticCurveTo(length * 0.3, bow, 0, -radius * 0.13);
    ctx.fillStyle = rig.skin ? ink.skinHi : ink.edge;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(length * 0.44, bow * 0.7);
    ctx.lineTo(length * 0.88, bow * 0.3 - wrist * 0.46);
    ctx.lineTo(length * 0.68, bow * 0.7 - wrist * 0.25);
    ctx.fillStyle = ink.light;
    ctx.globalAlpha *= 0.68;
    ctx.fill();
  } else {
    const line = (width: number, offset: number, color: string) => {
      ctx.beginPath();
      for (const [x, y] of points) ctx.lineTo(x, y + thickness * offset);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    line(thickness + 2.8, 0, ink.dark);
    line(thickness, 0, ink.rim);
    line(thickness * 0.84, 0.015, rig.skin ? ink.skin : ink.dark);
    ctx.globalAlpha *= rig.skin ? 0.8 : 0.48;
    line(thickness * 0.19, -0.22, rig.skin ? ink.skinHi : ink.rim);
    line(thickness * 0.065, -0.29, ink.light);
  }
  ctx.restore();

  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(rig.slam ? angle - 0.4 : bearing);
  if (rig.twin && hy > py) ctx.scale(1, -1);
  const [frame, fx, fy, w, h] = rig.hand;
  const height = (size * h) / w;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-size / 2, -height / 2, size, height, size * 0.25);
  else ctx.rect(-size / 2, -height / 2, size, height);
  ctx.clip();
  ctx.drawImage(img, frame * spec.frameW + fx, fy, w, h, -size / 2, -height / 2, size, height);
  ctx.restore();
}

export function drawPunch(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  spec: LuffySpriteSpec,
  motion: Motion,
  span: number,
  ink: Ink,
  pose: BodyPose
) {
  const { rig, cycle, reach, impact } = motion;
  const scale = spec.height / spec.frameH;
  const left = -spec.frameW * (spec.anchorX ?? 0.5) * scale;
  const top = -spec.height + (spec.floorOffset ?? 0);
  const { x, y } = bodyPoint(
    left + rig.cut * scale,
    top + rig.wristY * scale,
    top,
    spec.height,
    pose
  );
  if (rig.skin && rig.beats) drawSteam(ctx, ink, 0.16 + (cycle / rig.beats) * 0.77);
  paintBody(ctx, img, spec, rig.body, pose, rig);
  const laneAt = (beat: number) => Math.sin(beat * 2.4);
  const mainLane = rig.beats ? laneAt(Math.floor(cycle)) : 1;
  const contact = armPath(rig, x - 2, y, span, 1, mainLane);
  const [hitX, hitY] = contact[contact.length - 1];
  // The impact stays at the point of contact even as the wrist snaps back.
  if (impact >= 0 && impact < 1) {
    ctx.save();
    if (rig.slam) {
      ctx.translate(hitX, hitY + 35);
      ctx.globalAlpha *= 1 - impact;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side, 1);
        const spread = 40 + 108 * Math.sqrt(impact);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(spread * 0.76, -3, spread, -31);
        ctx.lineTo(spread * 0.7, -11);
        ctx.lineTo(spread * 0.83, -27);
        ctx.quadraticCurveTo(spread * 0.5, -6, 0, -6);
        ctx.fillStyle = ink.light;
        ctx.fill();
        ctx.strokeStyle = ink.rim;
        ctx.lineWidth = 2;
        ctx.stroke();
        for (let j = 1; j <= 5; j++) {
          ctx.beginPath();
          const dx = spread * (0.24 + 0.15 * j);
          const dy = -Math.sin(Math.PI * impact) * (22 + ((j * 31) % 48));
          ctx.moveTo(dx, dy);
          ctx.lineTo(dx + 3, dy - 9);
          ctx.lineTo(dx - 5, dy - 4);
          ctx.fillStyle = j % 2 ? ink.dark : ink.rim;
          ctx.fill();
        }
        ctx.restore();
      }
    } else {
      ctx.translate(hitX + rig.size * 0.48, rig.twin ? y : hitY);
    }
    impactBurst(ctx, ink, Math.min(39, rig.size * 0.72), impact);
    ctx.restore();
  }
  if (!rig.skin && (rig.slam || rig.giant || reach > 0.55)) {
    const path = armPath(rig, x - 2, y, span, reach, mainLane, motion.returning);
    const [tx, ty] = path[path.length - 1];
    ctx.save();
    ctx.translate(tx, ty);
    ctx.globalAlpha *= rig.slam && !motion.returning ? 1 : ease((reach - 0.55) / 0.45);
    const r = rig.size * 0.52;
    for (let i = 0; i < 5; i++) {
      ctx.rotate(Math.PI * 0.4);
      const spark = Math.sin(cycle * 65 + i * 9);
      ctx.beginPath();
      ctx.moveTo(r * 0.65, 0);
      ctx.lineTo(r * 1.29, r * (0.13 + spark * 0.29));
      ctx.lineTo(r * 1.2, -r * 0.17);
      ctx.lineTo(r * (1.75 + 0.23 * spark), r * spark * 0.52);
      ctx.strokeStyle = ink.dark;
      ctx.lineWidth = 3.7;
      ctx.stroke();
      ctx.strokeStyle = ink.rim;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Only the accelerating gauntlet leaves successive exposures.
  if (!rig.beats && !rig.twin && !motion.returning && reach > 0.24 && impact < 0.12) {
    const [frame, fx, fy, w, h] = rig.hand;
    const opacity = (1 - ease(impact / 0.12)) * ease((reach - 0.24) / 0.48);
    for (const fraction of [0.52, 0.76]) {
      const path = armPath(rig, x - 2, y, span, reach * fraction, mainLane);
      const [ex, ey] = path[path.length - 1];
      const [px, py] = path[path.length - 2];
      const size = rig.size * (0.54 + fraction * 0.42);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(Math.atan2(ey - py, ex - px) - (rig.slam ? 0.4 : 0));
      ctx.globalAlpha *= fraction * opacity * 0.44;
      ctx.drawImage(
        img,
        frame * spec.frameW + fx,
        fy,
        w,
        h,
        -size * 0.5,
        ((-size * h) / w) * 0.5,
        size,
        (size * h) / w
      );
      ctx.restore();
    }
  }
  const count = rig.beats ? 4 : rig.twin ? 2 : 1;
  for (let i = count - 1; i >= 0; i--) {
    const lane = rig.beats ? laneAt(Math.floor(cycle + i / count) + i) : i ? -1 : 1;
    const phase = (cycle + i / count) % 1;
    const length =
      rig.beats && i
        ? Math.sin(Math.PI * phase) ** 0.8 * ease(cycle) * ease(rig.beats - cycle)
        : reach;
    const path = armPath(rig, x - 2, y, span, length, lane, motion.returning);
    ctx.save();
    if (rig.beats && i) ctx.globalAlpha *= length * 0.75;
    drawArm(ctx, img, spec, ink, motion, path, length);
    ctx.restore();
  }
  if (!rig.slam && reach > 0.24) {
    const path = armPath(rig, x - 2, y, span, reach, mainLane);
    const [tipX, tipY] = path[path.length - 1];
    const [prevX, prevY] = path[path.length - 2];
    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(Math.atan2(tipY - prevY, tipX - prevX));
    ctx.globalAlpha *= ease((reach - 0.24) / 0.5);
    // Concentric brush strokes trail the knuckles. The first half is hidden
    // by the arm, the near half breaks up as air escapes behind the fist.
    for (let i = 0; i < 2; i++) {
      const p = (cycle * (rig.beats ? 1 : 4) + i * 0.5) % 1;
      const radius = (rig.twin ? 42 : rig.size * 0.64) + p * 14;
      ctx.save();
      ctx.translate(-rig.size * 0.6 - p * 33, 0);
      ctx.scale(0.29, 1);
      ctx.rotate(0.3);
      ctx.globalAlpha *= 1 - p;
      for (let j = 0; j < 3; j++) {
        const start = j * 2.09 + cycle * 6;
        ctx.beginPath();
        ctx.arc(0, 0, radius, start, start + 1.74);
        ctx.arc(0, 0, radius - 4, start + 1.74, start + 0.9, true);
        ctx.closePath();
        ctx.fillStyle = rig.skin || j !== 0 ? ink.light : ink.gold;
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }
}

// Rolling, tapered jets curling up from the ground. The character is painted
// over them so the face and the planted hand remain readable on both themes.
export function drawSteam(ctx: CanvasRenderingContext2D, ink: Ink, t: number) {
  const power = ease((t - 0.1) / 0.27) * (1 - ease((t - 0.74) / 0.24));
  if (power <= 0) return;
  ctx.save();
  ctx.globalAlpha = power;
  const glow = ctx.createRadialGradient(0, -38, 2, 0, -38, 73);
  glow.addColorStop(0, ink.rim);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(-74, -112, 148, 112);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    for (let i = 0; i < 3; i++) {
      const p = (t * 3.2 + i / 3 + side * 0.08) % 1;
      ctx.save();
      ctx.globalAlpha *= Math.sin(Math.PI * p) * 0.92;
      ctx.translate(35 + 29 * p, -5 - 79 * p * p);
      ctx.rotate(0.64 - p);
      ctx.scale(0.55 + p * 0.65, 0.75 + p * 0.7);
      ctx.beginPath();
      ctx.moveTo(-14, 23);
      ctx.bezierCurveTo(16, 9, -10, 0, 1, -16);
      ctx.bezierCurveTo(13, -30, 21, -10, 9, -12);
      ctx.bezierCurveTo(18, -18, 1, -23, 7, -5);
      ctx.bezierCurveTo(15, 11, 2, 20, -14, 23);
      ctx.fillStyle = ink.light;
      ctx.strokeStyle = ink.shadow;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fill();
      ctx.restore();
    }
    const wave = (t * 3.6) % 1;
    ctx.globalAlpha *= Math.sin(Math.PI * wave);
    ctx.translate(18 + 35 * wave, -2);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(46, -4, 56, -27);
    ctx.quadraticCurveTo(53, -9, 32, -7);
    ctx.lineTo(56, -11);
    ctx.closePath();
    ctx.fillStyle = ink.rim;
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// Short, local brush strokes converge on the shoulder during compression.
// A torn white wake expands in the opposite direction on release.
export function drawPressure(ctx: CanvasRenderingContext2D, ink: Ink, motion: Motion) {
  const { windup, reach, cycle, rig, time, impact } = motion;
  if (windup > 0.06 && !rig.beats) {
    ctx.save();
    ctx.translate(rig.giant ? -24 : 0, rig.slam ? -102 : -66);
    ctx.scale(1, 0.8);
    for (let i = 0; i < 15; i++) {
      const p = (time * 5 + i * 0.618) % 1;
      const r = 34 + 42 * (1 - p);
      ctx.rotate((2 * Math.PI) / 15);
      ctx.globalAlpha = windup * Math.sin(Math.PI * p) * 0.85;
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.lineTo(r + 10 + (i % 5) * 5, -2);
      ctx.lineTo(r + 9, 1);
      ctx.fillStyle = i % 3 === 0 ? ink.rim : ink.light;
      ctx.fill();
    }
    ctx.restore();
  }
  if (!motion.active || reach < 0.15 || motion.returning) return;
  ctx.save();
  ctx.translate(-8, rig.slam ? -84 : -60);
  ctx.globalAlpha = reach * (1 - ease(impact * 1.65)) * 0.84;
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1;
    const dist = 42 + ((i * 13) % 54) + 12 * reach;
    const y = side * (14 + (i % 3) * 8 + Math.sin(cycle * 18 + i) * 4);
    ctx.beginPath();
    ctx.moveTo(-15, y);
    ctx.quadraticCurveTo(-48, y * 1.27, -dist, y * 1.68);
    ctx.lineTo(-dist * 0.6, y * 1.04);
    ctx.lineTo(-dist * 0.72, y * 1.15);
    ctx.quadraticCurveTo(-36, y * 1.12, -15, y);
    ctx.fillStyle = i % 3 === 0 && !rig.skin ? ink.rim : ink.light;
    ctx.fill();
  }
  ctx.restore();
}
