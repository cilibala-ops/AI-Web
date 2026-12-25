// Fluid 3-stage optical cosmic genesis for the wormhole nebula:
//   1) Singularity spark & spiraling stardust trails (drawn frame-locked on lights canvas)
//   2) Soft-focus cosmic mist billowing & uncoiling outward from the wormhole throat
//   3) Nebula smoothly focusing in inside the mist using a pre-baked Gaussian
//      radial mask sprite at animation resolution (zero per-frame gradient allocations,
//      ~6x lower fill rate during motion, instant synchronous swap to full-res on finish).

export const REVEAL_DURATION_MS = 3200;
const ANIM_MAX_PIXELS = 320_000;
const TAU = Math.PI * 2;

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
  sharpMaskStrength: number;
  sharpScale: number;
  sharpRotation: number;
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (t: number) => t * t * (3 - 2 * t);

export function computeGenesisState(normalizedTime: number): GenesisState {
  const norm = clamp(normalizedTime, 0, 1);
  // Fade both effects out together once the sharp mask covers every corner.
  const sharpMaskStrength = 1 - smoothstep(clamp((norm - 0.84) / 0.15, 0, 1));

  // Soft-focus mist leads ahead so luminous cosmic gas drifts outward first.
  // Keep scale >= 1 and rotation = 0 so the rectangular canvas edges stay strictly
  // outside the viewport at every frame (no exposed tilted border on the right edge).
  const mRaw = clamp((norm - 0.05) / 0.77, 0, 1);
  const mistEase = 1 - Math.pow(1 - mRaw, 3);
  const mistAlpha =
    smoothstep(clamp(mRaw / 0.35, 0, 1)) *
    (1 - 0.35 * smoothstep(clamp((norm - 0.45) / 0.55, 0, 1))) *
    sharpMaskStrength;
  const mistScale = 1 + 0.14 * (1 - mistEase);
  const mistRotation = 0;

  // Sharp nebula follows gracefully inside the mist, settling smoothly into 1.0.
  const sRaw = clamp((norm - 0.16) / 0.84, 0, 1);
  const sharpEase = smoothstep(sRaw);
  const sharpAlpha = smoothstep(clamp(sRaw / 0.32, 0, 1));
  const sharpScale = 1 + 0.08 * (1 - sharpEase);
  const sharpRotation = 0;

  return {
    norm,
    mistEase,
    mistAlpha,
    mistScale,
    mistRotation,
    sharpEase,
    sharpAlpha,
    sharpMaskStrength,
    sharpScale,
    sharpRotation,
  };
}

let cachedMaskSprite: HTMLCanvasElement | null = null;

function getInverseGaussianMaskSprite(): HTMLCanvasElement {
  if (cachedMaskSprite) return cachedMaskSprite;
  const size = 256;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.36, 'rgba(0,0,0,0.08)');
    grad.addColorStop(0.58, 'rgba(0,0,0,0.42)');
    grad.addColorStop(0.8, 'rgba(0,0,0,0.82)');
    grad.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  cachedMaskSprite = canvas;
  return canvas;
}

export interface GenesisRenderer {
  readonly animW: number;
  readonly animH: number;
  updateSharpSource: (source: CanvasImageSource) => void;
  renderFrame: (backdrop: CanvasRenderingContext2D, normalizedTime: number) => void;
}

/**
 * Prepares lightweight GPU textures once for the 3.2s genesis motion:
 *  - mistCanvas (~76px wide two-step downscale for silky, zero-banding optical glow)
 *  - sharpAnimCanvas (capped at ~320K px so moving/rotating frames stay locked at 60/120fps)
 *  - stageCanvas (matching ~320K px scratch buffer)
 */
export function createGenesisRenderer(
  source: CanvasImageSource,
  fullW: number,
  fullH: number,
  cxNorm: number,
  cyNorm: number
): GenesisRenderer | null {
  const animScale = Math.min(1, Math.sqrt(ANIM_MAX_PIXELS / Math.max(1, fullW * fullH)));
  const animW = Math.max(1, Math.round(fullW * animScale));
  const animH = Math.max(1, Math.round(fullH * animScale));
  const cx = cxNorm * animW;
  const cy = cyNorm * animH;
  const maxR = Math.hypot(Math.max(cx, animW - cx), Math.max(cy, animH - cy)) || 1;

  const sharpAnimCanvas = document.createElement('canvas');
  sharpAnimCanvas.width = animW;
  sharpAnimCanvas.height = animH;
  const sharpAnimCtx = sharpAnimCanvas.getContext('2d');

  const stageCanvas = document.createElement('canvas');
  stageCanvas.width = animW;
  stageCanvas.height = animH;
  const stageCtx = stageCanvas.getContext('2d');

  if (!sharpAnimCtx || !stageCtx) return null;

  const aspect = animW / Math.max(1, animH);
  const midW = Math.max(48, 220);
  const midH = Math.max(32, Math.round(midW / aspect));
  const midCanvas = document.createElement('canvas');
  midCanvas.width = midW;
  midCanvas.height = midH;
  const midCtx = midCanvas.getContext('2d');

  const mistW = Math.max(24, 76);
  const mistH = Math.max(16, Math.round(mistW / aspect));
  const mistCanvas = document.createElement('canvas');
  mistCanvas.width = mistW;
  mistCanvas.height = mistH;
  const mistCtx = mistCanvas.getContext('2d');

  const maskSprite = getInverseGaussianMaskSprite();

  const updateSharpSource = (nextSource: CanvasImageSource) => {
    sharpAnimCtx.imageSmoothingEnabled = true;
    sharpAnimCtx.imageSmoothingQuality = 'high';
    sharpAnimCtx.clearRect(0, 0, animW, animH);
    sharpAnimCtx.drawImage(nextSource, 0, 0, animW, animH);

    if (midCtx && mistCtx) {
      midCtx.imageSmoothingEnabled = true;
      midCtx.imageSmoothingQuality = 'high';
      midCtx.drawImage(sharpAnimCanvas, 0, 0, midW, midH);
      mistCtx.imageSmoothingEnabled = true;
      mistCtx.imageSmoothingQuality = 'high';
      mistCtx.drawImage(midCanvas, 0, 0, mistW, mistH);
    }
  };

  updateSharpSource(source);

  function drawMaskedLayer(
    ctx: CanvasRenderingContext2D,
    img: CanvasImageSource,
    scale: number,
    rotation: number,
    alpha: number,
    radius: number,
    maskStrength: number
  ) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, animW, animH);

    if (maskStrength > 0) {
      if (radius <= 1) {
        ctx.restore();
        return;
      }
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.clip();
    }

    const pivotX = clamp(cx, 0, animW);
    const pivotY = clamp(cy, 0, animH);
    ctx.save();
    ctx.translate(pivotX, pivotY);
    if (rotation) ctx.rotate(rotation);
    ctx.scale(scale, scale);
    ctx.translate(-pivotX, -pivotY);
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(img, 0, 0, animW, animH);
    ctx.restore();

    if (maskStrength > 0) {
      // Retain 1 - strength * (1 - Gaussian) without a second image draw.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = maskStrength;
      ctx.drawImage(maskSprite, cx - radius, cy - radius, radius * 2, radius * 2);
    }
    ctx.restore();
  }

  function renderFrame(backdrop: CanvasRenderingContext2D, normalizedTime: number) {
    const state = computeGenesisState(normalizedTime);
    if (state.mistAlpha > 0 && state.mistEase > 0.003) {
      drawMaskedLayer(
        backdrop,
        mistCanvas,
        state.mistScale,
        state.mistRotation,
        state.mistAlpha,
        maxR * (0.04 + 1.85 * state.mistEase),
        1
      );
    } else {
      backdrop.setTransform(1, 0, 0, 1, 0, 0);
      backdrop.globalCompositeOperation = 'source-over';
      backdrop.clearRect(0, 0, animW, animH);
    }

    if (state.sharpAlpha > 0.003 && state.sharpEase > 0.003) {
      const rSharp = maxR * (0.03 + 2.15 * state.sharpEase);
      drawMaskedLayer(
        stageCtx!,
        sharpAnimCanvas,
        state.sharpScale,
        state.sharpRotation,
        state.sharpAlpha,
        rSharp,
        state.sharpMaskStrength
      );
      backdrop.setTransform(1, 0, 0, 1, 0, 0);
      backdrop.globalCompositeOperation = 'source-over';
      backdrop.globalAlpha = 1;
      backdrop.drawImage(stageCanvas, 0, 0);
    }
  }

  return { animW, animH, updateSharpSource, renderFrame };
}
