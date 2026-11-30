// 欧州・世界の街並み（都市と人口）、鉄道、名所のデータを作る。
//   node scripts/build-world-extras.mjs
// 出力: public/data/cities-{europe,world}.json, rail-{europe,world}.json, landmarks-world.json
// 出典: Natural Earth 10m populated places / railroads（パブリックドメイン）。名所は手で選んだ一覧
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import mapshaper from "mapshaper";

const CACHE = ".cache/maps";
const UA = "47kokushi-map-builder/1.0 (one-time static file download)";
const SCOPES = { europe: [-25, 34, 60, 72], world: [-180, -58, 180, 84] };

async function shp(name) {
  const zip = `${CACHE}/${name}.zip`;
  if (!existsSync(zip)) {
    const res = await fetch(`https://naciscdn.org/naturalearth/10m/cultural/${name}.zip`, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    await fs.writeFile(zip, Buffer.from(await res.arrayBuffer()));
  }
  const dir = `${CACHE}/${name}`;
  if (!existsSync(dir)) execFileSync("unzip", ["-oq", zip, "-d", dir]);
  const read = (ext) => fs.readFile(`${dir}/${name}.${ext}`);
  return { "in.shp": await read("shp"), "in.dbf": await read("dbf"), "in.shx": await read("shx") };
}

const inBox = (b, lon, lat) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];

// 世界の名所 [名前, 経度, 緯度, 種類]（種類は landmarks.json と同じ：0城 1鳥居 2寺院・聖堂 3塔 4館 5庭園 6温泉 7灯台 8橋 9記念碑）
const WORLD_SITES = [
  ["エッフェル塔", 2.2945, 48.8584, 3], ["ノートルダム大聖堂", 2.3499, 48.853, 2], ["ヴェルサイユ宮殿", 2.1204, 48.8049, 0], ["凱旋門", 2.295, 48.8738, 9],
  ["モン・サン＝ミシェル", -1.5115, 48.6361, 0], ["ビッグ・ベン", -0.1246, 51.5007, 3], ["ロンドン塔", -0.0759, 51.5081, 0], ["タワーブリッジ", -0.0754, 51.5055, 8],
  ["バッキンガム宮殿", -0.1419, 51.5014, 0], ["エディンバラ城", -3.2008, 55.9486, 0], ["ストーンヘンジ", -1.8262, 51.1789, 9],
  ["コロッセオ", 12.4922, 41.8902, 4], ["サン・ピエトロ大聖堂", 12.4534, 41.9022, 2], ["ピサの斜塔", 10.3966, 43.723, 3], ["ミラノ大聖堂", 9.1919, 45.4642, 2],
  ["ヴェネツィア サン・マルコ寺院", 12.3397, 45.4345, 2], ["フィレンツェ大聖堂", 11.2558, 43.7731, 2], ["ブランデンブルク門", 13.3777, 52.5163, 9],
  ["ノイシュヴァンシュタイン城", 10.7498, 47.5576, 0], ["ケルン大聖堂", 6.9583, 50.9413, 2], ["シェーンブルン宮殿", 16.3122, 48.1845, 0],
  ["プラハ城", 14.4005, 50.0911, 0], ["カレル橋", 14.4114, 50.0865, 8], ["ブダペスト国会議事堂", 19.0457, 47.507, 4], ["クレムリン", 37.6176, 55.752, 0],
  ["聖ワシリイ大聖堂", 37.6231, 55.7525, 2], ["エルミタージュ美術館", 30.3146, 59.9398, 4], ["サグラダ・ファミリア", 2.1744, 41.4036, 2], ["アルハンブラ宮殿", -3.5881, 37.1761, 0],
  ["アクロポリス パルテノン神殿", 23.7266, 37.9715, 2], ["アヤソフィア", 28.9801, 41.0086, 2], ["ブルーモスク", 28.9768, 41.0054, 2], ["アムステルダム国立美術館", 4.8852, 52.36, 4],
  ["グラン・プラス", 4.3525, 50.8467, 9], ["コペンハーゲン 人魚姫の像", 12.5993, 55.6929, 9], ["ストックホルム市庁舎", 18.0546, 59.3274, 4],
  ["ギザのピラミッド", 31.1342, 29.9792, 9], ["タージ・マハル", 78.0421, 27.1751, 2], ["紫禁城", 116.3972, 39.9163, 0], ["万里の長城 八達嶺", 116.0164, 40.3597, 0],
  ["天壇", 116.4074, 39.8822, 2], ["アンコール・ワット", 103.867, 13.4125, 2], ["ペトロナスツインタワー", 101.7119, 3.1579, 3], ["マリーナベイ・サンズ", 103.8607, 1.2834, 4],
  ["ブルジュ・ハリファ", 55.2744, 25.1972, 3], ["シドニー・オペラハウス", 151.2153, -33.8568, 4], ["ハーバーブリッジ", 151.2108, -33.8523, 8],
  ["自由の女神像", -74.0445, 40.6892, 9], ["エンパイア・ステート・ビル", -73.9857, 40.7484, 3], ["ゴールデン・ゲート・ブリッジ", -122.4783, 37.8199, 8],
  ["ホワイトハウス", -77.0365, 38.8977, 4], ["CNタワー", -79.3871, 43.6426, 3], ["チチェン・イッツァ", -88.5678, 20.6843, 9], ["マチュ・ピチュ", -72.545, -13.1631, 9],
  ["コルコバードのキリスト像", -43.2105, -22.9519, 9], ["ペトラ", 35.4444, 30.3285, 9], ["景福宮", 126.977, 37.5796, 0], ["台北101", 121.5654, 25.034, 3],
  ["ポタラ宮", 91.1172, 29.6578, 0], ["シュエダゴン・パゴダ", 96.1497, 16.7983, 2], ["ワット・アルン", 100.4888, 13.7437, 2],
];

async function main() {
  const places = JSON.parse((await mapshaper.applyCommands("-i in.shp encoding=utf8 -o out.json format=geojson", await shp("ne_10m_populated_places")))["out.json"]).features;
  const rails = JSON.parse((await mapshaper.applyCommands("-i in.shp encoding=utf8 -simplify 15% keep-shapes -o out.json format=geojson precision=0.001", await shp("ne_10m_railroads")))["out.json"]).features;
  for (const [scope, b] of Object.entries(SCOPES)) {
    const cities = places
      .map((f) => f.properties)
      .filter((p) => inBox(b, p.LONGITUDE, p.LATITUDE) && p.POP_MAX > 50000)
      .sort((a, c) => c.POP_MAX - a.POP_MAX)
      .slice(0, scope === "world" ? 900 : 500)
      .map((p) => [+p.LONGITUDE.toFixed(3), +p.LATITUDE.toFixed(3), Math.round(p.POP_MAX / 10000), p.NAME_JA || p.NAME]);
    await fs.writeFile(`public/data/cities-${scope}.json`, JSON.stringify({ source: "Natural Earth 10m populated places", cities }));
    const routes = [];
    for (const f of rails) {
      const parts = f.geometry?.type === "LineString" ? [f.geometry.coordinates] : f.geometry?.coordinates ?? [];
      for (const pts of parts) {
        const kept = pts.filter(([lon, lat]) => inBox(b, lon, lat));
        if (kept.length >= 2) routes.push({ kind: "rail", points: kept });
      }
    }
    await fs.writeFile(`public/data/rail-${scope}.json`, JSON.stringify({ meta: { source: "Natural Earth 10m railroads" }, routes }));
    console.log(`${scope}: cities ${cities.length} (largest ${cities[0]?.[3]} ${cities[0]?.[2]}万), rail lines ${routes.length}`);
    if (!cities.length || !routes.length) throw new Error(`${scope}: データが空`);
  }
  await fs.writeFile("public/data/landmarks-world.json", JSON.stringify({ source: "主要な名所（手で選んだ一覧）", items: WORLD_SITES.map(([n, lon, lat, t]) => [lon, lat, t, n, -1]) }));
  console.log(`world sites ${WORLD_SITES.length}`);
}
await main();
