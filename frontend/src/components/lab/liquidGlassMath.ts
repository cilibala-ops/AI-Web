export function buildLiquidDisplacementMap(w: number, h: number, radius: number, bevel: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(w, h);
  const { data } = img;
  const bx = w / 2 - radius;
  const by = h / 2 - radius;

  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - h / 2;
    const qy = Math.max(Math.abs(py) - by, 0);
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2;
      const qx = Math.max(Math.abs(px) - bx, 0);
      const idx = (y * w + x) * 4;
      data[idx] = data[idx + 1] = 128;
      data[idx + 3] = 255;
      if (!qx && !qy && bevel <= radius) continue;

      // Distance and outward normal of the rounded box. Extend the edge
      // slope through the clipped corners to avoid a seam at the mask.
      const length = Math.hypot(qx, qy);
      // A wide studio bevel may reach beyond the quarter-circle into
      // the rectangular core. There the normal follows the nearest side.
      const dx = w / 2 - Math.abs(px);
      const dy = h / 2 - Math.abs(py);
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
      const offset = 127 * slope / length;
      data[idx] = 128 - Math.sign(px) * qx * offset;
      data[idx + 1] = 128 - Math.sign(py) * qy * offset;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}
