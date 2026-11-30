// JR在来線・新幹線の実際の路線形状を public/data/routes.json に入れる（高速道路の概略線は残す）。
//   node scripts/build-rail.mjs
// 入力：国土数値情報 鉄道（N02-23、国土交通省、CC BY 4.0）を .cache/rail/ に一度だけ取り込む。
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import mapshaper from "mapshaper";

const URL_N02 = "https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-23/N02-23_GML.zip";
const dir = ".cache/rail";
const src = `${dir}/raw/UTF-8/N02-23_RailroadSection.geojson`;
if (!existsSync(src)) {
  await fs.mkdir(dir, { recursive: true });
  const res = await fetch(URL_N02, { headers: { "User-Agent": "47kokushi-map-builder/1.0 (one-time static file download)" } });
  if (!res.ok) throw new Error(`N02: ${res.status}`);
  await fs.writeFile(`${dir}/N02.zip`, Buffer.from(await res.arrayBuffer()));
  execFileSync("unzip", ["-oq", `${dir}/N02.zip`, "-d", `${dir}/raw`]);
}
// N02_002: 1=新幹線 2=JR在来線 3=公営 4=大手私鉄 5=その他の私鉄・第三セクター。事業者＋路線名ごとに区間をつないで簡略化
const out = await mapshaper.applyCommands(
  "-i in.json -each \"key = N02_004 + ' ' + N02_003\" -dissolve key copy-fields=N02_002,N02_003,N02_004 -simplify 12% keep-shapes -o out.json format=geojson precision=0.0001",
  { "in.json": await fs.readFile(src, "utf8") },
);
const lines = JSON.parse(out["out.json"]).features;
const routes = [];
for (const f of lines) {
  const kind = f.properties.N02_002 === "1" ? "shinkansen" : f.properties.N02_002 === "2" ? "rail" : "private";
  const parts = f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.coordinates;
  parts.forEach((points, i) => {
    if (points.length < 2) return;
    routes.push({ id: `${kind}-${f.properties.N02_004}-${f.properties.N02_003}-${i}`, kind, name: `${f.properties.N02_004} ${f.properties.N02_003}`, minZoom: kind === "shinkansen" ? 5.5 : 7, points });
  });
}
const old = JSON.parse(await fs.readFile("public/data/routes.json", "utf8"));
const highways = old.routes.filter((r) => r.kind === "highway");
await fs.writeFile("public/data/routes.json", JSON.stringify({
  meta: {
    source: "鉄道：国土数値情報 鉄道データ N02-23（国土交通省、CC BY 4.0）のJR・私鉄・公営の全路線を簡略化。高速道路：県庁所在地を結ぶ自作の概略線",
  },
  routes: [...highways, ...routes],
}));
const count = (k) => routes.filter((r) => r.kind === k).length;
console.log(`shinkansen ${count("shinkansen")}, JR ${count("rail")}, private ${count("private")}, highways ${highways.length}`);
if (!routes.some((r) => r.name.includes("東急")) || !routes.some((r) => r.name.includes("小田急"))) throw new Error("私鉄が入っていない");
if (!count("shinkansen") || count("rail") < 100) throw new Error("鉄道の本数が少なすぎる（データの形式が変わった？）");
