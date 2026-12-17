import assert from "node:assert/strict";
import { test } from "node:test";
import { fitLabel, landmasses } from "../src/country-label.ts";

const rect = (x, z, w, h, turn = 0) => [[0, 0], [w, 0], [w, h], [0, h]].flatMap(([a, b]) => [x + a * Math.cos(turn) - b * Math.sin(turn), z + a * Math.sin(turn) + b * Math.cos(turn)]);
const inRing = (r, x, z) => {
  let hit = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit;
  return hit;
};
const centersInside = (fit, rings) => fit.glyphs.every((g) => rings.some((r) => inRing(r, g.x, g.z)));
const four = [1, 1, 1, 1];

test("国名：横長・縦長・斜めの領土に向きを合わせ、全部の字が領土に入る", () => {
  const wide = [rect(0, 0, 20, 4)];
  const w = fitLabel(wide, four);
  assert.ok(centersInside(w, wide) && Math.abs(w.glyphs[0].angle) < 0.1);
  assert.ok(w.size > 2.8 && w.size <= 4, `高さいっぱいに近い: ${w.size}`);
  assert.ok(w.glyphs[3].x - w.glyphs[0].x > 10, "字間を広げて横に伸びる");
  const tall = [rect(0, 0, 4, 20)];
  const t = fitLabel(tall, four);
  assert.ok(centersInside(t, tall) && Math.abs(t.glyphs[0].angle - Math.PI / 2) < 0.15 && t.glyphs[3].z > t.glyphs[0].z, "上から下へ");
  const slant = [rect(0, 0, 20, 4, -0.6)];
  const s = fitLabel(slant, four);
  assert.ok(centersInside(s, slant) && Math.abs(s.glyphs[0].angle + 0.6) < 0.2, `斜め: ${s.glyphs[0].angle}`);
});

test("国名：広い国ほど大きく、弓なりの国では曲がる", () => {
  assert.ok(fitLabel([rect(0, 0, 40, 20)], four).size > 3 * fitLabel([rect(0, 0, 10, 5)], four).size);
  const arc = [];
  for (let i = 0; i <= 20; i++) arc.push(Math.cos(Math.PI * (1.15 + i * 0.035)) * 12, Math.sin(Math.PI * (1.15 + i * 0.035)) * 12);
  for (let i = 20; i >= 0; i--) arc.push(Math.cos(Math.PI * (1.15 + i * 0.035)) * 8, Math.sin(Math.PI * (1.15 + i * 0.035)) * 8);
  const fit = fitLabel([arc], [1, 1, 1, 1, 1, 1]);
  assert.ok(centersInside(fit, [arc]));
  assert.ok(fit.glyphs[5].angle - fit.glyphs[0].angle > 0.5, "両端で向きが変わる");
});

test("国名：L字でも外へはみ出さず、極小の領土や長い名前でも必ず置く", () => {
  const l = [rect(0, 0, 4, 20), rect(4, 16, 16, 4)];
  assert.ok(centersInside(fitLabel(l, four), l));
  for (const rings of [[rect(0, 0, 1e-4, 1e-4)], [rect(0, 0, 30, 0.1)], [[0, 0, 1, 0, 2, 0]]]) {
    const f = fitLabel(rings, Array(14).fill(1));
    assert.equal(f.glyphs.length, 14);
    assert.ok(f.size > 0 && f.glyphs.every((g) => [g.x, g.z, g.angle].every(Number.isFinite)));
  }
});

test("国名：離れた領土は別のかたまりになる", () => {
  const near = { 1: [10, 11], 2: [11, 12], 3: [50], 4: [12] };
  assert.deepEqual(landmasses([1, 2, 3, 4], (id) => near[id]).map((m) => m.sort()), [[1, 2, 4], [3]]);
});
