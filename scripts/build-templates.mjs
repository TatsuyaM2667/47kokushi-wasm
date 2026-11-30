// 旗テンプレート（家紋・旗印・馬印・藩旗・歴史上の国旗）をローカルに取り込み、検索用の一覧を作る。
//   node scripts/build-templates.mjs
// 出力: public/flags/tpl/*.png, public/data/templates.json
// API は使わない。Commons のカテゴリ一覧ページ（通常のWebページ）からファイル名を集め、
// 静的サムネイル（upload.wikimedia.org/…/thumb/…/250px-…）を一度だけ取り込む。取り込み済みは再取得しない。
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const CACHE = path.join(ROOT, ".cache/templates");
const OUT_DIR = path.join(ROOT, "public/flags/tpl");
const UA = "47kokushi-map-builder/1.0 (one-time static file download)";
const PACE_MS = Number(process.env.PACE_MS ?? 1000);
const WIDTH = 250; // Wikimedia のサムネイルは標準の幅（120/250/330…）しか生成しない

// [カテゴリ, 種類, 時代, 最大ページ数]
const CATEGORIES = [
  ["SVG_Japanese_family_crests", "家紋", "", 5],
  ["Kuge_mon_(Japanese_crests_of_court_nobles)", "家紋", "公家", 3],
  ["Imperial_crest_of_Japan", "家紋", "皇室", 1],
  ["Hata-jirushi", "旗印", "戦国・江戸", 2],
  ["Uma-jirushi", "馬印", "戦国・江戸", 2],
  ["Nobori", "幟", "戦国・江戸", 1],
  ["Historical_flags_of_Japan", "日本の旧旗", "", 1],
  ["Flags_of_the_Empire_of_Japan", "日本の旧旗", "近代", 1],
  ["Flags_of_the_Ryukyu_Kingdom", "日本の旧旗", "琉球", 1],
  ["Flags_of_the_Byzantine_Empire", "歴史上の国旗", "中世", 1],
  ["Flags_of_the_Ottoman_Empire", "歴史上の国旗", "近世", 1],
  ["Flags_of_the_Holy_Roman_Empire", "歴史上の国旗", "中世", 1],
  ["Flags_of_the_Russian_Empire", "歴史上の国旗", "近世", 1],
  ["Flags_of_Austria-Hungary", "歴史上の国旗", "近代", 1],
  ["Flags_of_Prussia", "歴史上の国旗", "近代", 1],
  ["Flags_of_the_Kingdom_of_France", "歴史上の国旗", "近世", 1],
  ["Flags_of_the_Qing_dynasty", "歴史上の国旗", "近世", 1],
  ["Flags_of_the_Mughal_Empire", "歴史上の国旗", "近世", 1],
  ["Flags_of_the_Mongol_Empire", "歴史上の国旗", "中世", 1],
  ["Flags_of_the_Republic_of_Venice", "歴史上の国旗", "中世", 1],
  ["Flags_of_the_Kingdom_of_Hawaii", "歴史上の国旗", "近代", 1],
  ["Flags_of_Manchukuo", "歴史上の国旗", "近代", 1],
  ["Flags_of_the_Soviet_Union", "歴史上の国旗", "近代", 1],
  ["Flags_of_the_Joseon_dynasty", "歴史上の国旗", "近世", 1],
  ["Flags_of_the_Korean_Empire", "歴史上の国旗", "近代", 1],
  ["Vexilla", "歴史上の国旗", "古代ローマ", 1],
  ["Vexilloids_of_the_Roman_Empire", "歴史上の国旗", "古代ローマ", 1],
  ["Labarum", "歴史上の国旗", "古代ローマ", 1],
];

// 写真・広告など旗の図案でないものを除く
const SKIP = /(DSC|IMG_|\bpin\b|photo|advertis|nomisma|Restaurant|Larousse|ΟΣΙΟΣ|Wappenbuch|museum|stamp|coin|map\b|\.webm|\.ogv|\.pdf|\.tif)/i;

// 氏族・紋の語 → 漢字の検索語と時代（家紋のファイル名はローマ字）
const CLANS = {
  tokugawa: ["徳川", "江戸"], matsudaira: ["松平", "江戸"], toyotomi: ["豊臣", "戦国"], oda: ["織田", "戦国"],
  takeda: ["武田", "戦国"], uesugi: ["上杉", "戦国"], imagawa: ["今川", "戦国"], mouri: ["毛利", "戦国"], mori: ["毛利", "戦国"],
  shimazu: ["島津", "戦国"], date: ["伊達", "戦国"], hosokawa: ["細川", "戦国"], oouchi: ["大内", "戦国"], ouchi: ["大内", "戦国"],
  nabesima: ["鍋島", "江戸"], nabeshima: ["鍋島", "江戸"], sanada: ["真田", "戦国"], akechi: ["明智", "戦国"], ashikaga: ["足利", "鎌倉・室町"],
  hojo: ["北条", "鎌倉"], houjou: ["北条", "鎌倉"], minamoto: ["源氏", "平安"], genji: ["源氏", "平安"], taira: ["平氏", "平安"], heike: ["平家", "平安"],
  fujiwara: ["藤原", "平安"], kobayakawa: ["小早川", "戦国"], kikkawa: ["吉川", "戦国"], ishida: ["石田", "戦国"], kato: ["加藤", "戦国"],
  kuroda: ["黒田", "戦国"], maeda: ["前田", "戦国"], ii: ["井伊", "戦国"], honda: ["本多", "戦国"], sakai: ["酒井", "戦国"],
  chosokabe: ["長宗我部", "戦国"], otomo: ["大友", "戦国"], ryuzoji: ["龍造寺", "戦国"], azai: ["浅井", "戦国"], asai: ["浅井", "戦国"],
  asakura: ["朝倉", "戦国"], saito: ["斎藤", "戦国"], miyoshi: ["三好", "戦国"], mogami: ["最上", "戦国"], satake: ["佐竹", "戦国"],
  nanbu: ["南部", "戦国"], gamo: ["蒲生", "戦国"], ukita: ["宇喜多", "戦国"], konishi: ["小西", "戦国"], ikeda: ["池田", "江戸"],
  mizuno: ["水野", "江戸"], hoshina: ["保科", "江戸"], seimei: ["安倍晴明", "平安"], itsukushima: ["厳島", "平安"], matsura: ["松浦", "戦国"],
  arima: ["有馬", "江戸"], kyogoku: ["京極", "戦国"], doi: ["土井", "江戸"], nitta: ["新田", "鎌倉・室町"], miura: ["三浦", "鎌倉"],
  yanagisawa: ["柳沢", "江戸"], watanabe: ["渡辺", "平安"], tachibana: ["立花", "戦国"], akita: ["秋田", "江戸"], mizoguchi: ["溝口", "江戸"],
  ikoma: ["生駒", "江戸"], ankokuji: ["安国寺", "戦国"], natsuka: ["長束", "戦国"], otani: ["大谷", "戦国"], terazawa: ["寺沢", "江戸"],
  sasaki: ["佐々木", "鎌倉"], rokkaku: ["六角", "戦国"], hatakeyama: ["畠山", "鎌倉・室町"], yamana: ["山名", "鎌倉・室町"], akamatsu: ["赤松", "鎌倉・室町"],
  kusunoki: ["楠木", "鎌倉・室町"], amago: ["尼子", "戦国"], chiba: ["千葉", "鎌倉"], yuki: ["結城", "鎌倉"], tsugaru: ["津軽", "江戸"],
  kobori: ["小堀", "江戸"], todo: ["藤堂", "戦国"], hachisuka: ["蜂須賀", "戦国"], yamanouchi: ["山内", "戦国"], sakakibara: ["榊原", "戦国"],
  ikko: ["一向宗", "戦国"], konoe: ["近衛", "公家"], kujo: ["九条", "公家"], ichijo: ["一条", "公家"], nijo: ["二条", "公家"], takatsukasa: ["鷹司", "公家"],
  saionji: ["西園寺", "公家"], sanjo: ["三条", "公家"], koga: ["久我", "公家"], kikutei: ["菊亭", "公家"], iwakura: ["岩倉", "公家"],
};
const MOTIFS = {
  aoi: "葵", hisi: "菱", hishi: "菱", bishi: "菱", kiku: "菊", kiri: "桐", fuji: "藤", mokko: "木瓜", mokkou: "木瓜", kuyou: "九曜", kuyoh: "九曜",
  hiki: "引両", takanoha: "鷹の羽", tomoe: "巴", sakura: "桜", botan: "牡丹", gyouyou: "杏葉", hosi: "星", hoshi: "星", kikyo: "桔梗", kikyou: "桔梗",
  rindo: "竜胆", rindou: "竜胆", sasa: "笹", ume: "梅", kuginuki: "釘抜", igeta: "井桁", izutu: "井筒", izutsu: "井筒", tsuru: "鶴", turu: "鶴",
  suzume: "雀", kame: "亀", ageha: "揚羽蝶", agehacho: "揚羽蝶", asahi: "旭", kasiwa: "柏", kashiwa: "柏", tachibana: "橘", kaede: "楓",
  momiji: "紅葉", kuruma: "車", nami: "波", uroko: "鱗", mitsuuroko: "三つ鱗", wachigai: "輪違い", kikko: "亀甲", kikkou: "亀甲", genji: "源氏車",
  ogi: "扇", ougi: "扇", sensu: "扇", ya: "矢", kabura: "鏑矢", oni: "鬼", zuta: "蔦", tsuta: "蔦", tuta: "蔦", mitsu: "三つ", mitu: "三つ", futatsu: "二つ",
  imperial: "皇室", chrysanthemum: "菊花紋", banner: "旗印", standard: "馬印",
};

// ---------- ローマ字 → ひらがな（検索用、ヘボン式＋よくある綴り） ----------
const KANA = {
  kya: "きゃ", kyu: "きゅ", kyo: "きょ", sha: "しゃ", shu: "しゅ", sho: "しょ", sya: "しゃ", syu: "しゅ", syo: "しょ", cha: "ちゃ", chu: "ちゅ", cho: "ちょ",
  tya: "ちゃ", tyu: "ちゅ", tyo: "ちょ", nya: "にゃ", nyu: "にゅ", nyo: "にょ", hya: "ひゃ", hyu: "ひゅ", hyo: "ひょ", mya: "みゃ", myu: "みゅ", myo: "みょ",
  rya: "りゃ", ryu: "りゅ", ryo: "りょ", gya: "ぎゃ", gyu: "ぎゅ", gyo: "ぎょ", ja: "じゃ", ju: "じゅ", jo: "じょ", bya: "びゃ", byu: "びゅ", byo: "びょ",
  pya: "ぴゃ", pyu: "ぴゅ", pyo: "ぴょ", shi: "し", chi: "ち", tsu: "つ", tu: "つ", si: "し", ti: "ち", hu: "ふ", fu: "ふ", ji: "じ", zi: "じ", di: "ぢ", du: "づ",
  ka: "か", ki: "き", ku: "く", ke: "け", ko: "こ", sa: "さ", su: "す", se: "せ", so: "そ", ta: "た", te: "て", to: "と", na: "な", ni: "に", nu: "ぬ", ne: "ね", no: "の",
  ha: "は", hi: "ひ", he: "へ", ho: "ほ", ma: "ま", mi: "み", mu: "む", me: "め", mo: "も", ya: "や", yu: "ゆ", yo: "よ", ra: "ら", ri: "り", ru: "る", re: "れ", ro: "ろ",
  wa: "わ", wo: "を", ga: "が", gi: "ぎ", gu: "ぐ", ge: "げ", go: "ご", za: "ざ", zu: "ず", ze: "ぜ", zo: "ぞ", da: "だ", de: "で", do: "ど",
  ba: "ば", bi: "び", bu: "ぶ", be: "べ", bo: "ぼ", pa: "ぱ", pi: "ぴ", pu: "ぷ", pe: "ぺ", po: "ぽ", a: "あ", i: "い", u: "う", e: "え", o: "お",
};
export function romajiToKana(word) {
  const s = word.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");
  let out = "";
  for (let i = 0; i < s.length;) {
    if (s[i] === s[i + 1] && !"aeioun".includes(s[i])) { out += "っ"; i++; continue; }
    if (s[i] === "n" && (i + 1 >= s.length || !"aeiouy".includes(s[i + 1]))) { out += "ん"; i++; continue; }
    let hit = false;
    for (const len of [3, 2, 1]) {
      const k = KANA[s.slice(i, i + len)];
      if (k) { out += k; i += len; hit = true; break; }
    }
    if (!hit) i++;
  }
  return out;
}

// ---------- 取得 ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function politeFetch(url) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = last + PACE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.status !== 429 && res.status < 500) return res;
    await sleep(Math.min(Number(res.headers.get("retry-after")) || 15 * (attempt + 1), 60) * 1000);
  }
  return new Response(null, { status: 429 });
}

async function cachedText(name, url) {
  const file = path.join(CACHE, `${name}.html`);
  if (existsSync(file)) return fs.readFile(file, "utf8");
  const res = await politeFetch(url);
  const text = res.ok ? await res.text() : "";
  if (res.ok || res.status === 404) await fs.writeFile(file, text);
  return text;
}

const decodeHtml = (s) => s.replace(/&amp;/g, "&").replace(/&#039;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");

async function listCategory(cat, maxPages) {
  const files = [];
  let url = `https://commons.wikimedia.org/wiki/Category:${cat}`;
  for (let page = 0; page < maxPages && url; page++) {
    const html = await cachedText(`${cat}-${page}`, url);
    for (const m of html.matchAll(/title="File:([^"]+)"/g)) files.push(decodeHtml(m[1]));
    const next = html.match(/href="(\/w\/index\.php\?title=Category:[^"]*?filefrom=[^"#]*)/);
    url = next ? `https://commons.wikimedia.org${decodeHtml(next[1])}` : "";
  }
  return [...new Set(files)];
}

function thumbUrl(file) {
  const name = file.replace(/ /g, "_");
  const h = crypto.createHash("md5").update(name).digest("hex");
  const enc = encodeURIComponent(name);
  const suffix = /\.svg$/i.test(name) ? ".png" : "";
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${h[0]}/${h.slice(0, 2)}/${enc}/${WIDTH}px-${enc}${suffix}`;
}

const slugOf = (s) => s.normalize("NFKD").replace(/[^\w]+/g, "_").replace(/^_|_$/g, "").slice(0, 80);

function describe(file, kind, era) {
  const base = file.replace(/\.(svg|png|jpe?g|gif|webp)$/i, "").replace(/\(.*?\)/g, " ").replace(/Japanese crest/i, "").trim();
  const words = base.split(/[\s_\-,;]+/).filter(Boolean);
  const tags = new Set();
  let clanEra = "";
  for (const w of words) {
    const key = w.toLowerCase().replace(/[^a-z]/g, "");
    if (CLANS[key]) {
      tags.add(CLANS[key][0]);
      clanEra ||= CLANS[key][1];
    }
    if (MOTIFS[key]) tags.add(MOTIFS[key]);
  }
  const kana = words.map(romajiToKana).filter(Boolean).join(" ");
  const label = [...tags].length ? `${[...tags].join("・")}（${base}）` : base;
  return { label, era: era || clanEra, kana, tags: [...tags] };
}

async function main() {
  await fs.mkdir(CACHE, { recursive: true });
  await fs.mkdir(OUT_DIR, { recursive: true });
  const entries = [];
  const seen = new Set();
  for (const [cat, kind, era, pages] of CATEGORIES) {
    // 写真が混ざりやすい国旗・旧旗のカテゴリは図案（SVG/PNG）だけにする。旗印・馬印は古書の図版（JPG）が本物なので残す
    const allowed = kind === "旗印" || kind === "馬印" || kind === "幟" ? /\.(svg|png|jpe?g|gif)$/i : /\.(svg|png)$/i;
    const files = (await listCategory(cat, pages)).filter((f) => allowed.test(f) && !SKIP.test(f));
    console.log(`${cat}: ${files.length}`);
    for (const file of files) {
      if (seen.has(file)) continue;
      seen.add(file);
      entries.push({ file, kind, ...describe(file, kind, era) });
    }
  }
  const out = [];
  let fetched = 0;
  for (const e of entries) {
    const rel = `flags/tpl/${slugOf(e.file.replace(/\.[a-z]+$/i, ""))}.png`;
    const dest = path.join(ROOT, "public", rel);
    if (!existsSync(dest)) {
      const miss = path.join(CACHE, `miss-${slugOf(e.file)}`);
      if (existsSync(miss)) continue;
      const res = await politeFetch(thumbUrl(e.file));
      if (!res.ok) {
        if (res.status === 404) await fs.writeFile(miss, "404");
        console.log(`  ${res.status} ${e.file}`);
        continue;
      }
      await fs.writeFile(dest, Buffer.from(await res.arrayBuffer()));
      fetched++;
      if (fetched % 50 === 0) console.log(`  fetched ${fetched}`);
    }
    out.push({
      src: rel, name: e.label, kind: e.kind, era: e.era, tags: e.tags, kana: e.kana,
      credit: `Wikimedia Commons: ${e.file}`, page: `https://commons.wikimedia.org/wiki/File:${e.file.replace(/ /g, "_")}`,
    });
  }
  await fs.writeFile(path.join(ROOT, "public/data/templates.json"), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), templates: out }));
  console.log(`templates: ${out.length} (new ${fetched})`);
}

// 自己チェック：ローマ字→ひらがな
for (const [r, k] of [["Tokugawa", "とくがわ"], ["Takeda", "たけだ"], ["Mitsu", "みつ"], ["Hosokawa", "ほそかわ"], ["Gyouyou", "ぎょうよう"], ["Kenmon", "けんもん"], ["Nippon", "にっぽん"]]) {
  if (romajiToKana(r) !== k) throw new Error(`romajiToKana(${r}) = ${romajiToKana(r)}, expected ${k}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
