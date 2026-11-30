// 歴史上の国旗・紋章をできるだけ多く集めて同梱する（旗の選択画面と中世・近世シナリオの国旗に使う）。
//   node scripts/build-heraldry.mjs   → public/flags/her/*.png, public/data/heraldry.json
// API は使わない。Wikimedia Commons のカテゴリ一覧ページ（通常の Web ページ）を親カテゴリから2段たどって
// ファイル名を集め、静的サムネイル（250px の PNG）を一度だけ取得する。取得済み・404 は二度と取りに行かない。
// 元ファイル（原寸）は未キャッシュだと 429（Retry-After 600秒）になるので使わない。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const UA = "47kokushi-map-builder/1.0 (one-time static file download)";
const CACHE = ".cache/heraldry";
const OUT = "public/flags/her";
// 取得した 250px の PNG は手元に残し、配信用には小さな WebP（scripts/heraldry-webp.py）にする
const RAW = path.join(CACHE, "raw");
const toWebp = () => execFileSync("python3", ["-I", "scripts/heraldry-webp.py", RAW, OUT], { stdio: "inherit" });
const PACE_MS = Number(process.env.PACE_MS ?? 1000);
const MAX_FILES = Number(process.env.MAX_FILES ?? 5000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 親カテゴリ [名前, 種類, たどる深さ]
const ROOTS = [
  ["Flags_by_former_country", "歴史上の国旗", 2],
  ["Coats_of_arms_of_former_countries_of_Europe", "歴史上の紋章", 2],
  ["Historical_coats_of_arms_by_country", "歴史上の紋章", 1],
  ["Flags_of_the_Byzantine_Empire", "歴史上の国旗", 2],
  ["Flags_of_the_Polish-Lithuanian_Commonwealth", "歴史上の国旗", 2],
  ["Flags_of_the_Holy_Roman_Empire", "歴史上の国旗", 2],
  ["Coats_of_arms_of_the_Holy_Roman_Empire", "歴史上の紋章", 2],
  ["Historical_flags_of_Germany", "歴史上の国旗", 2],
  ["Historical_flags_of_Italy", "歴史上の国旗", 2],
  ["Historical_flags_of_Spain", "歴史上の国旗", 2],
  ["Historical_flags_of_France", "歴史上の国旗", 2],
  ["Historical_flags_of_Russia", "歴史上の国旗", 2],
  ["Historical_flags_of_Poland", "歴史上の国旗", 2],
  ["Historical_flags_of_Lithuania", "歴史上の国旗", 2],
  ["Historical_flags_of_Hungary", "歴史上の国旗", 2],
  ["Historical_flags_of_Austria", "歴史上の国旗", 2],
  ["Historical_flags_of_the_United_Kingdom", "歴史上の国旗", 2],
  ["Heraldic_banners", "歴史上の紋章", 1],
];
// 写真・地図・動画など、図案でないものとカテゴリを除く
const SKIP_FILE = /(DSC|IMG_|photo|\.jpe?g$|\.gif$|\.webm|\.ogv|\.pdf|\.tif|\bmap\b|stamp|coin|museum|\bin_art\b|Animated)/i;
const SKIP_CAT = /(in_art|Animated|icon_templates|Fictional|photographs|maps|by_year|Wikipedia|Wikimedia|Fan_made|Proposed|Video_game|Hoi|Europa_Universalis|Templates|Uploaded|Media_needing|Images_from|People|Ships|Uniforms|Coins|Stamps|Buildings)/i;

// 英語の地名・王朝名 → 日本語の検索語（旗の選択画面で「ビザンツ」「ポーランド」などで探せるように）
const JA = [
  ["Byzant", "ビザンツ"], ["Palaiolog", "パレオロゴス"], ["Holy Roman", "神聖ローマ"], ["Habsburg", "ハプスブルク"], ["Austria", "オーストリア"],
  ["Polish-Lithuanian", "ポーランド＝リトアニア"], ["Poland", "ポーランド"], ["Polish", "ポーランド"], ["Lithuania", "リトアニア"], ["Prussia", "プロイセン"],
  ["Bavaria", "バイエルン"], ["Saxony", "ザクセン"], ["Brandenburg", "ブランデンブルク"], ["Pomerania", "ポンメルン"], ["Mecklenburg", "メクレンブルク"],
  ["Hanover", "ハノーファー"], ["Württemberg", "ヴュルテンベルク"], ["Wurttemberg", "ヴュルテンベルク"], ["Hesse", "ヘッセン"], ["Baden", "バーデン"],
  ["Palatinate", "プファルツ"], ["Brunswick", "ブラウンシュヴァイク"], ["Oldenburg", "オルデンブルク"], ["Hamburg", "ハンブルク"], ["Bremen", "ブレーメン"], ["Lübeck", "リューベック"],
  ["Teutonic", "ドイツ騎士団"], ["Livonia", "リヴォニア"], ["Venice", "ヴェネツィア"], ["Venetian", "ヴェネツィア"], ["Genoa", "ジェノヴァ"], ["Florence", "フィレンツェ"],
  ["Tuscany", "トスカーナ"], ["Milan", "ミラノ"], ["Savoy", "サヴォイア"], ["Sardinia", "サルデーニャ"], ["Naples", "ナポリ"], ["Two Sicilies", "両シチリア"], ["Sicily", "シチリア"],
  ["Papal", "教皇"], ["Modena", "モデナ"], ["Parma", "パルマ"], ["Ottoman", "オスマン"], ["Russia", "ロシア"], ["Muscovy", "モスクワ"], ["Moscow", "モスクワ"],
  ["Kievan", "キエフ・ルーシ"], ["Kyiv", "キエフ"], ["Novgorod", "ノヴゴロド"], ["Golden Horde", "ジョチ・ウルス"], ["Crimea", "クリミア"], ["Mongol", "モンゴル"],
  ["France", "フランス"], ["French", "フランス"], ["Burgund", "ブルゴーニュ"], ["Brittany", "ブルターニュ"], ["England", "イングランド"], ["English", "イングランド"],
  ["Scotland", "スコットランド"], ["Ireland", "アイルランド"], ["Wales", "ウェールズ"], ["Great Britain", "イギリス"], ["United Kingdom", "イギリス"],
  ["Spain", "スペイン"], ["Spanish", "スペイン"], ["Castile", "カスティーリャ"], ["Castilla", "カスティーリャ"], ["Aragon", "アラゴン"], ["León", "レオン"], ["Leon", "レオン"],
  ["Navarre", "ナバラ"], ["Granada", "グラナダ"], ["Córdoba", "コルドバ"], ["Cordoba", "コルドバ"], ["Portugal", "ポルトガル"], ["Hungary", "ハンガリー"], ["Bohemia", "ボヘミア"],
  ["Serbia", "セルビア"], ["Bulgaria", "ブルガリア"], ["Croatia", "クロアチア"], ["Bosnia", "ボスニア"], ["Wallachia", "ワラキア"], ["Moldavia", "モルダヴィア"],
  ["Georgia", "ジョージア"], ["Armenia", "アルメニア"], ["Trebizond", "トレビゾンド"], ["Cyprus", "キプロス"], ["Sweden", "スウェーデン"], ["Denmark", "デンマーク"],
  ["Norway", "ノルウェー"], ["Kalmar", "カルマル"], ["Iceland", "アイスランド"], ["Netherlands", "オランダ"], ["Dutch", "オランダ"], ["Flanders", "フランドル"],
  ["Brabant", "ブラバント"], ["Holland", "ホラント"], ["Luxembourg", "ルクセンブルク"], ["Swiss", "スイス"], ["Switzerland", "スイス"], ["Roman Empire", "ローマ帝国"],
  ["Roman", "ローマ"], ["Persia", "ペルシア"], ["Timurid", "ティムール"], ["Almohad", "ムワッヒド"], ["Umayyad", "ウマイヤ"], ["Crusader", "十字軍"], ["Jerusalem", "エルサレム"],
  ["Knights Hospitaller", "聖ヨハネ騎士団"], ["Templar", "テンプル騎士団"], ["Confederation of the Rhine", "ライン同盟"], ["German Confederation", "ドイツ連邦"], ["Electorate", "選帝侯"],
  ["Duchy", "公国"], ["Kingdom", "王国"], ["Principality", "公国"], ["County", "伯領"], ["Margraviate", "辺境伯領"], ["Empire", "帝国"], ["Republic", "共和国"],
  ["royal standard", "王旗"], ["coat of arms", "紋章"], ["Coat of arms", "紋章"], ["banner", "旗"], ["Banner", "旗"], ["naval", "軍艦旗"], ["Naval", "軍艦旗"], ["war flag", "軍旗"],
];

let last = 0;
async function politeFetch(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const pause = last + PACE_MS - Date.now();
    if (pause > 0) await sleep(pause);
    last = Date.now();
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (res && res.status !== 429 && res.status < 500) return res;
    const wait = Math.min(Number(res?.headers.get("retry-after")) || 10 * (attempt + 1), 30);
    console.log(`  ${res?.status ?? "timeout"} 待ち ${wait}s`);
    await sleep(wait * 1000);
  }
  return null;
}

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#039;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const slug = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "_").replace(/^_|_$/g, "").slice(0, 90);

/** カテゴリのページ（キャッシュ）→ ファイル名と子カテゴリ */
async function category(name) {
  const file = path.join(CACHE, "cat", `${slug(name)}.html`);
  let html = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  if (html === null) {
    const res = await politeFetch(`https://commons.wikimedia.org/wiki/Category:${encodeURIComponent(name)}`);
    html = res?.ok ? await res.text() : "";
    if (res && (res.ok || res.status === 404)) fs.writeFileSync(file, html);
  }
  // 本文（子カテゴリとファイル）の部分だけを見る（上部のメニューや親カテゴリの欄を拾わない）
  const content = html.split('id="catlinks"')[0]; // 下の「カテゴリ」欄は親カテゴリなので見ない
  const media = content.split('id="mw-category-media"')[1] ?? "";
  const subPart = (content.split('id="mw-subcategories"')[1] ?? "").split('id="mw-category-media"')[0];
  const subs = [...new Set([...subPart.matchAll(/href="\/wiki\/Category:([^"#?]+)"/g)].map((m) => decodeURIComponent(m[1])))].filter((c) => c !== name);
  const files = [...new Set([...media.matchAll(/title="File:([^"]+)"/g)].map((m) => decode(m[1])))];
  return { subs, files };
}

function thumbUrl(file) {
  const name = file.replace(/ /g, "_");
  const h = crypto.createHash("md5").update(name).digest("hex");
  const enc = encodeURIComponent(name);
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${h[0]}/${h.slice(0, 2)}/${enc}/250px-${enc}${/\.svg$/i.test(name) ? ".png" : ""}`;
}

function describe(file, cat) {
  const base = file.replace(/\.(svg|png)$/i, "").replace(/_/g, " ");
  const hay = `${base} ${cat.replace(/_/g, " ")}`;
  const tags = [...new Set(JA.filter(([en]) => hay.includes(en)).map(([, ja]) => ja))];
  return { name: tags.length ? `${tags.slice(0, 3).join("・")}（${base}）` : base, tags };
}

async function main() {
  for (const dir of [CACHE, path.join(CACHE, "cat"), path.join(CACHE, "miss"), RAW, OUT]) fs.mkdirSync(dir, { recursive: true });
  // 1) カテゴリを親から幅優先でたどる
  const seenCat = new Set();
  const entries = new Map(); // file → { kind, cat }
  const byCategory = {};
  const queue = ROOTS.map(([name, kind, depth]) => ({ name, kind, depth }));
  while (queue.length) {
    const { name, kind, depth } = queue.shift();
    if (seenCat.has(name) || SKIP_CAT.test(name)) continue;
    seenCat.add(name);
    const { subs, files } = await category(name);
    const kept = files.filter((f) => /\.(svg|png)$/i.test(f) && !SKIP_FILE.test(f));
    byCategory[name] = kept;
    const k = /Coats_of_arms|Heraldic|arms/i.test(name) ? "歴史上の紋章" : kind;
    for (const f of kept) if (!entries.has(f)) entries.set(f, { kind: k, cat: name });
    if (depth > 0) for (const s of subs) if (!seenCat.has(s)) queue.push({ name: s, kind, depth: depth - 1 });
    if (seenCat.size % 50 === 0) console.log(`カテゴリ ${seenCat.size}・ファイル ${entries.size}（残り ${queue.length}）`);
  }
  console.log(`カテゴリ ${seenCat.size}、ファイル ${entries.size}`);
  // 2) サムネイルを取得（上限 MAX_FILES）
  const out = [];
  let fetched = 0, skipped = 0;
  // 欧州の国・王朝の語に当たるものを先に（途中で止めても大事なものから揃う）
  const ordered = [...entries].sort((a, b) => Number(describe(b[0], b[1].cat).tags.length > 0) - Number(describe(a[0], a[1].cat).tags.length > 0));
  // 変換できた画像だけを一覧に載せる
  const save = () => {
    toWebp();
    const ready = out.filter((t) => fs.existsSync(path.join("public", t.src)));
    fs.writeFileSync("public/data/heraldry.json", JSON.stringify({ generated: new Date().toISOString().slice(0, 10), templates: ready, categories: byCategory }));
  };
  for (const [file, e] of ordered.slice(0, MAX_FILES)) {
    const name = slug(file.replace(/\.[a-z]+$/i, ""));
    const rel = `flags/her/${name}.webp`;
    const dest = path.join(RAW, `${name}.png`);
    if (!fs.existsSync(dest)) {
      const miss = path.join(CACHE, "miss", slug(file));
      // OFFLINE=1 は取得済みの画像だけで一覧を作り直す
      if (process.env.OFFLINE || fs.existsSync(miss)) { skipped++; continue; }
      const res = await politeFetch(thumbUrl(file));
      if (!res?.ok) {
        if (res?.status === 404) fs.writeFileSync(miss, "404");
        skipped++;
        continue;
      }
      fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
      if (++fetched % 100 === 0) console.log(`  取得 ${fetched}`);
      if (fetched % 500 === 0) save();
    }
    out.push({ src: rel, ...describe(file, e.cat), kind: e.kind, era: "", cat: e.cat, credit: `Wikimedia Commons: ${file}`, page: `https://commons.wikimedia.org/wiki/File:${file.replace(/ /g, "_")}` });
  }
  save();
  console.log(`heraldry: ${out.length}（新規 ${fetched}、取れず ${skipped}）`);
}
await main();
