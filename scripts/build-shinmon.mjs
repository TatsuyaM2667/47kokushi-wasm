// 神紋・寺紋の一覧を作る。node scripts/build-shinmon.mjs
// 出力: public/flags/shin/*.png, public/data/shinmon.json
// API は使わない。Commons の静的画像を一度だけ取り込む（取り込み済みは再取得しない）。"tpl:" は取り込み済みの家紋の図案を使う。
import crypto from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public/flags/shin");
const UA = "47kokushi-map-builder/1.0 (one-time static file download)";

// [社寺, よみ, 紋の名前（確かでないものは空）, 所在, ファイル]
// 社名の付いたファイルはその社の紋そのもの。"tpl:" は同じ名前の紋の図案で、細部は社ごとの正式な図と違うことがある
const SHRINES = [
  ["出雲大社", "いずもたいしゃ", "二重亀甲に剣花角", "島根", "Mon- Izumo taisha.png"],
  ["厳島神社", "いつくしまじんじゃ", "三つ盛り二重亀甲に剣花菱", "広島", "Emblem of Itsukushima Shrine (black).svg"],
  ["八坂神社", "やさかじんじゃ ぎおんしゃ", "五瓜に唐花と左三つ巴", "京都", "Kyoto＿yasakajinja＿shamon.png"],
  ["住吉大社", "すみよしたいしゃ", "花菱", "大阪", "Sumiyoshitaisha.png"],
  ["澪標住吉神社", "みおつくしすみよしじんじゃ", "巴に澪標", "大阪", "Miotsukushisumiyoshijinja（ōsakafu ōsakashi konohanaku）.png"],
  ["開口神社", "あぐちじんじゃ", "三つ茄子巴", "大阪", "三つ茄子巴（大阪府堺市の開口神社の神紋。）.png"],
  ["真清田神社", "ますみだじんじゃ", "", "愛知", "Aichiken masumidajinja.png"],
  ["砥鹿神社", "とがじんじゃ", "", "愛知", "Aichiken toyokawashi togajinja shimmon.png"],
  ["生島足島神社", "いくしまたるしまじんじゃ", "梶の葉に巴", "長野", "Ikushimatarushimajinja.png"],
  ["諏訪大社 上社", "すわたいしゃ かみしゃ", "諏訪梶（四本根）", "長野", "tpl:Japanese_crest_Suwa_Kajinoha_White_background"],
  ["諏訪大社 下社", "すわたいしゃ しもしゃ", "諏訪梶（五本根）", "長野", "tpl:Japanese_Crest_Suwa_Kajinoha_Shimosha_White_Background"],
  ["高瀬神社", "たかせじんじゃ", "", "富山", "Takasejinja（toyamaken nantoshi takase）.png"],
  ["魚津神社", "うおづじんじゃ", "", "富山", "富山県魚津市 魚津神社 社紋.png"],
  ["美保神社", "みほじんじゃ", "", "島根", "島根・美保神社の社紋.png"],
  ["遠野郷八幡宮", "とおのごうはちまんぐう", "向かい鳩", "岩手", "遠野郷八幡宮の社紋.png"],
  ["遠野郷八幡宮 本殿", "とおのごうはちまんぐう ほんでん", "向かい鳩", "岩手", "遠野郷八幡宮の社紋（本殿）.png"],
  ["大神神社", "おおみわじんじゃ みわ", "三本杉", "奈良", "三本杉（さんぼんすぎ）.png"],
  ["伏見稲荷大社", "ふしみいなりたいしゃ", "抱き稲", "京都", "Dakiine.png"],
  ["大山祇神社", "おおやまづみじんじゃ みしま", "折敷に縮三文字", "愛媛", "折敷に縮三文字.svg"],
  ["伊勢神宮", "いせじんぐう ないくう", "花菱", "三重", "tpl:Japanese_Crest_Hana_Hisi"],
  ["春日大社", "かすがたいしゃ", "下がり藤", "奈良", "tpl:Japanese_crest_Sagari_Fuji"],
  ["賀茂別雷神社（上賀茂）", "かもわけいかづちじんじゃ かみがも", "二葉葵", "京都", "tpl:Japanese_Crest_Futaba_Aoi"],
  ["賀茂御祖神社（下鴨）", "かもみおやじんじゃ しもがも", "二葉葵", "京都", "tpl:Futaba_Aoi_No_background_and_Black_color_drawing"],
  ["鶴岡八幡宮", "つるがおかはちまんぐう", "鶴の丸", "神奈川", "tpl:Japanese_crest_Tsuru_no_Maru"],
  ["石清水八幡宮", "いわしみずはちまんぐう", "左三つ巴", "京都", "Hidari mitsudomoe.svg"],
  ["宇佐神宮", "うさじんぐう", "尾長左三つ巴", "大分", "tpl:Japanese_Crest_onaga_mitu_Tomoe"],
  ["鹿島神宮", "かしまじんぐう", "左三つ巴", "茨城", "HidariMitsudomoe.svg"],
  ["香取神宮", "かとりじんぐう", "五七桐", "千葉", "Goshichi no kiri.svg"],
  ["豊国神社", "とよくにじんじゃ ひでよし", "太閤桐", "京都", "Taiko Giri.svg"],
  ["北野天満宮", "きたのてんまんぐう", "星梅鉢", "京都", "tpl:Hoshi_Umebachi_No_background_and_Black_color_drawing"],
  ["太宰府天満宮", "だざいふてんまんぐう", "梅花", "福岡", "Japanese Crest Ume.svg"],
  ["尾山神社", "おやまじんじゃ まえだとしいえ", "加賀梅鉢", "石川", "tpl:Japanese_crest_Kaga_Umebachi"],
  ["日光東照宮", "にっこうとうしょうぐう", "三つ葉葵", "栃木", "tpl:Japanese_crest_Tokugawa_Aoi"],
  ["久能山東照宮", "くのうざんとうしょうぐう", "三つ葉葵", "静岡", "tpl:Tokugawa_Aoi_old_design_No_background_and_black_color_drawing"],
  ["建勲神社", "たけいさおじんじゃ のぶなが", "織田木瓜", "京都", "tpl:Oda_ka_No_background_and_Black_color_drawing"],
  ["武田神社", "たけだじんじゃ しんげん", "武田菱", "山梨", "tpl:Japanese_Crest_Takedabishi"],
  ["上杉神社", "うえすぎじんじゃ けんしん", "竹に雀", "山形", "tpl:Japanese_Crest_Uesugi_Sasa"],
  ["湊川神社", "みなとがわじんじゃ くすのきまさしげ", "菊水", "兵庫", "tpl:Japanese_crest_Kikusui"],
  ["晴明神社", "せいめいじんじゃ あべのせいめい", "晴明桔梗", "京都", "tpl:Japanese_crest_Seimei_Kikyou"],
  ["阿蘇神社", "あそじんじゃ", "違い鷹の羽", "熊本", "tpl:Japanese_crest_chigai_Takanoha"],
  ["氷川神社", "ひかわじんじゃ おおみや", "八雲", "埼玉", "tpl:Yakumo_crest"],
  ["白旗神社", "しらはたじんじゃ よりとも", "笹竜胆", "神奈川", "tpl:Sasa_Rindo"],
];
const TEMPLES = [
  ["善光寺", "ぜんこうじ", "立葵", "長野", "tpl:Japanese_crest_Tachi_Aoi"],
  ["浄土宗", "じょうどしゅう ちおんいん", "月影杏葉", "京都", "tpl:Japanese_Crest_Tsukikage_Gyouyou_No_background_and_Black_color_drawing"],
  ["本願寺", "ほんがんじ いっこうしゅう", "抱き牡丹", "京都", "Japanese Crest Honganji Dakibotan.png"],
  ["曹洞宗", "そうとうしゅう えいへいじ そうじじ", "久我竜胆", "福井", "tpl:Soto_Zen_crest"],
  ["日蓮宗", "にちれんしゅう みのぶさん くおんじ", "井筒に橘", "山梨", "日蓮宗橘（日蓮宗の宗紋）・平井筒に橘.png"],
  ["唐招提寺", "とうしょうだいじ", "", "奈良", "奈良・唐招提寺 寺紋.png"],
  ["飛鳥寺", "あすかでら", "", "奈良", "Emblem of Asuka-dera.png"],
  ["龍泉寺", "りゅうせんじ", "", "奈良", "Naraken ryusenji.png"],
  ["大念佛寺", "だいねんぶつじ", "", "大阪", "Osakashi dainembutsuji.png"],
  ["鶴満寺", "かくまんじ", "", "大阪", "Kakumanji（ōsakafu ōsakashi）.png"],
  ["平林寺", "へいりんじ", "", "埼玉", "平林寺 寺紋（染抜）.png"],
];

async function download(file, dest) {
  const name = file.replace(/ /g, "_");
  const h = crypto.createHash("md5").update(name).digest("hex");
  const enc = encodeURIComponent(name);
  const base = "https://upload.wikimedia.org/wikipedia/commons";
  // 250px より小さい画像は縮小版が無いので、そのときだけ元の画像を取る
  const urls = [`${base}/thumb/${h[0]}/${h.slice(0, 2)}/${enc}/250px-${enc}${/\.svg$/i.test(name) ? ".png" : ""}`];
  if (/\.png$/i.test(name)) urls.push(`${base}/${h[0]}/${h.slice(0, 2)}/${enc}`);
  for (const url of urls) {
    await new Promise((r) => setTimeout(r, 1000));
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.ok) return writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    if (res.status === 429) break;
  }
  throw new Error(`取得できない: ${file}`);
}

mkdirSync(OUT, { recursive: true });
const known = new Map(JSON.parse(readFileSync(path.join(ROOT, "public/data/templates.json"), "utf8")).templates.map((t) => [t.src, t]));
const templates = [];
for (const [kind, list] of [["神紋", SHRINES], ["寺紋", TEMPLES]]) {
  for (const [place, kana, mon, where, file] of list) {
    const id = crypto.createHash("md5").update(`${place}|${file}`).digest("hex").slice(0, 10);
    const src = `flags/shin/${id}.png`;
    const dest = path.join(ROOT, "public", src);
    const tpl = file.startsWith("tpl:") ? known.get(`flags/tpl/${file.slice(4)}.png`) : null;
    if (file.startsWith("tpl:") && !tpl) throw new Error(`図案が無い: ${file}`);
    if (!existsSync(dest)) {
      if (tpl) copyFileSync(path.join(ROOT, "public", tpl.src), dest);
      else await download(file, dest);
    }
    templates.push({
      src, place, mon, name: mon ? `${place}（${mon}）` : place, kind, era: where, tags: [mon], kana,
      credit: tpl?.credit ?? `Wikimedia Commons: ${file}`,
      page: tpl?.page ?? `https://commons.wikimedia.org/wiki/File:${file.replace(/ /g, "_")}`,
    });
  }
}
writeFileSync(path.join(ROOT, "public/data/shinmon.json"), JSON.stringify({ templates }));
console.log(`神紋・寺紋 ${templates.length}点`);
