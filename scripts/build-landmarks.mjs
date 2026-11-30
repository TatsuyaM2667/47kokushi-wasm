// 全国の名所：国土数値情報 観光資源（P12-14、国土交通省）を種類分けして public/data/landmarks.json に書く。
//   node scripts/build-landmarks.mjs
// 形式: { types: [...], items: [[経度, 緯度, 種類番号, 名称, 町ID], ...] }
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import mapshaper from "mapshaper";

const URL_P12 = "https://nlftp.mlit.go.jp/ksj/gml/data/P12/P12-14/P12-14_GML.zip";
const dir = ".cache/p12";
if (!existsSync(`${dir}/raw`)) {
  await fs.mkdir(dir, { recursive: true });
  const res = await fetch(URL_P12, { headers: { "User-Agent": "47kokushi-map-builder/1.0 (one-time static file download)" } });
  if (!res.ok) throw new Error(`P12: ${res.status}`);
  await fs.writeFile(`${dir}/P12.zip`, Buffer.from(await res.arrayBuffer()));
  execFileSync("unzip", ["-oq", `${dir}/P12.zip`, "-d", `${dir}/raw`]);
}

// 種類（3D模型の形）。名称・種別のキーワードで判定し、上から順に当てはめる
export const TYPES = ["城", "神社", "寺", "塔", "館", "庭園", "温泉", "灯台", "橋", "名所"];
const RULES = [
  [0, /城|城跡|城址|宮殿|陣屋/],
  [1, /神社|神宮|大社|八幡宮|天満宮|稲荷|宮$/],
  [2, /寺|院$|堂$|大仏|観音|教会|聖堂/],
  [3, /タワー|塔|展望台/],
  [4, /館|ミュージアム|センター|ホール|劇場|ホテル|旅館|市場|ドーム|スタジアム|記念/],
  [5, /公園|庭園|園$|植物|森|花/],
  [6, /温泉|湯/],
  [7, /灯台|岬|海岸|ビーチ|浜|島$/],
  [8, /橋/],
];
// 場所ではないもの（行事・祭り・食・動物など）は置かない
const SKIP = /祭|まつり|フェスティバル|イベント|行事|大会|マラソン|花火|ライトアップ|市$|町$|村$|料理|グルメ|食/;
const SKIP_TYPE = /年中行事|食|芸能・興行・イベント|動物/;

export function classify(name, type) {
  if (SKIP.test(name) || SKIP_TYPE.test(type ?? "")) return -1;
  for (const [t, re] of RULES) if (re.test(name) || re.test(type ?? "")) return t;
  return TYPES.length - 1;
}

async function main() {
  const features = [];
  for (const t of ["a", "b", "c"]) {
    for (let p = 1; p <= 47; p++) {
      const base = `${dir}/raw/P12${t}-14_${String(p).padStart(2, "0")}`;
      if (!existsSync(`${base}.shp`)) continue;
      const read = (ext) => fs.readFile(`${base}.${ext}`);
      const out = await mapshaper.applyCommands(`-i in.shp encoding=shiftjis ${t === "a" ? "" : "-points inner"} -o out.json format=geojson`,
        { "in.shp": await read("shp"), "in.dbf": await read("dbf"), "in.shx": await read("shx") });
      features.push(...JSON.parse(out["out.json"]).features);
    }
  }
  // 市区町村コード → 地図の町ID（政令市の区は親の市にまとめてある）
  const topo = JSON.parse(await fs.readFile("public/data/municipalities.json", "utf8"));
  const byCode = new Map(topo.objects.raw.geometries.map((g) => [g.properties.code, g.properties.id]));
  const townOf = (code) => byCode.get(code) ?? byCode.get(`${code.slice(0, 3)}00`) ?? -1;
  const seen = new Set();
  const items = [];
  for (const f of features) {
    const p = f.properties;
    const [lon, lat] = f.geometry?.coordinates ?? [];
    const name = String(p.P12_002 ?? "").trim();
    if (!Number.isFinite(lon) || !name || seen.has(name + p.P12_004)) continue;
    seen.add(name + p.P12_004);
    const type = classify(name, p.P12_005);
    if (type < 0) continue;
    items.push([+lon.toFixed(4), +lat.toFixed(4), type, name, townOf(String(p.P12_004))]);
  }
  await fs.writeFile("public/data/landmarks.json", JSON.stringify({ source: "国土数値情報 観光資源 P12-14（国土交通省）", types: TYPES, items }));
  const count = TYPES.map((t, i) => `${t}:${items.filter((x) => x[2] === i).length}`).join(" ");
  console.log(`landmarks ${items.length} (${count}), without town ${items.filter((x) => x[4] < 0).length}`);
}

// 自己チェック
for (const [n, want] of [["姫路城", 0], ["伊勢神宮", 1], ["鹿苑寺（金閣寺）", 2], ["東京タワー", 3], ["国立西洋美術館", 4], ["兼六園", 5], ["草津温泉", 6], ["犬吠埼灯台", 7], ["錦帯橋", 8], ["祇園祭", -1]]) {
  if (classify(n, "‐") !== want) throw new Error(`classify(${n}) = ${classify(n, "‐")}, expected ${want}`);
}
if (process.argv[1].endsWith("build-landmarks.mjs")) await main();
