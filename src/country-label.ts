// 国名を領土の形に合わせて置く計算（描画はしない）。領土をマス目に塗り、主軸と曲がりに沿って、全文字が領土に収まる最大の大きさを探す。

export interface Glyph {
  x: number;
  z: number;
  /** 文字の向き（x 軸から z 軸の向きに測った角度） */
  angle: number;
}
export interface LabelFit {
  /** 文字の高さ（座標と同じ単位） */
  size: number;
  glyphs: Glyph[];
}

const CELLS = 72;
/** これより急な向きは縦書きにする（ラジアン） */
export const STEEP = 1.1;

interface Grid {
  x0: number;
  z0: number;
  cell: number;
  w: number;
  h: number;
  land: Uint8Array;
}

/** 多角形の輪（[x,z,x,z…]。穴も含む）を偶奇規則で塗る */
function rasterize(rings: number[][]): Grid {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const r of rings)
    for (let i = 0; i < r.length; i += 2) {
      x0 = Math.min(x0, r[i]);
      x1 = Math.max(x1, r[i]);
      z0 = Math.min(z0, r[i + 1]);
      z1 = Math.max(z1, r[i + 1]);
    }
  const cell = Math.max(x1 - x0, z1 - z0, 1e-6) / CELLS;
  const w = Math.ceil((x1 - x0) / cell) + 1, h = Math.ceil((z1 - z0) / cell) + 1;
  const cross: number[][] = Array.from({ length: h }, () => []);
  for (const r of rings)
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const ax = r[j], az = r[j + 1], bx = r[i], bz = r[i + 1];
      if (az === bz) continue;
      const lo = Math.min(az, bz), hi = Math.max(az, bz);
      for (let row = Math.max(0, Math.ceil((lo - z0) / cell - 0.5)); row < h; row++) {
        const z = z0 + (row + 0.5) * cell;
        if (z >= hi) break;
        if (z >= lo) cross[row].push(ax + ((z - az) / (bz - az)) * (bx - ax));
      }
    }
  const land = new Uint8Array(w * h);
  cross.forEach((xs, row) => {
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let c = Math.max(0, Math.ceil((xs[k] - x0) / cell - 0.5)); c < w && x0 + (c + 0.5) * cell < xs[k + 1]; c++) land[row * w + c] = 1;
  });
  return { x0, z0, cell, w, h, land };
}

/**
 * advances：1文字ずつの幅（文字の高さを1とする）。
 * 領土が小さすぎて収まる置き方が無いときは、領土の真ん中に幅を合わせて置く（必ず何かを返す）
 */
export function fitLabel(rings: number[][], advances: number[]): LabelFit {
  const g = rasterize(rings);
  const cells: [number, number][] = [];
  for (let i = 0; i < g.land.length; i++) if (g.land[i]) cells.push([g.x0 + ((i % g.w) + 0.5) * g.cell, g.z0 + (Math.floor(i / g.w) + 0.5) * g.cell]);
  if (!cells.length) cells.push([g.x0 + (g.w * g.cell) / 2, g.z0 + (g.h * g.cell) / 2]);
  const inside = (x: number, z: number): boolean => {
    const c = Math.floor((x - g.x0) / g.cell), r = Math.floor((z - g.z0) / g.cell);
    return c >= 0 && r >= 0 && c < g.w && r < g.h && g.land[r * g.w + c] === 1;
  };
  let mx = 0, mz = 0, xx = 0, xz = 0, zz = 0;
  for (const [x, z] of cells) {
    mx += x / cells.length;
    mz += z / cells.length;
  }
  for (const [x, z] of cells) {
    xx += (x - mx) ** 2;
    xz += (x - mx) * (z - mz);
    zz += (z - mz) ** 2;
  }
  const axis = Math.atan2(2 * xz, xx - zz) / 2;
  const total = advances.reduce((a, b) => a + b, 0);
  const n = advances.length;

  /** angle の軸に沿い v = a + b·u + c·u² の線の上に、中心 mid・高さ size・字間 gap で並べる */
  const place = (angle: number, [a, b, c]: number[], mid: number, size: number, gap: number): Glyph[] => {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const len = size * (total + gap * (n - 1));
    const k = Math.hypot(1, b + 2 * c * mid); // 線の傾きの分だけ u の進みを縮める
    let s = -len / 2;
    return advances.map((w) => {
      const u = mid + (s + (w * size) / 2) / k;
      s += (w + gap) * size;
      const v = a + b * u + c * u * u;
      return { x: mx + u * cos - v * sin, z: mz + u * sin + v * cos, angle: angle + Math.atan(b + 2 * c * u) };
    });
  };
  /** どの文字も（角と辺まで）領土の中にあるか。海岸の細かい凹凸だけ見逃す */
  const fits = (glyphs: Glyph[], size: number): boolean => {
    let miss = 0;
    const allowed = Math.floor(n * 9 * 0.06);
    for (const [i, q] of glyphs.entries()) {
      const cos = Math.cos(q.angle), sin = Math.sin(q.angle);
      if (!inside(q.x, q.z)) return false;
      for (const du of [-0.48, 0, 0.48])
        for (const dv of [-0.46, 0, 0.46]) {
          const u = du * size * advances[i], v = dv * size;
          if (!inside(q.x + u * cos - v * sin, q.z + u * sin + v * cos) && ++miss > allowed) return false;
        }
    }
    return true;
  };

  // 左から右へ読める向きに揃える。急な傾き（STEEP 以上）は上から下へ
  const upright = (t: number): number => {
    let r = t;
    while (r > Math.PI - STEEP) r -= Math.PI;
    while (r <= -STEEP) r += Math.PI;
    return r;
  };
  let best: { score: number; size: number; angle: number; curve: number[]; mid: number } | null = null;
  for (const angle of [axis, 0, axis - 0.25, axis + 0.25, 0.5, -0.5, 1, -1].map(upright)) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const pts = cells.map(([x, z]) => [(x - mx) * cos + (z - mz) * sin, -(x - mx) * sin + (z - mz) * cos]);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [u, v] of pts) {
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const span = u1 - u0 + g.cell;
    const max = Math.min(span / total, v1 - v0 + g.cell);
    const lean = 1 - 0.3 * Math.min(1, Math.abs(angle) / (Math.PI / 2)); // 同じくらいなら水平に近い方が読みやすい
    if (best && max * lean <= best.score) continue;
    const curves = [quadratic(pts, span), [0, 0, 0], [(v0 + v1) / 2, 0, 0], [(3 * v0 + v1) / 4, 0, 0], [(v0 + 3 * v1) / 4, 0, 0]];
    for (const curve of curves)
      for (let size = max; size > max * 0.04 && (!best || size * lean > best.score); size *= 0.88) {
        const room = span - size * total;
        for (let i = 0; i <= 12; i++) {
          const mid = (u0 + u1) / 2 + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * room) / 12; // 真ん中から外へ
          if (!fits(place(angle, curve, mid, size, 0), size)) continue;
          if (!best || size * lean > best.score) best = { score: size * lean, size, angle, curve, mid };
          break;
        }
      }
  }
  if (!best) {
    const size = Math.max(g.w, g.h) * g.cell * 0.8 / total;
    return { size, glyphs: place(0, [0, 0, 0], 0, size, 0) };
  }
  const size = best.size * 0.94;
  // 余った長さは字間に回して、国土いっぱいに広げる
  for (const gap of [1.6, 1.2, 0.9, 0.6, 0.4, 0.25, 0.12]) {
    const glyphs = place(best.angle, best.curve, best.mid, size, gap);
    if (fits(glyphs, size)) return { size, glyphs };
  }
  return { size, glyphs: place(best.angle, best.curve, best.mid, size, 0) };
}

/** 最小二乗の v = a + b·u + c·u²。曲がりは文字が読める範囲に抑える */
function quadratic(pts: number[][], span: number): number[] {
  const s = [0, 0, 0, 0, 0], t = [0, 0, 0];
  for (const [u0, v] of pts) {
    const u = u0 / span;
    let p = 1;
    for (let i = 0; i < 5; i++, p *= u) {
      s[i] += p;
      if (i < 3) t[i] += p * v;
    }
  }
  const det = (m: number[]): number => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const m = [s[0], s[1], s[2], s[1], s[2], s[3], s[2], s[3], s[4]];
  const d = det(m);
  if (Math.abs(d) < 1e-9 * s[0] ** 3) return [0, 0, 0];
  const solve = (col: number): number => det(m.map((x, i) => (i % 3 === col ? t[Math.floor(i / 3)] : x))) / d;
  const c = Math.max(-0.9, Math.min(0.9, solve(2) / span));
  // c を抑えたときは高さを合わせ直す
  return [(t[0] - c * span * s[2]) / s[0], solve(1) / span, c / span];
}

/** つながった領土に分ける。near(id) が同じ印を持つ町どうしは地続き（狭い海峡も）とみなす */
export function landmasses(ids: number[], near: (id: number) => Iterable<number>): number[][] {
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (a: number): number => {
    let r = a;
    while (parent.get(r) !== r) r = parent.get(r) as number;
    while (parent.get(a) !== r) {
      const next = parent.get(a) as number;
      parent.set(a, r);
      a = next;
    }
    return r;
  };
  const at = new Map<number, number>();
  for (const id of ids)
    for (const key of near(id)) {
      const other = at.get(key);
      if (other === undefined) at.set(key, id);
      else parent.set(find(id), find(other));
    }
  const out = new Map<number, number[]>();
  for (const id of ids) out.set(find(id), [...(out.get(find(id)) ?? []), id]);
  return [...out.values()];
}
