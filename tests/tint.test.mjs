import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { crestMask, isColor } from "../src/tint.ts";

// 8×8 の真ん中 4×4 が紋
const image = (ground, crest) => {
  const px = new Uint8ClampedArray(8 * 8 * 4);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) px.set(x >= 2 && x < 6 && y >= 2 && y < 6 ? crest : ground, (y * 8 + x) * 4);
  return px;
};
test("紋の色替え：白地に黒・黒地に白・透明な地・生成り地のどれでも紋の部分を見つける", () => {
  const white = [255, 255, 255, 255], black = [0, 0, 0, 255], clear = [0, 0, 0, 0];
  for (const [name, px] of Object.entries({
    白地に黒: image(white, black), 黒地に白: image(black, white), 透明に黒: image(clear, black), 透明に白: image(clear, white),
    生成りに紺: image([243, 239, 226, 255], [20, 30, 90, 255]), 透明に赤: image(clear, [200, 30, 30, 255]),
  })) {
    const m = crestMask(px, 8, 8);
    assert.equal(m[3 * 8 + 3], 255, `${name}：紋`);
    assert.equal(m[0], 0, `${name}：地`);
  }
  const filled = image(clear, black);
  filled.set(white, (3 * 8 + 3) * 4);
  assert.equal(crestMask(filled, 8, 8)[3 * 8 + 3], 0, "透明な地の黒い紋の、中の白は地として扱う");
  assert.ok(crestMask(image(white, white), 8, 8).every((v) => v === 0), "無地でも壊れない");
});

test("紋の色替え：色の形だけを受け付ける", () => {
  assert.ok(isColor("#1a2B3c"));
  for (const bad of ["red", "#fff", '#000000"', "", null, 5]) assert.ok(!isColor(bad));
});

test("神紋：一覧の画像がすべて同梱されている", () => {
  const root = new URL("../public/", import.meta.url);
  const { templates } = JSON.parse(readFileSync(new URL("data/shinmon.json", root), "utf8"));
  assert.ok(templates.length >= 50);
  assert.equal(new Set(templates.map((t) => t.place)).size, templates.length);
  for (const t of templates) assert.ok(/^flags\/[\w\-/]+\.png$/.test(t.src) && existsSync(new URL(t.src, root)), t.name);
});
