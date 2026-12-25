// Fluid 3-stage optical cosmic genesis for the wormhole nebula:
//   1) Singularity spark & spiraling stardust trails (drawn frame-locked on lights canvas)
//   2) Soft-focus cosmic mist billowing & uncoiling outward from the wormhole throat
//   3) Full-resolution nebula smoothly focusing in inside the mist with multi-stop
//      Gaussian radial feathering — zero hard edges, zero pixel-threshold blotches.

export const REVEAL_DURATION_MS = 3200;

export interface GenesisState {
  /** 0..1 normalized master progress */
  norm: number;
  /** Leading soft-focus mist expansion (0..1) */
  mistEase: number;
  mistAlpha: number;
  mistScale: number;
  mistRotation: number;
  /** Trailing razor-sharp nebula focus (0..1) */
  sharpEase: number;
  sharpAlpha: number;
  sharpScale: number;
  sharpRotation: number;
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (t: number) => t * t * (3 - 2 * t);

export function computeGenesisState(normalizedTime: number): GenesisState {
  const norm = clamp(normalizedTime, 0, 1);

  // Soft-focus mist leads ahead so luminous cosmic gas drifts outward first.
  const mRaw = clamp((norm - 0.05) / 0.77, 0, 1);
  const mistEase = 1 - Math.pow(1 - mRaw, 3);
  const mistAlpha = smoothstep(clamp(mRaw / 0.35, 0, 1)) * (1 - 0.35 * smoothstep(clamp((norm - 0.45) / 0.55, 0, 1)));
  const mistScale = 0.56 + 0.44 * mistEase;
  const mistRotation = -0.21 * (1 - mistEase) + 0;

  // Sharp nebula follows gracefully inside the mist, locking cleanly into 1.0 / 0deg.
  const sRaw = clamp((norm - 0.16) / 0.84, 0, 1);
  const sharpEase = smoothstep(sRaw);
  const sharpAlpha = smoothstep(clamp(sRaw / 0.32, 0, 1));
  const sharpScale = 0.84 + 0.16 * sharpEase;
  const sharpRotation = -0.095 * (1 - sharpEase) + 0;

  return {
    norm,
    mistEase,
    mistAlpha,
    mistScale,
    mistRotation,
    sharpEase,
    sharpAlpha,
    sharpScale,
    sharpRotation,
  };
}

/**
 * Produces a soft, dreamy, zero-banding optical mist texture via two-step
 * GPU downscaling (works identically across Chrome, Safari, Firefox, and iOS
 * without relying on expensive CanvasRenderingContext2D.filter).
 */
export function buildMistCanvas(source: CanvasImageSource, fullW: number, fullH: number): HTMLCanvasElement {
  const aspect = fullW / Math.max(1, fullH);
  const midW = Math.max(48, Math.round(220));
  const midH = Math.max(32, Math.round(midW / aspect));
  const mid = document.createElement('canvas');
  mid.width = midW;
  mid.height = midH;
  const midCtx = mid.getContext('2d');
  if (midCtx) {
    midCtx.imageSmoothingEnabled = true;
    midCtx.imageSmoothingQuality = 'high';
    midCtx.drawImage(source, 0, 0, midW, midH);
  }

  const mistW = Math.max(24, Math.round(76));
  const mistH = Math.max(16, Math.round(mistW / aspect));
  const mist = document.createElement('canvas');
  mist.width = mistW;
  mist.height = mistH;
  const mistCtx = mist.getContext('2d');
  if (mistCtx) {
    mistCtx.imageSmoothingEnabled = true;
    mistCtx.imageSmoothingQuality = 'high';
    mistCtx.drawImage(mid, 0, 0, mistW, mistH);
  }
  return mist;
}

function applyGaussianRadialMask(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number
) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.globalAlpha = 1;
  if (radius <= 1) {
    ctx.clearRect(0, 0, w, h);
    ctx.restore();
    return;
  }
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  // Wide 5-stop Gaussian-like falloff so there is never a visible circular edge.
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.36, 'rgba(0,0,0,0.92)');
  grad.addColorStop(0.58, 'rgba(0,0,0,0.58)');
  grad.addColorStop(0.80, 'rgba(0,0,0,0.18)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

export function renderGenesisFrame(
  backdrop: CanvasRenderingContext2D,
  stageCanvas: HTMLCanvasElement,
  stageCtx: CanvasRenderingContext2D,
  mistCanvas: HTMLCanvasElement,
  sharpSource: CanvasImageSource,
  fullW: number,
  fullH: number,
  cx: number,
  cy: number,
  normalizedTime: number
) {
  const state = computeGenesisState(normalizedTime);
  const maxR = Math.hypot(Math.max(cx, fullW - cx), Math.max(cy, fullH - cy)) || 1;

  backdrop.save();
  backdrop.setTransform(1, 0, 0, 1, 0, 0);
  backdrop.globalCompositeOperation = 'source-over';
  backdrop.clearRect(0, 0, fullW, fullH);

  // Pass 1: Leading soft-focus cosmic mist billowing & uncoiling outward from (cx, cy).
  if (state.mistAlpha > 0.002 && state.mistEase > 0.002) {
    backdrop.save();
    backdrop.translate(cx, cy);
    backdrop.rotate(state.mistRotation);
    backdrop.scale(state.mistScale, state.mistScale);
    backdrop.translate(-cx, -cy);
    backdrop.globalAlpha = state.mistAlpha;
    backdrop.imageSmoothingEnabled = true;
    backdrop.imageSmoothingQuality = 'high';
    backdrop.drawImage(mistCanvas, 0, 0, fullW, fullH);
    backdrop.restore();
    applyGaussianRadialMask(backdrop, fullW, fullH, cx, cy, maxR * (0.04 + 1.85 * state.mistEase));
  }

  // Pass 2: Full-resolution nebula smoothly focusing in inside the mist.
  if (state.sharpAlpha > 0.002 && state.sharpEase > 0.002) {
    stageCtx.setTransform(1, 0, 0, 1, 0, 0);
    stageCtx.globalCompositeOperation = 'source-over';
    stageCtx.globalAlpha = 1;
    stageCtx.clearRect(0, 0, fullW, fullH);

    stageCtx.save();
    stageCtx.translate(cx, cy);
    stageCtx.rotate(state.sharpRotation);
    stageCtx.scale(state.sharpScale, state.sharpScale);
    stageCtx.translate(-cx, -cy);
    stageCtx.globalAlpha = state.sharpAlpha;
    stageCtx.imageSmoothingEnabled = true;
    stageCtx.imageSmoothingQuality = 'high';
    stageCtx.drawImage(sharpSource, 0, 0, fullW, fullH);
    stageCtx.restore();

    if (state.sharpEase < 0.999) {
      applyGaussianRadialMask(stageCtx, fullW, fullH, cx, cy, maxR * (0.03 + 2.15 * state.sharpEase));
    }

    backdrop.globalCompositeOperation = 'source-over';
    backdrop.globalAlpha = 1;
    backdrop.drawImage(stageCanvas, 0, 0);
  }

  backdrop.restore();
}
