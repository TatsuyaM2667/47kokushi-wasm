// 歴史上の国旗・紋章をできるだけ多く集めて同梱する（旗の選択画面と中世・近世シナリオの国旗に使う）。
//   node scripts/build-heraldry.mjs   → public/flags/her/*.png, public/data/heraldry.json
// API は使わない。Wikimedia Commons のカテゴリ一覧ページ（通常の Web ページ）を親カテゴリから2段たどって
// ファイル名を集め、静的サムネイル（250px の PNG）を一度だけ取得する。取得済み・404 は二度と取りに行かない。
// 元ファイル（原寸）は未キャッシュだと 429（Retry-After 600秒）になるので使わない。
import { yearsOf } from "../src/flag-era.ts";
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
// Cloudflare Pages は1サイト2万ファイルまで。旗以外（約1,900）と余裕を引いた数
const MAX_FILES = Number(process.env.MAX_FILES ?? 17400);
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
  // 世界の国別（第一次・第二次世界大戦の頃の国旗、植民地の旗、軍旗・軍艦旗）
  ["Historical_national_flags", "歴史上の国旗", 2],
  ["Historical_flags_by_country", "歴史上の国旗", 1],
  ["SVG_historical_flags_by_country", "歴史上の国旗", 1],
  ["Flags_of_former_countries_of_Africa", "歴史上の国旗", 1],
  ["Flags_of_former_countries_of_Asia", "歴史上の国旗", 1],
  ["Flags_of_former_countries_of_Europe", "歴史上の国旗", 1],
  ["Flags_of_former_countries_of_North_America", "歴史上の国旗", 1],
  ["Flags_of_former_countries_of_South_America", "歴史上の国旗", 1],
  ["Colonial_flags", "歴史上の国旗", 2],
  ["Historical_flags", "歴史上の国旗", 0],
  ["SVG_historical_flags", "歴史上の国旗", 0],
  ["PNG_historical_flags", "歴史上の国旗", 0],
  ["Medieval_flags", "歴史上の国旗", 1],
  ["Historical_royal_standards", "歴史上の国旗", 1],
  ["Naval_ensigns_of_former_countries", "軍旗・軍艦旗", 1],
  ["Historical_military_flags", "軍旗・軍艦旗", 2],
  ["Naval_ensigns_by_country", "軍旗・軍艦旗", 1],
  ["SVG_naval_ensigns", "軍旗・軍艦旗", 0],
  ["War_flags", "軍旗・軍艦旗", 1],
  ["Air_force_ensigns", "軍旗・軍艦旗", 1],
  ["State_ensigns", "軍旗・軍艦旗", 1],
  ["Civil_and_merchant_ensigns", "軍旗・軍艦旗", 1],
  ["SVG_national_flags", "国旗", 0],
];
// 写真・地図・動画など、図案でないものとカテゴリを除く
const SKIP_FILE = /(DSC|IMG_|photo|construction sheet|upside down|Moor's head|\.jpe?g$|\.gif$|\.webm|\.ogv|\.pdf|\.tif|\bmap\b|stamp|coin|museum|\bin_art\b|Animated)/i;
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
  ["Spain", "スペイン"], ["Spanish", "スペイン"], ["Castile", "カスティーリャ"], ["Castilla", "カスティーリャ"], ["Aragon", "アラゴン"], ["León\\b", "レオン"], ["Leon\\b", "レオン"],
  ["Navarre", "ナバラ"], ["Granada", "グラナダ"], ["Córdoba", "コルドバ"], ["Cordoba", "コルドバ"], ["Portugal", "ポルトガル"], ["Hungary", "ハンガリー"], ["Bohemia", "ボヘミア"],
  ["Serbia", "セルビア"], ["Bulgaria", "ブルガリア"], ["Croatia", "クロアチア"], ["Bosnia", "ボスニア"], ["Wallachia", "ワラキア"], ["Moldavia", "モルダヴィア"],
  ["Georgia", "ジョージア"], ["Armenia", "アルメニア"], ["Trebizond", "トレビゾンド"], ["Cyprus", "キプロス"], ["Sweden", "スウェーデン"], ["Denmark", "デンマーク"],
  ["Norway", "ノルウェー"], ["Kalmar", "カルマル"], ["Iceland", "アイスランド"], ["Netherlands", "オランダ"], ["Dutch", "オランダ"], ["Flanders", "フランドル"],
  ["Brabant", "ブラバント"], ["Holland", "ホラント"], ["Luxembourg", "ルクセンブルク"], ["Swiss", "スイス"], ["Switzerland", "スイス"], ["Roman Empire", "ローマ帝国"],
  ["Roman\\b", "ローマ"], ["Persia", "ペルシア"], ["Timurid", "ティムール"], ["Almohad", "ムワッヒド"], ["Umayyad", "ウマイヤ"], ["Crusader", "十字軍"], ["Jerusalem", "エルサレム"],
  ["Knights Hospitaller", "聖ヨハネ騎士団"], ["Templar", "テンプル騎士団"], ["Confederation of the Rhine", "ライン同盟"], ["German Confederation", "ドイツ連邦"], ["Electorate", "選帝侯"],
  ["Duchy", "公国"], ["Kingdom", "王国"], ["Principality", "公国"], ["County", "伯領"], ["Margraviate", "辺境伯領"], ["Empire", "帝国"], ["Republic", "共和国"],
  ["royal standard", "王旗"], ["coat of arms", "紋章"], ["Coat of arms", "紋章"], ["banner", "旗"], ["Banner", "旗"], ["naval", "軍艦旗"], ["Naval", "軍艦旗"], ["war flag", "軍旗"],
  ["Germany", "ドイツ"], ["German", "ドイツ"], ["Italy", "イタリア"], ["Italian", "イタリア"], ["Japan", "日本"], ["United States", "アメリカ"], ["American", "アメリカ"],
  ["British", "イギリス"], ["Romania", "ルーマニア"], ["Greece", "ギリシャ"], ["Greek", "ギリシャ"], ["Montenegro", "モンテネグロ"], ["Albania", "アルバニア"], ["Macedonia", "マケドニア"],
  ["Belgium", "ベルギー"], ["Belgian", "ベルギー"], ["Finland", "フィンランド"], ["Estonia", "エストニア"], ["Latvia", "ラトビア"], ["Ukrain", "ウクライナ"], ["Belarus", "ベラルーシ"],
  ["Czech", "チェコ"], ["Slovak", "スロバキア"], ["Sloven", "スロベニア"], ["Yugoslav", "ユーゴスラビア"], ["Soviet", "ソビエト"], ["Transcaucasia", "ザカフカース"], ["Azerbaijan", "アゼルバイジャン"],
  ["Turkey", "トルコ"], ["Turkish", "トルコ"], ["Hejaz", "ヒジャーズ"], ["Arab", "アラブ"], ["Saudi", "サウジアラビア"], ["Syria", "シリア"], ["Leban", "レバノン"], ["Iraq", "イラク"], ["Iran", "イラン"],
  ["Palestin", "パレスチナ"], ["Israel", "イスラエル"], ["Yemen", "イエメン"], ["Oman", "オマーン"], ["Egypt", "エジプト"], ["Morocc", "モロッコ"], ["Tunis", "チュニジア"], ["Alger", "アルジェリア"],
  ["Libya", "リビア"], ["Sudan", "スーダン"], ["Ethiopia", "エチオピア"], ["Somali", "ソマリア"], ["Kenya", "ケニア"], ["Uganda", "ウガンダ"], ["Tanganyika", "タンガニーカ"], ["Zanzibar", "ザンジバル"],
  ["Congo", "コンゴ"], ["Cameroon", "カメルーン"], ["Nigeria", "ナイジェリア"], ["Ghana", "ガーナ"], ["Gold Coast", "黄金海岸"], ["Liberia", "リベリア"], ["Rhodesia", "ローデシア"], ["South Africa", "南アフリカ"],
  ["Transvaal", "トランスヴァール"], ["Orange Free State", "オレンジ自由国"], ["Angola", "アンゴラ"], ["Mozambique", "モザンビーク"], ["Madagascar", "マダガスカル"],
  ["China", "中国"], ["Chinese", "中国"], ["Qing", "清"], ["Manchukuo", "満州国"], ["Korea", "朝鮮・韓国"], ["Joseon", "朝鮮"], ["Taiwan", "台湾"], ["Tibet", "チベット"], ["Hong Kong", "香港"],
  ["Siam", "シャム"], ["Thailand", "タイ"], ["Vietnam", "ベトナム"], ["Indochina", "インドシナ"], ["Cambodia", "カンボジア"], ["Laos", "ラオス"], ["Burma", "ビルマ"], ["Myanmar", "ミャンマー"], ["Malay", "マレー"],
  ["Indonesia", "インドネシア"], ["East Indies", "東インド"], ["Philippin", "フィリピン"], ["Indian?\\b", "インド"], ["Pakistan", "パキスタン"], ["Afghan", "アフガニスタン"], ["Nepal", "ネパール"], ["Sri Lanka", "スリランカ"], ["Ceylon", "セイロン"],
  ["Kazakh", "カザフ"], ["Uzbek", "ウズベク"], ["Bukhara", "ブハラ"], ["Tuva", "トゥヴァ"], ["Australia", "オーストラリア"], ["New Zealand", "ニュージーランド"], ["Samoa", "サモア"], ["Hawaii", "ハワイ"], ["Fiji", "フィジー"],
  ["Canad", "カナダ"], ["Newfoundland", "ニューファンドランド"], ["Confederate", "南部連合"], ["Texas", "テキサス"], ["Mexic", "メキシコ"], ["Guatemala", "グアテマラ"], ["Honduras", "ホンジュラス"], ["Nicaragua", "ニカラグア"],
  ["Costa Rica", "コスタリカ"], ["Panama", "パナマ"], ["Cuba", "キューバ"], ["Haiti", "ハイチ"], ["Dominican", "ドミニカ"], ["Jamaica", "ジャマイカ"], ["Colombia", "コロンビア"], ["Venezuela", "ベネズエラ"], ["Ecuador", "エクアドル"],
  ["Peru", "ペルー"], ["Bolivia", "ボリビア"], ["Chile", "チリ"], ["Argentin", "アルゼンチン"], ["Uruguay", "ウルグアイ"], ["Paraguay", "パラグアイ"], ["Brazil", "ブラジル"],
  ["Sierra Leone", "シエラレオネ"], ["Gambia", "ガンビア"], ["Mauritius", "モーリシャス"], ["Seychelles", "セーシェル"], ["Barbados", "バルバドス"], ["Trinidad", "トリニダード"], ["Saint Lucia", "セントルシア"],
  ["Saint Vincent", "セントビンセント"], ["Grenada", "グレナダ"], ["Bahamas", "バハマ"], ["Bermuda", "バミューダ"], ["Guiana", "ギアナ"], ["Guyana", "ガイアナ"], ["Suriname", "スリナム"], ["Falkland", "フォークランド"],
  ["British Somaliland", "英領ソマリランド"], ["Malta", "マルタ"], ["Gibraltar", "ジブラルタル"], ["Nyasaland", "ニヤサランド"], ["Basutoland", "バストランド"], ["Togo", "トーゴ"], ["New Guinea", "ニューギニア"], ["Solomon", "ソロモン諸島"],
  ["Galicia", "ガリツィア・ガリシア"], ["Kurd", "クルド"], ["Cossack", "コサック"], ["Don Host", "ドン・コサック"], ["Kuban", "クバーニ"], ["Tatar", "タタール"], ["Danzig", "ダンツィヒ"], ["Alsace", "アルザス"], ["Bukovina", "ブコヴィナ"],
  ["ensign", "軍艦旗・商船旗"], ["Ensign", "軍艦旗・商船旗"], ["Army", "軍旗"], ["Colonial", "植民地"], ["colonial", "植民地"],
];

const GENERIC = new Set("公国 王国 伯領 辺境伯領 帝国 共和国 選帝侯 王旗 紋章 旗 軍艦旗 軍旗 軍艦旗・商船旗 植民地".split(" "));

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
// 漢字やキリル文字は消えて別の旗と同じ名前になるので、名前から作った符号を付ける
const slug = (s) => {
  const plain = s.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const name = plain.replace(/[^\w]+/g, "_").replace(/^_|_$/g, "").slice(0, 90);
  return /[^\x00-\x7f]/.test(plain.replace(/[^\p{L}]/gu, "").replace(/[łŁøØđĐßæÆœŒıþÞðÐħ]/g, "")) ? `${name.slice(0, 70)}_${crypto.createHash("md5").update(s).digest("hex").slice(0, 10)}` : name;
};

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
  const files = new Set([...media.matchAll(/title="File:([^"]+)"/g)].map((m) => decode(m[1])));
  // 200件を超えるカテゴリは続きのページも見る
  let next = media.match(/href="(\/w\/index\.php\?title=Category:[^"]*?filefrom=[^"#]*)/);
  for (let page = 2; next && page <= 10; page++) {
    const more = path.join(CACHE, "cat", `${slug(name)}-p${page}.html`);
    let text = fs.existsSync(more) ? fs.readFileSync(more, "utf8") : null;
    if (text === null) {
      const res = await politeFetch(`https://commons.wikimedia.org${decode(next[1])}`);
      if (!res?.ok) break;
      text = await res.text();
      fs.writeFileSync(more, text);
    }
    const part = text.split('id="catlinks"')[0].split('id="mw-category-media"')[1] ?? "";
    for (const m of part.matchAll(/title="File:([^"]+)"/g)) files.add(decode(m[1]));
    next = part.match(/href="(\/w\/index\.php\?title=Category:[^"]*?filefrom=[^"#]*)/);
  }
  return { subs, files: [...files] };
}

function thumbUrl(file) {
  const name = file.replace(/ /g, "_");
  const h = crypto.createHash("md5").update(name).digest("hex");
  const enc = encodeURIComponent(name);
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${h[0]}/${h.slice(0, 2)}/${enc}/250px-${enc}${/\.svg$/i.test(name) ? ".png" : ""}`;
}

function describe(file, cat) {
  const base = file.replace(/\.(svg|png)$/i, "").replace(/_/g, " ");
  const words = (text) => [...new Set(JA.filter(([en]) => new RegExp(en).test(text)).map(([, ja]) => ja))];
  const own = words(base), from = words(cat.replace(/_/g, " "));
  // 見出しは国や土地の名前だけ（「王国」「旗」などは探すときの言葉にだけ使う）。旗の名前に無ければ集めた分類の国名
  const place = (list) => list.filter((t) => !GENERIC.has(t));
  const head = place(own).length ? place(own).slice(0, 3) : place(from).slice(0, 1);
  return { name: head.length ? `${head.join("・")}（${base}）` : base, tags: [...new Set([...own, ...from])] };
}

async function main() {
  for (const dir of [CACHE, path.join(CACHE, "cat"), path.join(CACHE, "miss"), RAW, OUT]) fs.mkdirSync(dir, { recursive: true });
  // 1) カテゴリを親から幅優先でたどる
  const seenCat = new Set();
  const entries = new Map(); // file → { kind, cat }
  const queue = ROOTS.map(([name, kind, depth]) => ({ name, kind, depth }));
  while (queue.length) {
    const { name, kind, depth } = queue.shift();
    if (seenCat.has(name) || SKIP_CAT.test(name)) continue;
    seenCat.add(name);
    const { subs, files } = await category(name);
    const kept = files.filter((f) => /\.(svg|png)$/i.test(f) && !SKIP_FILE.test(f));
    const k = /Coats_of_arms|Heraldic|arms/i.test(name) ? "歴史上の紋章" : kind;
    for (const f of kept) if (!entries.has(f)) entries.set(f, { kind: k, cat: name });
    if (depth > 0) for (const s of subs) if (!seenCat.has(s)) queue.push({ name: s, kind, depth: depth - 1 });
    if (seenCat.size % 50 === 0) console.log(`カテゴリ ${seenCat.size}・ファイル ${entries.size}（残り ${queue.length}）`);
  }
  console.log(`カテゴリ ${seenCat.size}、ファイル ${entries.size}`);
  // 2) サムネイルを取得（上限 MAX_FILES）
  const out = [];
  let fetched = 0, skipped = 0;
  // 取得済みのものを先に、次に世界大戦の頃のもの、あとは ROOTS の順（途中で止めても大事なものから揃う）
  const rank = ([file]) => (fs.existsSync(path.join(RAW, `${slug(file.replace(/\.[a-z]+$/i, ""))}.png`)) ? 0 : yearsOf(file)?.some((y) => y >= 1900 && y <= 1946) ? 1 : 2);
  // 同じ旗の svg と png など、保存名が同じになるものは先の1つだけ
  const names = new Set();
  const ordered = [...entries].filter(([f]) => { const n = slug(f.replace(/\.[a-z]+$/i, "")); return !names.has(n) && names.add(n); })
    .map((e) => [rank(e), e]).sort((x, y) => x[0] - y[0]).map(([, e]) => e);
  if (process.env.LIST) {
    console.log("取得済み", ordered.filter((e) => rank(e) === 0).length, "大戦の頃", ordered.filter((e) => rank(e) === 1).length, "ほか", ordered.filter((e) => rank(e) === 2).length);
    return;
  }
  // 変換できた画像だけを一覧に載せる
  const save = () => {
    toWebp();
    const ready = out.filter((t) => fs.existsSync(path.join("public", t.src)));
    fs.writeFileSync("public/data/heraldry.json", JSON.stringify({ generated: new Date().toISOString().slice(0, 10), templates: ready }));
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
      const image = Buffer.from(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
      if (!image.length) { skipped++; continue; } // 空の応答は保存しない（次の実行で取り直す）
      fs.writeFileSync(dest, image);
      if (++fetched % 100 === 0) console.log(`  取得 ${fetched}`);
      if (fetched % 500 === 0) save();
    }
    out.push({ src: rel, ...describe(file, e.cat), kind: e.kind, era: "", cat: e.cat, credit: `Wikimedia Commons: ${file}`, page: `https://commons.wikimedia.org/wiki/File:${file.replace(/ /g, "_")}` });
  }
  save();
  console.log(`heraldry: ${out.length}（新規 ${fetched}、取れず ${skipped}）`);
}
await main();
