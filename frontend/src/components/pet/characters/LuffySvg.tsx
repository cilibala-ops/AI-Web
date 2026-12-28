import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { PetActionId, PetCharacterRenderProps, PetFormId, PetSkillId } from '../types';
import { actionPose, type BodyPose, paintBody, strikePose } from './luffyBody';
import { drawPressure, drawPunch, drawSteam, type Ink, punchMotion, readInk } from './luffyPunch';
import { paintWalk } from './luffyRun';
import {
  LUFFY_ALL_SPRITE_KEYS,
  LUFFY_FORM_PRELOAD,
  LUFFY_SPRITES,
  type LuffySpriteKey,
  type LuffySpriteSpec,
} from './luffySprites';

// Keep soles planted cleanly at POSE_FLOOR (74) to match Astro-Bot ground alignment.
const POSE_FLOOR = 74;
const GROUND_Y = 77.5;
// The larger backing store is only needed during a punch, including downward strikes.
const CANVAS_SVG_H = 210;
const usePaintEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const smoothstep = (t: number) => t * t * (3 - 2 * t);
const n2 = (n: number) => Number(n.toFixed(2));

interface DecodedStrip {
  img: HTMLImageElement;
  ready: boolean;
  listeners: Set<() => void>;
}

const stripCache = new Map<LuffySpriteKey, DecodedStrip>();

function ensureStrip(key: LuffySpriteKey, onReady?: () => void): DecodedStrip | null {
  if (typeof Image === 'undefined') return null;
  let entry = stripCache.get(key);
  if (!entry) {
    const img = new Image();
    img.decoding = 'async';
    entry = { img, ready: false, listeners: new Set() };
    stripCache.set(key, entry);
    const markReady = () => {
      if (!entry || entry.ready) return;
      if (!img.complete || img.naturalWidth === 0) return;
      entry.ready = true;
      for (const cb of entry.listeners) cb();
      entry.listeners.clear();
    };
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(markReady, markReady);
      } else {
        markReady();
      }
    };
    img.src = LUFFY_SPRITES[key].url;
    if (img.complete && img.naturalWidth > 0) {
      if (typeof img.decode === 'function') {
        img.decode().then(markReady, markReady);
      } else {
        entry.ready = true;
      }
    }
  }
  if (!entry.ready && onReady) {
    entry.listeners.add(onReady);
  }
  return entry;
}

function warmAllLuffyStrips(activeForm: PetFormId, onAnyReady?: () => void) {
  if (typeof Image === 'undefined') return;
  // Priority 1: Active form + next transform + next form idle
  for (const key of LUFFY_FORM_PRELOAD[activeForm]) {
    ensureStrip(key, onAnyReady);
  }
  const nextForm: PetFormId = activeForm === 1 ? 2 : activeForm === 2 ? 3 : 1;
  const nextIdle: LuffySpriteKey =
    nextForm === 2 ? 'f2-idle' : nextForm === 3 ? 'f3-idle' : 'f1-idle';
  ensureStrip(nextIdle, onAnyReady);
  // Priority 2: Warm remaining forms so zero sprite ever stalls or flashes blank on switch/transform
  for (const key of LUFFY_ALL_SPRITE_KEYS) {
    ensureStrip(key);
  }
}

function rebound(elapsed = 0) {
  const t = Math.max(0, Math.min(1, elapsed / 0.18));
  return Math.sin(2 * Math.PI * t) * (1 - t);
}

const SKILL_SPRITE_MAP: Record<PetSkillId, LuffySpriteKey> = {
  'luffy-eat-meat': 'f1-eat-meat',
  'luffy-g2-steam': 'f1-g2-steam',
  'luffy-g2-jet-pistol': 'f1-g2-jet-pistol',
  'luffy-g3-gigant-pistol': 'f1-g3-gigant-pistol',
  'luffy-g3-balloon': 'f1-g3-balloon',
  'luffy-g4-kong-gun': 'f2-kong-gun',
  'luffy-g4-kong-organ': 'f2-kong-organ',
  'luffy-g4-culverin': 'f2-culverin',
  'luffy-g4-leo-bazooka': 'f2-leo-bazooka',
  'luffy-g5-drums': 'f3-drums',
  'luffy-g5-lightning': 'f3-lightning',
  'luffy-g5-bajrang': 'f3-bajrang',
  'luffy-g5-jump-rope': 'f3-jump-rope',
  'luffy-g5-toon-pop': 'f3-toon-pop',
};

// Pose changes are cuts. Continuous weight shifts and the articulated arm run
// on the same simulation timeline, independent of the number of drawings.
function resolveSkillFramePos(skillId: PetSkillId, t: number): number {
  const p = clamp(t);
  switch (skillId) {
    case 'luffy-g2-jet-pistol':
    case 'luffy-g4-kong-organ':
      return p < 0.13 ? 0 : p < 0.2 ? 1 : p < 0.88 ? 2 + (Math.floor((p - 0.2) * 12) % 3) : 5;
    case 'luffy-eat-meat': {
      // Grab meat (0->1) -> lively rhythmic chewing loop (2->3->2->3) -> bone happy rub (4->5)
      if (p < 0.22) return (p / 0.22) * 2.0;
      if (p < 0.72) {
        const chew = ((p - 0.22) / 0.5) * 6;
        return 2 + (chew % 2);
      }
      return 4 + ((p - 0.72) / 0.28) * 1.4;
    }
    case 'luffy-g2-steam': {
      // A single compression and release. Don't jump back to a crouch from the standing pose.
      return p < 0.14 ? 0 : p < 0.28 ? 1 : p < 0.48 ? 2 : p < 0.77 ? 3 : p < 0.91 ? 4 : 5;
    }
    case 'luffy-g3-balloon': {
      // Inhale & swell (0->2) -> playful bouncing balloon loop (2->3->2->3) -> air-jet deflate & grin (4->5)
      if (p < 0.24) return (p / 0.24) * 2.0;
      if (p < 0.74) {
        const bob = ((p - 0.24) / 0.5) * 5;
        return 2 + (bob % 2);
      }
      return 4 + ((p - 0.74) / 0.26) * 1.4;
    }
    case 'luffy-g5-drums': {
      // Clutch belly (0) -> joyful 10 FPS laughing dance loop (1->2->3->4->1->2->3->4) -> float idle (5)
      if (p < 0.1) return (p / 0.1) * 1.0;
      if (p < 0.86) {
        const dance = ((p - 0.1) / 0.76) * 10;
        return 1 + (dance % 4);
      }
      return 4 + ((p - 0.86) / 0.14) * 1.4;
    }
    case 'luffy-g5-toon-pop': {
      // Curious -> startled -> comic popping eyeballs loop (2->3->2->3) -> cry-laugh (4) -> idle (5)
      if (p < 0.2) return (p / 0.2) * 2.0;
      if (p < 0.68) {
        const jolt = ((p - 0.2) / 0.48) * 6;
        return 2 + (jolt % 2);
      }
      return 4 + ((p - 0.68) / 0.32) * 1.4;
    }
    case 'luffy-g5-lightning': {
      // Synced 1:1 with LuffyStageVfx thunderclouds -> sky bolt catch -> flex -> aim -> diagonal hurl -> settle
      if (p < 0.2) return (p / 0.2) * 1.0;
      if (p < 0.44) return 1.0 + ((p - 0.2) / 0.24) * 1.0;
      if (p < 0.58) return 2.0 + ((p - 0.44) / 0.14) * 1.0;
      if (p < 0.68) return 3.0 + ((p - 0.58) / 0.1) * 1.0;
      if (p < 0.88) return 4.0 + ((p - 0.68) / 0.2) * 0.65;
      return 4.65 + ((p - 0.88) / 0.12) * 0.8;
    }
    case 'luffy-g5-bajrang': {
      if (p < 0.15) return (p / 0.15) * 1.0;
      if (p < 0.32) return 1.0 + ((p - 0.15) / 0.17) * 1.0;
      if (p < 0.52) return 2.0 + ((p - 0.32) / 0.2) * 0.9;
      if (p < 0.64) return 2.9 + ((p - 0.52) / 0.12) * 1.1;
      if (p < 0.86) return 4.0 + ((p - 0.64) / 0.22) * 0.6;
      return 4.6 + ((p - 0.86) / 0.14) * 0.9;
    }
    default: {
      // Elephant Gun / Kong Gun / Culverin / Leo Bazooka: crisp continuous 0 -> 5.4 progression
      return p * 5.4;
    }
  }
}

interface ResolvedPose {
  key: LuffySpriteKey;
  frameIdx: number;
  steam?: number;
  body?: BodyPose;
  punch?: ReturnType<typeof punchMotion>;
  tx: number;
  ty: number;
  rot: number;
  sx: number;
  sy: number;
  mirror: boolean;
  locomotionStep?: number;
}

function resolvePose(
  form: PetFormId,
  action: PetActionId,
  direction: PetCharacterRenderProps['direction'],
  progress: number,
  distance: number,
  idleSec: number,
  skillId?: PetSkillId,
  transformFrom?: PetFormId,
  transformTo?: PetFormId
): ResolvedPose {
  const t = clamp(progress);
  let key: LuffySpriteKey = form === 3 ? 'f3-idle' : form === 2 ? 'f2-idle' : 'f1-idle';
  let framePos = 0;
  let body: BodyPose | undefined;
  let punch: ReturnType<typeof punchMotion>;
  let tx = 0;
  let ty = 0;
  let rot = 0;
  let sx = 1;
  let sy = 1;
  let locomotionStep: number | undefined;

  if (action === 'transform') {
    const src = transformFrom ?? form;
    const dst = transformTo ?? (src === 1 ? 2 : src === 2 ? 3 : 1);
    key = src === 1 && dst === 2 ? 'tx-1to2' : src === 2 && dst === 3 ? 'tx-2to3' : 'tx-3to1';
    framePos = clamp(t * 5.5, 0, 5.5);
    const pulse = Math.sin(t * Math.PI);
    if (framePos >= 1 && framePos <= 2.6) {
      tx = Math.sin(t * 150) * 1.2;
    }
    sx = 1 + pulse * 0.03;
    sy = 1 - pulse * 0.02 + Math.sin(t * Math.PI * 2) * 0.02;
  } else if (action === 'sleep') {
    key = 'f1-sleep';
    const breathe = Math.sin(idleSec * 2.2);
    sx = 1 + breathe * 0.02;
    sy = 1 - breathe * 0.02;
  } else if (action === 'dragged') {
    key = form === 3 ? 'f3-toon-pop' : form === 2 ? 'f2-bound' : 'f1-dragged';
    framePos = form === 3 ? 3 : form === 2 ? 2 : 0;
    rot = Math.sin(idleSec * 7.5) * 7.5;
  } else if (action === 'walk') {
    key = form === 3 ? 'f3-run' : form === 2 ? 'f2-bound' : 'f1-run';
    const spec = LUFFY_SPRITES[key];
    locomotionStep = Math.max(0, distance) / (spec.strideStepPx ?? 10);
    framePos = locomotionStep % spec.frames;
    const phase = framePos / spec.frames;
    if (form !== 1) body = actionPose(key, t, phase);
    if (form === 2) {
      const arc = Math.abs(Math.sin(phase * Math.PI));
      ty = -arc * 10.5;
      sx = 1.06 - arc * 0.11;
      sy = 0.94 + arc * 0.11;
      rot = 2.4 * Math.cos(phase * Math.PI * 2);
    } else if (form === 3) {
      ty = -3.2 - Math.sin(phase * Math.PI * 2) * 2.8;
      rot = 3.8;
    }
  } else if (action === 'skill' && skillId) {
    key = SKILL_SPRITE_MAP[skillId];
    framePos = resolveSkillFramePos(skillId, t);
    punch = punchMotion(key, t);
    body = punch ? strikePose(t, punch) : actionPose(key, t, 0);
    if (punch) {
      const { reach, windup, recoil, rig } = punch;
      const load = windup * (1 - 0.06 * Math.sin(t * 42));
      const shake = punch.shake;
      tx = -3 * load + (rig.beats ? 2 : 6) * reach - 3 * recoil + shake;
      ty = (rig.slam ? -6 * load + 3 * reach : 0) - Math.abs(shake) * 0.7;
      rot = -1.4 * load + 0.8 * reach;
      sx = 1 - 0.07 * load + 0.045 * reach;
      sy = 1 + 0.02 * load - 0.015 * reach;
      if (punch.returning && !punch.active && !rig.beats) {
        // Return to the relaxed pose without flashing a second baked-in punch.
        const settle = Math.sin(Math.PI * seg(t, 0.84, 1));
        sy -= 0.065 * settle;
        sx += 0.045 * settle;
        tx -= 3 * settle;
      }
    } else if (skillId === 'luffy-g2-steam') {
      const crouch = smoothstep(seg(t, 0, 0.14)) - smoothstep(seg(t, 0.14, 0.22));
      const pump = Math.sin(t * Math.PI * 10) * Math.sin(Math.PI * seg(t, 0.18, 0.82));
      const rise = smoothstep(seg(t, 0.7, 0.84)) - smoothstep(seg(t, 0.84, 1));
      sy = 1 + crouch * (t < 0.14 ? -0.15 : 0.11) + pump * 0.043 + rise * 0.07;
      sx = 1 + crouch * 0.09 - pump * 0.03 - rise * 0.04;
      rot = 0;
    } else if (skillId === 'luffy-g3-balloon') {
      const swell = Math.sin(Math.PI * seg(t, 0.18, 0.84));
      const squish = Math.sin(t * Math.PI * 10) * swell;
      sx = 1 + squish * 0.055;
      sy = 1 - squish * 0.045;
      rot = Math.sin(t * Math.PI * 6) * 5.5 * swell;
    } else if (skillId === 'luffy-g5-jump-rope') {
      // Complete a turn during each airborne arc. The inverted drawing
      // already contributes half a turn at the apex.
      const jump = t < 0.53 ? seg(t, 0.16, 0.5) : seg(t, 0.56, 0.94);
      const turn = smoothstep(jump);
      if (jump > 0 && jump < 1) {
        framePos = turn < 0.09 ? 1 : turn < 0.33 ? 2 : turn < 0.69 ? 3 : 4;
        rot = turn * 360 - (framePos === 3 ? 180 : 0);
        const tuck = Math.sin(jump * Math.PI);
        sx = 1 - 0.08 * tuck;
        sy = 1 - 0.08 * tuck;
      } else framePos = t > 0.93 ? 5 : 0;
    } else if (skillId === 'luffy-g5-drums') {
      rot = Math.sin(t * Math.PI * 8) * 5.5;
      const beat = Math.abs(Math.sin(t * Math.PI * 8));
      sx = 1 + beat * 0.04;
      sy = 1 - beat * 0.035;
    } else if (skillId === 'luffy-g5-lightning') {
      const aim = smoothstep(seg(t, 0.56, 0.68)) * (1 - smoothstep(seg(t, 0.7, 0.8)));
      const hurl = smoothstep(seg(t, 0.68, 0.82)) * (1 - smoothstep(seg(t, 0.88, 0.99)));
      tx = -aim * 3.5 + hurl * 7;
      rot = -aim * 6 + hurl * 7;
    } else if (skillId === 'luffy-g5-toon-pop' && t > 0.2 && t < 0.68) {
      tx = Math.sin(t * 150) * 1.4;
      sy = 1 + Math.sin(t * 90) * 0.03;
    } else if (skillId === 'luffy-eat-meat' && t > 0.22 && t < 0.76) {
      const chomp = Math.sin(t * Math.PI * 12);
      sy = 1 + chomp * 0.03;
      rot = chomp * 1.8;
    }
  } else {
    // Breathing, elastic bounce and buoyant float are time-based.
    key = form === 3 ? 'f3-idle' : form === 2 ? 'f2-idle' : 'f1-idle';
    const spec = LUFFY_SPRITES[key];
    body = actionPose(key, t, idleSec);
    const fps = spec.idleFps ?? 4.5;
    // The source idle drawings differ by up to 30 px at the shoulders.
    // Keep a registered stance and animate the joints, with a short blink.
    const blink = idleSec % 3.65 > 3.53;
    framePos = form === 1 ? (blink ? 2 : 0) : form === 2 ? 1 : blink ? 2 : 1;
    if (form === 1) {
      const b = Math.sin(idleSec * 2.6);
      sy = 1 + b * 0.014;
      sx = 1 - b * 0.009;
      ty = -1.1 * (0.5 - 0.5 * Math.cos(idleSec * 2.6));
    } else if (form === 2) {
      const cycle = ((idleSec * fps) / spec.frames) % 1;
      const hop = Math.sin(cycle * Math.PI) ** 2;
      ty = -hop * 10;
      sx = 1.045 - hop * 0.08;
      sy = 0.955 + hop * 0.085;
    } else {
      ty = -3.8 - Math.sin(idleSec * 3.6) * 4.5;
      rot = Math.sin(idleSec * 2.4) * 2.1;
    }
  }

  const spec = LUFFY_SPRITES[key];
  const mirror = Boolean(spec.directional && direction === 'left');
  const frameIdx = Math.max(0, Math.min(spec.frames - 1, Math.floor(framePos)));
  return {
    key,
    frameIdx,
    body,
    steam: key === 'f1-g2-steam' ? t : undefined,
    punch,
    tx,
    ty,
    rot,
    sx,
    sy,
    mirror,
    locomotionStep,
  };
}

function drawPose(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  spec: LuffySpriteSpec,
  pose: ResolvedPose,
  tilt: number,
  squashScaleX: number,
  squashScaleY: number,
  reduced: boolean,
  span: number,
  ink: Ink
) {
  const renderH = spec.height;
  const renderW = (renderH * spec.frameW) / spec.frameH;
  const anchorX = spec.anchorX ?? 0.5;
  const drawX = -renderW * anchorX;
  const drawY = -renderH + (spec.floorOffset ?? 0);

  ctx.save();
  // Chassis bounce squash & flight tilt (matching SVG coordinate transforms)
  if (squashScaleX !== 1 || squashScaleY !== 1) {
    ctx.scale(squashScaleX, squashScaleY);
  }
  if (tilt) {
    ctx.translate(0, -35.5);
    ctx.rotate((tilt * Math.PI) / 180);
    ctx.translate(0, 35.5);
  }
  if (pose.mirror) {
    ctx.scale(-1, 1);
  }
  ctx.translate(pose.tx, pose.ty);
  if (pose.rot) {
    const pivot = pose.key === 'f3-jump-rope' ? spec.height / 2 : 44;
    ctx.translate(0, -pivot);
    ctx.rotate((pose.rot * Math.PI) / 180);
    ctx.translate(0, pivot);
  }
  if (pose.sx !== 1 || pose.sy !== 1) {
    ctx.scale(pose.sx, pose.sy);
  }

  if (pose.key === 'f1-run' && pose.locomotionStep !== undefined) {
    paintWalk(ctx, img, spec, reduced ? 0 : pose.locomotionStep);
    ctx.restore();
    return;
  }

  if (pose.locomotionStep !== undefined && !reduced) {
    for (let i = 0; i < 3; i++) {
      const p = (pose.locomotionStep * 0.42 + i / 3) % 1;
      const px = -14 - p * 32;
      const py = -3 - p * 12;
      const r = 3.2 + p * 4.5;
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.34;
      ctx.fillStyle = ink.light;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  if (pose.punch && !reduced) drawPressure(ctx, ink, pose.punch);
  if (pose.steam !== undefined && !reduced) drawSteam(ctx, ink, pose.steam);
  if (pose.punch?.active && pose.body && !reduced) {
    drawPunch(ctx, img, spec, pose.punch, span, ink, pose.body);
  } else if (pose.body && !reduced) {
    const frame = pose.punch?.returning && !pose.punch.active ? spec.frames - 1 : pose.frameIdx;
    paintBody(ctx, img, spec, frame, pose.body);
  } else {
    ctx.drawImage(
      img,
      pose.frameIdx * spec.frameW,
      0,
      spec.frameW,
      spec.frameH,
      drawX,
      drawY,
      renderW,
      renderH
    );
  }
  ctx.restore();
}

export const LuffySvg = memo(function LuffySvg({
  action,
  direction,
  form = 1,
  skillId,
  transformFrom,
  transformTo,
  y,
  petHeight,
  forwardSpace = 320,
  progress,
  distance = 0,
  reduced = false,
  thrusterActive,
  tilt = 0,
  bounceX,
  bounceY,
  flameIntensity = thrusterActive ? 'normal' : 'none',
}: PetCharacterRenderProps) {
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasReady, setCanvasReady] = useState(false);

  const compactSleep = action === 'sleep' && petHeight <= 40;
  const svgScale = petHeight / 78;
  const gaitDistance = svgScale > 0 ? distance / svgScale : 0;
  // Deterministic SSR & attribute pose snapshot
  const staticPose = resolvePose(
    form,
    action,
    direction,
    progress,
    gaitDistance,
    0,
    skillId,
    transformFrom,
    transformTo
  );
  const spec = LUFFY_SPRITES[staticPose.key];
  const wide = Boolean(staticPose.punch && !reduced);
  const canvasW = wide ? 760 : 280;
  const extra = wide ? 50 : 0;
  const canvasCssW = Math.round(canvasW * svgScale);
  const canvasCssH = Math.round((CANVAS_SVG_H + extra * 2) * svgScale);
  // The raw strip contains sprint poses. Show an upright stance until the
  // clipped walking rig can paint, including on clients without Path2D.
  const walking = staticPose.key === 'f1-run';
  const fallback = walking ? LUFFY_SPRITES['f1-idle'] : spec;
  const renderH = compactSleep ? 68 : fallback.height;
  const renderW = (renderH * fallback.frameW) / fallback.frameH;
  const anchorX = fallback.anchorX ?? 0.5;
  const imgX = 34 - renderW * anchorX;
  const imgY = POSE_FLOOR - renderH + (compactSleep ? 4 : (fallback.floorOffset ?? 0));

  useEffect(() => {
    if (action !== 'sleep') warmAllLuffyStrips(form);
  }, [action, form]);

  const lastReady = useRef<ResolvedPose | null>(null);
  const painted = useRef(false);
  const inkCache = useRef<{ theme: string | undefined; ink: Ink } | null>(null);

  // SitePet owns the walk/skill/transform clock. Paint those poses in the same
  // commit as the stage and speech bubble. Only ambient poses need a local RAF.
  usePaintEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (
      !canvas ||
      !ctx ||
      compactSleep ||
      svgScale <= 0 ||
      (walking && typeof Path2D === 'undefined')
    ) {
      ctx?.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      painted.current = false;
      setCanvasReady(false);
      return;
    }
    const ambient = !reduced && (action === 'idle' || action === 'dragged' || action === 'dizzy');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(canvasCssW * dpr));
    const h = Math.max(1, Math.round(canvasCssH * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const theme = document.documentElement.dataset.theme;
    if (!inkCache.current || inkCache.current.theme !== theme) {
      inkCache.current = { theme, ink: readInk(canvas) };
    }
    const { ink } = inkCache.current;
    const span = Math.max(0, (forwardSpace - 22) / svgScale);
    let frame = 0;
    const paint = (now: number) => {
      const target = ambient
        ? resolvePose(form, action, direction, progress, distance, now / 1000)
        : staticPose;
      if (stripCache.get(target.key)?.ready) lastReady.current = target;
      const pose = lastReady.current;
      if (!pose) return;
      const entry = stripCache.get(pose.key);
      if (!entry?.ready) return;
      ctx.resetTransform();
      ctx.clearRect(0, 0, w, h);
      ctx.setTransform(
        dpr * svgScale,
        0,
        0,
        dpr * svgScale,
        w / 2,
        h - (extra + 0.5) * dpr * svgScale
      );
      const bx = rebound(bounceX);
      const by = rebound(bounceY);
      drawPose(
        ctx,
        entry.img,
        LUFFY_SPRITES[pose.key],
        pose,
        tilt,
        1 - 0.19 * bx + 0.11 * by,
        1 - 0.19 * by + 0.11 * bx,
        reduced,
        span,
        ink
      );
      if (!painted.current) {
        painted.current = true;
        setCanvasReady(true);
      }
    };
    const onReady = () => paint(performance.now());
    const entry = ensureStrip(staticPose.key, onReady);
    const loop = (now: number) => {
      paint(now);
      frame = requestAnimationFrame(loop);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (document.hidden) return;
      if (ambient) loop(performance.now());
      else paint(performance.now());
    };
    sync();
    if (ambient || document.hidden) document.addEventListener('visibilitychange', sync);
    return () => {
      entry?.listeners.delete(onReady);
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', sync);
    };
  });

  const altitude = (y * 78) / petHeight;
  const shadow = 1 / (1 + y / 130);
  const transformAttr =
    action === 'transform' && transformFrom && transformTo
      ? `${transformFrom}-${transformTo}`
      : undefined;
  const activeForm: PetFormId =
    action === 'transform' && transformTo
      ? progress >= 0.5
        ? transformTo
        : (transformFrom ?? form)
      : form;
  const stripW = fallback.frameW * fallback.frames;

  return (
    <span className="site-pet-luffy-wrap pointer-events-none relative block h-full w-full">
      {walking && !canvasReady && <link rel="preload" as="image" href={spec.url} />}
      <svg
        viewBox="0 0 68 78"
        aria-hidden="true"
        className="site-pet-robot site-pet-luffy pointer-events-none h-full w-full overflow-visible"
        data-character="luffy"
        data-sprite={staticPose.key}
        data-frame={staticPose.frameIdx}
        data-frames={spec.frames}
        data-form={form}
        data-skill={skillId}
        data-transform={transformAttr}
        data-flame={flameIntensity}
        data-action={action}
        data-direction={direction}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <defs>
          <radialGradient id={id + '-aura-red'}>
            <stop stopColor="var(--pet-luffy-crimson, #f43f5e)" stopOpacity=".72" />
            <stop offset="1" stopColor="var(--pet-luffy-crimson, #f43f5e)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={id + '-aura-nika'}>
            <stop stopColor="var(--pet-luffy-nika-gold, #fde047)" stopOpacity=".82" />
            <stop
              offset=".55"
              stopColor="var(--pet-luffy-nika-violet, #c084fc)"
              stopOpacity=".36"
            />
            <stop offset="1" stopColor="var(--pet-luffy-nika-violet, #c084fc)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={id + '-g5-contrast'}>
            <stop stopColor="var(--pet-luffy-nika-violet, #7c3aed)" stopOpacity=".85" />
            <stop offset=".6" stopColor="var(--pet-luffy-nika-gold, #d97706)" stopOpacity=".32" />
            <stop offset="1" stopColor="var(--pet-luffy-nika-violet, #7c3aed)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={id + '-cloud'} x2=".2" y2="1">
            <stop stopColor="#ffffff" />
            <stop offset=".7" stopColor="#eef4ff" />
            <stop offset="1" stopColor="#cbd8ef" />
          </linearGradient>
        </defs>

        {/* Floor shadow pinned cleanly to ground during hops, jumps & floating */}
        <g transform={`translate(34 ${GROUND_Y + altitude}) scale(${shadow})`} opacity={shadow}>
          <ellipse rx={activeForm === 2 ? 29 : 24} ry="3.4" fill="#020817" opacity=".26" />
          <ellipse rx={activeForm === 2 ? 20 : 16} ry="2" fill="#020817" opacity=".44" />
          <ellipse
            rx={activeForm === 3 ? 35 : activeForm === 2 ? 32 : 24}
            ry={activeForm === 3 ? 5.8 : 4.8}
            fill={activeForm === 3 ? paint('aura-nika') : paint('aura-red')}
            opacity={activeForm === 3 ? 0.52 : activeForm === 2 ? 0.36 : 0.16}
          />
        </g>

        <g className="site-pet-chassis">
          <g transform={`translate(0 ${GROUND_Y - POSE_FLOOR})`}>
            {/* Subtle form-specific ambient backdrop (Porcelain Gear 5 legibility halo & Gear 4 ambient steam) */}
            {!compactSleep && activeForm === 3 && action !== 'sleep' && (
              <g pointerEvents="none">
                <ellipse cx="34" cy="18" rx="42" ry="48" fill={paint('aura-nika')} opacity="0.3" />
                <ellipse
                  cx="34"
                  cy="18"
                  rx="44"
                  ry="52"
                  fill={paint('g5-contrast')}
                  style={{ opacity: 'var(--pet-luffy-g5-contrast-halo, 0)' }}
                />
              </g>
            )}
            {!compactSleep && activeForm === 2 && action === 'idle' && (
              <g
                className="site-pet-luffy-steam-group"
                fill={paint('cloud')}
                stroke="var(--pet-luffy-cloud-stroke, #64748b)"
                strokeWidth=".7"
              >
                {[-26, 26].map((dx, i) => (
                  <circle
                    key={dx}
                    className="site-pet-luffy-steam"
                    cx={34 + dx}
                    cy={34 - i * 8}
                    r="4"
                    style={{ animationDelay: `${-i * 0.65}s` }}
                  />
                ))}
              </g>
            )}

            {/* SSR / compact-sleep / pre-canvas-hydrate sprite fallback */}
            {(compactSleep || !canvasReady) && (
              <g transform={staticPose.mirror ? 'translate(68 0) scale(-1 1)' : undefined}>
                <svg
                  x={n2(imgX)}
                  y={n2(imgY)}
                  width={n2(renderW)}
                  height={n2(renderH)}
                  viewBox={`0 0 ${fallback.frameW} ${fallback.frameH}`}
                  overflow="hidden"
                >
                  <image
                    href={fallback.url}
                    x={walking ? 0 : -staticPose.frameIdx * fallback.frameW}
                    y="0"
                    width={stripW}
                    height={fallback.frameH}
                    preserveAspectRatio="none"
                    className="site-pet-luffy-sprite"
                  />
                </svg>
              </g>
            )}
          </g>
        </g>

        {action === 'sleep' && (
          <text
            x="48"
            y={compactSleep ? 12 : 4}
            className="site-pet-zzz"
            fontSize="11"
            fontWeight="bold"
            fill="var(--ink)"
          >
            Zzz
          </text>
        )}
      </svg>

      {!compactSleep && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          data-canvas-ready={canvasReady ? 'true' : undefined}
          className="site-pet-luffy-canvas pointer-events-none"
          style={{
            position: 'absolute',
            left: '50%',
            bottom: -extra * svgScale,
            width: canvasCssW,
            height: canvasCssH,
            transform: 'translateX(-50%)',
          }}
        />
      )}
    </span>
  );
});
