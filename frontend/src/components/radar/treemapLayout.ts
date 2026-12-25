interface WeightedItem {
  weight: number;
}

export interface TreemapRect<T extends WeightedItem = WeightedItem> {
  item: T;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Pack largest first along the short side of the remaining box. Adding a
// tile to the strip must not worsen its most elongated rectangle.
export function computeTreemap<T extends WeightedItem>(
  items: readonly T[],
  width: number,
  height: number
): TreemapRect<T>[] {
  if (!(width > 0 && height > 0 && Number.isFinite(width * height))) return [];
  const sorted = items
    .filter((item) => Number.isFinite(item.weight) && item.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  if (!sorted.length) return [];

  const weights = sorted.map((item) => item.weight / sorted[0].weight);
  const square = packStrips(sorted, weights, width, height, 1);
  const worstRatio = (rects: TreemapRect<T>[]) =>
    rects.reduce((worst, r) => Math.max(worst, r.width / r.height, r.height / r.width), 1);
  const ratio = worstRatio(square);
  if (ratio <= 2.5) return square;

  // Greedy square strips can leave a sliver at the end. Try a slightly
  // wider tile shape, keeping it only if the worst actual ratio improves.
  const alternate = packStrips(sorted, weights, width, height, Math.SQRT2);
  return alternate.length === square.length && worstRatio(alternate) < ratio ? alternate : square;
}

function packStrips<T extends WeightedItem>(
  sorted: T[],
  weights: number[],
  width: number,
  height: number,
  targetRatio: number
): TreemapRect<T>[] {
  let remaining = weights.reduce((sum, w) => sum + w, 0);
  const rects: TreemapRect<T>[] = [];
  let x = 0,
    y = 0;
  let start = 0;
  while (start < sorted.length && remaining > 0 && x < width && y < height) {
    const w = width - x,
      h = height - y;
    const column = w >= h;
    const long = Math.max(w, h),
      short = Math.min(w, h);
    const worst = (sum: number, smallest: number) => {
      const thickness = long * (sum / remaining) * targetRatio;
      return Math.max(
        thickness / (short * (smallest / sum)),
        (short * (weights[start] / sum)) / thickness
      );
    };

    let end = start + 1;
    let sum = weights[start];
    while (end < sorted.length) {
      const next = sum + weights[end];
      if (worst(next, weights[end]) > worst(sum, weights[end - 1])) break;
      sum = next;
      end++;
    }

    // Snap final edges to the box, avoiding cumulative floating-point gaps.
    const thickness = end === sorted.length ? long : long * Math.min(1, sum / remaining);
    let cursor = 0;
    for (let i = start; i < end; i++) {
      const next = i === end - 1 ? short : Math.min(short, cursor + short * (weights[i] / sum));
      const left = column ? x : Math.min(width, x + cursor);
      const top = column ? Math.min(height, y + cursor) : y;
      rects.push({
        item: sorted[i],
        x: left,
        y: top,
        width: Math.min(width - left, column ? thickness : next - cursor),
        height: Math.min(height - top, column ? next - cursor : thickness),
      });
      cursor = next;
    }
    if (column) x += thickness;
    else y += thickness;
    remaining -= sum;
    start = end;
  }
  return rects;
}
