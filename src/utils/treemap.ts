/**
 * Squarified treemap (Bruls, Huizing, van Wijk): lays out values in a rectangle so that
 * blocks stay close to squares. Values must be sorted in decreasing order; zeros are skipped.
 */
export interface TreemapRect {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function worst(row: number[], side: number, total: number, area: number): number {
  if (!row.length) return Infinity;
  const s = row.reduce((a, b) => a + b, 0) * (area / total);
  const rMax = Math.max(...row) * (area / total);
  const rMin = Math.min(...row) * (area / total);
  const s2 = s * s;
  const w2 = side * side;
  return Math.max((w2 * rMax) / s2, s2 / (w2 * rMin));
}

export function squarify(values: number[], x: number, y: number, w: number, h: number): TreemapRect[] {
  const items = values.map((v, i) => ({ v, i })).filter((it) => it.v > 0);
  const total = items.reduce((a, b) => a + b.v, 0);
  const out: TreemapRect[] = [];
  if (!items.length || w <= 0 || h <= 0) return out;
  const area = w * h;
  let rx = x;
  let ry = y;
  let rw = w;
  let rh = h;
  let k = 0;
  while (k < items.length) {
    const side = Math.min(rw, rh);
    const row: typeof items = [];
    let best = Infinity;
    while (k < items.length) {
      const next = [...row, items[k]].map((it) => it.v);
      const score = worst(next, side, total, area);
      if (row.length && score > best) break;
      row.push(items[k]);
      best = score;
      k += 1;
    }
    const rowSum = row.reduce((a, b) => a + b.v, 0) * (area / total);
    if (rw >= rh) {
      // Column on the left.
      const colW = rowSum / rh;
      let cy = ry;
      for (const it of row) {
        const hh = (it.v * (area / total)) / colW;
        out.push({ index: it.i, x: rx, y: cy, w: colW, h: hh });
        cy += hh;
      }
      rx += colW;
      rw -= colW;
    } else {
      // Row on the top.
      const rowH = rowSum / rw;
      let cx = rx;
      for (const it of row) {
        const ww = (it.v * (area / total)) / rowH;
        out.push({ index: it.i, x: cx, y: ry, w: ww, h: rowH });
        cx += ww;
      }
      ry += rowH;
      rh -= rowH;
    }
  }
  return out;
}
