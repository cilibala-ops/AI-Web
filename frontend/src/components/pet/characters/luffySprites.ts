import f1Dragged from '../../../assets/pet/luffy/f1-dragged.png';
import f1EatMeat from '../../../assets/pet/luffy/f1-eat-meat.png';
import f1G2JetPistol from '../../../assets/pet/luffy/f1-g2-jet-pistol.png';
import f1G2Steam from '../../../assets/pet/luffy/f1-g2-steam.png';
import f1G3Balloon from '../../../assets/pet/luffy/f1-g3-balloon.png';
import f1G3GigantPistol from '../../../assets/pet/luffy/f1-g3-gigant-pistol.png';
import f1Idle from '../../../assets/pet/luffy/f1-idle.png';
import f1Run from '../../../assets/pet/luffy/f1-run.png';
import f1Sleep from '../../../assets/pet/luffy/f1-sleep.png';
import f2Bound from '../../../assets/pet/luffy/f2-bound.png';
import f2Culverin from '../../../assets/pet/luffy/f2-culverin.png';
import f2Idle from '../../../assets/pet/luffy/f2-idle.png';
import f2KongGun from '../../../assets/pet/luffy/f2-kong-gun.png';
import f2KongOrgan from '../../../assets/pet/luffy/f2-kong-organ.png';
import f2LeoBazooka from '../../../assets/pet/luffy/f2-leo-bazooka.png';
import f3Bajrang from '../../../assets/pet/luffy/f3-bajrang.png';
import f3Drums from '../../../assets/pet/luffy/f3-drums.png';
import f3Idle from '../../../assets/pet/luffy/f3-idle.png';
import f3JumpRope from '../../../assets/pet/luffy/f3-jump-rope.png';
import f3Lightning from '../../../assets/pet/luffy/f3-lightning.png';
import f3Run from '../../../assets/pet/luffy/f3-run.png';
import f3ToonPop from '../../../assets/pet/luffy/f3-toon-pop.png';
import tx1to2 from '../../../assets/pet/luffy/tx-1to2.png';
import tx2to3 from '../../../assets/pet/luffy/tx-2to3.png';
import tx3to1 from '../../../assets/pet/luffy/tx-3to1.png';
import { LUFFY_WALK_STEP_PX } from '../petEngine';
import type { PetFormId } from '../types';

export type LuffySpriteKey =
  | 'f1-idle'
  | 'f1-run'
  | 'f1-eat-meat'
  | 'f1-g2-steam'
  | 'f1-g2-jet-pistol'
  | 'f1-g3-gigant-pistol'
  | 'f1-g3-balloon'
  | 'f1-sleep'
  | 'f1-dragged'
  | 'f2-idle'
  | 'f2-bound'
  | 'f2-kong-gun'
  | 'f2-kong-organ'
  | 'f2-culverin'
  | 'f2-leo-bazooka'
  | 'f3-idle'
  | 'f3-run'
  | 'f3-drums'
  | 'f3-lightning'
  | 'f3-bajrang'
  | 'f3-jump-rope'
  | 'f3-toon-pop'
  | 'tx-1to2'
  | 'tx-2to3'
  | 'tx-3to1';

export interface LuffySpriteSpec {
  url: string;
  /** Number of horizontal animation frames packed into the strip. */
  frames: number;
  /** Single frame pixel width & height (`stripWidth === frames * frameW`). */
  frameW: number;
  frameH: number;
  /** Render height in 68x78 SVG coordinate units (feet anchored cleanly at POSE_FLOOR = 74). */
  height: number;
  /** Horizontal body center anchor (0..1) placed at x = 34 so forward attacks extend naturally. */
  anchorX?: number;
  /** Vertical baseline nudge in SVG units (positive lowers slightly, negative lifts). */
  floorOffset?: number;
  /** True when source frames face RIGHT and should mirror when facing left. */
  directional?: boolean;
  /** Idle loop speed in frames/sec for looping 4-frame idle strips. */
  idleFps?: number;
  /** Pixels of horizontal travel per animation frame for distance-locked locomotion strips. */
  strideStepPx?: number;
}

export const LUFFY_SPRITES: Record<LuffySpriteKey, LuffySpriteSpec> = {
  // Form 1 · 草帽小子 (Post-Timeskip / Gear 2 / Gear 3)
  'f1-idle': { url: f1Idle, frames: 4, frameW: 82, frameH: 180, height: 104, idleFps: 4.4 },
  'f1-run': {
    url: f1Run,
    frames: 6,
    frameW: 150,
    frameH: 180,
    height: 104,
    directional: true,
    strideStepPx: LUFFY_WALK_STEP_PX / 3,
  },
  'f1-eat-meat': { url: f1EatMeat, frames: 6, frameW: 99, frameH: 180, height: 105 },
  'f1-g2-steam': { url: f1G2Steam, frames: 6, frameW: 176, frameH: 172, height: 105 },
  'f1-g2-jet-pistol': {
    url: f1G2JetPistol,
    frames: 6,
    frameW: 177,
    frameH: 150,
    height: 114,
    anchorX: 0.39,
    directional: true,
  },
  'f1-g3-gigant-pistol': {
    url: f1G3GigantPistol,
    frames: 6,
    frameW: 209,
    frameH: 165,
    height: 116,
    anchorX: 0.41,
    directional: true,
  },
  'f1-g3-balloon': { url: f1G3Balloon, frames: 6, frameW: 157, frameH: 175, height: 108 },
  'f1-sleep': { url: f1Sleep, frames: 1, frameW: 130, frameH: 220, height: 76, floorOffset: 1 },
  'f1-dragged': { url: f1Dragged, frames: 1, frameW: 213, frameH: 230, height: 104, anchorX: 0.48 },

  // Form 2 · 四档·弹力人 (Gear 4 Boundman)
  'f2-idle': { url: f2Idle, frames: 4, frameW: 170, frameH: 185, height: 122, idleFps: 6.8 },
  'f2-bound': {
    url: f2Bound,
    frames: 6,
    frameW: 162,
    frameH: 148,
    height: 122,
    anchorX: 0.48,
    directional: true,
    strideStepPx: 11,
  },
  'f2-kong-gun': {
    url: f2KongGun,
    frames: 6,
    frameW: 170,
    frameH: 142,
    height: 122,
    anchorX: 0.44,
    directional: true,
  },
  'f2-kong-organ': {
    url: f2KongOrgan,
    frames: 6,
    frameW: 163,
    frameH: 138,
    height: 122,
    anchorX: 0.44,
    directional: true,
  },
  'f2-culverin': {
    url: f2Culverin,
    frames: 6,
    frameW: 177,
    frameH: 150,
    height: 124,
    anchorX: 0.44,
    directional: true,
  },
  'f2-leo-bazooka': {
    url: f2LeoBazooka,
    frames: 6,
    frameW: 152,
    frameH: 140,
    height: 120,
    anchorX: 0.48,
    directional: true,
  },

  // Form 3 · 五档·太阳神尼卡 (Gear 5 Sun God Nika)
  'f3-idle': {
    url: f3Idle,
    frames: 4,
    frameW: 121,
    frameH: 185,
    height: 114,
    floorOffset: -4,
    idleFps: 5.4,
  },
  'f3-run': {
    url: f3Run,
    frames: 6,
    frameW: 160,
    frameH: 132,
    height: 110,
    anchorX: 0.49,
    floorOffset: -2,
    directional: true,
    strideStepPx: 8.5,
  },
  'f3-drums': {
    url: f3Drums,
    frames: 6,
    frameW: 155,
    frameH: 165,
    height: 114,
    floorOffset: -4,
  },
  'f3-lightning': {
    url: f3Lightning,
    frames: 6,
    frameW: 172,
    frameH: 165,
    height: 122,
    anchorX: 0.44,
    floorOffset: -4,
    directional: true,
  },
  'f3-bajrang': {
    url: f3Bajrang,
    frames: 6,
    frameW: 153,
    frameH: 155,
    height: 128,
    anchorX: 0.46,
    floorOffset: -4,
    directional: true,
  },
  'f3-jump-rope': {
    url: f3JumpRope,
    frames: 6,
    frameW: 145,
    frameH: 165,
    height: 116,
    floorOffset: -3,
  },
  'f3-toon-pop': {
    url: f3ToonPop,
    frames: 6,
    frameW: 171,
    frameH: 165,
    height: 116,
    floorOffset: -2,
  },

  // Three-stage continuous 6-frame transform cinematics
  'tx-1to2': { url: tx1to2, frames: 6, frameW: 154, frameH: 160, height: 120 },
  'tx-2to3': { url: tx2to3, frames: 6, frameW: 154, frameH: 160, height: 122, floorOffset: -2 },
  'tx-3to1': { url: tx3to1, frames: 6, frameW: 99, frameH: 160, height: 108 },
};

export const LUFFY_ALL_SPRITE_KEYS: readonly LuffySpriteKey[] = Object.keys(
  LUFFY_SPRITES
) as LuffySpriteKey[];

export const LUFFY_FORM_PRELOAD: Record<PetFormId, readonly LuffySpriteKey[]> = {
  1: [
    'f1-idle',
    'f1-eat-meat',
    'f1-g2-steam',
    'f1-g2-jet-pistol',
    'f1-g3-gigant-pistol',
    'f1-g3-balloon',
    'f1-sleep',
    'f1-dragged',
    'tx-1to2',
  ],
  2: [
    'f2-idle',
    'f2-bound',
    'f2-kong-gun',
    'f2-kong-organ',
    'f2-culverin',
    'f2-leo-bazooka',
    'tx-2to3',
  ],
  3: [
    'f3-idle',
    'f3-run',
    'f3-drums',
    'f3-lightning',
    'f3-bajrang',
    'f3-jump-rope',
    'f3-toon-pop',
    'tx-3to1',
  ],
};
