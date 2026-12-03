// 欧州・世界シナリオ用の Wasm エンジンを作る。ルールは日本版（engine/game.ts）をそのまま使い、
// データ（engine/data.ts と engine/realdata.ts に当たるもの）だけをシナリオの地図から生成して差し替える。
//   node scripts/build-engines.mjs → public/engine-<scenario>.wasm
// 国＝勢力（県に当たる）、州＝町。陸の隣接は地図の共有境界、航路は国同士の海の隣接と島の連結から作る。
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { treatiesOf } from "../src/treaties.ts";

const SCENARIOS = {
  "1939": { file: "europe-1939", cities: "europe", start: [1939, 9], typhoon: -91, terrain: 0.01, win: "欧州統一！ 欧州を一つにまとめた。" },
  modern: { file: "europe-modern", cities: "europe", start: [2027, 4], typhoon: -91, terrain: 0.01, win: "欧州統一！ 欧州を一つにまとめた。" },
  world1939: { file: "world-1939", cities: "world", start: [1939, 9], typhoon: -91, terrain: 0.005, win: "世界統一！ 全世界を一つにまとめた。" },
  worldmodern: { file: "world-modern", cities: "world", start: [2027, 4], typhoon: -91, terrain: 0.005, win: "世界統一！ 全世界を一つにまとめた。" },
  // 中世・近世ヨーロッパ（scripts/build-medieval.mjs が作るデータ。同盟・体制はデータの中に書いてある）
  ...Object.fromEntries([1000, 1200, 1400, 1530, 1650, 1815].map((y) => [`m${y}`, {
    file: `medieval-${y}`, cities: "europe", start: [y, 1], typhoon: -91, terrain: 0.01, win: "欧州統一！ 欧州をひとつの王冠のもとにまとめた。",
    words: { capital: "首都", election: "諸侯会議" },
  }])),
  // 日本の歴史（scripts/build-japan-history.mjs が作るデータ。町＝市区町村、勢力＝大名・武家）
  genpei: { file: "japan-genpei", cities: null, start: [1180, 8], typhoon: 33.8, terrain: 0.05, win: "天下統一！ 武家の棟梁として日本をひとつにまとめた。",
    words: { capital: "本拠", election: "評定", town: "郷" }, regionNames: "japan", passive: ["ezo", "ryukyu"] },
  sengoku: { file: "japan-sengoku", cities: null, start: [1560, 5], typhoon: 33.8, terrain: 0.05, win: "天下統一！ 戦国の世を終わらせた。",
    words: { capital: "居城", election: "評定", town: "郷" }, regionNames: "japan", passive: ["ezo", "ryukyu", "kakizaki"],
    // 史実の主役：史実で滅ぶ（降る）年月まで、CPU どうしの戦では居城が落ちない
    protect: {
      oda: [1582, 6], imagawa: [1569, 5], matsudaira: [1603, 3], takeda: [1582, 3], hojo: [1590, 7], nagao: [1600, 1], satomi: [1600, 1],
      satake: [1600, 1], date: [1600, 1], saito: [1567, 8], asakura: [1573, 8], azai: [1573, 9], rokkaku: [1568, 9], ashikaga: [1573, 7],
      miyoshi: [1573, 11], matsunaga: [1577, 10], honganji: [1580, 8], nagashima: [1574, 9], "kaga-ikki": [1580, 11], enryakuji: [1571, 9],
      kitabatake: [1576, 11], iga: [1581, 9], mori: [1600, 10], amago: [1566, 11], ukita: [1600, 9], bessho: [1580, 1], yamana: [1581, 10],
      chosokabe: [1600, 1], ichijo: [1575, 7], otomo: [1600, 1], shimazu: [1600, 10], ryuzoji: [1600, 1], ito: [1577, 12],
      hashiba: [1600, 10], akechi: [1582, 6], shibata: [1583, 4], niwa: [1585, 4], maeda: [1600, 1], takigawa: [1586, 1], hosokawa: [1600, 1],
      araki: [1579, 11], "amago-saiko": [1578, 7], yoshihiro: [1600, 10], ishida: [1600, 9], sanada: [1600, 1], kiso: [1590, 1],
      anayama: [1582, 6], kikkawa: [1600, 10], kobayakawa: [1600, 10], tachibana: [1568, 7], takahashi: [1586, 7], hatano: [1579, 6],
      cho: [1577, 9], "hatakeyama-noto": [1577, 9], toyama: [1572, 11], akiyama: [1575, 11], baba: [1575, 5], kosaka: [1578, 5],
      okudaira: [1600, 1], kira: [1561, 9], asahina: [1569, 5], ii: [1600, 1], oura: [1600, 1], kunohe: [1591, 9],
      nanbu: [1600, 1], ando: [1600, 1], mogami: [1600, 1], ashina: [1589, 6], osaki: [1590, 8], kasai: [1590, 8], soma: [1600, 1], nihonmatsu: [1585, 11],
    } },
};
// 日本の地方（scripts/kuni.mjs の KUNI_REGION と同じ順）
const JAPAN_REGIONS = ["", "畿内", "東海", "関東", "東山", "奥羽", "北陸", "山陰", "山陽", "南海", "西海", "蝦夷", "琉球"];

// 首都の位置で大まかな地域に分ける（地域を丸ごと押さえると行動力が増える）
const REGION_NAMES = ["", "北米", "中南米", "西欧", "北欧", "東欧", "南欧", "中東", "北アフリカ", "南アフリカ", "南アジア", "東アジア", "東南アジア", "中央アジア", "オセアニア"];
function regionOf([lon, lat]) {
  if (lon < -30) return lat > 15 ? 1 : 2;
  if (lat < -10 && lon > 100) return 14;
  if (lon < 60 && lat > 35) {
    if (lat > 55 && lon < 32) return 4;
    if (lon > 20 || (lon > 12 && lat > 46)) return 5;
    return lat < 44 ? 6 : 3;
  }
  if (lon < 60 && lat > 12 && lon > 25) return 7;
  if (lon < 52) return lat > 12 ? 8 : 9;
  if (lat > 35 && lon < 90) return 13;
  if (lon < 92) return 10;
  if (lat > 20) return 11;
  return lat > -12 ? 12 : 14;
}

const rad = Math.PI / 180;
function km(a, b) {
  const s = Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}
const hash = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

function build(id, cfg) {
  const d = JSON.parse(fs.readFileSync(`public/data/${cfg.file}.json`, "utf8"));
  const { countries, provinces } = d;
  const fid = new Map(countries.map((c, i) => [c.id, i + 1]));
  const ownerOf = (cid) => fid.get(countries[fid.get(cid) - 1].owner) ?? fid.get(cid);
  const pos = provinces.map((p) => [p.lon, p.lat]);

  // 陸の隣接：同じ境界線（arc）を持つ州どうし。1つの州にしか使われない線は海岸
  const arcsOf = (g) => (g.type === "Polygon" ? g.arcs.flat() : g.type === "MultiPolygon" ? g.arcs.flat(2) : []).map((a) => (a < 0 ? ~a : a));
  const users = new Map();
  for (const g of d.topology.objects.raw.geometries) for (const a of new Set(arcsOf(g))) (users.get(a) ?? users.set(a, []).get(a)).push(g.properties.id);
  const land = new Set();
  const coastal = new Uint8Array(provinces.length);
  for (const list of users.values()) {
    if (list.length === 1) coastal[list[0]] = 1;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const [a, b] = list[i] < list[j] ? [list[i], list[j]] : [list[j], list[i]];
      if (a !== b) land.add(`${a},${b}`);
    }
  }
  const landEdges = [...land].map((k) => k.split(",").map(Number));

  // 航路：(1) 地図で海を挟んで隣り合う国どうしで、陸でつながっていない組は、いちばん近い海岸の州を結ぶ
  const byCountry = new Map();
  provinces.forEach((p, i) => (byCountry.get(p.country) ?? byCountry.set(p.country, []).get(p.country)).push(i));
  const landCountry = new Set(landEdges.map(([a, b]) => [provinces[a].country, provinces[b].country].sort().join("|")));
  const sea = new Set();
  const nearest = (as, bs) => {
    let best = null;
    for (const a of as) for (const b of bs) {
      const dist = km(pos[a], pos[b]);
      if (!best || dist < best[2]) best = [a, b, dist];
    }
    return best;
  };
  const coastOf = (list) => { const c = list.filter((i) => coastal[i]); return c.length ? c : list; };
  for (const [a, list] of Object.entries(d.adjacency)) {
    for (const b of list) {
      if (a >= b || landCountry.has([a, b].sort().join("|")) || !byCountry.has(a) || !byCountry.has(b)) continue;
      const [x, y] = nearest(coastOf(byCountry.get(a)), coastOf(byCountry.get(b)));
      sea.add(`${Math.min(x, y)},${Math.max(x, y)}`);
    }
  }
  // (2) それでも離れ島のままの州のまとまりは、いちばん近い別のまとまりへ航路を引いて全体をつなぐ
  const parent = provinces.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const k of [...land, ...sea]) { const [a, b] = k.split(",").map(Number); parent[find(a)] = find(b); }
  for (;;) {
    const groups = new Map();
    provinces.forEach((_, i) => (groups.get(find(i)) ?? groups.set(find(i), []).get(find(i))).push(i));
    if (groups.size === 1) break;
    const list = [...groups.values()].sort((a, b) => a.length - b.length);
    const small = coastOf(list[0]);
    const rest = list.slice(1).flat().filter((i) => coastal[i]);
    const [x, y] = nearest(small, rest.length ? rest : list.slice(1).flat());
    sea.add(`${Math.min(x, y)},${Math.max(x, y)}`);
    parent[find(x)] = find(y);
  }
  const seaEdges = [...sea].map((k) => k.split(",").map(Number));

  // 人口（万人）：データにあればそれ、無ければ州の基礎人口＋近くの都市（Natural Earth）
  const pop = provinces.map((p, i) => p.pop ?? 3 + hash(i + 1) * 4);
  const cities = cfg.cities ? JSON.parse(fs.readFileSync(`public/data/cities-${cfg.cities}.json`, "utf8")).cities : [];
  for (const [lon, lat, p] of cities) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < provinces.length; i++) {
      const dist = Math.abs(pos[i][0] - lon) + Math.abs(pos[i][1] - lat);
      if (dist < bd) { bd = dist; best = i; }
    }
    if (best >= 0 && bd < 8) pop[best] += p;
  }
  const owner = provinces.map((p) => ownerOf(p.country));
  const prefOf = provinces.map((p) => fid.get(p.country));
  const ports = provinces.map((_, i) => (coastal[i] && (pop[i] > 40 || hash(i * 7) > 0.6) ? 1 : 0));
  for (const [a, b] of seaEdges) ports[a] = ports[b] = 1;
  const capital = countries.map((c, i) => {
    const own = byCountry.get(c.id) ?? [];
    // 領地の無い勢力（あとで史実の出来事で挙兵する家）は、挙兵の地を首都にしておく
    if (!own.length) return c.capProvince ?? 0;
    return own.includes(c.capProvince) ? c.capProvince : own.sort((a, b) => pop[b] - pop[a])[0] ?? 0;
  });
  // 源平・戦国：大名（体制2）の居城には旗本・馬廻りの大軍がいる（家臣の国衆と同じ兵では大名家がすぐ崩れる）
  capital.forEach((c, i) => { if (byCountry.get(countries[i].id)?.length) pop[c] += cfg.regionNames === "japan" && countries[i].ideology === 2 ? 120 : 15; });
  const factionPop = countries.map(() => 0);
  provinces.forEach((_, i) => (factionPop[owner[i] - 1] += pop[i]));
  const regions = countries.map((c, i) => c.region ?? regionOf(pos[capital[i]] ?? c.capital));
  const regionNames = cfg.regionNames === "japan" ? JAPAN_REGIONS : REGION_NAMES;
  // 難しさ：小さい国ほど★が多い
  const stars = factionPop.map((p) => (p > 2000 ? 1 : p > 600 ? 2 : p > 200 ? 3 : p > 60 ? 4 : 5));
  const naval = countries.map((_, i) => i + 1).filter((f) => ports.filter((p, j) => p && owner[j] === f).length >= 6);
  const pairSet = (edges) => [...new Set(edges.map(([a, b]) => [prefOf[a], prefOf[b]].sort((x, y) => x - y).join(",")).filter((k) => { const [x, y] = k.split(","); return x !== y; }))].flatMap((k) => k.split(",").map(Number));

  // 開戦時の間柄（id はシナリオの国 id）
  const f = (cid) => fid.get(cid) ?? 0;
  const rels = [];
  const ally = (list, months = 120) => { for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (f(list[i]) && f(list[j])) rels.push(`  rel(${f(list[i])}, ${f(list[j])}, 60);\n  treaty(${f(list[i])}, ${f(list[j])}, 1, ${months});`); };
  const enemy = (a, b) => { if (f(a) && f(b)) rels.push(`  rel(${f(a)}, ${f(b)}, -90);`); };
  const pact = (a, b, months) => { if (f(a) && f(b)) rels.push(`  rel(${f(a)}, ${f(b)}, 20);\n  treaty(${f(a)}, ${f(b)}, 2, ${months});`); };
  // 条約の枠組みと開戦中の組は src/treaties.ts（画面も同じ表を読んで条約名を出す）
  const { frames, wars } = treatiesOf(id);
  for (const frame of frames) {
    if (frame.kind === "pact") for (let i = 0; i < frame.members.length; i++) for (let j = i + 1; j < frame.members.length; j++) pact(frame.members[i], frame.members[j], frame.months ?? 120);
    else if (frame.kind === "friendship") for (let i = 0; i < frame.members.length; i++) for (let j = i + 1; j < frame.members.length; j++) { if (f(frame.members[i]) && f(frame.members[j])) rels.push(`  rel(${f(frame.members[i])}, ${f(frame.members[j])}, 40);`); }
    else ally(frame.members, frame.months ?? 120);
  }
  for (const [a, b] of wars) enemy(a, b);

  // 開始時の体制：与党から（0民主 1君主・権威主義 2ファシズム 3共産）
  const MODERN_COMMUNIST = ["CHN", "PRK", "CUB", "VNM", "LAO"];
  const MODERN_AUTHORITARIAN = ["SAU", "ARE", "OMN", "QAT", "KWT", "BHR", "BRN", "SWZ", "JOR", "MAR", "RUS", "BLR", "IRN", "SYR", "TKM", "TJK", "UZB", "AZE", "ERI", "EGY", "KAZ", "MMR", "AFG"];
  const ideology = countries.map((c) => {
    if (typeof c.ideology === "number") return c.ideology;
    const party = c.party?.nameJa ?? "";
    if (id.endsWith("1939")) {
      if (c.id === "G740" || /国家社会主義|ファシスト|ファランヘ|フリンカ/.test(party)) return 2;
      if (/共産|人民革命/.test(party)) return 3;
      if (/民主党|保守党|社会|労働|共和人民|フィアナ|自由党/.test(party)) return 0;
      return 1;
    }
    return MODERN_COMMUNIST.includes(c.id) ? 3 : MODERN_AUTHORITARIAN.includes(c.id) ? 1 : 0;
  });

  const q = (s) => JSON.stringify(s);
  const arr = (a) => `[${a.join(",")}]`;
  const dir = `.cache/engine-${id}`;
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync("engine/game.ts", `${dir}/game.ts`);
  fs.copyFileSync("engine/main.ts", `${dir}/main.ts`);
  fs.writeFileSync(`${dir}/data.ts`, `// Generated by scripts/build-engines.mjs from public/data/${cfg.file}.json. Do not edit.
export { SPECIALS, PERSONALITIES } from "../../engine/data";
export const PREF_COUNT: i32 = ${countries.length};
export const PREF_NAMES: string[] = ${q(countries.map((c) => c.nameJa || c.name))};
export const STARS: i32[] = ${arr(stars)};
export const NAVAL: i32[] = ${arr(naval)};
export const REGIONS: i32[] = ${arr(regions)};
export const REGION_NAMES: string[] = ${q(regionNames)};
export const LAND_PAIRS: i32[] = ${arr(pairSet(landEdges))};
export const SEA_PAIRS: i32[] = ${arr(pairSet(seaEdges))};
export const START_YEAR: i32 = ${cfg.start[0]};
export const START_MONTH: i32 = ${cfg.start[1]};
export const TYPHOON_LAT: f64 = ${cfg.typhoon};
export const TERRAIN_SCALE: f64 = ${cfg.terrain};
export const WORD_TOWN: string = ${q(cfg.words?.town ?? "地域")};
export const WORD_CAPITAL: string = ${q(cfg.words?.capital ?? "首都")};
export const WORD_ELECTION: string = ${q(cfg.words?.election ?? "総選挙")};
export const WIN_TEXT: string = ${q(cfg.win)};
export const PICKED_TEXT: string = ${q(cfg.regionNames === "japan" ? "家を選んだ。月を進めて天下を目指そう。" : "国を選んだ。月を進めて覇権を目指そう。")};
export const INITIAL_OWNER: i32[] = ${arr(owner)};
export const INITIAL_IDEOLOGY: i32[] = ${arr(ideology)};
export const INTRIGUE: bool = ${cfg.regionNames === "japan"};
export const PASSIVE: i32[] = ${arr((cfg.passive ?? []).map((id) => fid.get(id)))};
export const PROTECT_UNTIL: i32[] = ${arr(cfg.protect ? countries.map((c) => (cfg.protect[c.id] ? cfg.protect[c.id][0] * 12 + cfg.protect[c.id][1] : 0)) : [])};
export function seedRelations(rel: (a: i32, b: i32, d: i32) => void, treaty: (a: i32, b: i32, bit: i32, months: i32) => void): void {
${rels.join("\n")}
}
`);
  const fixed = (a, n = 2) => arr(a.map((v) => +v.toFixed(n)));
  fs.writeFileSync(`${dir}/realdata.ts`, `// Generated by scripts/build-engines.mjs. Do not edit.
export const REAL_TOWN_COUNT: i32 = ${provinces.length};
export const REAL_NAMES: string[] = ${q(provinces.map((p) => p.nameJa || p.name))};
export const REAL_PREF: i32[] = ${arr(prefOf)};
export const REAL_POP: f64[] = ${fixed(pop)};
export const REAL_LON: f64[] = ${fixed(provinces.map((p) => p.lon), 3)};
export const REAL_LAT: f64[] = ${fixed(provinces.map((p) => p.lat), 3)};
export const REAL_TAX: f64[] = ${fixed(provinces.map((_, i) => 2600 + hash(i * 3) * 1200), 0)};
export const REAL_GROWTH: f64[] = ${arr(provinces.map(() => 0))};
export const REAL_ELDER: f64[] = ${fixed(provinces.map((_, i) => 20 + hash(i * 5) * 25), 0)};
export const REAL_CAPITAL: i32[] = ${arr(capital)};
export const REAL_PORT: i32[] = ${arr(ports)};
export const REAL_SPECIAL: i32[] = ${arr(provinces.map(() => -1))};
export const REAL_LAND_EDGES: i32[] = ${arr(landEdges.flat())};
export const REAL_SEA_EDGES: i32[] = ${arr(seaEdges.flat())};
export const REAL_PREF_POP: f64[] = ${fixed(factionPop)};
`);
  execFileSync("npx", ["asc", `${dir}/main.ts`, "--outFile", `public/engine-${id}.wasm`, "--optimize", "--runtime", "incremental", "--exportRuntime"], { stdio: "inherit" });
  // 自己チェック：全州がつながっていて、各国の首都はその国の州
  if (find(0) !== find(provinces.length - 1)) throw new Error(`${id}: 州がつながっていない`);
  capital.forEach((c, i) => { if ((byCountry.get(countries[i].id) ?? []).length && provinces[c].country !== countries[i].id) throw new Error(`${id}: ${countries[i].id} の首都がおかしい`); });
  console.log(`engine-${id}: ${countries.length} 勢力, ${provinces.length} 州, 陸 ${landEdges.length} 本, 航路 ${seaEdges.length} 本, 同盟・因縁 ${rels.length}`);
}

const only = process.argv.slice(2);
for (const [id, cfg] of Object.entries(SCENARIOS)) if (!only.length || only.includes(id)) build(id, cfg);
