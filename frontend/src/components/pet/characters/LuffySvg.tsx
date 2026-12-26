import { memo, useEffect, useId, useRef, useState } from 'react';
import type { PetActionId, PetCharacterRenderProps, PetFormId, PetSkillId } from '../types';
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
// Logical SVG coordinate canvas size centered on Luffy (originX = 140 -> SVG x=34, floorY = 209.5 -> SVG y=77.5)
const CANVAS_SVG_W = 280;
const CANVAS_SVG_H = 210;
const CANVAS_ORIGIN_X = CANVAS_SVG_W / 2;
const CANVAS_FLOOR_Y = CANVAS_SVG_H - (78 - GROUND_Y);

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

/**
 * Maps normalized progress [0..1] to a CONTINUOUS floating-point frame cursor [0..5.99]
 * so the 60 FPS canvas engine smoothly cross-blends adjacent keyframes AND loops active
 * peak beats (chewing, steam surge, 16 FPS punch barrages, bounce, dancing) without 2 FPS freezes.
 */
function resolveSkillFramePos(
  skillId: PetSkillId,
  t: number
): { pos: number; loopStart?: number; loopLen?: number } {
  const p = clamp(t);
  switch (skillId) {
    case 'luffy-g2-jet-pistol':
    case 'luffy-g4-kong-organ': {
      // Crisp wind-up (0->1) -> blistering ~16 FPS multi-punch barrage cycling 2->3->4 -> recoil (5)
      if (p < 0.1) return { pos: (p / 0.1) * 1.0 };
      if (p < 0.18) return { pos: 1.0 + ((p - 0.1) / 0.08) * 1.0 };
      if (p < 0.86) {
        const beat = ((p - 0.18) / 0.68) * 14;
        return { pos: 2 + (beat % 3), loopStart: 2, loopLen: 3 };
      }
      return { pos: 4 + ((p - 0.86) / 0.14) * 1.4 };
    }
    case 'luffy-eat-meat': {
      // Grab meat (0->1) -> lively rhythmic chewing loop (2->3->2->3) -> bone happy rub (4->5)
      if (p < 0.22) return { pos: (p / 0.22) * 2.0 };
      if (p < 0.72) {
        const chew = ((p - 0.22) / 0.5) * 6;
        return { pos: 2 + (chew % 2), loopStart: 2, loopLen: 2 };
      }
      return { pos: 4 + ((p - 0.72) / 0.28) * 1.4 };
    }
    case 'luffy-g2-steam': {
      // Crouch (0->1) -> pink flush & billowing steam surge (2->3->4->2->3) -> upright (5)
      if (p < 0.24) return { pos: (p / 0.24) * 2.0 };
      if (p < 0.78) {
        const surge = ((p - 0.24) / 0.54) * 5;
        return { pos: 2 + (surge % 3), loopStart: 2, loopLen: 3 };
      }
      return { pos: 4 + ((p - 0.78) / 0.22) * 1.4 };
    }
    case 'luffy-g3-balloon': {
      // Inhale & swell (0->2) -> playful bouncing balloon loop (2->3->2->3) -> air-jet deflate & grin (4->5)
      if (p < 0.24) return { pos: (p / 0.24) * 2.0 };
      if (p < 0.74) {
        const bob = ((p - 0.24) / 0.5) * 5;
        return { pos: 2 + (bob % 2), loopStart: 2, loopLen: 2 };
      }
      return { pos: 4 + ((p - 0.74) / 0.26) * 1.4 };
    }
    case 'luffy-g5-drums': {
      // Clutch belly (0) -> joyful 10 FPS laughing dance loop (1->2->3->4->1->2->3->4) -> float idle (5)
      if (p < 0.1) return { pos: (p / 0.1) * 1.0 };
      if (p < 0.86) {
        const dance = ((p - 0.1) / 0.76) * 10;
        return { pos: 1 + (dance % 4), loopStart: 1, loopLen: 4 };
      }
      return { pos: 4 + ((p - 0.86) / 0.14) * 1.4 };
    }
    case 'luffy-g5-jump-rope': {
      // Crouch grab rubber floor (0) -> energetic continuous somersault flips (1->2->3->4) -> float (5)
      if (p < 0.12) return { pos: (p / 0.12) * 1.0 };
      if (p < 0.86) {
        const flip = ((p - 0.12) / 0.74) * 8;
        return { pos: 1 + (flip % 4), loopStart: 1, loopLen: 4 };
      }
      return { pos: 4 + ((p - 0.86) / 0.14) * 1.4 };
    }
    case 'luffy-g5-toon-pop': {
      // Curious -> startled -> comic popping eyeballs loop (2->3->2->3) -> cry-laugh (4) -> idle (5)
      if (p < 0.2) return { pos: (p / 0.2) * 2.0 };
      if (p < 0.68) {
        const jolt = ((p - 0.2) / 0.48) * 6;
        return { pos: 2 + (jolt % 2), loopStart: 2, loopLen: 2 };
      }
      return { pos: 4 + ((p - 0.68) / 0.32) * 1.4 };
    }
    case 'luffy-g5-lightning': {
      // Synced 1:1 with LuffyStageVfx thunderclouds -> sky bolt catch -> flex -> aim -> diagonal hurl -> settle
      if (p < 0.2) return { pos: (p / 0.2) * 1.0 };
      if (p < 0.44) return { pos: 1.0 + ((p - 0.2) / 0.24) * 1.0 };
      if (p < 0.58) return { pos: 2.0 + ((p - 0.44) / 0.14) * 1.0 };
      if (p < 0.68) return { pos: 3.0 + ((p - 0.58) / 0.1) * 1.0 };
      if (p < 0.88) return { pos: 4.0 + ((p - 0.68) / 0.2) * 0.65 };
      return { pos: 4.65 + ((p - 0.88) / 0.12) * 0.8 };
    }
    case 'luffy-g5-bajrang': {
      if (p < 0.15) return { pos: (p / 0.15) * 1.0 };
      if (p < 0.32) return { pos: 1.0 + ((p - 0.15) / 0.17) * 1.0 };
      if (p < 0.52) return { pos: 2.0 + ((p - 0.32) / 0.2) * 0.9 };
      if (p < 0.64) return { pos: 2.9 + ((p - 0.52) / 0.12) * 1.1 };
      if (p < 0.86) return { pos: 4.0 + ((p - 0.64) / 0.22) * 0.6 };
      return { pos: 4.6 + ((p - 0.86) / 0.14) * 0.9 };
    }
    default: {
      // Elephant Gun / Kong Gun / Culverin / Leo Bazooka: crisp continuous 0 -> 5.4 progression
      return { pos: p * 5.4 };
    }
  }
}

interface ResolvedPose {
  key: LuffySpriteKey;
  framePos: number;
  frameIdx: number;
  loop: boolean;
  loopStart?: number;
  loopLen?: number;
  tx: number;
  ty: number;
  rot: number;
  sx: number;
  sy: number;
  mirror: boolean;
  dustPhase?: number;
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
  let loop = false;
  let loopStart: number | undefined;
  let loopLen: number | undefined;
  let tx = 0;
  let ty = 0;
  let rot = 0;
  let sx = 1;
  let sy = 1;
  let dustPhase: number | undefined;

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
    const stepPx = spec.strideStepPx ?? 9.5;
    const rawStep = Math.max(0, distance) / stepPx;
    framePos = rawStep % spec.frames;
    loop = true;
    const phase = framePos / spec.frames;
    dustPhase = rawStep;
    if (form === 1) {
      const bounce = Math.abs(Math.sin(phase * Math.PI * 2));
      ty = -bounce * 3.4;
      rot = 2.8;
      sx = 1.02 - bounce * 0.03;
      sy = 0.98 + bounce * 0.03;
    } else if (form === 2) {
      const arc = Math.abs(Math.sin(phase * Math.PI));
      ty = -arc * 10.5;
      sx = 1.06 - arc * 0.11;
      sy = 0.94 + arc * 0.11;
      rot = 2.4 * Math.cos(phase * Math.PI);
    } else {
      ty = -3.2 - Math.sin(phase * Math.PI * 2) * 2.8;
      rot = 3.8;
    }
  } else if (action === 'skill' && skillId) {
    key = SKILL_SPRITE_MAP[skillId];
    const resolved = resolveSkillFramePos(skillId, t);
    framePos = resolved.pos;
    if (resolved.loopStart !== undefined && resolved.loopLen !== undefined) {
      loop = true;
      loopStart = resolved.loopStart;
      loopLen = resolved.loopLen;
    }
    // 60 FPS continuous anime kinetic motion layered over the multi-frame art
    if (skillId === 'luffy-g2-jet-pistol' || skillId === 'luffy-g4-kong-organ') {
      if (t > 0.16 && t < 0.86) {
        tx = 3.2 + Math.sin(t * 130) * 1.8;
        ty = Math.cos(t * 95) * 1.1;
      }
    } else if (skillId === 'luffy-g3-gigant-pistol') {
      const swing = smoothstep(seg(t, 0.44, 0.62)) * (1 - smoothstep(seg(t, 0.84, 0.98)));
      tx = swing * 6.5 + (t > 0.56 && t < 0.82 ? Math.sin(t * 135) * 1.2 : 0);
      sx = 1 + swing * 0.04;
    } else if (skillId === 'luffy-g4-kong-gun' || skillId === 'luffy-g4-leo-bazooka') {
      const coil = smoothstep(seg(t, 0.12, 0.34)) * (1 - smoothstep(seg(t, 0.34, 0.42)));
      const blast = smoothstep(seg(t, 0.36, 0.52)) * (1 - smoothstep(seg(t, 0.78, 0.96)));
      tx = -coil * 3.8 + blast * 7.5 + (coil > 0.3 ? Math.sin(t * 160) * 1.1 : 0);
      sx = 1 - coil * 0.05 + blast * 0.05;
      sy = 1 + coil * 0.04 - blast * 0.03;
    } else if (skillId === 'luffy-g3-balloon') {
      const swell = Math.sin(Math.PI * seg(t, 0.18, 0.84));
      const squish = Math.sin(t * Math.PI * 10) * swell;
      sx = 1 + squish * 0.055;
      sy = 1 - squish * 0.045;
      rot = Math.sin(t * Math.PI * 6) * 5.5 * swell;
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
    } else if (skillId === 'luffy-g5-bajrang') {
      const plunge = smoothstep(seg(t, 0.54, 0.72)) * (1 - smoothstep(seg(t, 0.86, 0.99)));
      tx = plunge * 6 + (t > 0.66 && t < 0.86 ? Math.sin(t * 145) * 1.4 : 0);
      ty = -smoothstep(seg(t, 0.15, 0.52)) * 6 + plunge * 5;
    } else if (skillId === 'luffy-g5-toon-pop' && t > 0.2 && t < 0.68) {
      tx = Math.sin(t * 150) * 1.4;
      sy = 1 + Math.sin(t * 90) * 0.03;
    } else if (skillId === 'luffy-eat-meat' && t > 0.22 && t < 0.76) {
      const chomp = Math.sin(t * Math.PI * 12);
      sy = 1 + chomp * 0.03;
      rot = chomp * 1.8;
    }
  } else {
    // True 60 FPS animated idle (breathing / Boundman elastic bounce / Gear 5 buoyant float)
    key = form === 3 ? 'f3-idle' : form === 2 ? 'f2-idle' : 'f1-idle';
    const spec = LUFFY_SPRITES[key];
    loop = true;
    const fps = spec.idleFps ?? 4.5;
    framePos = (idleSec * fps) % spec.frames;
    if (form === 1) {
      const b = Math.sin(idleSec * 2.6);
      sy = 1 + b * 0.014;
      sx = 1 - b * 0.009;
      ty = -1.1 * (0.5 - 0.5 * Math.cos(idleSec * 2.6));
    } else if (form === 2) {
      const cycle = ((idleSec * fps) / spec.frames) % 1;
      const hop = Math.sin(cycle * Math.PI);
      ty = -hop * 6.2;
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
    framePos,
    frameIdx,
    loop,
    loopStart,
    loopLen,
    tx,
    ty,
    rot,
    sx,
    sy,
    mirror,
    dustPhase,
  };
}

function drawBlendedStrip(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  spec: LuffySpriteSpec,
  pose: ResolvedPose,
  alpha: number,
  svgScale: number,
  tilt: number,
  squashScaleX: number,
  squashScaleY: number,
  reduced: boolean
) {
  if (alpha <= 0.01) return;
  const renderH = spec.height;
  const renderW = (renderH * spec.frameW) / spec.frameH;
  const anchorX = spec.anchorX ?? 0.5;
  const drawX = -renderW * anchorX;
  const drawY = -renderH + (spec.floorOffset ?? 0);

  const floorIdx = Math.max(0, Math.min(spec.frames - 1, Math.floor(pose.framePos)));
  const frac = pose.framePos - Math.floor(pose.framePos);
  let nextIdx = floorIdx;
  if (pose.loop) {
    if (pose.loopStart !== undefined && pose.loopLen !== undefined) {
      const offset = (floorIdx - pose.loopStart + pose.loopLen) % pose.loopLen;
      nextIdx = pose.loopStart + ((offset + 1) % pose.loopLen);
    } else {
      nextIdx = (floorIdx + 1) % spec.frames;
    }
  } else {
    nextIdx = Math.min(spec.frames - 1, floorIdx + 1);
  }

  // Keep each drawn keyframe 100% crisp for 50% of its beat, then optically cross-blend into next frame
  const blend = !reduced && nextIdx !== floorIdx ? smoothstep(seg(frac, 0.5, 1.0)) : 0;

  ctx.save();
  ctx.translate(CANVAS_ORIGIN_X * svgScale, CANVAS_FLOOR_Y * svgScale);
  ctx.scale(svgScale, svgScale);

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
    ctx.translate(0, -44);
    ctx.rotate((pose.rot * Math.PI) / 180);
    ctx.translate(0, 44);
  }
  if (pose.sx !== 1 || pose.sy !== 1) {
    ctx.scale(pose.sx, pose.sy);
  }

  // Subtle ground speed dust puffs behind feet during fast running
  if (pose.dustPhase !== undefined && !reduced) {
    for (let i = 0; i < 3; i++) {
      const p = (pose.dustPhase * 0.42 + i / 3) % 1;
      const px = -14 - p * 32;
      const py = -3 - p * 12;
      const r = 3.2 + p * 4.5;
      ctx.save();
      ctx.globalAlpha = alpha * (1 - p) * 0.34;
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  if (blend > 0.01) {
    ctx.globalAlpha = alpha * (1 - blend * 0.5);
    ctx.drawImage(
      img,
      floorIdx * spec.frameW,
      0,
      spec.frameW,
      spec.frameH,
      drawX,
      drawY,
      renderW,
      renderH
    );
    ctx.globalAlpha = alpha * blend;
    ctx.drawImage(
      img,
      nextIdx * spec.frameW,
      0,
      spec.frameW,
      spec.frameH,
      drawX,
      drawY,
      renderW,
      renderH
    );
  } else {
    ctx.globalAlpha = alpha;
    ctx.drawImage(
      img,
      floorIdx * spec.frameW,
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
  const canvasCssW = Math.round(CANVAS_SVG_W * svgScale);
  const canvasCssH = Math.round(CANVAS_SVG_H * svgScale);

  // Deterministic SSR & attribute pose snapshot
  const staticPose = resolvePose(
    form,
    action,
    direction,
    progress,
    distance,
    0,
    skillId,
    transformFrom,
    transformTo
  );
  const spec = LUFFY_SPRITES[staticPose.key];
  const renderH = compactSleep ? 68 : spec.height;
  const renderW = (renderH * spec.frameW) / spec.frameH;
  const anchorX = spec.anchorX ?? 0.5;
  const imgX = 34 - renderW * anchorX;
  const imgY = POSE_FLOOR - renderH + (compactSleep ? 4 : (spec.floorOffset ?? 0));

  // Keep latest props in a ref so the 60 FPS canvas loop runs smoothly with zero teardown/restart
  const propsRef = useRef({
    action,
    direction,
    form,
    skillId,
    transformFrom,
    transformTo,
    petHeight,
    progress,
    distance,
    reduced,
    tilt,
    bounceX,
    bounceY,
  });
  propsRef.current = {
    action,
    direction,
    form,
    skillId,
    transformFrom,
    transformTo,
    petHeight,
    progress,
    distance,
    reduced,
    tilt,
    bounceX,
    bounceY,
  };

  // Eagerly preload & GPU-decode all 25 Luffy strips so NO action/transform ever shows blank!
  useEffect(() => {
    if (action === 'sleep') return;
    warmAllLuffyStrips(form);
  }, [action, form]);

  // Persistent 60 FPS GPU-accelerated Canvas renderer with sub-frame cross-blend & 170ms action morph
  useEffect(() => {
    if (compactSleep) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let disposed = false;
    let rafId = 0;
    let paintedOnce = false;
    const originMs = performance.now();
    let lastReadyPose: ResolvedPose | null = null;
    let outgoing: { pose: ResolvedPose; startedAt: number } | null = null;
    let activeKey: LuffySpriteKey | null = null;

    const resizeBacking = (heightPx: number) => {
      const scale = heightPx / 78;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(CANVAS_SVG_W * scale * dpr));
      const h = Math.max(1, Math.round(CANVAS_SVG_H * scale * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return { scale, dpr };
    };

    const paint = (now: number) => {
      if (disposed) return;
      const p = propsRef.current;
      const idleSec = p.reduced ? 0 : (now - originMs) / 1000;
      const targetPose = resolvePose(
        p.form,
        p.action,
        p.direction,
        p.progress,
        p.distance,
        idleSec,
        p.skillId,
        p.transformFrom,
        p.transformTo
      );

      const targetEntry = ensureStrip(targetPose.key, () => {
        if (!disposed && !rafId) paint(performance.now());
      });

      // Bulletproof no-blank guarantee: if target PNG is still decoding, keep showing last ready pose
      const drawPose = targetEntry?.ready ? targetPose : lastReadyPose;
      const drawEntry = drawPose ? stripCache.get(drawPose.key) : null;
      if (!drawPose || !drawEntry?.ready) return;

      // Detect smooth action-to-action strip switch (170ms seamless morph, disabled under reduced-motion)
      if (activeKey && activeKey !== drawPose.key && lastReadyPose && !p.reduced) {
        outgoing = { pose: { ...lastReadyPose }, startedAt: now };
      }
      activeKey = drawPose.key;
      lastReadyPose = drawPose;

      const { scale, dpr } = resizeBacking(p.petHeight);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, CANVAS_SVG_W * scale, CANVAS_SVG_H * scale);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      const sxBounce = rebound(p.bounceX);
      const syBounce = rebound(p.bounceY);
      const chassisSx = 1 - 0.19 * sxBounce + 0.11 * syBounce;
      const chassisSy = 1 - 0.19 * syBounce + 0.11 * sxBounce;

      let incomingAlpha = 1;
      if (outgoing && !p.reduced) {
        const u = smoothstep(clamp((now - outgoing.startedAt) / 170));
        if (u >= 1) {
          outgoing = null;
        } else {
          const outEntry = stripCache.get(outgoing.pose.key);
          if (outEntry?.ready) {
            drawBlendedStrip(
              ctx,
              outEntry.img,
              LUFFY_SPRITES[outgoing.pose.key],
              outgoing.pose,
              1 - u,
              scale,
              p.tilt,
              chassisSx,
              chassisSy,
              true
            );
          }
          incomingAlpha = Math.max(0.18, u);
        }
      } else {
        outgoing = null;
      }

      drawBlendedStrip(
        ctx,
        drawEntry.img,
        LUFFY_SPRITES[drawPose.key],
        drawPose,
        incomingAlpha,
        scale,
        p.tilt,
        chassisSx,
        chassisSy,
        p.reduced
      );

      if (!paintedOnce) {
        paintedOnce = true;
        setCanvasReady(true);
      }
    };

    const loop = (now: number) => {
      rafId = 0;
      if (disposed) return;
      paint(now);
      const p = propsRef.current;
      if (!document.hidden && !p.reduced && p.action !== 'sleep') {
        rafId = requestAnimationFrame(loop);
      }
    };

    const startLoop = () => {
      if (disposed || rafId) return;
      paint(performance.now());
      const p = propsRef.current;
      if (!document.hidden && !p.reduced && p.action !== 'sleep') {
        rafId = requestAnimationFrame(loop);
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    startLoop();

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (rafId) cancelAnimationFrame(rafId);
      setCanvasReady(false);
    };
  }, [compactSleep, reduced, action === 'sleep']);

  // Trigger an immediate paint whenever static reduced-motion/sleep props change
  useEffect(() => {
    if (compactSleep || (!reduced && action !== 'sleep')) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pose = resolvePose(
      form,
      action,
      direction,
      progress,
      distance,
      0,
      skillId,
      transformFrom,
      transformTo
    );
    const draw = () => {
      const entry = stripCache.get(pose.key);
      if (!entry?.ready) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(CANVAS_SVG_W * svgScale * dpr));
      const h = Math.max(1, Math.round(CANVAS_SVG_H * svgScale * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, CANVAS_SVG_W * svgScale, CANVAS_SVG_H * svgScale);
      drawBlendedStrip(
        ctx,
        entry.img,
        LUFFY_SPRITES[pose.key],
        pose,
        1,
        svgScale,
        tilt,
        1,
        1,
        true
      );
      setCanvasReady(true);
    };
    const entry = ensureStrip(pose.key, draw);
    if (entry?.ready) draw();
  }, [
    compactSleep,
    reduced,
    action,
    form,
    direction,
    progress,
    distance,
    skillId,
    transformFrom,
    transformTo,
    svgScale,
    tilt,
  ]);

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
  const stripW = spec.frameW * spec.frames;

  return (
    <span className="site-pet-luffy-wrap pointer-events-none relative block h-full w-full">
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
                  viewBox={`0 0 ${spec.frameW} ${spec.frameH}`}
                  overflow="hidden"
                >
                  <image
                    href={spec.url}
                    x={-staticPose.frameIdx * spec.frameW}
                    y="0"
                    width={stripW}
                    height={spec.frameH}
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
            bottom: 0,
            width: canvasCssW,
            height: canvasCssH,
            transform: 'translateX(-50%)',
          }}
        />
      )}
    </span>
  );
});
