// 日本の標高グリッドを作る：国土地理院 標高タイル（テキスト形式、ズーム7）を一度だけ取り込み、
// 0.02度間隔の等緯度経度グリッド（1セル=16m刻みの Uint8）に変換する。
//   node scripts/build-dem.mjs   → public/data/dem-japan.bin, public/data/dem-japan.json
// 出典：国土地理院「標高タイル」（出典を明示すれば利用可）
import fs from "node:fs/promises";
import { existsSync } from "node:fs";

const Z = 7;
const BBOX = [122, 24, 146.5, 46]; // 西, 南, 東, 北
const STEP = 0.02;
const METERS_PER_STEP = 16; // Uint8 の1目盛り（最大 4080m）
const CACHE = ".cache/dem";
const UA = "47kokushi-map-builder/1.0 (one-time static file download)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tileX = (lon) => ((lon + 180) / 360) * 2 ** Z;
const tileY = (lat) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** Z;
};

async function tile(x, y) {
  const file = `${CACHE}/${x}-${y}.txt`;
  if (!existsSync(file)) {
    const res = await fetch(`https://cyberjapandata.gsi.go.jp/xyz/dem/${Z}/${x}/${y}.txt`, { headers: { "User-Agent": UA } });
    await sleep(400);
    await fs.writeFile(file, res.ok ? await res.text() : ""); // 404＝海だけのタイル
  }
  const text = await fs.readFile(file, "utf8");
  if (!text) return null;
  return text.trim().split("\n").map((row) => row.split(",").map((v) => (v === "e" ? 0 : Math.max(0, Number(v)))));
}

await fs.mkdir(CACHE, { recursive: true });
const tiles = new Map();
for (let x = Math.floor(tileX(BBOX[0])); x <= Math.floor(tileX(BBOX[2])); x++) {
  for (let y = Math.floor(tileY(BBOX[3])); y <= Math.floor(tileY(BBOX[1])); y++) tiles.set(`${x}/${y}`, await tile(x, y));
}
const W = Math.round((BBOX[2] - BBOX[0]) / STEP);
const H = Math.round((BBOX[3] - BBOX[1]) / STEP);
const grid = new Uint8Array(W * H);
const heightAt = (lon, lat) => {
  const gx = tileX(lon), gy = tileY(lat);
  const t = tiles.get(`${Math.floor(gx)}/${Math.floor(gy)}`);
  if (!t) return 0;
  return t[Math.min(255, Math.floor((gy % 1) * 256))]?.[Math.min(255, Math.floor((gx % 1) * 256))] ?? 0;
};
// 行0が北端
for (let j = 0; j < H; j++) {
  const lat = BBOX[3] - (j + 0.5) * STEP;
  for (let i = 0; i < W; i++) grid[j * W + i] = Math.min(255, Math.round(heightAt(BBOX[0] + (i + 0.5) * STEP, lat) / METERS_PER_STEP));
}
// 自己チェック：富士山は高く、東京は低い
const at = (lon, lat) => grid[Math.floor((BBOX[3] - lat) / STEP) * W + Math.floor((lon - BBOX[0]) / STEP)] * METERS_PER_STEP;
const fuji = Math.max(...[-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => at(138.727 + a * STEP, 35.361 + b * STEP))));
if (fuji < 2500 || at(139.76, 35.68) > 200) throw new Error(`標高チェック失敗 fuji=${fuji} tokyo=${at(139.76, 35.68)}`);
await fs.writeFile("public/data/dem-japan.bin", grid);
await fs.writeFile("public/data/dem-japan.json", JSON.stringify({ bbox: BBOX, w: W, h: H, metersPerStep: METERS_PER_STEP, source: "国土地理院 標高タイル（DEM, ズーム7）" }));
console.log(`dem ${W}x${H}, fuji≈${fuji}m, tiles ${[...tiles.values()].filter(Boolean).length}`);
