// 日本の歴史シナリオ（源平合戦・戦国時代）の地図データを作る。
//   node scripts/build-japan-history.mjs → public/data/japan-<id>.json と public/flags/kamon/*.png
// 町＝市区町村（日本版と同じ 1,741）。市区町村を令制国（scripts/kuni.mjs）に振り分け、国ごとに当時の勢力へ割り当てる。
// 家紋は Wikimedia Commons の静的なサムネイル画像だけを一度取得して同梱する（API は使わない）。
// 同盟・戦争は src/treaties.ts、史実の出来事（院宣・同盟・合戦）は src/history.ts。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { feature } from "topojson-client";
import { kuni, KUNI_LIST, regionOfKuni } from "./kuni.mjs";

const UA = "47kokushi-map-builder/1.0 (one-time static file download)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 勢力：id, 名前, 家紋の候補（Commons のファイル名。先頭から）, 本拠（"県番号:市区町村名"）, 体制, 令制国。
// 体制 0=公家・朝廷 1=武家 2=戦国大名 3=寺社・一揆（効果は他の時代と同じ4つ）。
// take は令制国より優先する個別の割り当て（m: {pref, name, kuni, lon, lat}）
const STAGES = {
  genpei: {
    year: 1180, month: 10, title: "源平合戦", date: "1180年（治承4年）10月",
    lead: "以仁王の令旨から半年。頼朝は鎌倉に入り、甲斐源氏と義仲も兵を挙げた。福原の平家、平泉の奥州藤原氏、院宣を下す後白河法皇。",
    clans: [
      { id: "taira", ja: "平家（平清盛）", mon: ["Ageha-cho.svg", "Agehachō（１）.png"], capital: "28:神戸市", ideology: 0,
        kuni: ["山城", "摂津", "河内", "和泉", "紀伊", "伊賀", "伊勢", "志摩", "近江", "丹波", "丹後", "但馬", "播磨", "美作", "備前", "備中", "備後", "安芸", "周防", "長門", "因幡", "伯耆", "出雲", "石見", "隠岐", "淡路", "阿波", "讃岐", "土佐", "若狭", "越前", "加賀", "能登", "越中", "尾張", "三河", "遠江", "駿河", "美濃", "飛騨", "豊前", "豊後", "筑前", "筑後", "肥前", "日向", "大隅", "薩摩", "壱岐", "対馬"] },
      { id: "yoritomo", ja: "源頼朝（鎌倉）", mon: ["Sasa_Rindo.svg", "Sasa_rindo.svg"], capital: "14:鎌倉市", ideology: 1, kuni: ["伊豆", "相模", "武蔵", "安房", "上総", "下総"] },
      { id: "kai-genji", ja: "甲斐源氏（武田信義）", mon: ["Japanese_Crest_Takeda_Hisi.svg", "Japanese_Crest_Takedabishi.svg"], capital: "19:韮崎市", ideology: 1, kuni: ["甲斐"] },
      { id: "yoshinaka", ja: "源義仲（木曾）", mon: ["Sasa_rindo.svg", "Sasa_Rindo.svg"], capital: "20:木曽町", ideology: 1, kuni: ["信濃"] },
      { id: "satake", ja: "佐竹氏（佐竹秀義）", mon: ["Japanese_Crest_Hinomaru_Oogi.svg"], capital: "8:常陸太田市", ideology: 1, kuni: ["常陸"] },
      { id: "ashikaga-toshitsuna", ja: "藤姓足利氏（足利俊綱）", mon: [], capital: "9:足利市", ideology: 1, kuni: ["下野"] },
      { id: "nitta", ja: "新田氏（新田義重）", mon: ["Japanese_Crest_Nitta_hitotu_Hiki.svg"], capital: "10:太田市", ideology: 1, kuni: ["上野"] },
      { id: "jo", ja: "城氏（城長茂）", mon: [], capital: "15:胎内市", ideology: 1, kuni: ["越後", "佐渡"] },
      { id: "oshu", ja: "奥州藤原氏（藤原秀衡）", mon: ["Japanese_Crest_mitu_Tomoe_2.svg"], capital: "3:平泉町", ideology: 1, kuni: ["陸奥", "出羽"] },
      { id: "kofukuji", ja: "興福寺（南都）", mon: ["Japanese_crest_Sagari_Fuji.svg"], capital: "29:奈良市", ideology: 3, kuni: ["大和"] },
      { id: "kikuchi", ja: "菊池氏（菊池隆直）", mon: ["Japanese_crest_narabi_Takanoha.svg"], capital: "43:菊池市", ideology: 1, kuni: ["肥後"] },
      { id: "kono", ja: "河野氏（河野通清）", mon: ["折敷に縮三文字.svg"], capital: "38:松山市", ideology: 1, kuni: ["伊予"] },
      { id: "ezo", ja: "蝦夷（アイヌの人々）", mon: [], capital: "1:平取町", ideology: 1, kuni: ["蝦夷"] },
      { id: "ryukyu", ja: "琉球（按司たち）", mon: [], capital: "47:浦添市", ideology: 1, kuni: ["琉球"] },
    ],
  },
  sengoku: {
    year: 1560, month: 5, title: "戦国時代", date: "1560年（永禄3年）5月",
    lead: "桶狭間の戦いの直前。尾張を統一した織田信長、駿遠三の今川義元、甲斐の武田信玄、越後の長尾景虎、畿内の三好長慶、中国の毛利元就、将軍足利義輝。",
    clans: [
      { id: "oda", ja: "織田信長", mon: ["Oda_emblem.svg", "Oda_emblem_(Black).svg"], capital: "23:清須市", ideology: 2, kuni: ["尾張"] },
      { id: "imagawa", ja: "今川義元", mon: ["Japanese_crest_Imagawa_Akadori.svg"], capital: "22:静岡市", ideology: 2, kuni: ["駿河", "遠江"] },
      { id: "matsudaira", ja: "松平元康（徳川家康）", mon: ["Japanese_crest_Tokugawa_Aoi.svg"], capital: "23:岡崎市", ideology: 1, kuni: ["三河"] },
      { id: "takeda", ja: "武田信玄", mon: ["Japanese_Crest_Takeda_Hisi.svg", "Japanese_Crest_Takedabishi.svg"], capital: "19:甲府市", ideology: 2, kuni: ["甲斐", "信濃"] },
      { id: "hojo", ja: "北条氏康", mon: ["Japanese_Crest_Houjou_Uroko.svg", "Japanese_Crest_mitu_Uroko.svg"], capital: "14:小田原市", ideology: 2, kuni: ["相模", "伊豆", "武蔵", "下総"] },
      { id: "satomi", ja: "里見義堯", mon: ["Futatsuhikiryo.svg"], capital: "12:君津市", ideology: 1, kuni: ["安房", "上総"] },
      { id: "nagao", ja: "長尾景虎（上杉謙信）", mon: ["Japanese_Crest_Uesugi_Sasa.svg"], capital: "15:上越市", ideology: 2, kuni: ["越後", "佐渡"],
        take: (m) => m.kuni === "信濃" && m.lat > 36.75 }, // 飯山城など北信濃は長尾方
      { id: "nagano", ja: "長野業正（上野の国衆）", mon: ["Japanese_Crest_Hioogi.svg"], capital: "10:高崎市", ideology: 1, kuni: ["上野"] },
      { id: "satake", ja: "佐竹義昭", mon: ["Japanese_Crest_Hinomaru_Oogi.svg"], capital: "8:常陸太田市", ideology: 1, kuni: ["常陸"] },
      { id: "utsunomiya", ja: "宇都宮広綱", mon: ["Japanese_Crest_mitu_Tomoe_1.svg"], capital: "9:宇都宮市", ideology: 1, kuni: ["下野"] },
      { id: "ashina", ja: "蘆名盛氏", mon: ["Japanese_Crest_mitu_Hikiryou.svg"], capital: "7:会津若松市", ideology: 2, kuni: [], take: (m) => m.pref === 7 && m.lon < 140.02 },
      { id: "shirakawa", ja: "白河結城晴綱", mon: [], capital: "7:白河市", ideology: 1, kuni: [], take: (m) => m.pref === 7 && m.lat <= 37.45 && m.lon < 140.6 },
      { id: "iwaki", ja: "岩城重隆", mon: [], capital: "7:いわき市", ideology: 1, kuni: [], take: (m) => m.pref === 7 && m.lon >= 140.6 && m.lat < 37.55 },
      { id: "soma", ja: "相馬盛胤", mon: [], capital: "7:南相馬市", ideology: 1, kuni: [], take: (m) => m.pref === 7 && m.lon >= 140.6 },
      { id: "date", ja: "伊達晴宗", mon: ["Japanese_Crest_Marunouti_ni_tate_mitu_Hiki.svg"], capital: "6:米沢市", ideology: 2, kuni: [],
        take: (m) => m.pref === 7 || (m.pref === 4 && m.lat < 38.3) || (m.pref === 6 && m.lat < 38.12) },
      { id: "mogami", ja: "最上義守", mon: ["Japanese_Crest_soroi_Futatu_Hiki.svg"], capital: "6:山形市", ideology: 1, kuni: [], take: (m) => m.pref === 6 && !(m.lon < 139.95 && m.lat > 38.55) },
      { id: "daihoji", ja: "大宝寺義増（庄内）", mon: [], capital: "6:鶴岡市", ideology: 1, kuni: [], take: (m) => m.pref === 6 },
      { id: "osaki", ja: "大崎義直", mon: ["Futatsuhikiryo_sw.jpg"], capital: "4:大崎市", ideology: 1, kuni: [], take: (m) => m.pref === 4 && m.lon < 141.05 },
      { id: "kasai", ja: "葛西晴信", mon: [], capital: "4:登米市", ideology: 1, kuni: [], take: (m) => m.pref === 4 || (m.pref === 3 && m.lat <= 39.3) },
      { id: "nanbu", ja: "南部晴政", mon: ["Japanese_Crest_Nanbu_Turu.svg"], capital: "2:三戸町", ideology: 2, kuni: [], take: (m) => m.pref === 2 || m.pref === 3 || (m.pref === 5 && m.kuni === "陸奥") },
      { id: "ando", ja: "安東愛季", mon: ["Chigai-taka-no-ha.svg"], capital: "5:能代市", ideology: 1, kuni: [], take: (m) => m.pref === 5 && m.lat > 39.6 },
      { id: "onodera", ja: "小野寺景道", mon: [], capital: "5:横手市", ideology: 1, kuni: [], take: (m) => m.pref === 5 },
      { id: "kakizaki", ja: "蠣崎季広", mon: ["Japanese_Crest_wari_Hisi.svg"], capital: "1:松前町", ideology: 1, kuni: [], take: (m) => m.pref === 1 && m.lat < 41.95 && m.lon < 140.95 },
      { id: "ezo", ja: "蝦夷（アイヌの人々）", mon: [], capital: "1:平取町", ideology: 1, kuni: ["蝦夷"] },
      { id: "jinbo", ja: "神保長職", mon: [], capital: "16:富山市", ideology: 1, kuni: ["越中"] },
      { id: "hatakeyama-noto", ja: "畠山義綱（能登）", mon: ["Futatuhikiryou.jpg"], capital: "17:七尾市", ideology: 1, kuni: ["能登"] },
      { id: "honganji", ja: "本願寺（顕如）", mon: ["Japanese_crest_Sagari_Fuji.svg"], capital: "27:大阪市", ideology: 3, kuni: ["加賀"],
        take: (m) => (m.pref === 27 && m.name === "大阪市") || (m.pref === 24 && m.name === "桑名市") }, // 石山本願寺・長島願証寺
      { id: "asakura", ja: "朝倉義景", mon: ["Japanese_Crest_mitumori_mokkou.svg"], capital: "18:福井市", ideology: 2, kuni: ["越前"] },
      { id: "wakasa-takeda", ja: "武田義統（若狭）", mon: ["Maru_ni_Takedabishi.svg"], capital: "18:小浜市", ideology: 1, kuni: ["若狭"] },
      { id: "anegakoji", ja: "三木良頼（姉小路）", mon: [], capital: "21:下呂市", ideology: 1, kuni: ["飛騨"] },
      { id: "saito", ja: "斎藤義龍", mon: ["Japanese_Crest_Nito_Tatsunami.svg"], capital: "21:岐阜市", ideology: 2, kuni: ["美濃"] },
      { id: "azai", ja: "浅井賢政（長政）", mon: ["Japanese_Crest_mitumori_Kikkou_ni_Hanabishi.svg", "Japanese_Crest_Maru_ni_mitumori_Kikkou_ni_Hanabishi.svg"], capital: "25:長浜市", ideology: 1, kuni: [],
        take: (m) => m.kuni === "近江" && m.lat >= 35.33 && m.lon > 136.1 },
      { id: "rokkaku", ja: "六角義賢", mon: ["Sumitate_yotu_Meyui(No_background_and_Black_color_drawing).svg", "Japanese_crest_Yotumeyui.svg"], capital: "25:近江八幡市", ideology: 1, kuni: ["近江"] },
      { id: "ashikaga", ja: "室町幕府（将軍足利義輝）", mon: ["Ashikaga_mon.svg"], capital: "26:京都市", ideology: 0, kuni: [],
        take: (m) => m.pref === 26 && m.name === "京都市" },
      { id: "miyoshi", ja: "三好長慶", mon: ["Japanese_crest_Sanngai_Hisi_ni_itutu_Kuginuki.svg"], capital: "27:高槻市", ideology: 2, kuni: ["山城", "摂津", "和泉", "丹波", "淡路", "阿波", "讃岐"] },
      { id: "hatakeyama", ja: "畠山高政", mon: ["Japanese_Crest_Marunouti_ni_Futatu_Hiki.svg"], capital: "27:羽曳野市", ideology: 1, kuni: ["河内", "紀伊"] },
      { id: "tsutsui", ja: "筒井順慶", mon: ["Japanese_crest_Umebachi.svg"], capital: "29:大和郡山市", ideology: 1, kuni: ["大和"] },
      { id: "kitabatake", ja: "北畠具教", mon: ["Sasa_Rindo.svg"], capital: "24:津市", ideology: 1, kuni: ["伊勢", "志摩"] },
      { id: "iga", ja: "伊賀惣国一揆", mon: [], capital: "24:伊賀市", ideology: 3, kuni: ["伊賀"] },
      { id: "isshiki", ja: "一色義道", mon: ["Isshiki_(No_background_and_Black_color_drawing).svg"], capital: "26:宮津市", ideology: 1, kuni: ["丹後"] },
      { id: "yamana", ja: "山名祐豊", mon: ["Japanese_Crest_GosannKiri.svg"], capital: "28:豊岡市", ideology: 1, kuni: ["但馬", "因幡"] },
      { id: "akamatsu", ja: "赤松義祐", mon: ["Hidari_mitsu_tomoe.jpg"], capital: "28:姫路市", ideology: 1, kuni: ["播磨"] },
      { id: "urakami", ja: "浦上宗景", mon: [], capital: "33:和気町", ideology: 1, kuni: ["備前", "美作"] },
      { id: "mimura", ja: "三村家親", mon: [], capital: "33:高梁市", ideology: 1, kuni: ["備中"] },
      { id: "amago", ja: "尼子晴久", mon: ["Nanatsuwari-hira-yotsume.svg"], capital: "32:安来市", ideology: 2, kuni: ["出雲", "伯耆", "隠岐", "石見"] },
      { id: "mori", ja: "毛利元就", mon: ["Japanese_Crest_Nagato_mitu_Hosi.svg"], capital: "34:安芸高田市", ideology: 2, kuni: ["安芸", "周防", "長門", "備後"] },
      { id: "kono", ja: "河野通宣", mon: ["折敷に縮三文字.svg"], capital: "38:松山市", ideology: 1, kuni: ["伊予"] },
      { id: "saionji", ja: "西園寺公広", mon: ["Japanese_Crest_mitu_Tomoe_Old_design.svg"], capital: "38:西予市", ideology: 0, kuni: [], take: (m) => m.kuni === "伊予" && m.lat < 33.45 },
      { id: "chosokabe", ja: "長宗我部国親", mon: ["Nanatsukatabami.svg", "Chosokabe_mon.svg"], capital: "39:南国市", ideology: 2, kuni: [],
        take: (m) => m.kuni === "土佐" && m.lon >= 133.35 && m.lon <= 133.8 },
      { id: "ichijo", ja: "一条兼定（土佐一条）", mon: ["Japanese_Crest_Maru_ni_Sagari_Fuji.svg"], capital: "39:四万十市", ideology: 0, kuni: [], take: (m) => m.kuni === "土佐" && m.lon < 133.35 },
      { id: "aki", ja: "安芸国虎", mon: [], capital: "39:安芸市", ideology: 1, kuni: ["土佐"] },
      { id: "otomo", ja: "大友義鎮（宗麟）", mon: ["Japanese_Crest_daki_Gyouyou.svg"], capital: "44:大分市", ideology: 2, kuni: ["豊後", "豊前", "筑後", "筑前"],
        take: (m) => m.kuni === "肥後" && m.lat > 32.68 },
      { id: "sagara", ja: "相良義陽", mon: ["Japanese_crest_Sagara_Umebachi.svg"], capital: "43:人吉市", ideology: 1, kuni: ["肥後"] },
      { id: "ryuzoji", ja: "龍造寺隆信", mon: ["Japanese_Crest_Kawarijuunihiashi.svg"], capital: "41:佐賀市", ideology: 2, kuni: [], take: (m) => m.pref === 41 && m.lon >= 130.05 },
      { id: "matsura", ja: "松浦隆信", mon: ["Japanese_Crest_Matsura_mitu_Hosi.svg"], capital: "42:平戸市", ideology: 1, kuni: ["壱岐"],
        take: (m) => m.kuni === "肥前" && ((m.pref === 42 && m.lat > 33.1 && m.lon < 129.9) || (m.pref === 41 && m.lat > 33.3)) },
      { id: "arima", ja: "有馬晴純", mon: ["Japanese_Crest_Karahana.svg"], capital: "42:南島原市", ideology: 1, kuni: ["肥前"] },
      { id: "so", ja: "宗義調", mon: ["Maruni_sumitate_yotsume.svg"], capital: "42:対馬市", ideology: 1, kuni: ["対馬"] },
      { id: "shimazu", ja: "島津貴久", mon: ["Japanese_Crest_Simazu_Jyumonnji.svg"], capital: "46:鹿児島市", ideology: 2, kuni: ["薩摩", "大隅"],
        take: (m) => m.pref === 45 && m.lat < 31.85 && m.lon < 131.2 }, // 都城の北郷氏は島津の一門
      { id: "ito", ja: "伊東義祐", mon: ["Japanese_Crest_Iori_ni_Mokkou.svg"], capital: "45:西都市", ideology: 1, kuni: ["日向"] },
      { id: "ryukyu", ja: "琉球王国（尚元）", mon: ["Hidari_mitsu_tomoe.jpg"], capital: "47:那覇市", ideology: 0, kuni: ["琉球"] },
    ],
  },
};

// ---------- 道具 ----------
const crestUrl = (name) => {
  const file = name.replace(/ /g, "_");
  const h = crypto.createHash("md5").update(file).digest("hex");
  const enc = encodeURIComponent(file);
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${h[0]}/${h.slice(0, 2)}/${enc}/250px-${enc}${/\.svg$/i.test(file) ? ".png" : ""}`;
};
let last = 0;
async function politeFetch(url) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = last + 1100 - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) }).catch(() => ({ status: 0, ok: false }));
    if (res.status !== 429 && res.status !== 0) return res;
    await sleep(Math.min(30, 5 * (attempt + 1)) * 1000);
  }
  return { ok: false, status: 429 };
}
// 日本語だけのファイル名（折敷に縮三文字.svg など）は英数字が残らないので、ハッシュの名前にする
const fileSlug = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\.[a-z]+$/i, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase()
  || `mon-${crypto.createHash("md5").update(s).digest("hex").slice(0, 10)}`;

// 家紋のファイル名は Commons の家紋カテゴリの索引（.cache/kamon/index.json）で確かめたもの
const INDEX = fs.existsSync(".cache/kamon/index.json") ? new Set(JSON.parse(fs.readFileSync(".cache/kamon/index.json", "utf8"))) : null;

// 家紋が見つからない勢力の旗印（架空）：白地に名前の一字
function generatedMon(clan) {
  const ch = clan.ja.replace(/[（(].*$/, "").replace(/^(室町幕府|琉球王国)/, "").charAt(0);
  const hue = parseInt(crypto.createHash("sha1").update(clan.id).digest("hex").slice(0, 2), 16);
  const color = ["#1d1d1d", "#7a1f1f", "#1f3d6b", "#2f4f2f"][hue % 4];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20" width="300" height="200"><rect width="30" height="20" fill="#f3efe2"/><circle cx="15" cy="10" r="7.6" fill="none" stroke="${color}" stroke-width="1.1"/><text x="15" y="13.4" font-size="9.5" text-anchor="middle" fill="${color}" font-family="serif" font-weight="700">${ch}</text></svg>\n`;
}

async function monFor(clan, credits) {
  fs.mkdirSync("public/flags/kamon", { recursive: true });
  for (const c of clan.mon) {
    if (INDEX && !INDEX.has(c)) console.warn(`  索引に無い家紋: ${clan.ja} ${c}`);
    const out = `flags/kamon/${fileSlug(c)}.png`;
    const dest = path.join("public", out);
    const miss = path.join(".cache/kamon/miss", fileSlug(c));
    if (!fs.existsSync(dest)) {
      if (fs.existsSync(miss)) continue;
      const res = await politeFetch(crestUrl(c));
      if (!res.ok) {
        if (res.status === 404) { fs.mkdirSync(".cache/kamon/miss", { recursive: true }); fs.writeFileSync(miss, "404"); }
        continue;
      }
      fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    }
    credits[out] = { source: "Wikimedia Commons", file: c.replace(/_/g, " "), page: `https://commons.wikimedia.org/wiki/File:${c.replace(/ /g, "_")}`, license: "Commons の各ファイル頁を参照（家紋の図案の多くはパブリックドメイン）" };
    return out;
  }
  const out = `flags/kamon/gen-${clan.id}.svg`;
  fs.writeFileSync(path.join("public", out), generatedMon(clan));
  credits[out] = { source: "架空の旗印（このゲームで作成。実在の家紋ではない）", file: "", page: "", license: "CC0" };
  return out;
}

// ---------- 市区町村 ----------
const topo = JSON.parse(fs.readFileSync("public/data/municipalities.json", "utf8"));
const munis = feature(topo, topo.objects.raw).features.map((f) => {
  // 役所の位置の代わりに、いちばん大きな輪の頂点の平均（離島の多い町でも本土側に寄る）
  const polys = f.geometry ? (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates) : [[[[0, 0]]]];
  let ring = polys[0][0];
  for (const p of polys) if (p[0].length > ring.length) ring = p[0];
  const lon = ring.reduce((s, c) => s + c[0], 0) / ring.length, lat = ring.reduce((s, c) => s + c[1], 0) / ring.length;
  const { id, name, pref, pop } = f.properties;
  return { id, name, pref, pop, lon, lat, kuni: kuni(pref, lon, lat, name) };
});

const credits = JSON.parse(fs.readFileSync("public/data/flags.json", "utf8"));
for (const k of Object.keys(credits.credits)) if (k.startsWith("flags/kamon/")) delete credits.credits[k];

for (const [id, stage] of Object.entries(STAGES)) {
  const clans = stage.clans;
  const byKuni = new Map();
  for (const c of clans) for (const k of c.kuni) {
    if (byKuni.has(k)) throw new Error(`${id}: ${k} が二つの勢力に入っている`);
    byKuni.set(k, c.id);
  }
  const owner = munis.map((m) => clans.find((c) => c.take?.(m))?.id ?? byKuni.get(m.kuni));
  const missing = munis.filter((_, i) => !owner[i]).map((m) => `${m.kuni}・${m.name}`);
  if (missing.length) throw new Error(`${id}: 勢力の無い町 ${missing.slice(0, 10).join(" ")}`);
  const fid = new Map(clans.map((c, i) => [c.id, i]));

  const countries = [];
  for (const [i, c] of clans.entries()) {
    const own = munis.filter((_, j) => owner[j] === c.id);
    if (!own.length) throw new Error(`${id}: ${c.ja} に町が無い`);
    const [pref, name] = c.capital.split(":");
    const cap = own.find((m) => m.pref === Number(pref) && m.name === name);
    if (!cap) throw new Error(`${id}: ${c.ja} の本拠 ${c.capital} が自領に無い`);
    const label = [own.reduce((s, m) => s + m.lon, 0) / own.length, own.reduce((s, m) => s + m.lat, 0) / own.length];
    countries.push({ id: c.id, name: c.id, nameJa: c.ja, owner: c.id, subregion: "", capital: [cap.lon, cap.lat], capProvince: cap.id, label, flag: await monFor(c, credits.credits), party: null, ideology: c.ideology, region: regionOfKuni(cap.kuni) });
    void i;
  }
  // 人口（万人）：今の人口をそのまま使うと東京が大きすぎるので平方根で縮め、畿内を厚くする
  const KINAI = new Set(["山城", "大和", "河内", "和泉", "摂津", "近江"]);
  const provinces = munis.map((m, i) => ({
    id: m.id, name: m.name, nameJa: `${m.kuni}・${m.name}`, country: owner[i], flag: null, lon: m.lon, lat: m.lat,
    pop: Math.round((1.5 + Math.sqrt(m.pop) / 70) * (KINAI.has(m.kuni) ? 1.6 : 1) * 10) / 10,
  }));
  // 海を挟んだ勢力どうし（隣接の計算は scripts/build-engines.mjs が地図から行う。ここでは渡海できる組だけ）
  const adjacency = {};
  const coast = (cid) => provinces.filter((p) => p.country === cid);
  for (let a = 0; a < clans.length; a++) for (let b = a + 1; b < clans.length; b++) {
    let near = Infinity;
    for (const p of coast(clans[a].id)) for (const q of coast(clans[b].id)) near = Math.min(near, Math.hypot((p.lon - q.lon) * 0.82, p.lat - q.lat) * 111);
    if (near < 70) {
      (adjacency[clans[a].id] ??= []).push(clans[b].id);
      (adjacency[clans[b].id] ??= []).push(clans[a].id);
    }
  }
  // 地図：市区町村の境界はそのまま、pref を勢力の番号（1始まり）に、name を「国・市町村」に
  const geometries = topo.objects.raw.geometries.map((g) => ({ ...g, properties: { ...g.properties, pref: fid.get(owner[g.properties.id]) + 1, name: provinces[g.properties.id].nameJa } }));
  for (const g of geometries) if (clans[g.properties.pref - 1].id !== owner[g.properties.id]) throw new Error("地図の勢力番号がずれている");
  const topology = { ...topo, objects: { raw: { ...topo.objects.raw, geometries } } };
  delete topology.meta;
  const data = {
    meta: { title: stage.title, date: stage.date, lead: stage.lead, start: [stage.year, stage.month], kuni: KUNI_LIST, sources: ["国土数値情報（行政区域）", "Wikimedia Commons（家紋）"] },
    countries, provinces, adjacency, topology,
  };
  fs.writeFileSync(`public/data/japan-${id}.json`, JSON.stringify(data));
  const own = countries.filter((c) => c.flag && !c.flag.includes("/gen-")).length;
  console.log(`japan-${id}: ${countries.length} 勢力（家紋 ${own}・架空の旗印 ${countries.length - own}）`);
}
fs.writeFileSync("public/data/flags.json", JSON.stringify(credits));
// 透明な背景の家紋を、生成りの地の旗印（3:2）にする（地図の旗と同じ形で見えるように）
execFileSync("python3", ["-I", "scripts/kamon-banner.py", "public/flags/kamon"], { stdio: "inherit" });
