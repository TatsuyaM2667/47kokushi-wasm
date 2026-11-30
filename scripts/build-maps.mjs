// 欧州（1939年9月1日／現代）の州・国データと、全モードの旗画像を生成する。
//   node scripts/build-maps.mjs
// 出力: public/data/europe-1939.json, public/data/europe-modern.json,
//       public/data/flags.json（旗の出典）, public/flags/*.svg
// API は一切使わない。地図は一括配布ファイル（Natural Earth / CShapes）を .cache/maps/ に落として使い、
// 旗は npm の region-flags と、Wikimedia の静的ファイル（upload.wikimedia.org）を一度だけ取り込む。
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import mapshaper from "mapshaper";
import { neighbors } from "topojson-client";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const CACHE = path.join(ROOT, ".cache/maps");
const OUT_DATA = path.join(ROOT, "public/data");
const OUT_FLAGS = path.join(ROOT, "public/flags");
const REGION_FLAGS = path.join(ROOT, "node_modules/region-flags/svg");
const UA = "47kokushi-map-builder/1.0 (one-time static file download)";
const BBOX = [-25, 34, 60, 72];
const EUROPE_SCOPE = { id: "europe", label: "欧州", bbox: BBOX, simplify: "9%", sliver: "40km2", seaReach: 0 };
const WORLD_SCOPE = { id: "world", label: "世界", bbox: [-180, -58, 180, 84], simplify: "3%", sliver: "300km2", seaReach: 5.5 };
const DATE_1939 = "1939-09-01";

const SOURCES = {
  ne1: "https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_1_states_provinces.zip",
  ne0: "https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_0_countries.zip",
  cshapes: "https://icr.ethz.ch/data/cshapes/CShapes-2.0.geojson",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(url, file) {
  const dest = path.join(CACHE, file);
  if (existsSync(dest)) return dest;
  console.log(`download ${url}`);
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  await fs.writeFile(dest, Buffer.from(await res.arrayBuffer()));
  return dest;
}

async function readShp(zipPath, dir) {
  const target = path.join(CACHE, dir);
  if (!existsSync(target)) execFileSync("unzip", ["-oq", zipPath, "-d", target]);
  const base = (await fs.readdir(target)).find((f) => f.endsWith(".shp")).replace(/\.shp$/, "");
  const inputs = {};
  for (const ext of ["shp", "dbf", "shx", "prj", "cpg"]) {
    const f = path.join(target, `${base}.${ext}`);
    if (existsSync(f)) inputs[`in.${ext}`] = await fs.readFile(f);
  }
  const out = await mapshaper.applyCommands("-i in.shp encoding=utf8 -o out.json format=geojson", inputs);
  return JSON.parse(out["out.json"]);
}

async function ms(cmd, inputs) {
  const out = await mapshaper.applyCommands(cmd, inputs);
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, JSON.parse(v)]));
}

const csDate = (s) => {
  const [dd, mm, yy] = s.split(" ")[0].split(".");
  return `${yy}-${mm}-${dd}`;
};

// ---------- 旗 ----------
const credits = {}; // 出力パス → 出典
const slugOf = (s) => s.normalize("NFKD").replace(/[^\w]+/g, "_").replace(/^_|_$/g, "").slice(0, 90);

/** region-flags（ISO 3166-1/2 コード、パブリックドメイン確認済み）からローカルコピー */
async function localFlag(code) {
  if (!code) return null;
  const src = path.join(REGION_FLAGS, `${code}.svg`);
  if (!existsSync(src)) return null;
  const out = `flags/iso-${code}.svg`;
  await fs.copyFile(src, path.join(ROOT, "public", out));
  credits[out] = { source: "region-flags (npm)", file: `${code}.svg`, license: "Public Domain / 著作権対象外（region-flags COPYING）" };
  return out;
}

/** upload.wikimedia.org は連続取得に 429 を返すので、1秒間隔＋Retry-After に従って取り直す */
let lastFetch = 0;
// OFFLINE_STATES=1: 州旗は取り込み済みのファイルだけを使う（大量の候補をネットへ試さない）
const OFFLINE_ALL = process.env.OFFLINE === "1"; // 取り込み済みの旗だけで組み立てる（ネット不要）
const OFFLINE_STATES = OFFLINE_ALL || process.env.OFFLINE_STATES === "1";
const PACE_MS = Number(process.env.PACE_MS ?? 1000);
async function politeFetch(url) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const wait = lastFetch + PACE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastFetch = Date.now();
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.status !== 429 && res.status < 500) return res;
    await sleep(Math.min(Number(res.headers.get("retry-after")) || 10 * (attempt + 1), 30) * 1000);
  }
  return new Response(null, { status: 429 });
}

function commonsUrl(file) {
  const name = file.replace(/ /g, "_");
  const h = crypto.createHash("md5").update(name).digest("hex");
  return `https://upload.wikimedia.org/wikipedia/commons/${h[0]}/${h.slice(0, 2)}/${encodeURIComponent(name)}`;
}

/** 候補ファイル名を順に試し、最初に存在した静的ファイルを public/flags に取り込む（取り込み済みなら再取得しない） */
async function commonsFlag(candidates, offline = false) {
  for (const file of candidates.filter(Boolean)) {
    const out = `flags/${slugOf(file.replace(/\.svg$/i, ""))}.svg`;
    const dest = path.join(ROOT, "public", out);
    const record = {
      source: "Wikimedia Commons", file, page: `https://commons.wikimedia.org/wiki/File:${file.replace(/ /g, "_")}`,
      license: "Commons の各ファイル頁を参照（公的な旗の多くはパブリックドメイン）",
    };
    if (existsSync(dest)) {
      credits[out] = record;
      return out;
    }
    const miss = path.join(CACHE, "missing", slugOf(file));
    if (existsSync(miss) || offline || OFFLINE_ALL) continue;
    const res = await politeFetch(commonsUrl(file));
    console.log(`  ${res.status} ${file}`);
    if (!res.ok) {
      if (res.status === 404) await fs.writeFile(miss, "404"); // 無いと確定したものだけ記録する
      continue;
    }
    const body = Buffer.from(await res.arrayBuffer());
    if (!/<svg|<\?xml/.test(body.subarray(0, 600).toString())) continue;
    await fs.writeFile(dest, body);
    credits[out] = record;
    return out;
  }
  return null;
}

async function flagFrom(spec, offline = false) {
  for (const s of [spec].flat()) {
    if (!s) continue;
    const f = s.startsWith("iso:") ? await localFlag(s.slice(4)) : await commonsFlag([s], offline);
    if (f) return f;
  }
  return null;
}

// ---------- 州（admin-1）を地方単位にまとめる ----------
const NON_EUROPE = new Set(["DZA", "MAR", "TUN", "LBY", "EGY", "SYR", "IRQ", "IRN", "LBN", "ISR", "PSX", "PSE", "JOR", "KAZ", "TKM", "UZB", "SAU"]);
const DROP = new Set(["AND", "MCO", "LIE", "SMR", "VAT", "GIB", "JEY", "GGY", "IMN", "ESB", "WSB"]);
const BY_REGION = new Set(["GBR", "SVN", "LVA", "ITA", "FRA", "MKD", "ESP", "HUN", "IRL", "KOS", "SRB", "PRT", "BIH"]);
const WHOLE = new Set(["MDA", "MNE", "MLT", "LUX", "CYN", "ALD", "FRO"]);
const MODERN_OWNER = { ALD: "FIN", FRO: "DNK", CYN: "CYP" };
const WHOLE_JA = { MDA: "モルドバ", MNE: "モンテネグロ", MLT: "マルタ", LUX: "ルクセンブルク", CYN: "北キプロス", ALD: "オーランド諸島", FRO: "フェロー諸島" };
const WHOLE_FLAG = { MDA: "iso:MD", MNE: "iso:ME", MLT: "iso:MT", LUX: "iso:LU", ALD: "iso:AX", FRO: "iso:FO" };

// [日本語名, 旗（iso:コード or Commons 候補ファイル名の配列）]
const REGION = {
  GBR: {
    "Northern Ireland": ["北アイルランド", "iso:GB-NIR"], "West Wales and the Valleys": ["西ウェールズ・渓谷地帯", "iso:GB-WLS"], "East Wales": ["東ウェールズ", "iso:GB-WLS"],
    "North West": ["北西イングランド", "iso:GB-ENG"], "West Midlands": ["ウェスト・ミッドランズ", "iso:GB-ENG"], "South West": ["南西イングランド", "iso:GB-ENG"],
    "North East": ["北東イングランド", "iso:GB-ENG"], "Yorkshire and the Humber": ["ヨークシャー・ハンバー", "iso:GB-ENG"], "East Midlands": ["イースト・ミッドランズ", "iso:GB-ENG"],
    East: ["東イングランド", "iso:GB-ENG"], "South East": ["南東イングランド", "iso:GB-ENG"], "Greater London": ["グレーター・ロンドン", "iso:GB-ENG"],
    Eastern: ["東部スコットランド", "iso:GB-SCT"], "South Western": ["南西スコットランド", "iso:GB-SCT"], "North Eastern": ["北東スコットランド", "iso:GB-SCT"], "Highlands and Islands": ["ハイランド・島嶼", "iso:GB-SCT"],
  },
  ITA: {
    "Valle d'Aosta": ["ヴァッレ・ダオスタ", ["Flag of Valle d'Aosta.svg"]], Piemonte: ["ピエモンテ", ["Flag of Piedmont.svg"]], Lombardia: ["ロンバルディア", ["Flag of Lombardy.svg"]],
    "Trentino-Alto Adige": ["トレンティーノ＝アルト・アディジェ", ["Flag of Trentino-South Tyrol.svg", "Flag of Trentino-Alto Adige-Südtirol.svg"]], Liguria: ["リグーリア", ["Flag of Liguria.svg"]],
    "Emilia-Romagna": ["エミリア＝ロマーニャ", ["Flag of Emilia-Romagna.svg"]], Marche: ["マルケ", ["Flag of Marche.svg"]], Veneto: ["ヴェネト", ["Flag of Veneto.svg"]],
    "Friuli-Venezia Giulia": ["フリウリ＝ヴェネツィア・ジュリア", ["Flag of Friuli-Venezia Giulia.svg"]], Abruzzo: ["アブルッツォ", ["Flag of Abruzzo.svg"]], Molise: ["モリーゼ", ["Flag of Molise.svg"]],
    Apulia: ["プッリャ", ["Flag of Apulia.svg"]], Basilicata: ["バジリカータ", ["Flag of Basilicata.svg"]], Calabria: ["カラブリア", ["Flag of Calabria.svg"]], Campania: ["カンパニア", ["Flag of Campania.svg"]],
    Lazio: ["ラツィオ", ["Flag of Lazio.svg"]], Toscana: ["トスカーナ", ["Flag of Tuscany.svg"]], Sicily: ["シチリア", ["Flag of Sicily.svg"]], Sardegna: ["サルデーニャ", ["Flag of Sardinia, Italy.svg", "Flag of Sardinia.svg"]], Umbria: ["ウンブリア", ["Flag of Umbria.svg"]],
  },
  FRA: {
    "Hauts-de-France": ["オー＝ド＝フランス", ["Flag of Hauts-de-France.svg"]], "Grand Est": ["グラン・テスト", ["Flag of Grand Est.svg"]], "Provence-Alpes-Côte-d'Azur": ["プロヴァンス＝アルプ＝コート・ダジュール", ["Flag of Provence.svg"]],
    "Auvergne-Rhône-Alpes": ["オーヴェルニュ＝ローヌ＝アルプ", ["Flag of Auvergne-Rhône-Alpes.svg"]], "Nouvelle-Aquitaine": ["ヌーヴェル＝アキテーヌ", ["Flag of Nouvelle-Aquitaine.svg", "Flag of Aquitaine.svg"]],
    Occitanie: ["オクシタニー", ["Flag of Occitania.svg", "Flag of Languedoc.svg"]], "Bourgogne-Franche-Comté": ["ブルゴーニュ＝フランシュ＝コンテ", ["Flag of Bourgogne-Franche-Comté.svg"]],
    "Pays de la Loire": ["ペイ・ド・ラ・ロワール", ["Flag of Pays de la Loire.svg"]], Bretagne: ["ブルターニュ", ["Flag of Brittany.svg"]], Normandie: ["ノルマンディー", ["Flag of Normandie.svg", "Flag of Normandy.svg"]],
    Corse: ["コルシカ", ["Flag of Corsica.svg"]], "Centre-Val de Loire": ["サントル＝ヴァル・ド・ロワール", ["Flag of Centre-Val de Loire.svg"]], "Île-de-France": ["イル＝ド＝フランス", ["Flag of Île-de-France.svg"]],
  },
  ESP: {
    Ceuta: ["セウタ", ["Flag of Ceuta.svg"]], Melilla: ["メリリャ", ["Flag of Melilla.svg"]], "Foral de Navarra": ["ナバラ", ["Bandera de Navarra.svg", "Flag of Navarre.svg"]],
    "País Vasco": ["バスク", ["Flag of the Basque Country.svg"]], Aragón: ["アラゴン", ["Flag of Aragon.svg"]], Cataluña: ["カタルーニャ", ["Flag of Catalonia.svg"]],
    Extremadura: ["エストレマドゥーラ", ["Flag of Extremadura, Spain (with coat of arms).svg", "Flag of Extremadura.svg"]], Andalucía: ["アンダルシア", ["Flag of Andalucía.svg"]], Galicia: ["ガリシア", ["Flag of Galicia.svg"]],
    "Castilla y León": ["カスティーリャ・イ・レオン", ["Flag of Castile and León.svg"]], Valenciana: ["バレンシア", ["Flag of the Valencian Community (2x3).svg", "Flag of the Valencian Community.svg"]],
    Murcia: ["ムルシア", ["Flag of the Region of Murcia.svg"]], Asturias: ["アストゥリアス", ["Flag of Asturias.svg"]], Cantabria: ["カンタブリア", ["Flag of Cantabria.svg"]],
    "Islas Baleares": ["バレアレス諸島", ["Flag of the Balearic Islands.svg"]], "La Rioja": ["ラ・リオハ", ["Flag of La Rioja (with coat of arms).svg", "Flag of La Rioja.svg"]],
    "Castilla-La Mancha": ["カスティーリャ＝ラ・マンチャ", ["Flag of Castile-La Mancha.svg"]], Madrid: ["マドリード", ["Flag of the Community of Madrid.svg"]],
  },
  HUN: { "Northern Great Plain": ["北大平原"], "Great Southern Plain": ["南大平原"], "Western Transdanubia": ["西ドナウ"], "Southern Transdanubia": ["南ドナウ"], "Northern Hungary": ["北ハンガリー"], "Central Transdanubia": ["中央ドナウ"], "Central Hungary": ["中央ハンガリー"] },
  IRL: { Border: ["ボーダー"], Dublin: ["ダブリン"], "Mid-East": ["ミッド・イースト"], "South-East": ["サウス・イースト"], "South-West": ["サウス・ウェスト"], "Mid-West": ["ミッド・ウェスト"], West: ["ウェスト"], Midlands: ["ミッドランズ"] },
  PRT: { Alentejo: ["アレンテージョ"], Norte: ["ノルテ"], Centro: ["セントロ"], Algarve: ["アルガルヴェ"], Lisbon: ["リスボン"], "Norte, Centro": ["ノルテ・セントロ"] },
  LVA: { Vidzeme: ["ヴィドゼメ"], Riga: ["リガ"], Latgale: ["ラトガレ", ["Flag of Latgale.svg"]], Zemgale: ["ゼムガレ"], Kurzeme: ["クルゼメ", ["Flag of Courland.svg"]] },
  BIH: { "Federacija Bosna i Hercegovina": ["ボスニア・ヘルツェゴビナ連邦"], "Repuplika Srpska": ["スルプスカ共和国", ["Flag of Republika Srpska.svg"]] },
  SVN: { "Obalno-kraška": ["沿岸・カルスト"], Pomurska: ["ポムルスカ"], Gorenjska: ["ゴレンスカ"], Goriška: ["ゴリシュカ"], Podravska: ["ポドラウスカ"], Koroška: ["コロシュカ"], Savinjska: ["サヴィニスカ"], Spodnjeposavska: ["スポドニェポサウスカ"], "Jugovzhodna Slovenija": ["南東スロベニア"], "Notranjsko-kraška": ["ノトラニスカ・カルスト"], Osrednjeslovenska: ["中央スロベニア"], Zasavska: ["ザサウスカ"] },
  MKD: { Southwestern: ["南西部"], Polog: ["ポログ"], Southeastern: ["南東部"], "": ["北マケドニア"], Vardar: ["ヴァルダル"], Pelagonia: ["ペラゴニア"], Skopje: ["スコピエ"], "Greater Skopje": ["大スコピエ"], Northeastern: ["北東部"], Eastern: ["東部"] },
  SRB: { "Severno-Bački": ["北バチュカ"], "Zapadno-Bački": ["西バチュカ"], "": ["セルビア"], Pčinjski: ["プチニャ"], Zaječarski: ["ザイェチャル"], Jablanički: ["ヤブラニツァ"], Rasinski: ["ラシナ"], Toplički: ["トプリツァ"], Mačvanski: ["マチュヴァ"], "Južno-Bački": ["南バチュカ"], Braničevski: ["ブラニチェヴォ"], Moravički: ["モラヴィツァ"] },
  KOS: { Đakovica: ["ジャコヴァ"], Prizren: ["プリズレン"], Gnjilane: ["ギラン"], Uroševac: ["フェリザイ"], "Kosovska Mitrovica": ["ミトロヴィツァ"], Pristina: ["プリシュティナ"], Peć: ["ペヤ"] },
};

// 州旗の候補（地方単位でまとめない国）
const DE = { Saxony: "Flag of Saxony.svg", Bavaria: "Flag of Bavaria (lozengy).svg", "Rhineland-Palatinate": "Flag of Rhineland-Palatinate.svg", Saarland: "Flag of Saarland.svg", "Schleswig-Holstein": "Flag of Schleswig-Holstein.svg", "Lower Saxony": "Flag of Lower Saxony.svg", "North Rhine-Westphalia": "Flag of North Rhine-Westphalia.svg", "Baden-Württemberg": "Flag of Baden-Württemberg.svg", Brandenburg: "Flag of Brandenburg.svg", "Mecklenburg-Western Pomerania": "Flag of Mecklenburg-Western Pomerania.svg", "Free Hanseatic Bremen": "Flag of Bremen.svg", Hamburg: "Flag of Hamburg.svg", Hesse: "Flag of Hesse.svg", Thuringia: "Flag of Thuringia.svg", "Saxony-Anhalt": "Flag of Saxony-Anhalt.svg", Berlin: "Flag of Berlin.svg" };
const AT = { "Lower Austria": ["Flag of Lower Austria.svg", "Flag of Niederösterreich.svg"], "Upper Austria": ["Flag of Upper Austria.svg", "Flag of Oberösterreich.svg"], Burgenland: ["Flag of Burgenland.svg", "Flag of Burgenland (state).svg"], Vorarlberg: ["Flag of Vorarlberg.svg"], Tyrol: ["Flag of Tyrol.svg", "Flag of Tirol.svg"], Salzburg: ["Flag of Salzburg (state).svg", "Flag of Salzburg.svg"], Carinthia: ["Flag of Carinthia.svg", "Flag of Kärnten.svg"], Styria: ["Flag of Styria.svg", "Flag of Steiermark.svg"], Vienna: ["Flag of Vienna.svg", "Flag of Wien.svg"] };
const CH = { Valais: ["Valais", "Wallis"], Ticino: ["Ticino"], Grisons: ["Graubünden", "Grisons"], Schaffhausen: ["Schaffhausen"], Thurgau: ["Thurgau"], Zürich: ["Zürich", "Zurich"], Aargau: ["Aargau"], "Basel-Stadt": ["Basel-Stadt"], "Basel-Landschaft": ["Basel-Landschaft"], "St. Gallen": ["St. Gallen"], Solothurn: ["Solothurn"], Jura: ["Jura"], Geneva: ["Geneva", "Genève"], Vaud: ["Vaud"], Neuchâtel: ["Neuchâtel"], Bern: ["Bern"], Lucerne: ["Lucerne", "Luzern"], Zug: ["Zug"], Uri: ["Uri"], Schwyz: ["Schwyz"], Glarus: ["Glarus"], Nidwalden: ["Nidwalden"], Fribourg: ["Fribourg"], Obwalden: ["Obwalden"], "Appenzell Ausserrhoden": ["Appenzell Ausserrhoden"], "Appenzell Innerrhoden": ["Appenzell Innerrhoden"] };
const NL = { Groningen: "Flag of Groningen.svg", Drenthe: "Flag of Drenthe.svg", Overijssel: "Flag of Overijssel.svg", Gelderland: "Flag of Gelderland.svg", Limburg: "Flag of Limburg (Netherlands).svg", Zeeland: "Flag of Zeeland.svg", "North Brabant": "Flag of North Brabant.svg", "South Holland": "Flag of South Holland.svg", "North Holland": "Flag of North Holland.svg", Friesland: "Flag of Friesland.svg", Flevoland: "Flag of Flevoland.svg", Utrecht: "Flag of Utrecht (province).svg" };

function stateFlagCandidates(a3, name) {
  const n = name.replace(/ Voivodeship$/, "");
  switch (a3) {
    case "DEU": return DE[name] ? [DE[name]] : [];
    case "AUT": return AT[name] ?? [];
    case "CHE": return (CH[name] ?? [name]).flatMap((c) => [`Flag of Canton of ${c}.svg`, `Flag of the Canton of ${c}.svg`]);
    case "NLD": return NL[name] ? [NL[name]] : [];
    case "BEL": return name === "Brussels Capital" ? ["Flag of the Brussels-Capital Region.svg"] : [`Flag of ${name} Province.svg`, `Flag of ${name} (province).svg`, `Flag of the Province of ${name}.svg`];
    case "POL": return [`Flag of ${n} Voivodeship.svg`, `POL województwo ${n} flag.svg`];
    case "CZE": return [`Flag of ${name} Region.svg`];
    case "SVK": return [`Flag of ${name} Region.svg`];
    case "UKR": return [`Flag of ${name.replace("Odessa", "Odesa")} Oblast.svg`];
    case "RUS": return [`Flag of ${name} Oblast.svg`, `Flag of ${name} Krai.svg`, `Flag of ${name}.svg`];
    case "BLR": return [`Flag of ${name} Region.svg`];
    case "NOR": case "FIN": return [`Flag of ${name}.svg`];
    case "EST": case "LTU": return [`Flag of ${name} County.svg`];
    default: return [];
  }
}

// 現代の首都（経度, 緯度）
const CAPITALS = {
  ALB: [19.82, 41.33], ARM: [44.51, 40.18], AUT: [16.37, 48.21], AZE: [49.87, 40.41], BLR: [27.56, 53.9], BEL: [4.35, 50.85], BIH: [18.41, 43.86],
  BGR: [23.32, 42.7], HRV: [15.98, 45.81], CYP: [33.36, 35.17], CZE: [14.42, 50.09], DNK: [12.57, 55.68], EST: [24.75, 59.44], FIN: [24.94, 60.17],
  FRA: [2.35, 48.86], GEO: [44.79, 41.72], DEU: [13.4, 52.52], GRC: [23.73, 37.98], HUN: [19.04, 47.5], ISL: [-21.94, 64.15], IRL: [-6.26, 53.35],
  ITA: [12.5, 41.9], KOS: [21.17, 42.67], LVA: [24.11, 56.95], LTU: [25.28, 54.69], LUX: [6.13, 49.61], MLT: [14.51, 35.9], MDA: [28.86, 47.01],
  MNE: [19.26, 42.44], NLD: [4.9, 52.37], MKD: [21.43, 42.0], NOR: [10.75, 59.91], POL: [21.01, 52.23], PRT: [-9.14, 38.72], ROU: [26.1, 44.43],
  RUS: [37.62, 55.75], SRB: [20.46, 44.82], SVK: [17.11, 48.15], SVN: [14.51, 46.06], ESP: [-3.7, 40.42], SWE: [18.07, 59.33], CHE: [7.45, 46.95],
  TUR: [32.86, 39.93], UKR: [30.52, 50.45], GBR: [-0.13, 51.51],
};

function provinceKey(p) {
  const a3 = p.adm0_a3;
  if (a3 === "RUS" && /Crimea|Sevastopol/.test(p.name)) return { key: `UKR:${p.adm1_code}`, owner: "UKR", group: false };
  if (WHOLE.has(a3)) return { key: `${a3}:all`, owner: MODERN_OWNER[a3] ?? a3, group: "whole" };
  if (BY_REGION.has(a3)) return { key: `${a3}:${p.region ?? ""}`, owner: a3, group: "region" };
  return { key: `${a3}:${p.adm1_code}`, owner: a3, group: false };
}

// ---------- 1939年の領域 ----------
// CShapes の主権国家ポリゴン(GWコード) → 1939-09-01 の実効支配単位
const T1939 = {
  200: "GBR", 205: "IRE", 210: "NED", 211: "BEL", 212: "LUX", 220: "FRA", 225: "SWI", 230: "SPA", 235: "POR",
  255: "GER", 290: "POL", 305: "AUT", 310: "HUN", 315: "CS", 325: "ITA", 338: "MLT", 339: "ALB", 345: "YUG",
  350: "GRE", 352: "CYP", 355: "BUL", 360: "ROM", 365: "SOV", 366: "EST", 367: "LAT", 368: "LIT", 375: "FIN",
  380: "SWE", 385: "NOR", 390: "DEN", 395: "ICE", 640: "TUR",
};
// [id, 日本語名, 正式名, 初期所有者, 1939年時点の国旗, 与党 [日本語名, 原語名, 党旗候補]]
const TERR_1939 = [
  ["GER", "ドイツ国", "Deutsches Reich", "GER", ["Flag of Germany (1935–1945).svg"], ["国家社会主義ドイツ労働者党", "NSDAP", ["Flag of the NSDAP (1920–1945).svg", "Flag of the NSDAP.svg"]]],
  ["AUT", "オストマルク（旧オーストリア）", "Ostmark", "GER", ["Flag of Germany (1935–1945).svg"], null],
  ["BOH", "ベーメン・メーレン保護領", "Protektorat Böhmen und Mähren", "GER", ["Flag of Bohemia and Moravia.svg", "Flag of the Protectorate of Bohemia and Moravia.svg"], ["民族連帯", "Národní souručenství", []]],
  ["DAN", "ダンツィヒ自由市", "Freie Stadt Danzig", "DAN", ["Flag of the Free City of Danzig.svg", "Flag of Danzig.svg", "Flag of Free City of Danzig.svg", "Flag of Gdańsk.svg"], ["国家社会主義ドイツ労働者党", "NSDAP", ["Flag of the NSDAP (1920–1945).svg", "Flag of the NSDAP.svg"]]],
  ["ITA", "イタリア王国", "Regno d'Italia", "ITA", ["Flag of Italy (1861–1946).svg", "Flag of Italy (1861-1946).svg"], ["国家ファシスト党", "Partito Nazionale Fascista", ["Flag of the National Fascist Party.svg", "Flag of the Partito Nazionale Fascista.svg", "Flag of the National Fascist Party (Italy).svg", "Flag of the Italian Fascist Party.svg", "Flag of the PNF.svg"]]],
  ["ALB", "アルバニア王国（伊保護国）", "Mbretëria Shqiptare", "ITA", ["Flag of Albania (1939–1943).svg", "Flag of Albania (1939-1943).svg", "Flag of the Albanian Kingdom (1939–1943).svg", "Flag of Albania (1939–1943) (Italian protectorate).svg"], ["アルバニア・ファシスト党", "Partia Fashiste e Shqipërisë", ["Flag of the Albanian Fascist Party.svg", "Albanian Fascist Party flag.svg"]]],
  ["SOV", "ソビエト社会主義共和国連邦", "СССР", "SOV", ["Flag of the Soviet Union (1936–1955).svg", "Flag of the Soviet Union (1936-1955).svg", "Flag of the Soviet Union (1924–1936).svg"], ["全連邦共産党（ボリシェヴィキ）", "ВКП(б)", ["Flag of the Communist Party of the Soviet Union.svg", "Flag of the CPSU.svg", "Flag of CPSU.svg", "Flag of the All-Union Communist Party (Bolsheviks).svg"]]],
  ["GBR", "グレートブリテン及び北アイルランド連合王国", "United Kingdom", "GBR", ["iso:GB"], ["保守党", "Conservative Party", []]],
  ["MLT", "マルタ（英領）", "Crown Colony of Malta", "GBR", ["Flag of Malta (1923–1943).svg", "Flag of Malta (1923-1943).svg", "Flag of Colonial Malta.svg", "Flag of Malta (1898–1923).svg"], null],
  ["CYP", "キプロス（英領）", "Crown Colony of Cyprus", "GBR", ["Flag of Cyprus (1922–1960).svg", "Flag of Cyprus (1922-1960).svg", "Flag of British Cyprus (1922–1960).svg", "Flag of British Cyprus.svg"], null],
  ["FRA", "フランス共和国", "République française", "FRA", ["iso:FR"], ["急進社会党", "Parti radical", []]],
  ["POL", "ポーランド共和国", "Rzeczpospolita Polska", "POL", ["Flag of Poland (1928–1980).svg", "iso:PL"], ["国民統一陣営", "Obóz Zjednoczenia Narodowego", ["Flag of the Camp of National Unity.svg"]]],
  ["SPA", "スペイン国", "Estado Español", "SPA", ["Flag of Spain (1938–1945).svg", "Flag of Spain (1938-1945).svg", "Flag of Spain (1938 - 1945).svg", "Bandera de España 1938 1945.svg", "Flag of the Spanish State (1938–1945).svg"], ["ファランヘ党（FET y de las JONS）", "FET y de las JONS", ["Flag of FET-JONS.svg", "Flag of the FET y de las JONS.svg", "Bandera FE JONS.svg", "Flag of Falange.svg"]]],
  ["POR", "ポルトガル共和国（新国家）", "República Portuguesa", "POR", ["iso:PT"], ["国民同盟", "União Nacional", []]],
  ["IRE", "アイルランド", "Éire", "IRE", ["iso:IE"], ["フィアナ・フォイル", "Fianna Fáil", []]],
  ["NED", "オランダ王国", "Koninkrijk der Nederlanden", "NED", ["iso:NL"], null],
  ["BEL", "ベルギー王国", "Royaume de Belgique", "BEL", ["iso:BE"], null],
  ["LUX", "ルクセンブルク大公国", "Grand-Duché de Luxembourg", "LUX", ["iso:LU"], null],
  ["SWI", "スイス連邦", "Confoederatio Helvetica", "SWI", ["iso:CH"], null],
  ["DEN", "デンマーク王国", "Kongeriget Danmark", "DEN", ["iso:DK"], ["社会民主党", "Socialdemokratiet", []]],
  ["ICE", "アイスランド王国", "Konungsríkið Ísland", "ICE", ["iso:IS"], null],
  ["NOR", "ノルウェー王国", "Kongeriket Norge", "NOR", ["iso:NO"], ["労働党", "Arbeiderpartiet", []]],
  ["SWE", "スウェーデン王国", "Konungariket Sverige", "SWE", ["iso:SE"], ["社会民主労働党", "Socialdemokraterna", []]],
  ["FIN", "フィンランド共和国", "Suomen tasavalta", "FIN", ["iso:FI"], null],
  ["EST", "エストニア共和国", "Eesti Vabariik", "EST", ["iso:EE"], ["祖国同盟", "Isamaaliit", []]],
  ["LAT", "ラトビア共和国", "Latvijas Republika", "LAT", ["iso:LV"], null],
  ["LIT", "リトアニア共和国", "Lietuvos Respublika", "LIT", ["iso:LT"], ["リトアニア民族主義者連合", "Lietuvių tautininkų sąjunga", []]],
  ["SVK", "スロバキア共和国", "Slovenská republika", "SVK", ["Flag of Slovakia (1939–1945).svg", "Flag of Slovakia (1939-1945).svg", "Flag of the First Slovak Republic 1939-1945.svg", "Flag of the Slovak Republic (1939–1945).svg", "Flag of the Slovak Republic (1939-1945).svg"], ["フリンカ・スロバキア人民党", "Hlinkova slovenská ľudová strana", ["Flag of Hlinka's Slovak People's Party.svg", "Flag of the Slovak People's Party.svg", "Flag of the Hlinka Guard.svg", "Flag of Hlinka Guard.svg"]]],
  ["HUN", "ハンガリー王国", "Magyar Királyság", "HUN", ["Flag of Hungary (1920–1946).svg", "Flag of Hungary (1920-1946).svg", "iso:HU"], ["国民統一党", "Nemzeti Egység Pártja", []]],
  ["ROM", "ルーマニア王国", "Regatul României", "ROM", ["iso:RO"], ["民族再生戦線", "Frontul Renașterii Naționale", ["Flag of the National Renaissance Front.svg", "Flag of the National Renaissance Front (Romania).svg"]]],
  ["YUG", "ユーゴスラビア王国", "Kraljevina Jugoslavija", "YUG", ["Flag of Yugoslavia (1918–1941).svg", "Flag of the Kingdom of Yugoslavia.svg"], ["ユーゴスラビア急進連合", "Jugoslovenska radikalna zajednica", []]],
  ["BUL", "ブルガリア王国", "Царство България", "BUL", ["iso:BG"], null],
  ["GRE", "ギリシャ王国", "Βασίλειον τῆς Ἑλλάδος", "GRE", ["Flag of Greece (1822-1978).svg", "Flag of Greece (1822–1978).svg", "iso:GR"], ["（8月4日体制・政党禁止）", "Καθεστώς της 4ης Αυγούστου", []]],
  ["TUR", "トルコ共和国", "Türkiye Cumhuriyeti", "TUR", ["iso:TR"], ["共和人民党", "Cumhuriyet Halk Partisi", ["Flag of the Republican People's Party (Turkey).svg", "CHP flag.svg"]]],
];
const CAPS_1939 = { AUT: [16.37, 48.21], BOH: [14.42, 50.09], SVK: [17.11, 48.15], MLT: [14.51, 35.9], CYP: [33.36, 35.17] };
const SEA_1939 = [["GBR", "FRA"], ["GBR", "NED"], ["GBR", "BEL"], ["GBR", "NOR"], ["GBR", "ICE"], ["GBR", "DEN"], ["DEN", "SWE"], ["DEN", "NOR"], ["SWE", "FIN"], ["EST", "FIN"], ["ITA", "ALB"], ["ITA", "GRE"], ["ITA", "MLT"], ["ITA", "FRA"], ["GRE", "TUR"], ["CYP", "TUR"], ["GER", "SWE"], ["SPA", "ITA"], ["IRE", "GBR"]];
const SEA_MODERN = [["GBR", "FRA"], ["GBR", "NLD"], ["GBR", "BEL"], ["GBR", "NOR"], ["GBR", "ISL"], ["GBR", "DNK"], ["DNK", "SWE"], ["DNK", "NOR"], ["SWE", "FIN"], ["EST", "FIN"], ["ITA", "ALB"], ["ITA", "GRC"], ["ITA", "MLT"], ["GRC", "CYP"], ["TUR", "CYP"], ["DEU", "SWE"], ["ESP", "ITA"], ["SWE", "LVA"], ["UKR", "TUR"], ["RUS", "TUR"], ["GEO", "TUR"]];


// ---------- 州（範囲ごと） ----------
async function buildProvinces(scope, ne1) {
  const inScope = (p) => scope.id === "world"
    ? p.adm0_a3 !== "ATA" && !DROP.has(p.adm0_a3)
    : p.longitude > BBOX[0] && p.longitude < BBOX[2] && p.latitude > BBOX[1] && p.latitude < BBOX[3] && !NON_EUROPE.has(p.adm0_a3) && !DROP.has(p.adm0_a3);
  const adm = ne1.features.filter((f) => inScope(f.properties));
  // 世界版：欧州以外で州が多すぎる国は地方（region）単位にまとめる
  const perCountry = new Map();
  for (const f of adm) {
    const c = perCountry.get(f.properties.adm0_a3) ?? { n: 0, regions: new Set() };
    c.n++;
    c.regions.add(f.properties.region ?? "");
    perCountry.set(f.properties.adm0_a3, c);
  }
  const europeA3 = new Set(ne1.features.filter((f) => {
    const p = f.properties;
    return p.longitude > BBOX[0] && p.longitude < BBOX[2] && p.latitude > BBOX[1] && p.latitude < BBOX[3] && !NON_EUROPE.has(p.adm0_a3);
  }).map((f) => f.properties.adm0_a3));
  const groups = new Map();
  for (const f of adm) {
    const src = f.properties;
    let k = provinceKey(src);
    const stat = perCountry.get(src.adm0_a3);
    // 日本は47都道府県のまま（日本語名がある）
    if (scope.id === "world" && !europeA3.has(src.adm0_a3) && src.adm0_a3 !== "JPN" && stat.n > 40 && stat.regions.size >= 2 && stat.regions.size <= 40) {
      k = { key: `${src.adm0_a3}:${src.region ?? ""}`, owner: src.adm0_a3, group: "region" };
    }
    f.properties = { key: k.key, owner: k.owner, a3: src.adm0_a3, region: src.region ?? "", name: src.name_en || src.name, nameJa: src.name_ja || src.name_en || src.name, group: k.group };
    if (!groups.has(k.key)) groups.set(k.key, { ...f.properties });
  }
  let flagged = 0;
  for (const g of groups.values()) {
    if (g.group === "whole") {
      g.name = g.a3;
      g.nameJa = WHOLE_JA[g.a3] ?? g.a3;
      g.flag = await flagFrom(WHOLE_FLAG[g.a3]);
    } else if (g.group === "region") {
      const [ja, flag] = REGION[g.a3]?.[g.region] ?? [g.region || g.a3];
      g.name = g.region || g.a3;
      g.nameJa = ja;
      g.flag = flag ? await flagFrom(flag, OFFLINE_STATES) : null;
    } else {
      g.flag = await commonsFlag(stateFlagCandidates(g.a3, g.name), OFFLINE_STATES);
    }
    if (g.flag) flagged++;
  }
  for (const f of adm) {
    const g = groups.get(f.properties.key);
    Object.assign(f.properties, { name: g.name, nameJa: g.nameJa, flag: g.flag ?? "" });
  }
  console.log(`${scope.id} provinces: ${groups.size} (state flags ${flagged})`);
  return (await ms(
    "-i in.json -dissolve key copy-fields=owner,a3,name,nameJa,flag -o out.json format=geojson",
    { "in.json": JSON.stringify({ type: "FeatureCollection", features: adm }) },
  ))["out.json"];
}

async function buildModern(scope, provGeo, ne0) {
  const modernIds = [...new Set(provGeo.features.map((f) => f.properties.owner))].filter(Boolean);
  const ne0ByA3 = Object.fromEntries(ne0.features.map((f) => [f.properties.ADM0_A3, f.properties]));
  const modernCountries = [];
  for (const a3 of modernIds) {
    const p = ne0ByA3[a3] ?? {};
    const iso2 = a3 === "KOS" ? "XK" : p.ISO_A2_EH && p.ISO_A2_EH !== "-99" ? p.ISO_A2_EH : p.ISO_A2;
    modernCountries.push({
      id: a3, name: p.NAME_EN || a3, nameJa: p.NAME_JA || p.NAME_EN || String(a3), owner: a3, subregion: p.SUBREGION ?? "",
      capital: CAPITALS[a3] ?? [p.LABEL_X ?? 0, p.LABEL_Y ?? 0], flag: await localFlag(iso2), party: null,
    });
  }
  modernCountries.sort((a, b) => a.nameJa.localeCompare(b.nameJa, "ja"));
  const modernGeo = {
    type: "FeatureCollection",
    features: provGeo.features.map((f) => ({
      type: "Feature", geometry: f.geometry,
      properties: { country: f.properties.owner, name: f.properties.name, nameJa: f.properties.nameJa, flag: f.properties.flag },
    })),
  };
  const modern = await finalize(modernGeo, `${scope.label} 現代`, new Date().toISOString().slice(0, 10), [
    "Natural Earth 10m admin-0 / admin-1 (public domain)",
    "旗: region-flags (public domain) / Wikimedia Commons（flags.json）",
  ], modernCountries, scope.id === "world" ? [] : SEA_MODERN, scope);
  await fs.writeFile(path.join(OUT_DATA, `${scope.id}-modern.json`), JSON.stringify(modern));
  console.log(`${scope.id} modern: ${modern.countries.length} countries, ${modern.provinces.length} provinces`);
}

async function build1939(scope, provGeo, cshapes, ne0, ne1) {
  const valid = cshapes.features.filter((f) => {
    const q = f.properties;
    return csDate(q.gwsdate) <= DATE_1939 && csDate(q.gwedate) >= DATE_1939 && (scope.id === "world" || T1939[q.gwcode]);
  });
  // ダンツィヒは1938-08-30で記録が終わるが、境界は1939年9月まで変わっていない
  const danzig = cshapes.features.filter((f) => f.properties.cntry_name === "Danzig").sort((a, b) => csDate(b.properties.gwsdate).localeCompare(csDate(a.properties.gwsdate)))[0];
  const terrFeatures = [
    ...valid.map((f) => ({ type: "Feature", geometry: f.geometry, properties: { tid: T1939[f.properties.gwcode] ?? `G${f.properties.gwcode}`, gw: f.properties.gwcode, cname: f.properties.cntry_name, cap: [f.properties.caplong, f.properties.caplat] } })),
    { type: "Feature", geometry: danzig.geometry, properties: { tid: "DAN", cap: [danzig.properties.caplong, danzig.properties.caplat] } },
  ];
  const capOf = Object.fromEntries(terrFeatures.map((f) => [f.properties.tid, f.properties.cap]));
  // 優先領域：ダンツィヒ自由市と、メーメル地方（1939年3月にドイツが併合。ネマン川以北〜北緯55.88度の旧クライペダ地方）
  const memel = { type: "Feature", properties: { tid: "MEMEL" }, geometry: { type: "Polygon", coordinates: [[[20.9, 55.07], [22.15, 55.07], [22.15, 55.88], [20.9, 55.88], [20.9, 55.07]]] } };
  const priority = [terrFeatures.pop(), memel];
  if (scope.id === "world") priority.push(...manchukuoFeatures(ne1));
  const terrClean = (await ms(
    "-i ter.json name=ter -i pri.json name=pri -erase pri target=ter -i pri.json name=pri2 -merge-layers target=ter,pri2 force name=ter -o out.json format=geojson",
    { "ter.json": JSON.stringify({ type: "FeatureCollection", features: terrFeatures }), "pri.json": JSON.stringify({ type: "FeatureCollection", features: priority }) },
  ))["out.json"];
  const unionOut = await ms(
    "-i adm.json name=adm -i ter.json name=ter -union target=adm,ter -each 'areaKm=this.area/1e6' -o out.json format=geojson",
    { "adm.json": JSON.stringify(provGeo), "ter.json": JSON.stringify(terrClean) },
  );
  const pieces = Object.values(unionOut)[0].features;
  const remap = (tid, p) => {
    if (tid === "CS") return p.a3 === "SVK" ? "SVK" : p.a3 === "UKR" ? "HUN" : "BOH"; // 1939年3月の解体
    if (tid === "MEMEL") return p.a3 === "LTU" ? "GER" : null; // 箱の海側・旧東プロイセン側は元の領域に任せる
    return tid;
  };
  const majority = new Map();
  for (const f of pieces) {
    const p = f.properties;
    if (!p.key || !p.tid) continue;
    const t = remap(p.tid, p);
    if (!t) continue;
    const m = majority.get(p.key) ?? {};
    m[t] = (m[t] ?? 0) + p.areaKm;
    majority.set(p.key, m);
  }
  const best = (key) => Object.entries(majority.get(key) ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0];
  const terrPieces = [];
  for (const f of pieces) {
    const p = f.properties;
    if (!p.key) continue; // CShapes にだけある海側の差分
    // Natural Earth にだけある海岸の差分は州の多数派へ。CShapes に無い土地（グリーンランド等）は当時の帰属表へ
    const tid = (p.tid ? remap(p.tid, p) : null) ?? best(p.key) ?? FALLBACK_1939[p.a3];
    if (!tid) continue;
    terrPieces.push({ type: "Feature", geometry: f.geometry, properties: { k2: `${tid}|${p.key}`, country: tid, name: p.name, nameJa: p.nameJa } });
  }
  const geo1939 = (await ms(
    "-i in.json -dissolve k2 copy-fields=country,name,nameJa -o out.json format=geojson",
    { "in.json": JSON.stringify({ type: "FeatureCollection", features: terrPieces }) },
  ))["out.json"];
  const countries1939 = [];
  if (scope.id === "world") countries1939.push(...await worldCountries1939(terrFeatures, ne0));
  for (const [id, nameJa, name, owner, flag, party] of TERR_1939) {
    countries1939.push({
      id, name, nameJa, owner, subregion: "", capital: CAPS_1939[id] ?? capOf[id] ?? [0, 0],
      flag: await flagFrom(flag),
      party: party ? { nameJa: party[0], name: party[1], flag: party[2].length ? await commonsFlag(party[2]) : null } : null,
    });
  }
  const flagOf = Object.fromEntries(countries1939.map((c) => [c.id, c.flag]));
  for (const c of countries1939) if (!c.flag && c.owner !== c.id) c.flag = flagOf[c.owner] ?? null;
  const result1939 = await finalize(geo1939, `${scope.label} 1939年9月1日`, DATE_1939, [
    "CShapes 2.0 (Schvitz, Rüegger, Girardin, Cederman, Weidmann, Gleditsch) CC BY-NC-SA 4.0 — 本データも同ライセンス",
    "Natural Earth 10m admin-1（州の区分、public domain）",
    "旗: region-flags (public domain) / Wikimedia Commons（flags.json）",
  ], countries1939, scope.id === "world" ? [] : SEA_1939, scope);
  await fs.writeFile(path.join(OUT_DATA, `${scope.id}-1939.json`), JSON.stringify(result1939));
  console.log(`${scope.id} 1939: ${result1939.countries.length} countries, ${result1939.provinces.length} provinces`);
  for (const [id, , , , , party] of TERR_1939) {
    const c = result1939.countries.find((x) => x.id === id);
    if (!c?.flag) console.log(`  missing national flag: ${id}`);
    if (party?.[2].length && !c?.party?.flag) console.log(`  missing party flag: ${id} ${party[1]}`);
  }

}

// ---------- 世界 1939 ----------
// CShapes の植民地・委任統治領（GWコード）→ 1939-09-01 の宗主国
const OWNER_1939 = {
  3: "G2", 4: "G2", 6: "G2", 840: "G2",
  21: "GBR", 31: "GBR", 51: "GBR", 52: "GBR", 53: "GBR", 80: "GBR", 110: "GBR", 420: "GBR", 451: "GBR", 452: "GBR", 462: "GBR", 472: "GBR",
  475: "GBR", 500: "GBR", 501: "GBR", 510: "GBR", 511: "GBR", 521: "GBR", 551: "GBR", 552: "GBR", 553: "GBR", 570: "GBR", 571: "GBR", 572: "GBR",
  590: "GBR", 625: "GBR", 663: "GBR", 665: "GBR", 681: "GBR", 6812: "GBR", 694: "GBR", 696: "GBR", 750: "GBR", 775: "GBR", 780: "GBR", 781: "GBR",
  821: "GBR", 822: "GBR", 823: "GBR", 824: "GBR", 827: "GBR", 835: "GBR", 940: "GBR", 950: "GBR",
  65: "FRA", 66: "FRA", 120: "FRA", 1201: "FRA", 432: "FRA", 433: "FRA", 434: "FRA", 435: "FRA", 436: "FRA", 437: "FRA", 438: "FRA", 461: "FRA",
  471: "FRA", 481: "FRA", 482: "FRA", 483: "FRA", 484: "FRA", 522: "FRA", 580: "FRA", 585: "FRA", 600: "FRA", 615: "FRA", 616: "FRA", 652: "FRA",
  660: "FRA", 811: "FRA", 812: "FRA", 815: "FRA", 930: "FRA", 960: "FRA",
  411: "SPA", 602: "SPA", 610: "SPA",
  402: "POR", 404: "POR", 540: "POR", 541: "POR", 860: "POR",
  490: "BEL", 515: "BEL",
  530: "ITA", 531: "ITA", 5200: "ITA", 620: "ITA",
  115: "NED", 850: "NED",
  713: "G740", 730: "G740", 7351: "G740",
  911: "G900", 912: "G900",
  565: "G560",
};
const COLONY_PREFIX = { GBR: "英領", FRA: "仏領", SPA: "西領", POR: "葡領", BEL: "ベルギー領", ITA: "伊領", NED: "蘭領", G2: "米領", G740: "日本領", G900: "豪領", G560: "南ア領" };
// 当時の国名（独立国）と特別な植民地名
const NAME_1939 = {
  2: "アメリカ合衆国", 740: "大日本帝国", 710: "中華民国", 711: "チベット", 712: "モンゴル人民共和国", 20: "カナダ", 900: "オーストラリア連邦",
  920: "ニュージーランド", 560: "南アフリカ連邦", 651: "エジプト王国", 645: "イラク王国", 630: "イラン帝国", 700: "アフガニスタン王国", 800: "タイ王国",
  670: "サウジアラビア王国", 678: "イエメン王国", 790: "ネパール王国", 760: "ブータン王国", 450: "リベリア", 698: "マスカット・オマーン", 70: "メキシコ合衆国",
  140: "ブラジル合衆国", 750: "英領インド帝国", 840: "フィリピン・コモンウェルス", 730: "朝鮮（日本統治）", 713: "台湾（日本統治）", 7351: "南樺太（日本領）",
  625: "英埃領スーダン", 600: "仏領モロッコ", 602: "西領モロッコ", 21: "ニューファンドランド（英）", 530: "伊領エチオピア", 531: "伊領エリトリア", 5200: "伊領ソマリランド",
  620: "伊領リビア", 850: "蘭領東インド", 652: "仏委任統治領シリア", 660: "仏委任統治領レバノン", 665: "英委任統治領パレスチナ", 663: "トランスヨルダン（英）",
};
// 当時の国旗（Commons の候補 → 取れなければ region-flags の現代の旗）
const FLAG_1939 = {
  2: ["Flag of the United States (1912–1959).svg", "iso:US"], 740: ["iso:JP"], 710: ["Flag of the Republic of China.svg", "iso:TW"],
  711: ["Flag of Tibet.svg"], 712: ["Flag of the Mongolian People's Republic (1924–1940).svg", "iso:MN"], 20: ["Canadian Red Ensign (1921–1957).svg", "iso:CA"],
  900: ["iso:AU"], 920: ["iso:NZ"], 560: ["Flag of South Africa (1928–1982).svg", "iso:ZA"], 651: ["Flag of the Kingdom of Egypt.svg", "Flag of Egypt (1922–1953).svg", "iso:EG"],
  645: ["Flag of Iraq (1924–1959).svg", "iso:IQ"], 630: ["State flag of Iran (1933–1964).svg", "Flag of Iran (1933–1964).svg", "iso:IR"],
  700: ["Flag of Afghanistan (1931–1973).svg", "iso:AF"], 800: ["iso:TH"], 670: ["Flag of Saudi Arabia (1938–1973).svg", "iso:SA"],
  678: ["Flag of the Mutawakkilite Kingdom of Yemen.svg", "iso:YE"], 790: ["iso:NP"], 760: ["iso:BT"], 450: ["iso:LR"], 698: ["Flag of Muscat.svg", "iso:OM"],
  750: ["British Raj Red Ensign.svg", "Flag of British India.svg"], MAN: ["Flag of Manchukuo.svg"],
};
const PARTY_1939 = {
  710: ["中国国民党", "中國國民黨", ["Flag of the Kuomintang.svg"]],
  712: ["モンゴル人民革命党", "Монгол Ардын Хувьсгалт Нам", []],
  2: ["民主党", "Democratic Party", []],
};
// CShapes に無い土地の1939年の帰属（Natural Earth の国コード → 領域ID）
const FALLBACK_1939 = { GRL: "DEN", FRO: "DEN", SJM: "NOR", ESH: "G610", ALD: "FIN" };

function pointInGeometry(geometry, lon, lat) {
  const polys = geometry?.type === "Polygon" ? [geometry.coordinates] : geometry?.type === "MultiPolygon" ? geometry.coordinates : [];
  let inside = false;
  for (const poly of polys) {
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
  }
  return inside;
}

/** 満洲国（1932–45、日本の傀儡国家）：現代の黒竜江・吉林・遼寧で近似 */
function manchukuoFeatures(ne1) {
  return ne1.features
    // buildProvinces が属性を a3/name に書き換えるので両方を見る
    .filter((f) => (f.properties.adm0_a3 ?? f.properties.a3) === "CHN" && /Heilongjiang|Jilin|Liaoning/.test(f.properties.name_en || f.properties.name))
    .map((f) => ({ type: "Feature", geometry: f.geometry, properties: { tid: "MAN" } }));
}

async function worldCountries1939(terrFeatures, ne0) {
  const out = [];
  const seen = new Set(TERR_1939.map((t) => t[0]));
  for (const f of terrFeatures) {
    const { tid, gw, cname, cap } = f.properties;
    if (seen.has(tid) || !tid.startsWith("G")) continue;
    seen.add(tid);
    const ne = ne0.features.find((n) => pointInGeometry(n.geometry, cap[0], cap[1]))?.properties ?? {};
    const owner = OWNER_1939[gw] ?? tid;
    const iso2 = ne.ISO_A2_EH && ne.ISO_A2_EH !== "-99" ? ne.ISO_A2_EH : ne.ISO_A2;
    const baseJa = ne.NAME_JA ?? cname;
    const nameJa = NAME_1939[gw] ?? (owner !== tid ? `${COLONY_PREFIX[owner] ?? ""}${baseJa}` : baseJa);
    const party = PARTY_1939[gw];
    out.push({
      id: tid, name: cname, nameJa, owner, subregion: "", capital: cap,
      // 植民地はあとで宗主国の旗にする（FLAG_1939 に固有の旗があればそれ）
      flag: FLAG_1939[gw] ? await flagFrom(FLAG_1939[gw]) : owner === tid ? await localFlag(iso2) : null,
      party: party ? { nameJa: party[0], name: party[1], flag: party[2].length ? await commonsFlag(party[2]) : null } : null,
    });
  }
  out.push({ id: "MAN", name: "Manchukuo", nameJa: "満洲国", owner: "MAN", subregion: "", capital: [125.32, 43.88], flag: await flagFrom(FLAG_1939.MAN), party: null });
  return out;
}

// ---------- 仕上げ ----------
function nearestProvince(provs, lon, lat, country) {
  let best = null;
  let bd = Infinity;
  for (const p of provs) {
    if (p.country !== country) continue;
    const d = (p.lon - lon) ** 2 + (p.lat - lat) ** 2;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

async function finalize(geo, title, date, sources, countries, sea, scope = EUROPE_SCOPE) {
  const out = await ms(
    `-i in.json -clip bbox=${scope.bbox.join(",")} -filter-slivers min-area=${scope.sliver} -simplify ${scope.simplify} weighted keep-shapes -clean -each 'cx=this.centroidX, cy=this.centroidY' -o out.json format=topojson quantization=60000`,
    { "in.json": JSON.stringify(geo) },
  );
  const topo = out["out.json"];
  const objName = Object.keys(topo.objects)[0];
  const geoms = topo.objects[objName].geometries.filter((g) => g.type);
  const countryIndex = new Map(countries.map((c, i) => [c.id, i]));
  geoms.sort((a, b) => (countryIndex.get(a.properties.country) ?? 999) - (countryIndex.get(b.properties.country) ?? 999) || a.properties.nameJa.localeCompare(b.properties.nameJa, "ja"));
  const provinces = geoms.map((g, i) => ({
    id: i, name: g.properties.name, nameJa: g.properties.nameJa, country: g.properties.country,
    flag: g.properties.flag || null, lon: +g.properties.cx.toFixed(3), lat: +g.properties.cy.toFixed(3),
  }));
  geoms.forEach((g, i) => {
    g.properties = { id: i, name: provinces[i].nameJa, pref: (countryIndex.get(provinces[i].country) ?? -1) + 1 };
  });
  topo.objects = { raw: { type: "GeometryCollection", geometries: geoms } };
  const adjacency = Object.fromEntries(countries.map((c) => [c.id, new Set()]));
  neighbors(geoms).forEach((list, i) => {
    for (const j of list) {
      const a = provinces[i].country;
      const b = provinces[j].country;
      if (a !== b) adjacency[a]?.add(b);
    }
  });
  for (const [a, b] of sea) {
    if (adjacency[a] && adjacency[b]) {
      adjacency[a].add(b);
      adjacency[b].add(a);
    }
  }
  // 世界版：海を挟んで近い州どうしを航路でつなぐ（州の重心が scope.seaReach 度以内）
  if (scope.seaReach) {
    const r2 = scope.seaReach ** 2;
    for (let i = 0; i < provinces.length; i++) {
      for (let j = i + 1; j < provinces.length; j++) {
        const a = provinces[i], b = provinces[j];
        if (a.country === b.country || adjacency[a.country]?.has(b.country)) continue;
        if ((a.lon - b.lon) ** 2 + (a.lat - b.lat) ** 2 < r2) {
          adjacency[a.country]?.add(b.country);
          adjacency[b.country]?.add(a.country);
        }
      }
    }
  }
  const present = new Set(provinces.map((p) => p.country));
  const kept = countries.filter((c) => present.has(c.id));
  for (const c of kept) {
    c.capProvince = nearestProvince(provinces, c.capital[0], c.capital[1], c.id)?.id ?? provinces.findIndex((p) => p.country === c.id);
    c.label = c.capital;
  }
  return {
    meta: { title, date, sources },
    countries: kept,
    provinces,
    adjacency: Object.fromEntries(Object.entries(adjacency).filter(([k]) => present.has(k)).map(([k, v]) => [k, [...v].filter((x) => present.has(x)).sort()])),
    topology: topo,
  };
}

async function main() {
  await fs.mkdir(path.join(CACHE, "missing"), { recursive: true });
  await fs.mkdir(OUT_FLAGS, { recursive: true });
  const ne1 = await readShp(await download(SOURCES.ne1, "ne1.zip"), "ne1");
  const ne0 = await readShp(await download(SOURCES.ne0, "ne0.zip"), "ne0");
  const cshapes = JSON.parse(await fs.readFile(await download(SOURCES.cshapes, "cshapes2.geojson"), "utf8"));
  console.log("sources loaded");

  for (const scope of process.env.SCOPES ? process.env.SCOPES.split(",").map((k) => (k === "world" ? WORLD_SCOPE : EUROPE_SCOPE)) : [EUROPE_SCOPE, WORLD_SCOPE]) {
    const provGeo = await buildProvinces(scope, ne1);
    await buildModern(scope, provGeo, ne0);
    await build1939(scope, provGeo, cshapes, ne0, ne1);
  }

  // ---- 日本の都道府県旗 ----
  const ROMAJI = ["Hokkaido", "Aomori", "Iwate", "Miyagi", "Akita", "Yamagata", "Fukushima", "Ibaraki", "Tochigi", "Gunma", "Saitama", "Chiba", "Tokyo", "Kanagawa", "Niigata", "Toyama", "Ishikawa", "Fukui", "Yamanashi", "Nagano", "Gifu", "Shizuoka", "Aichi", "Mie", "Shiga", "Kyoto", "Osaka", "Hyogo", "Nara", "Wakayama", "Tottori", "Shimane", "Okayama", "Hiroshima", "Yamaguchi", "Tokushima", "Kagawa", "Ehime", "Kochi", "Fukuoka", "Saga", "Nagasaki", "Kumamoto", "Oita", "Miyazaki", "Kagoshima", "Okinawa"];
  const MACRON = { Hyogo: "Hyōgo", Kochi: "Kōchi", Oita: "Ōita" };
  const prefFlags = [];
  for (const [i, r] of ROMAJI.entries()) {
    const names = r === "Tokyo" ? ["Flag of Tokyo Metropolis.svg", "Flag of Tokyo.svg"] : [`Flag of ${r} Prefecture.svg`, MACRON[r] && `Flag of ${MACRON[r]} Prefecture.svg`, `Flag of ${r} prefecture.svg`, `Flag of ${r}.svg`];
    prefFlags[i] = await commonsFlag(names);
    if (!prefFlags[i]) console.log(`  missing prefecture flag: ${r}`);
  }
  const japanFlag = await localFlag("JP");
  await localFlag("EU"); // 現代欧州シナリオの紋章
  await localFlag("UN"); // 世界シナリオの紋章
  await fs.writeFile(path.join(OUT_DATA, "flags.json"), JSON.stringify({ japan: { national: japanFlag, prefectures: prefFlags }, credits }, null, 1));
  console.log(`flags: ${Object.keys(credits).length} files`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
