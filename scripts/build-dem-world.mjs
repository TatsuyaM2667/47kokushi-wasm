// 欧州・世界の標高グリッド：AWS 公開の Terrain Tiles（Terrarium 形式 PNG）を一度だけ取り込み、
// 等緯度経度グリッド（Uint8、metersPerStep 刻み）に変換する。
//   node scripts/build-dem-world.mjs → public/data/dem-europe.{bin,json}, public/data/dem-world.{bin,json}
// 出典：Mapzen Terrain Tiles（SRTM, GMTED2010, ETOPO1 ほか。出典表示で利用可）
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import zlib from "node:zlib";

const CACHE = ".cache/terrarium";
const UA = "47kokushi-map-builder/1.0 (one-time static file download)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 8bit RGB・非インターレースの PNG を展開する（Terrarium のタイルはこの形式） */
export function decodePng(buf) {
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  if (buf[24] !== 8 || buf[25] !== 2 || buf[28] !== 0) throw new Error("8bit RGB 以外の PNG");
  const idat = [];
  for (let o = 8; o < buf.length;) {
    const len = buf.readUInt32BE(o), type = buf.toString("ascii", o + 4, o + 8);
    if (type === "IDAT") idat.push(buf.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(w * h * 3);
  const stride = w * 3;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 3 ? out[y * stride + x - 3] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= 3 && y > 0 ? out[(y - 1) * stride + x - 3] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, rgb: out };
}

async function tile(z, x, y) {
  const file = `${CACHE}/${z}-${x}-${y}.png`;
  if (!existsSync(file)) {
    const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error(`terrarium ${z}/${x}/${y}: ${res.status}`);
    await fs.writeFile(file, Buffer.from(await res.arrayBuffer()));
    await sleep(150);
  }
  return decodePng(await fs.readFile(file));
}

async function build(name, z, bbox, step, mps) {
  const n = 2 ** z;
  const tx = (lon) => ((lon + 180) / 360) * n;
  const ty = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n; };
  const tiles = new Map();
  for (let x = Math.floor(tx(bbox[0])); x <= Math.min(n - 1, Math.floor(tx(bbox[2] - 1e-6))); x++) {
    for (let y = Math.max(0, Math.floor(ty(bbox[3]))); y <= Math.min(n - 1, Math.floor(ty(bbox[1]))); y++) tiles.set(`${x}/${y}`, await tile(z, x, y));
  }
  const W = Math.round((bbox[2] - bbox[0]) / step), H = Math.round((bbox[3] - bbox[1]) / step);
  const grid = new Uint8Array(W * H);
  const meters = (lon, lat) => {
    const gx = tx(lon), gy = ty(lat);
    const t = tiles.get(`${Math.floor(gx)}/${Math.floor(gy)}`);
    if (!t) return 0;
    const i = (Math.min(255, Math.floor((gy % 1) * 256)) * 256 + Math.min(255, Math.floor((gx % 1) * 256))) * 3;
    return t.rgb[i] * 256 + t.rgb[i + 1] + t.rgb[i + 2] / 256 - 32768; // Terrarium の符号化
  };
  for (let j = 0; j < H; j++) {
    const lat = bbox[3] - (j + 0.5) * step;
    for (let i = 0; i < W; i++) grid[j * W + i] = Math.min(255, Math.max(0, Math.round(meters(bbox[0] + (i + 0.5) * step, lat) / mps)));
  }
  await fs.writeFile(`public/data/dem-${name}.bin`, grid);
  await fs.writeFile(`public/data/dem-${name}.json`, JSON.stringify({ bbox, w: W, h: H, metersPerStep: mps, source: "Mapzen Terrain Tiles (SRTM, GMTED2010, ETOPO1 ほか)" }));
  const at = (lon, lat) => grid[Math.floor((bbox[3] - lat) / step) * W + Math.floor((lon - bbox[0]) / step)] * mps;
  console.log(`dem-${name} ${W}x${H} tiles=${tiles.size}`);
  return at;
}

await fs.mkdir(CACHE, { recursive: true });
const europe = await build("europe", 5, [-25, 34, 60, 72], 0.05, 16);
const world = await build("world", 4, [-180, -58, 180, 84], 0.2, 32);
// 自己チェック：アルプスは高く、パリは低い。ヒマラヤは高い
const peak = (at, lon, lat, r) => Math.max(...[-r, 0, r].flatMap((a) => [-r, 0, r].map((b) => at(lon + a, lat + b))));
if (peak(europe, 7.86, 45.97, 0.1) < 2500 || europe(2.35, 48.86) > 300) throw new Error("欧州の標高チェック失敗");
if (peak(world, 86.9, 27.99, 0.4) < 5000) throw new Error("世界の標高チェック失敗");
console.log("dem checks ok");
