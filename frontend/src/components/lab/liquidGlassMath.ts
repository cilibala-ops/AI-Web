const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0xff008080]).buffer)[0] === 0x80;
const NEUTRAL_PIXEL_U32 = IS_LITTLE_ENDIAN ? 0xff008080 : 0x808000ff;

export function fillLiquidDisplacementPixels(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  radius: number,
  bevel: number
): Uint8ClampedArray {
  if (w <= 0 || h <= 0) return data;
  new Uint32Array(data.buffer, data.byteOffset, w * h).fill(NEUTRAL_PIXEL_U32);

  const halfW = w / 2;
  const halfH = h / 2;
  const bx = halfW - radius;
  const by = halfH - radius;
  const flatHalfX = Math.min(bx, halfW - bevel);
  const hasFlatSpan = flatHalfX > 0.5;
  const skipLeftEnd = hasFlatSpan ? Math.floor(halfW - flatHalfX - 0.5) : -1;
  const skipRightStart = hasFlatSpan
    ? Math.max(skipLeftEnd + 1, Math.ceil(halfW + flatHalfX - 0.5))
    : w;

  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - halfH;
    const absPy = Math.abs(py);
    const qy = absPy > by ? absPy - by : 0;
    const dy = halfH - absPy;
    const canSkipInterior = qy === 0 && dy >= bevel && skipRightStart > skipLeftEnd + 1;
    const rowBase = y * w * 4;

    for (let x = 0; x < w; x++) {
      if (canSkipInterior && x > skipLeftEnd && x < skipRightStart) {
        x = skipRightStart - 1;
        continue;
      }
      const px = x + 0.5 - halfW;
      const absPx = Math.abs(px);
      const qx = absPx > bx ? absPx - bx : 0;
      if (!qx && !qy && bevel <= radius) continue;

      const idx = rowBase + x * 4;
      // Distance and outward normal of the rounded box. Extend the edge
      // slope through the clipped corners to avoid a seam at the mask.
      const length = Math.hypot(qx, qy);
      // A wide studio bevel may reach beyond the quarter-circle into
      // the rectangular core. There the normal follows the nearest side.
      const dx = halfW - absPx;
      const depth = length ? radius - length : Math.min(dx, dy);
      if (depth >= bevel) continue;

      // Smoothstep eases the inward bend to zero at the flat center.
      // For the Wormhole defaults, peak slope = 1.5 * 6 / 16 < 1, so samples never reverse direction.
      const t = Math.max(0, depth) / bevel;
      const slope = 1 - t * t * (3 - 2 * t);
      if (!length) {
        if (dx < dy) data[idx] = 128 - Math.sign(px) * 127 * slope;
        else data[idx + 1] = 128 - Math.sign(py) * 127 * slope;
        continue;
      }
      const offset = (127 * slope) / length;
      data[idx] = 128 - Math.sign(px) * qx * offset;
      data[idx + 1] = 128 - Math.sign(py) * qy * offset;
    }
  }

  return data;
}

const MAX_MAP_CACHE = 48;
const mapCache = new Map<string, string>();
let reusableCanvas: HTMLCanvasElement | null = null;

export function buildLiquidDisplacementMap(
  w: number,
  h: number,
  radius: number,
  bevel: number
): string {
  if (w <= 0 || h <= 0) return '';
  const key = `${w}x${h}:${radius}:${bevel}`;
  const cached = mapCache.get(key);
  if (cached !== undefined) {
    // Refresh LRU order.
    mapCache.delete(key);
    mapCache.set(key, cached);
    return cached;
  }

  const canvas = reusableCanvas ?? document.createElement('canvas');
  reusableCanvas = canvas;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(w, h);
  fillLiquidDisplacementPixels(img.data, w, h, radius, bevel);
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL('image/png');
  mapCache.set(key, url);
  if (mapCache.size > MAX_MAP_CACHE) {
    const oldest = mapCache.keys().next().value;
    if (oldest !== undefined) mapCache.delete(oldest);
  }
  return url;
}
