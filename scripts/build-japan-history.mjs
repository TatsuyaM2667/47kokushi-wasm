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
    year: 1180, month: 8, title: "源平合戦と鎌倉殿", date: "1180年（治承4年）8月",
    lead: "8月17日、伊豆の流人・源頼朝は北条時政らと目代 山木兼隆の館を襲い、兵を挙げた。坂東の御家人ひとりひとりが、源氏につくか平家につくかを迫られる。",
    // 一族・御家人ごとの勢力。源氏方・平家方は src/treaties.ts の同盟（連合）で表す。
    // share は他家と分け合う国（いちばん近い拠点＝本拠と seeds の家のもの）。kuni はまるごと持つ国
    clans: [
      // ---- 伊豆・相模 ----
      { id: "yoritomo", ja: "源頼朝（鎌倉殿）", mon: ["Sasa_Rindo.svg"], capital: "22:三島市", ideology: 1, share: ["伊豆"], seeds: ["22:熱海市", "22:長泉町"] },
      { id: "hojo", ja: "北条時政・義時", mon: ["Japanese_Crest_Houjou_Uroko.svg"], capital: "22:伊豆の国市", ideology: 1, share: ["伊豆"], seeds: ["22:伊豆市", "22:函南町", "22:西伊豆町"] },
      { id: "ito", ja: "伊東祐親", mon: ["Japanese_Crest_Iori_ni_Mokkou.svg"], capital: "22:伊東市", ideology: 1, share: ["伊豆"], seeds: ["22:下田市", "22:河津町", "22:東伊豆町"] },
      { id: "miura", ja: "三浦義明・義澄・義村", mon: ["Japanese_Crest_Miura_mitu_Hiki.svg"], capital: "14:横須賀市", ideology: 1, share: ["相模"], seeds: ["14:逗子市", "14:葉山町", "14:平塚市"] },
      { id: "wada", ja: "和田義盛", mon: ["Japanese_Crest_Maru_ni_mitu_Hiki.svg"], capital: "14:三浦市", ideology: 1, share: ["相模"] },
      { id: "doi", ja: "土肥実平（中村党）", mon: [], capital: "14:湯河原町", ideology: 1, share: ["相模"], seeds: ["14:小田原市", "14:真鶴町", "14:二宮町", "14:南足柄市"] },
      { id: "oba", ja: "大庭景親（鎌倉党）", mon: [], capital: "14:藤沢市", ideology: 1, share: ["相模"], seeds: ["14:鎌倉市", "14:茅ヶ崎市", "14:海老名市"] },
      { id: "kajiwara", ja: "梶原景時", mon: [], capital: "14:寒川町", ideology: 1, share: ["相模"] },
      { id: "hatano", ja: "波多野義常", mon: [], capital: "14:秦野市", ideology: 1, share: ["相模"], seeds: ["14:伊勢原市", "14:松田町", "14:厚木市", "14:山北町"] },
      { id: "shibuya", ja: "渋谷重国", mon: [], capital: "14:綾瀬市", ideology: 1, share: ["相模"], seeds: ["14:大和市", "14:座間市"] },
      // ---- 武蔵（秩父平氏と武蔵七党） ----
      { id: "hatakeyama", ja: "畠山重忠", mon: [], capital: "11:深谷市", ideology: 1, share: ["武蔵"], seeds: ["11:嵐山町", "11:寄居町", "11:秩父市", "11:小川町"] },
      { id: "kawagoe", ja: "河越重頼", mon: [], capital: "11:川越市", ideology: 1, share: ["武蔵"], seeds: ["11:坂戸市", "11:所沢市", "11:狭山市", "11:入間市"] },
      { id: "edo", ja: "江戸重長", mon: [], capital: "13:千代田区", ideology: 1, share: ["武蔵"], seeds: ["13:港区", "13:渋谷区", "13:品川区", "13:世田谷区", "13:大田区"] },
      { id: "toshima", ja: "豊島清元", mon: [], capital: "13:北区", ideology: 1, share: ["武蔵"], seeds: ["13:豊島区", "13:練馬区", "13:板橋区"] },
      { id: "inage", ja: "稲毛重成（小山田一族）", mon: [], capital: "14:川崎市", ideology: 1, share: ["武蔵"], seeds: ["14:横浜市", "13:町田市"] },
      { id: "yokoyama", ja: "横山党（横山時広）", mon: [], capital: "13:八王子市", ideology: 1, share: ["武蔵", "相模"], seeds: ["13:日野市", "13:青梅市", "14:相模原市"] },
      { id: "hiki", ja: "比企能員（比企尼の一族）", mon: [], capital: "11:東松山市", ideology: 1, share: ["武蔵"], seeds: ["11:吉見町", "11:川島町", "11:滑川町"] },
      { id: "adachi", ja: "足立遠元", mon: [], capital: "11:桶川市", ideology: 1, share: ["武蔵"], seeds: ["11:さいたま市", "11:川口市", "13:足立区", "11:上尾市"] },
      { id: "kumagai", ja: "熊谷直実", mon: [], capital: "11:熊谷市", ideology: 1, share: ["武蔵"], seeds: ["11:行田市"] },
      { id: "kodama", ja: "児玉党", mon: ["Japanese_crest_Tou_Uchiwa.svg"], capital: "11:本庄市", ideology: 1, share: ["武蔵"], seeds: ["11:神川町", "11:美里町"] },
      // ---- 房総・常陸・下総 ----
      { id: "kazusa", ja: "上総広常", mon: [], capital: "12:一宮町", ideology: 1, kuni: ["上総"] },
      { id: "chiba", ja: "千葉常胤", mon: ["Japanese_crest_Tsuki_ni_Hoshi.svg"], capital: "12:千葉市", ideology: 1, share: ["下総"], seeds: ["12:佐倉市", "12:成田市", "12:船橋市", "12:柏市", "12:銚子市"] },
      { id: "chida", ja: "千田親政（藤原親政）", mon: [], capital: "12:多古町", ideology: 1, share: ["下総"], seeds: ["12:匝瑳市", "12:香取市"] },
      { id: "kasai", ja: "葛西清重", mon: ["Japanese_crest_Maru_ni_mitu_Kasiwa(White_background).svg"], capital: "13:葛飾区", ideology: 1, share: ["下総"], seeds: ["13:江戸川区", "12:市川市"] },
      { id: "shimokobe", ja: "下河辺行平", mon: [], capital: "8:古河市", ideology: 1, share: ["下総"], seeds: ["12:野田市", "11:幸手市", "11:春日部市"] },
      { id: "anzai", ja: "安西景益", mon: [], capital: "12:館山市", ideology: 1, kuni: ["安房"] },
      { id: "satake", ja: "佐竹秀義", mon: ["Japanese_Crest_Hinomaru_Oogi.svg"], capital: "8:常陸太田市", ideology: 1, share: ["常陸"], seeds: ["8:日立市", "8:常陸大宮市", "8:大子町", "8:那珂市"] },
      { id: "shida", ja: "志田義広（頼朝の叔父）", mon: [], capital: "8:稲敷市", ideology: 1, share: ["常陸"], seeds: ["8:美浦村", "8:阿見町", "8:土浦市"] },
      { id: "taki", ja: "多気義幹（常陸大掾）", mon: [], capital: "8:つくば市", ideology: 1, share: ["常陸"], seeds: ["8:石岡市", "8:水戸市", "8:鉾田市", "8:鹿嶋市", "8:笠間市"] },
      { id: "hatta", ja: "八田知家", mon: [], capital: "8:筑西市", ideology: 1, share: ["常陸"], seeds: ["8:下妻市", "8:桜川市"] },
      // ---- 下野・上野 ----
      { id: "oyama", ja: "小山政光・朝政", mon: [], capital: "9:小山市", ideology: 1, share: ["下野", "下総"], seeds: ["9:栃木市", "9:下野市", "8:結城市"] },
      { id: "utsunomiya", ja: "宇都宮朝綱", mon: ["Hidari_mitsu_tomoe.jpg"], capital: "9:宇都宮市", ideology: 1, share: ["下野"], seeds: ["9:鹿沼市", "9:日光市", "9:真岡市"] },
      { id: "nasu", ja: "那須資隆（那須与一の父）", mon: ["Japanese_Crest_Ichimonji.svg"], capital: "9:大田原市", ideology: 1, share: ["下野"], seeds: ["9:那須塩原市", "9:那須烏山市", "9:那須町"] },
      { id: "ashikaga-toshitsuna", ja: "足利俊綱・忠綱（藤姓足利氏）", mon: [], capital: "9:足利市", ideology: 1, share: ["下野", "上野"], seeds: ["9:佐野市", "10:桐生市", "10:みどり市"] },
      { id: "nitta", ja: "新田義重", mon: ["Japanese_Crest_Nitta_hitotu_Hiki.svg"], capital: "10:太田市", ideology: 1, share: ["上野"], seeds: ["10:館林市", "10:伊勢崎市"] },
      { id: "takayama", ja: "高山党・上野の武士", mon: [], capital: "10:藤岡市", ideology: 1, share: ["上野"], seeds: ["10:高崎市", "10:前橋市", "10:沼田市", "10:中之条町", "10:富岡市"] },
      // ---- 甲斐・信濃（源氏の一門） ----
      { id: "takeda", ja: "武田信義（甲斐源氏の惣領）", mon: ["Japanese_Crest_Takeda_Hisi.svg"], capital: "19:韮崎市", ideology: 1, share: ["甲斐"], seeds: ["19:北杜市"] },
      { id: "ichijo", ja: "一条忠頼", mon: ["Japanese_Crest_Takedabishi.svg"], capital: "19:甲府市", ideology: 1, share: ["甲斐"], seeds: ["19:笛吹市", "19:富士吉田市"] },
      { id: "yasuda", ja: "安田義定", mon: ["Japanese_Crest_wari_Hisi.svg"], capital: "19:山梨市", ideology: 1, share: ["甲斐"], seeds: ["19:甲州市", "19:大月市"] },
      { id: "kagami", ja: "加賀美遠光・小笠原長清", mon: ["Mon_sangaibishi.jpg"], capital: "19:南アルプス市", ideology: 1, share: ["甲斐"], seeds: ["19:身延町", "19:南部町"] },
      { id: "yoshinaka", ja: "源義仲（木曾）", mon: ["Sasa_rindo.svg"], capital: "20:木曽町", ideology: 1, share: ["信濃"], seeds: ["20:松本市", "20:塩尻市", "20:安曇野市"] },
      { id: "shigeno", ja: "滋野一族（海野・望月・根井）", mon: ["Japanese_Crest_Suhama.svg"], capital: "20:東御市", ideology: 1, share: ["信濃"], seeds: ["20:上田市", "20:小諸市"] },
      { id: "hiraga", ja: "平賀義信（信濃源氏）", mon: [], capital: "20:佐久市", ideology: 1, share: ["信濃"], seeds: ["20:軽井沢町", "20:佐久穂町"] },
      { id: "suwa", ja: "諏訪大社（諏訪・金刺）", mon: ["Japanese_crest_Suwa_Kajinoha(White_background).svg"], capital: "20:諏訪市", ideology: 3, share: ["信濃"], seeds: ["20:茅野市", "20:岡谷市"] },
      { id: "suga", ja: "菅冠者（伊那の平家方）", mon: [], capital: "20:伊那市", ideology: 1, share: ["信濃"], seeds: ["20:駒ヶ根市", "20:飯田市"] },
      { id: "murayama", ja: "村山義直・栗田範覚（善光寺）", mon: [], capital: "20:長野市", ideology: 1, share: ["信濃"], seeds: ["20:須坂市", "20:千曲市"] },
      { id: "kasahara", ja: "笠原頼直（信濃の平家方）", mon: [], capital: "20:中野市", ideology: 1, share: ["信濃"], seeds: ["20:飯山市", "20:山ノ内町"] },
      // ---- 東海・北陸 ----
      { id: "suruga", ja: "駿河目代 橘遠茂", mon: [], capital: "22:静岡市", ideology: 0, kuni: ["駿河"] },
      { id: "yukiie", ja: "源行家（以仁王の令旨を伝えた叔父）", mon: [], capital: "23:岡崎市", ideology: 1, kuni: ["三河"] },
      { id: "yamada", ja: "山田重満・重忠（尾張源氏）", mon: [], capital: "23:瀬戸市", ideology: 1, share: ["尾張"], seeds: ["23:長久手市", "23:尾張旭市"] },
      { id: "mino-genji", ja: "土岐光衡（美濃源氏）", mon: ["Japanese_crest_Kikyou.svg"], capital: "21:土岐市", ideology: 1, kuni: ["美濃"] },
      { id: "jo", ja: "城資永・長茂（越後）", mon: [], capital: "15:胎内市", ideology: 1, kuni: ["越後", "佐渡"], share: ["陸奥"], seeds: ["7:会津若松市", "7:喜多方市"] },
      { id: "miyazaki", ja: "宮崎太郎（越中）", mon: [], capital: "16:朝日町", ideology: 1, kuni: ["越中"] },
      { id: "togashi", ja: "林光明・富樫泰家（加賀）", mon: [], capital: "17:野々市市", ideology: 1, kuni: ["加賀", "能登"] },
      // ---- 都と畿内 ----
      { id: "in", ja: "後白河院（治天の君）", mon: ["Japanese_Crest_Jyuuroku_Kiku.svg"], capital: "26:京都市", ideology: 0, share: ["山城"], seeds: ["26:向日市", "26:長岡京市"] },
      { id: "ike", ja: "平頼盛（池殿）", mon: ["Agehachō（１）.png"], capital: "26:宇治市", ideology: 0, share: ["山城"], seeds: ["26:城陽市", "26:八幡市"] },
      { id: "taira", ja: "平家（平清盛・宗盛）", mon: ["Ageha-cho.svg"], capital: "28:神戸市", ideology: 0,
        kuni: ["和泉", "淡路", "播磨", "美作", "備前", "備後", "周防", "長門", "因幡", "伯耆", "出雲", "隠岐", "但馬", "丹波", "丹後", "讃岐", "若狭", "越前", "飛騨", "遠江"],
        share: ["摂津", "河内", "安芸", "尾張", "近江"], seeds: ["27:大阪市", "27:東大阪市", "27:枚方市", "34:広島市", "34:呉市", "34:東広島市", "23:名古屋市", "23:一宮市", "23:津島市", "25:甲賀市", "25:草津市"] },
      { id: "ise-heishi", ja: "伊勢平氏（平信兼・平田家継）", mon: [], capital: "24:津市", ideology: 1, kuni: ["伊勢", "伊賀", "志摩"] },
      { id: "omi-genji", ja: "近江源氏（山本義経・佐々木）", mon: ["Japanese_crest_Yotumeyui.svg"], capital: "25:長浜市", ideology: 1, share: ["近江"], seeds: ["25:米原市", "25:彦根市", "25:近江八幡市"] },
      { id: "enryakuji", ja: "延暦寺（比叡山）", mon: [], capital: "25:大津市", ideology: 3, share: ["近江"], seeds: ["25:高島市"] },
      { id: "kofukuji", ja: "南都（興福寺・東大寺）", mon: ["Japanese_crest_Sagari_Fuji.svg"], capital: "29:奈良市", ideology: 3, kuni: ["大和"], share: ["山城"], seeds: ["26:木津川市", "26:京田辺市"] },
      { id: "tada", ja: "多田行綱（摂津源氏）", mon: [], capital: "28:川西市", ideology: 1, share: ["摂津"], seeds: ["27:池田市", "27:箕面市", "27:能勢町", "28:宝塚市", "28:三田市"] },
      { id: "ishikawa", ja: "石川義兼（河内源氏）", mon: [], capital: "27:富田林市", ideology: 1, share: ["河内"], seeds: ["27:羽曳野市", "27:河内長野市"] },
      { id: "kumano", ja: "熊野別当 湛増", mon: [], capital: "30:田辺市", ideology: 3, share: ["紀伊"], seeds: ["30:新宮市", "30:那智勝浦町", "24:尾鷲市", "24:熊野市"] },
      { id: "koya", ja: "高野山（金剛峯寺）", mon: ["Japanese_Crest_GosannKiri.svg"], capital: "30:高野町", ideology: 3, share: ["紀伊"], seeds: ["30:橋本市", "30:かつらぎ町"] },
      { id: "yuasa", ja: "湯浅宗重（湯浅党）", mon: [], capital: "30:湯浅町", ideology: 1, share: ["紀伊"], seeds: ["30:有田市", "30:和歌山市", "30:海南市"] },
      // ---- 中国・四国 ----
      { id: "seno", ja: "妹尾兼康（備中）", mon: [], capital: "33:倉敷市", ideology: 1, kuni: ["備中"] },
      { id: "saeki", ja: "厳島神社（神主 佐伯景弘）", mon: [], capital: "34:廿日市市", ideology: 3, share: ["安芸"], seeds: ["34:大竹市"] },
      { id: "masuda", ja: "益田兼高（石見）", mon: ["Japanese_Crest_Maru_ni_Agari_Fuji.svg"], capital: "32:益田市", ideology: 1, kuni: ["石見"] },
      { id: "taguchi", ja: "田口成良（阿波民部）", mon: [], capital: "36:石井町", ideology: 1, kuni: ["阿波"] },
      { id: "kono", ja: "河野通清・通信（伊予）", mon: ["折敷に縮三文字.svg"], capital: "38:松山市", ideology: 1, kuni: ["伊予"] },
      { id: "mareyoshi", ja: "源希義（頼朝の同母弟・土佐）", mon: [], capital: "39:高知市", ideology: 1, share: ["土佐"], seeds: ["39:南国市", "39:香南市", "39:室戸市"] },
      { id: "hasuike", ja: "蓮池家綱・平田俊遠（土佐の平家方）", mon: [], capital: "39:土佐市", ideology: 1, share: ["土佐"], seeds: ["39:須崎市", "39:四万十市"] },
      // ---- 九州 ----
      { id: "harada", ja: "原田種直（大宰少弐）", mon: [], capital: "40:太宰府市", ideology: 1, kuni: ["筑後", "対馬"], share: ["筑前", "肥前"], seeds: ["40:福岡市", "40:糸島市", "41:佐賀市", "42:長崎市"] },
      { id: "yamaga", ja: "山鹿秀遠（平家の水軍）", mon: [], capital: "40:芦屋町", ideology: 1, share: ["筑前", "豊前"], seeds: ["40:北九州市", "40:宗像市"] },
      { id: "usa", ja: "宇佐八幡宮（大宮司 宇佐公通）", mon: [], capital: "44:宇佐市", ideology: 3, share: ["豊前"], seeds: ["44:中津市", "40:行橋市"] },
      { id: "ogata", ja: "緒方惟栄（豊後）", mon: [], capital: "44:豊後大野市", ideology: 1, kuni: ["豊後"] },
      { id: "matsura", ja: "松浦党", mon: ["Japanese_Crest_Matsura_mitu_Hosi.svg"], capital: "41:唐津市", ideology: 1, kuni: ["壱岐"], share: ["肥前"], seeds: ["42:平戸市", "42:松浦市", "41:伊万里市"] },
      { id: "kikuchi", ja: "菊池隆直", mon: ["Japanese_crest_narabi_Takanoha.svg"], capital: "43:菊池市", ideology: 1, share: ["肥後"], seeds: ["43:熊本市", "43:山鹿市", "43:八代市", "43:人吉市"] },
      { id: "aso", ja: "阿蘇大宮司（阿蘇惟安）", mon: ["Chigai-taka-no-ha.svg"], capital: "43:阿蘇市", ideology: 3, share: ["肥後"], seeds: ["43:高森町", "43:小国町", "43:南阿蘇村"] },
      { id: "satsuma", ja: "薩摩・大隅・日向の平家方（島津荘の在地領主）", mon: [], capital: "46:薩摩川内市", ideology: 1, kuni: ["薩摩", "大隅", "日向"] },
      // ---- 奥羽・蝦夷・琉球 ----
      { id: "oshu", ja: "奥州藤原氏（藤原秀衡）", mon: ["Japanese_Crest_mitu_Tomoe_2.svg"], capital: "3:平泉町", ideology: 1, kuni: ["出羽"], share: ["陸奥"],
        seeds: ["4:多賀城市", "7:福島市", "3:盛岡市", "2:青森市", "7:郡山市", "7:いわき市"] },
      { id: "ezo", ja: "蝦夷（アイヌの人々）", mon: [], capital: "1:平取町", ideology: 1, kuni: ["蝦夷"] },
      { id: "ryukyu", ja: "琉球（按司たち）", mon: [], capital: "47:浦添市", ideology: 1, kuni: ["琉球"] },
      // ---- のちに兵を挙げる人々（開始時は領地なし。src/history.ts の出来事で現れる） ----
      { id: "yoshitsune", ja: "源義経", mon: ["Sasa_rindo.svg"], capital: "26:京都市", ideology: 1, dormant: true },
      { id: "okawa", ja: "大河兼任（奥州藤原氏の遺臣）", mon: [], capital: "5:八郎潟町", ideology: 1, dormant: true },
    ],
  },
  sengoku: {
    year: 1560, month: 5, title: "戦国時代", date: "1560年（永禄3年）5月",
    lead: "桶狭間の戦いの直前。織田・今川・武田・北条・長尾・三好・毛利…大名の家中は同盟でつながった武将たちの集まり。寝返り・下剋上・謀殺の百年が、武将ひとりひとりの家で動く。",
    // 武将・国衆ごとの勢力。大名家の家中は src/treaties.ts の同盟で表す。share/seeds/kuni は源平と同じ
    clans: [
      // ---- 尾張（織田家中） ----
      { id: "oda", ja: "織田信長", mon: ["Oda_emblem.svg", "Oda_emblem_(Black).svg"], capital: "23:清須市", ideology: 2, share: ["尾張"], seeds: ["23:稲沢市", "23:北名古屋市", "23:津島市", "23:愛西市", "23:一宮市"] },
      { id: "shibata", ja: "柴田勝家", mon: ["Japanese_Crest_futatu_Karigane.svg"], capital: "23:名古屋市", ideology: 1, share: ["尾張"], seeds: ["23:長久手市", "23:日進市", "23:尾張旭市"] },
      { id: "sakuma", ja: "佐久間信盛", mon: [], capital: "23:豊明市", ideology: 1, share: ["尾張"], seeds: ["23:東海市", "23:東郷町"] },
      { id: "hayashi", ja: "林秀貞（通勝）", mon: [], capital: "23:大治町", ideology: 1, share: ["尾張"], seeds: ["23:あま市", "23:蟹江町", "23:弥富市"] },
      { id: "inuyama", ja: "織田信清（犬山城）", mon: [], capital: "23:犬山市", ideology: 1, share: ["尾張"], seeds: ["23:江南市", "23:扶桑町", "23:大口町", "23:小牧市"] },
      { id: "mizuno", ja: "水野信元（緒川・刈谷）", mon: ["Japanese_Crest_Mizuno_Omodaka.svg"], capital: "23:東浦町", ideology: 1, share: ["尾張", "三河"], seeds: ["23:刈谷市", "23:大府市", "23:知多市", "23:高浜市"] },
      { id: "saji", ja: "佐治為興（知多の水軍）", mon: [], capital: "23:常滑市", ideology: 1, share: ["尾張"], seeds: ["23:美浜町", "23:南知多町", "23:武豊町", "23:半田市"] },
      // ---- 三河・遠江・駿河（今川家中） ----
      { id: "imagawa", ja: "今川義元・氏真", mon: ["Japanese_crest_Imagawa_Akadori.svg"], capital: "22:静岡市", ideology: 2, share: ["駿河", "遠江", "三河"], seeds: ["22:島田市", "22:藤枝市", "22:焼津市", "22:富士市", "22:富士宮市", "22:磐田市", "22:袋井市", "23:豊橋市", "23:田原市"] },
      { id: "matsudaira", ja: "松平元康（徳川家康）", mon: ["Japanese_crest_Tokugawa_Aoi.svg"], capital: "23:岡崎市", ideology: 2, share: ["三河"], seeds: ["23:安城市", "23:幸田町", "23:豊田市", "23:知立市"] },
      { id: "kira", ja: "吉良義昭（東条城）", mon: ["Futatsuhikiryo.svg"], capital: "23:西尾市", ideology: 1, share: ["三河"], seeds: ["23:碧南市"] },
      { id: "okudaira", ja: "奥平定能・信昌（作手）", mon: ["Japanese_Crest_Okudaira_Uchiwa.svg"], capital: "23:新城市", ideology: 1, share: ["三河"] },
      { id: "suganuma", ja: "菅沼一族（田峯・野田・長篠）", mon: [], capital: "23:設楽町", ideology: 1, share: ["三河"], seeds: ["23:東栄町", "23:豊根村"] },
      { id: "makino", ja: "牧野成定（牛久保）", mon: [], capital: "23:豊川市", ideology: 1, share: ["三河"], seeds: ["23:蒲郡市"] },
      { id: "ii", ja: "井伊直盛・直虎（井伊谷）", mon: ["Hikone_Tachibana_(No_background_and_black_color_drawing).svg"], capital: "22:浜松市", ideology: 1, share: ["遠江"], seeds: ["22:湖西市"] },
      { id: "asahina", ja: "朝比奈泰朝（掛川城）", mon: [], capital: "22:掛川市", ideology: 1, share: ["遠江"], seeds: ["22:菊川市", "22:御前崎市"] },
      { id: "kuzuyama", ja: "葛山氏元（駿東）", mon: [], capital: "22:裾野市", ideology: 1, share: ["駿河"], seeds: ["22:御殿場市", "22:小山町", "22:沼津市"] },
      // ---- 甲斐・信濃（武田家中） ----
      { id: "takeda", ja: "武田信玄・勝頼", mon: ["Japanese_Crest_Takeda_Hisi.svg", "Japanese_Crest_Takedabishi.svg"], capital: "19:甲府市", ideology: 2, share: ["甲斐", "信濃"], seeds: ["19:韮崎市", "19:甲斐市", "19:笛吹市", "19:山梨市", "19:北杜市", "20:諏訪市", "20:茅野市", "20:佐久市"] },
      { id: "anayama", ja: "穴山信君（梅雪・河内領）", mon: ["Japanese_Crest_wari_Hisi.svg"], capital: "19:身延町", ideology: 1, share: ["甲斐"], seeds: ["19:南部町", "19:富士川町", "19:市川三郷町"] },
      { id: "oyamada", ja: "小山田信茂（郡内）", mon: [], capital: "19:都留市", ideology: 1, share: ["甲斐"], seeds: ["19:大月市", "19:富士吉田市", "19:上野原市"] },
      { id: "sanada", ja: "真田幸綱・昌幸", mon: ["Rokumonsen.svg"], capital: "20:上田市", ideology: 1, share: ["信濃"], seeds: ["20:東御市"] },
      { id: "kiso", ja: "木曾義康・義昌", mon: ["Sasa_Rindo.svg"], capital: "20:木曽町", ideology: 1, share: ["信濃"], seeds: ["20:南木曽町", "20:木祖村", "20:上松町"] },
      { id: "kosaka", ja: "春日虎綱（高坂昌信・海津城）", mon: [], capital: "20:長野市", ideology: 1, share: ["信濃"], seeds: ["20:千曲市", "20:須坂市"] },
      { id: "baba", ja: "馬場信春（深志城）", mon: [], capital: "20:松本市", ideology: 1, share: ["信濃"], seeds: ["20:安曇野市", "20:塩尻市"] },
      { id: "akiyama", ja: "秋山虎繁（伊那・高遠）", mon: [], capital: "20:伊那市", ideology: 1, share: ["信濃"], seeds: ["20:飯田市", "20:駒ヶ根市"] },
      // ---- 関東（北条家中と関東の国衆） ----
      { id: "hojo", ja: "北条氏康・氏政", mon: ["Japanese_Crest_Houjou_Uroko.svg", "Japanese_Crest_mitu_Uroko.svg"], capital: "14:小田原市", ideology: 2, share: ["相模", "伊豆", "武蔵", "下総"], seeds: ["22:伊豆の国市", "22:三島市", "14:平塚市", "14:厚木市", "14:相模原市", "14:横浜市", "14:川崎市"] },
      { id: "tsunashige", ja: "北条綱成（玉縄城・地黄八幡）", mon: ["Japanese_Crest_mitu_Uroko.svg"], capital: "14:鎌倉市", ideology: 1, share: ["相模"], seeds: ["14:藤沢市", "14:茅ヶ崎市", "14:横須賀市"] },
      { id: "ujiteru", ja: "北条氏照（滝山城）", mon: [], capital: "13:八王子市", ideology: 1, share: ["武蔵"], seeds: ["13:青梅市", "13:日野市", "13:あきる野市"] },
      { id: "toyama-edo", ja: "遠山綱景（江戸城代）", mon: [], capital: "13:千代田区", ideology: 1, share: ["武蔵"], seeds: ["13:港区", "13:新宿区", "13:品川区", "13:世田谷区"] },
      { id: "ota", ja: "太田資正（岩付城）", mon: ["Japanese_crest_Oota_Kikyou.svg"], capital: "11:さいたま市", ideology: 1, share: ["武蔵"], seeds: ["11:上尾市", "11:蓮田市", "11:川口市"] },
      { id: "narita", ja: "成田長泰・氏長（忍城）", mon: [], capital: "11:行田市", ideology: 1, share: ["武蔵"], seeds: ["11:熊谷市", "11:鴻巣市", "11:羽生市"] },
      { id: "ueda", ja: "上田朝直（松山城）", mon: [], capital: "11:東松山市", ideology: 1, share: ["武蔵"], seeds: ["11:吉見町", "11:嵐山町"] },
      { id: "ujikuni", ja: "北条氏邦（藤田・鉢形城）", mon: [], capital: "11:寄居町", ideology: 1, share: ["武蔵"], seeds: ["11:秩父市", "11:深谷市", "11:本庄市"] },
      { id: "koga", ja: "古河公方（足利義氏）", mon: ["Ashikaga_mon.svg"], capital: "8:古河市", ideology: 0, share: ["下総"], seeds: ["12:野田市", "11:幸手市"] },
      { id: "chiba", ja: "千葉胤富（佐倉）", mon: ["Japanese_crest_Tsuki_ni_Hoshi.svg"], capital: "12:佐倉市", ideology: 1, share: ["下総"], seeds: ["12:千葉市", "12:成田市", "12:香取市", "12:銚子市", "12:八千代市"] },
      { id: "yuki", ja: "結城晴朝", mon: [], capital: "8:結城市", ideology: 1, share: ["下総", "常陸"], seeds: ["8:筑西市"] },
      { id: "satomi", ja: "里見義堯・義弘", mon: ["Futatsuhikiryo.svg"], capital: "12:君津市", ideology: 2, share: ["安房", "上総"], seeds: ["12:館山市", "12:南房総市", "12:富津市", "12:木更津市"] },
      { id: "masaki", ja: "正木時茂・憲時（大多喜）", mon: [], capital: "12:大多喜町", ideology: 1, share: ["上総", "安房"], seeds: ["12:勝浦市", "12:いすみ市", "12:鴨川市", "12:茂原市"] },
      { id: "nagano", ja: "長野業正・業盛（箕輪城）", mon: ["Japanese_Crest_Hioogi.svg"], capital: "10:高崎市", ideology: 1, share: ["上野"], seeds: ["10:安中市", "10:富岡市"] },
      { id: "yura", ja: "由良成繁（金山城）", mon: [], capital: "10:太田市", ideology: 1, share: ["上野"], seeds: ["10:桐生市", "10:みどり市", "10:館林市"] },
      { id: "shiroi", ja: "白井長尾憲景・厩橋", mon: [], capital: "10:渋川市", ideology: 1, share: ["上野"], seeds: ["10:前橋市", "10:伊勢崎市"] },
      { id: "numata", ja: "沼田顕泰（沼田城）", mon: [], capital: "10:沼田市", ideology: 1, share: ["上野"], seeds: ["10:みなかみ町", "10:片品村"] },
      { id: "utsunomiya", ja: "宇都宮広綱", mon: ["Japanese_Crest_mitu_Tomoe_1.svg"], capital: "9:宇都宮市", ideology: 1, share: ["下野"], seeds: ["9:真岡市", "9:さくら市"] },
      { id: "nasu", ja: "那須資胤", mon: ["Japanese_Crest_Ichimonji.svg"], capital: "9:那須烏山市", ideology: 1, share: ["下野"], seeds: ["9:大田原市", "9:那須塩原市", "9:那須町"] },
      { id: "oyama", ja: "小山秀綱（祇園城）", mon: [], capital: "9:小山市", ideology: 1, share: ["下野"], seeds: ["9:栃木市", "9:下野市"] },
      { id: "sano", ja: "佐野昌綱（唐沢山城）", mon: [], capital: "9:佐野市", ideology: 1, share: ["下野"], seeds: ["9:足利市"] },
      { id: "mibu", ja: "壬生綱房（鹿沼・壬生）", mon: [], capital: "9:鹿沼市", ideology: 1, share: ["下野"], seeds: ["9:日光市", "9:壬生町"] },
      { id: "satake", ja: "佐竹義昭・義重（鬼義重）", mon: ["Japanese_Crest_Hinomaru_Oogi.svg"], capital: "8:常陸太田市", ideology: 2, share: ["常陸"], seeds: ["8:日立市", "8:常陸大宮市", "8:那珂市", "8:大子町"] },
      { id: "edo-mito", ja: "江戸忠通（水戸城）", mon: [], capital: "8:水戸市", ideology: 1, share: ["常陸"], seeds: ["8:ひたちなか市", "8:笠間市", "8:大洗町"] },
      { id: "daijo", ja: "大掾貞国（府中）", mon: [], capital: "8:石岡市", ideology: 1, share: ["常陸"], seeds: ["8:鉾田市", "8:行方市", "8:鹿嶋市"] },
      { id: "oda-hitachi", ja: "小田氏治（常陸・小田城）", mon: [], capital: "8:つくば市", ideology: 1, share: ["常陸"], seeds: ["8:土浦市", "8:牛久市", "8:稲敷市"] },
      { id: "tagaya", ja: "多賀谷政経（下妻）", mon: [], capital: "8:下妻市", ideology: 1, share: ["常陸", "下総"], seeds: ["8:常総市", "8:八千代町"] },
      // ---- 奥羽 ----
      { id: "ashina", ja: "蘆名盛氏", mon: ["Japanese_Crest_mitu_Hikiryou.svg"], capital: "7:会津若松市", ideology: 2, kuni: [], take: (m) => m.pref === 7 && m.lon < 140.02 },
      { id: "shirakawa", ja: "白河結城晴綱", mon: [], capital: "7:白河市", ideology: 1, kuni: [], take: (m) => m.pref === 7 && m.lat <= 37.2 && m.lon < 140.6 },
      { id: "tamura", ja: "田村隆顕・清顕（三春）", mon: [], capital: "7:三春町", ideology: 1, kuni: [], take: (m) => m.pref === 7 && ["三春町", "田村市", "郡山市", "小野町"].includes(m.name) },
      { id: "nihonmatsu", ja: "二本松畠山義国（二本松）", mon: [], capital: "7:二本松市", ideology: 1, kuni: [], take: (m) => m.pref === 7 && ["二本松市", "本宮市", "大玉村"].includes(m.name) },
      { id: "iwaki", ja: "岩城重隆", mon: [], capital: "7:いわき市", ideology: 1, kuni: [], take: (m) => m.pref === 7 && m.lon >= 140.6 && m.lat < 37.55 },
      { id: "soma", ja: "相馬盛胤", mon: [], capital: "7:南相馬市", ideology: 1, kuni: [], take: (m) => m.pref === 7 && m.lon >= 140.6 },
      { id: "date", ja: "伊達晴宗・輝宗・政宗", mon: ["Japanese_Crest_Marunouti_ni_tate_mitu_Hiki.svg"], capital: "6:米沢市", ideology: 2, kuni: [],
        take: (m) => m.pref === 7 || (m.pref === 4 && m.lat < 38.3) || (m.pref === 6 && m.lat < 38.12) },
      { id: "mogami", ja: "最上義守・義光", mon: ["Japanese_Crest_soroi_Futatu_Hiki.svg"], capital: "6:山形市", ideology: 1, kuni: [], take: (m) => m.pref === 6 && !(m.lon < 139.95 && m.lat > 38.55) },
      { id: "daihoji", ja: "大宝寺義増（庄内）", mon: [], capital: "6:鶴岡市", ideology: 1, kuni: [], take: (m) => m.pref === 6 },
      { id: "osaki", ja: "大崎義直", mon: ["Futatsuhikiryo_sw.jpg"], capital: "4:大崎市", ideology: 1, kuni: [], take: (m) => m.pref === 4 && m.lon < 141.05 },
      { id: "kasai", ja: "葛西晴信", mon: [], capital: "4:登米市", ideology: 1, kuni: [], take: (m) => m.pref === 4 || (m.pref === 3 && m.lat <= 39.3) },
      { id: "kunohe", ja: "九戸政実", mon: ["Japanese_Crest_Nanbu_Turu.svg"], capital: "3:二戸市", ideology: 1, kuni: [], take: (m) => m.pref === 3 && ["二戸市", "九戸村", "軽米町", "一戸町"].includes(m.name) },
      { id: "nanbu", ja: "南部晴政・信直", mon: ["Japanese_Crest_Nanbu_Turu.svg"], capital: "2:三戸町", ideology: 2, kuni: [], take: (m) => m.pref === 2 || m.pref === 3 || (m.pref === 5 && m.kuni === "陸奥") },
      { id: "ando", ja: "安東愛季", mon: ["Chigai-taka-no-ha.svg"], capital: "5:能代市", ideology: 1, kuni: [], take: (m) => m.pref === 5 && m.lat > 39.6 },
      { id: "onodera", ja: "小野寺景道", mon: [], capital: "5:横手市", ideology: 1, kuni: [], take: (m) => m.pref === 5 },
      { id: "kakizaki", ja: "蠣崎季広", mon: ["Japanese_Crest_wari_Hisi.svg"], capital: "1:松前町", ideology: 1, kuni: [], take: (m) => m.pref === 1 && m.lat < 41.95 && m.lon < 140.95 },
      { id: "ezo", ja: "蝦夷（アイヌの人々）", mon: [], capital: "1:平取町", ideology: 1, kuni: ["蝦夷"] },
      // ---- 越後（長尾家中）・北陸 ----
      { id: "nagao", ja: "長尾景虎（上杉謙信）・景勝", mon: ["Japanese_Crest_Uesugi_Sasa.svg"], capital: "15:上越市", ideology: 2, share: ["越後"], seeds: ["15:糸魚川市", "15:妙高市", "15:新潟市", "15:三条市"],
        take: (m) => m.kuni === "信濃" && m.lat > 36.75 }, // 飯山城など北信濃は長尾方
      { id: "kitajo", ja: "北条高広（北条城・のち厩橋）", mon: [], capital: "15:柏崎市", ideology: 1, share: ["越後"], seeds: ["15:刈羽村", "15:出雲崎町"] },
      { id: "naoe", ja: "直江景綱・兼続（与板）", mon: ["Japanese_Crest_mitumori_Kikkou_ni_Mituba.svg"], capital: "15:長岡市", ideology: 1, share: ["越後"], seeds: ["15:見附市", "15:燕市"] },
      { id: "nagao-ueda", ja: "長尾政景（上田長尾・坂戸城）", mon: [], capital: "15:南魚沼市", ideology: 1, share: ["越後"], seeds: ["15:魚沼市", "15:湯沢町", "15:十日町市", "15:小千谷市"] },
      { id: "shibata-echigo", ja: "新発田長敦・重家", mon: [], capital: "15:新発田市", ideology: 1, share: ["越後"], seeds: ["15:阿賀野市", "15:聖籠町", "15:五泉市"] },
      { id: "honjo", ja: "本庄繁長（揚北衆）", mon: [], capital: "15:村上市", ideology: 1, share: ["越後"], seeds: ["15:関川村", "15:胎内市"] },
      { id: "honma", ja: "本間氏（佐渡）", mon: [], capital: "15:佐渡市", ideology: 1, kuni: ["佐渡"] },
      { id: "jinbo", ja: "神保長職（越中西部）", mon: [], capital: "16:富山市", ideology: 1, share: ["越中"], seeds: ["16:高岡市", "16:射水市", "16:氷見市"] },
      { id: "shiina", ja: "椎名康胤（松倉城・越中東部）", mon: [], capital: "16:魚津市", ideology: 1, share: ["越中"], seeds: ["16:黒部市", "16:滑川市", "16:上市町", "16:入善町"] },
      { id: "etchu-ikki", ja: "越中一向一揆（瑞泉寺・勝興寺）", mon: ["Japanese_crest_Sagari_Fuji.svg"], capital: "16:南砺市", ideology: 3, share: ["越中"], seeds: ["16:小矢部市", "16:砺波市"] },
      { id: "hatakeyama-noto", ja: "畠山義綱・義慶（能登・七尾城）", mon: ["Futatuhikiryou.jpg"], capital: "17:七尾市", ideology: 1, share: ["能登"], seeds: ["17:羽咋市", "17:中能登町"] },
      { id: "cho", ja: "長続連（穴水城）", mon: [], capital: "17:穴水町", ideology: 1, share: ["能登"], seeds: ["17:輪島市", "17:能登町", "17:珠洲市"] },
      { id: "kaga-ikki", ja: "加賀一向一揆（尾山御坊）", mon: ["Japanese_crest_Sagari_Fuji.svg"], capital: "17:金沢市", ideology: 3, kuni: ["加賀"] },
      { id: "asakura", ja: "朝倉義景", mon: ["Japanese_Crest_mitumori_mokkou.svg"], capital: "18:福井市", ideology: 2, share: ["越前"], seeds: ["18:坂井市", "18:あわら市", "18:永平寺町"] },
      { id: "asakura-kagetake", ja: "朝倉景鏡（大野郡司）", mon: ["Japanese_Crest_mitumori_mokkou.svg"], capital: "18:大野市", ideology: 1, share: ["越前"], seeds: ["18:勝山市"] },
      { id: "maeba", ja: "前波吉継（桂田長俊）", mon: [], capital: "18:越前市", ideology: 1, share: ["越前"], seeds: ["18:鯖江市", "18:越前町", "18:南越前町", "18:敦賀市"] },
      { id: "wakasa-takeda", ja: "武田義統・元明（若狭）", mon: ["Maru_ni_Takedabishi.svg"], capital: "18:小浜市", ideology: 1, share: ["若狭"], seeds: ["18:おおい町", "18:高浜町"] },
      { id: "awaya", ja: "粟屋勝久（国吉城）", mon: [], capital: "18:美浜町", ideology: 1, share: ["若狭"], seeds: ["18:若狭町"] },
      // ---- 美濃・飛騨（斎藤家中） ----
      { id: "saito", ja: "斎藤義龍・龍興", mon: ["Japanese_Crest_Nito_Tatsunami.svg"], capital: "21:岐阜市", ideology: 2, share: ["美濃"], seeds: ["21:各務原市", "21:関市", "21:美濃加茂市", "21:羽島市", "21:山県市"] },
      { id: "ujiie", ja: "氏家卜全（大垣城・西美濃三人衆）", mon: [], capital: "21:大垣市", ideology: 1, share: ["美濃"], seeds: ["21:海津市", "21:養老町"] },
      { id: "inaba", ja: "稲葉良通（一鉄・西美濃三人衆）", mon: [], capital: "21:揖斐川町", ideology: 1, share: ["美濃"], seeds: ["21:池田町", "21:大野町"] },
      { id: "ando-mino", ja: "安藤守就（北方城・西美濃三人衆）", mon: [], capital: "21:北方町", ideology: 1, share: ["美濃"], seeds: ["21:本巣市", "21:瑞穂市"] },
      { id: "takenaka", ja: "竹中重治（半兵衛・菩提山城）", mon: [], capital: "21:垂井町", ideology: 1, share: ["美濃"], seeds: ["21:関ケ原町"] },
      { id: "endo", ja: "遠藤盛数・慶隆（郡上八幡）", mon: [], capital: "21:郡上市", ideology: 1, share: ["美濃"] },
      { id: "toyama", ja: "遠山景任（岩村城）", mon: [], capital: "21:恵那市", ideology: 1, share: ["美濃"], seeds: ["21:中津川市", "21:瑞浪市"] },
      { id: "anegakoji", ja: "三木良頼・自綱（姉小路）", mon: [], capital: "21:下呂市", ideology: 1, share: ["飛騨"], seeds: ["21:高山市"] },
      { id: "ema", ja: "江馬輝盛（高原郷）", mon: [], capital: "21:飛騨市", ideology: 1, share: ["飛騨"] },
      // ---- 近江 ----
      { id: "azai", ja: "浅井賢政（長政）", mon: ["Japanese_Crest_mitumori_Kikkou_ni_Hanabishi.svg", "Japanese_Crest_Maru_ni_mitumori_Kikkou_ni_Hanabishi.svg"], capital: "25:長浜市", ideology: 2, share: ["近江"], seeds: ["25:米原市"] },
      { id: "isono", ja: "磯野員昌（佐和山城）", mon: [], capital: "25:彦根市", ideology: 1, share: ["近江"], seeds: ["25:多賀町", "25:豊郷町"] },
      { id: "rokkaku", ja: "六角義賢（承禎）・義治", mon: ["Sumitate_yotu_Meyui(No_background_and_Black_color_drawing).svg", "Japanese_crest_Yotumeyui.svg"], capital: "25:近江八幡市", ideology: 2, share: ["近江"], seeds: ["25:東近江市", "25:野洲市", "25:守山市", "25:草津市", "25:栗東市", "25:愛荘町"] },
      { id: "gamo", ja: "蒲生賢秀・氏郷（日野）", mon: [], capital: "25:日野町", ideology: 1, share: ["近江"], seeds: ["25:竜王町"] },
      { id: "koka", ja: "甲賀郡中惣（甲賀衆）", mon: [], capital: "25:甲賀市", ideology: 3, share: ["近江"], seeds: ["25:湖南市"] },
      { id: "kutsuki", ja: "朽木元綱（朽木谷）", mon: [], capital: "25:高島市", ideology: 1, share: ["近江"] },
      { id: "enryakuji", ja: "延暦寺（比叡山）", mon: [], capital: "25:大津市", ideology: 3, share: ["近江"] },
      // ---- 畿内（三好家中と将軍） ----
      { id: "ashikaga", ja: "室町幕府（将軍足利義輝・義昭）", mon: ["Ashikaga_mon.svg"], capital: "26:京都市", ideology: 0, share: ["山城"] },
      { id: "miyoshi", ja: "三好長慶・義継", mon: ["Japanese_crest_Sanngai_Hisi_ni_itutu_Kuginuki.svg"], capital: "27:四條畷市", ideology: 2, share: ["摂津", "河内", "山城"], seeds: ["27:大東市", "27:高槻市", "27:茨木市", "27:枚方市", "27:寝屋川市", "27:東大阪市", "26:宇治市", "26:八幡市"] },
      { id: "sanninshu", ja: "三好三人衆（三好長逸・政康・岩成友通）", mon: ["Japanese_crest_Sanngai_Hisi_ni_itutu_Kuginuki.svg"], capital: "26:長岡京市", ideology: 1, share: ["山城", "摂津"], seeds: ["26:向日市", "26:大山崎町", "27:吹田市", "27:大阪市"] },
      { id: "matsunaga", ja: "松永久秀", mon: ["Matsunaga_Family_Crest_(Tsuta-Mon).jpg"], capital: "29:平群町", ideology: 1, share: ["大和"], seeds: ["29:奈良市", "29:生駒市", "29:斑鳩町"] },
      { id: "sogo", ja: "十河一存（鬼十河・岸和田城）", mon: [], capital: "27:岸和田市", ideology: 1, share: ["和泉"], seeds: ["27:貝塚市", "27:泉佐野市", "27:和泉市"] },
      { id: "sakai", ja: "堺の会合衆", mon: [], capital: "27:堺市", ideology: 3, share: ["和泉"] },
      { id: "awa-miyoshi", ja: "三好実休（勝瑞城・阿波）", mon: ["Japanese_crest_Sanngai_Hisi_ni_itutu_Kuginuki.svg"], capital: "36:藍住町", ideology: 1, kuni: ["阿波"], share: ["讃岐"], seeds: ["37:高松市", "37:さぬき市", "37:東かがわ市"] },
      { id: "kagawa", ja: "香川之景（天霧城・西讃岐）", mon: [], capital: "37:善通寺市", ideology: 1, share: ["讃岐"], seeds: ["37:丸亀市", "37:多度津町", "37:観音寺市", "37:三豊市"] },
      { id: "awaji", ja: "安宅冬康（淡路水軍）", mon: [], capital: "28:洲本市", ideology: 1, kuni: ["淡路"] },
      { id: "ikeda-settsu", ja: "池田勝正（摂津池田城）", mon: [], capital: "27:池田市", ideology: 1, share: ["摂津"], seeds: ["27:豊中市", "27:箕面市", "28:伊丹市", "28:川西市", "28:宝塚市"] },
      { id: "naito", ja: "内藤宗勝（松永長頼・八木城）", mon: [], capital: "26:南丹市", ideology: 1, share: ["丹波"], seeds: ["26:亀岡市", "26:京丹波町"] },
      { id: "hatano", ja: "波多野秀治（八上城）", mon: [], capital: "28:丹波篠山市", ideology: 1, share: ["丹波"] },
      { id: "akai", ja: "赤井直正（悪右衛門・黒井城）", mon: [], capital: "28:丹波市", ideology: 1, share: ["丹波"], seeds: ["26:福知山市", "26:綾部市"] },
      { id: "isshiki", ja: "一色義道（丹後）", mon: ["Isshiki_(No_background_and_Black_color_drawing).svg"], capital: "26:宮津市", ideology: 1, kuni: ["丹後"] },
      { id: "hatakeyama", ja: "畠山高政・秋高（河内高屋城）", mon: ["Japanese_Crest_Marunouti_ni_Futatu_Hiki.svg"], capital: "27:羽曳野市", ideology: 1, share: ["河内", "紀伊"], seeds: ["27:富田林市", "27:河内長野市", "27:八尾市", "30:有田市"] },
      { id: "tsutsui", ja: "筒井順慶", mon: ["Japanese_crest_Umebachi.svg"], capital: "29:大和郡山市", ideology: 1, share: ["大和"], seeds: ["29:天理市", "29:橿原市", "29:桜井市", "29:宇陀市", "29:五條市"] },
      { id: "saika", ja: "雑賀衆（鈴木孫一・土橋）", mon: [], capital: "30:和歌山市", ideology: 3, share: ["紀伊"], seeds: ["30:海南市"] },
      { id: "negoro", ja: "根来衆（根来寺）", mon: [], capital: "30:岩出市", ideology: 3, share: ["紀伊"], seeds: ["30:紀の川市"] },
      { id: "koya", ja: "高野山（金剛峯寺）", mon: ["Japanese_Crest_GosannKiri.svg"], capital: "30:高野町", ideology: 3, share: ["紀伊"], seeds: ["30:橋本市", "30:かつらぎ町"] },
      { id: "horiuchi", ja: "堀内氏善（熊野・新宮）", mon: [], capital: "30:新宮市", ideology: 1, share: ["紀伊"], seeds: ["30:田辺市", "30:那智勝浦町", "24:熊野市", "24:尾鷲市"] },
      // ---- 伊勢・伊賀・志摩 ----
      { id: "kitabatake", ja: "北畠具教（南伊勢・大河内城）", mon: ["Sasa_Rindo.svg"], capital: "24:松阪市", ideology: 1, share: ["伊勢", "志摩"], seeds: ["24:伊勢市", "24:多気町", "24:鳥羽市", "24:志摩市"] },
      { id: "nagano-ise", ja: "長野具藤（工藤一族・中伊勢）", mon: [], capital: "24:津市", ideology: 1, share: ["伊勢"] },
      { id: "kanbe", ja: "神戸具盛・関盛信（北伊勢）", mon: [], capital: "24:鈴鹿市", ideology: 1, share: ["伊勢"], seeds: ["24:亀山市", "24:四日市市"] },
      { id: "nagashima", ja: "長島願証寺（長島一向一揆）", mon: ["Japanese_crest_Sagari_Fuji.svg"], capital: "24:桑名市", ideology: 3, share: ["伊勢"], seeds: ["24:木曽岬町", "24:いなべ市"] },
      { id: "iga", ja: "伊賀惣国一揆", mon: [], capital: "24:伊賀市", ideology: 3, kuni: ["伊賀"] },
      { id: "honganji", ja: "本願寺（顕如・石山本願寺）", mon: ["Japanese_crest_Sagari_Fuji.svg"], capital: "27:大阪市", ideology: 3, share: ["摂津"] },
      // ---- 播磨・但馬・因幡・備前・美作・備中 ----
      { id: "yamana", ja: "山名祐豊・豊国", mon: ["Japanese_Crest_GosannKiri.svg"], capital: "28:豊岡市", ideology: 1, kuni: ["但馬", "因幡"] },
      { id: "akamatsu", ja: "赤松義祐・政秀（置塩・龍野）", mon: ["Hidari_mitsu_tomoe.jpg"], capital: "28:たつの市", ideology: 1, share: ["播磨"], seeds: ["28:宍粟市", "28:相生市", "28:赤穂市"] },
      { id: "kodera", ja: "小寺政職・黒田孝高（御着・姫路）", mon: ["Japanese_Crest_Kuroda_Fuji_tomoe.svg"], capital: "28:姫路市", ideology: 1, share: ["播磨"], seeds: ["28:高砂市", "28:福崎町"] },
      { id: "bessho", ja: "別所安治・長治（三木城）", mon: [], capital: "28:三木市", ideology: 1, share: ["播磨"], seeds: ["28:小野市", "28:加東市", "28:西脇市", "28:加古川市", "28:明石市"] },
      { id: "urakami", ja: "浦上宗景（天神山城）", mon: [], capital: "33:和気町", ideology: 1, share: ["備前", "美作"], seeds: ["33:備前市", "33:赤磐市", "33:津山市", "33:美作市"] },
      { id: "ukita", ja: "宇喜多直家・秀家", mon: ["Japanese_Crest_ken_Katabami.svg"], capital: "33:岡山市", ideology: 1, share: ["備前"], seeds: ["33:瀬戸内市", "33:玉野市"] },
      { id: "mimura", ja: "三村家親・元親", mon: [], capital: "33:高梁市", ideology: 1, kuni: ["備中"] },
      // ---- 山陰・山陽（尼子・毛利） ----
      { id: "amago", ja: "尼子晴久・義久", mon: ["Nanatsuwari-hira-yotsume.svg"], capital: "32:安来市", ideology: 2, kuni: ["出雲", "隠岐"], share: ["伯耆", "石見"], seeds: ["31:米子市", "31:大山町", "32:大田市"] },
      { id: "nanjo", ja: "南条宗勝・元続（羽衣石城）", mon: [], capital: "31:湯梨浜町", ideology: 1, share: ["伯耆"], seeds: ["31:倉吉市", "31:三朝町"] },
      { id: "masuda", ja: "益田藤兼（石見）", mon: ["Japanese_Crest_Maru_ni_Agari_Fuji.svg"], capital: "32:益田市", ideology: 1, share: ["石見"], seeds: ["32:浜田市"] },
      { id: "yoshimi", ja: "吉見正頼（津和野）", mon: [], capital: "32:津和野町", ideology: 1, share: ["石見"], seeds: ["32:吉賀町"] },
      { id: "mori", ja: "毛利元就・輝元", mon: ["Japanese_Crest_Nagato_mitu_Hosi.svg"], capital: "34:安芸高田市", ideology: 2, kuni: ["周防", "長門"], share: ["安芸", "備後"], seeds: ["34:広島市", "34:東広島市", "34:三次市", "34:庄原市", "34:府中市", "34:福山市", "34:廿日市市"] },
      { id: "kikkawa", ja: "吉川元春・元長", mon: ["Japanese_Crest_Maru_ni_mitu_Hiki.svg"], capital: "34:北広島町", ideology: 1, share: ["安芸"], seeds: ["34:安芸太田町"] },
      { id: "kobayakawa", ja: "小早川隆景・秀秋", mon: ["Hidari_mitsu_tomoe.jpg"], capital: "34:三原市", ideology: 1, share: ["安芸", "備後"], seeds: ["34:竹原市", "34:尾道市", "34:呉市"] },
      { id: "murakami", ja: "村上武吉（能島村上水軍）", mon: [], capital: "38:今治市", ideology: 1, share: ["伊予"], seeds: ["38:上島町"] },
      // ---- 四国 ----
      { id: "kono", ja: "河野通宣・通直", mon: ["折敷に縮三文字.svg"], capital: "38:松山市", ideology: 1, kuni: ["伊予"] },
      { id: "utsunomiya-iyo", ja: "宇都宮豊綱（大洲）", mon: [], capital: "38:大洲市", ideology: 1, share: ["伊予"], seeds: ["38:内子町"] },
      { id: "saionji", ja: "西園寺公広", mon: ["Japanese_Crest_mitu_Tomoe_Old_design.svg"], capital: "38:西予市", ideology: 0, kuni: [], take: (m) => m.kuni === "伊予" && m.lat < 33.45 },
      { id: "motoyama", ja: "本山茂辰（朝倉城）", mon: [], capital: "39:本山町", ideology: 1, kuni: [], take: (m) => m.kuni === "土佐" && ["本山町", "大豊町", "土佐町", "大川村", "高知市", "いの町", "仁淀川町"].includes(m.name) },
      { id: "chosokabe", ja: "長宗我部国親・元親", mon: ["Nanatsukatabami.svg", "Chosokabe_mon.svg"], capital: "39:南国市", ideology: 2, kuni: [],
        take: (m) => m.kuni === "土佐" && m.lon >= 133.35 && m.lon <= 133.8 },
      { id: "ichijo", ja: "一条兼定（土佐一条）", mon: ["Japanese_Crest_Maru_ni_Sagari_Fuji.svg"], capital: "39:四万十市", ideology: 0, kuni: [], take: (m) => m.kuni === "土佐" && m.lon < 133.35 },
      { id: "aki", ja: "安芸国虎", mon: [], capital: "39:安芸市", ideology: 1, kuni: ["土佐"] },
      // ---- 九州 ----
      { id: "otomo", ja: "大友義鎮（宗麟）", mon: ["Japanese_Crest_daki_Gyouyou.svg"], capital: "44:大分市", ideology: 2, kuni: ["豊後"], share: ["豊前", "筑後", "筑前", "肥後"], seeds: ["44:臼杵市", "44:宇佐市", "44:中津市", "40:久留米市", "40:福岡市", "43:熊本市"] },
      { id: "bekki", ja: "戸次鑑連（立花道雪）", mon: ["Gion_Mamori.svg"], capital: "44:豊後大野市", ideology: 1, share: ["豊後"], seeds: ["44:竹田市"] },
      { id: "tachibana", ja: "立花鑑載（立花山城）", mon: [], capital: "40:新宮町", ideology: 1, share: ["筑前"], seeds: ["40:古賀市", "40:福津市", "40:久山町"] },
      { id: "takahashi", ja: "高橋鑑種・紹運（宝満・岩屋城）", mon: [], capital: "40:太宰府市", ideology: 1, share: ["筑前"], seeds: ["40:筑紫野市", "40:大野城市"] },
      { id: "akizuki", ja: "秋月種実（古処山城）", mon: ["Nadeshiko_inverted.png"], capital: "40:朝倉市", ideology: 1, share: ["筑前"], seeds: ["40:筑前町", "40:嘉麻市"] },
      { id: "munakata", ja: "宗像氏貞（宗像大宮司）", mon: [], capital: "40:宗像市", ideology: 3, share: ["筑前"], seeds: ["40:岡垣町"] },
      { id: "kamachi", ja: "蒲池鑑盛（柳川城）", mon: [], capital: "40:柳川市", ideology: 1, share: ["筑後"], seeds: ["40:大川市", "40:みやま市"] },
      { id: "aso", ja: "阿蘇惟将・甲斐宗運", mon: ["Chigai-taka-no-ha.svg"], capital: "43:阿蘇市", ideology: 3, share: ["肥後"], seeds: ["43:御船町", "43:南阿蘇村", "43:高森町"] },
      { id: "kumabe", ja: "隈部親永（隈府）", mon: [], capital: "43:山鹿市", ideology: 1, share: ["肥後"], seeds: ["43:菊池市", "43:和水町"] },
      { id: "sagara", ja: "相良義陽", mon: ["Japanese_crest_Sagara_Umebachi.svg"], capital: "43:人吉市", ideology: 1, kuni: ["肥後"] },
      { id: "ryuzoji", ja: "龍造寺隆信（肥前の熊）", mon: ["Japanese_Crest_Kawarijuunihiashi.svg"], capital: "41:佐賀市", ideology: 2, kuni: [], take: (m) => m.pref === 41 && m.lon >= 130.05 },
      { id: "matsura", ja: "松浦隆信（平戸）", mon: ["Japanese_Crest_Matsura_mitu_Hosi.svg"], capital: "42:平戸市", ideology: 1, kuni: ["壱岐"],
        take: (m) => m.kuni === "肥前" && ((m.pref === 42 && m.lat > 33.1 && m.lon < 129.9) || (m.pref === 41 && m.lat > 33.3)) },
      { id: "omura", ja: "大村純忠（キリシタン大名）", mon: [], capital: "42:大村市", ideology: 1, share: ["肥前"], seeds: ["42:長崎市", "42:時津町", "42:東彼杵町"] },
      { id: "arima", ja: "有馬晴純・晴信", mon: ["Japanese_Crest_Karahana.svg"], capital: "42:南島原市", ideology: 1, kuni: ["肥前"] },
      { id: "so", ja: "宗義調（対馬）", mon: ["Maruni_sumitate_yotsume.svg"], capital: "42:対馬市", ideology: 1, kuni: ["対馬"] },
      { id: "shimazu", ja: "島津貴久・義久", mon: ["Japanese_Crest_Simazu_Jyumonnji.svg"], capital: "46:鹿児島市", ideology: 2, kuni: ["薩摩", "大隅"],
        take: (m) => m.pref === 45 && m.lat < 31.85 && m.lon < 131.2 }, // 都城の北郷氏は島津の一門
      { id: "kimotsuki", ja: "肝付兼続（高山城）", mon: [], capital: "46:肝付町", ideology: 1, share: ["大隅"], seeds: ["46:鹿屋市", "46:志布志市", "46:東串良町"] },
      { id: "ito", ja: "伊東義祐", mon: ["Japanese_Crest_Iori_ni_Mokkou.svg"], capital: "45:西都市", ideology: 1, kuni: ["日向"] },
      { id: "ryukyu", ja: "琉球王国（尚元）", mon: ["Hidari_mitsu_tomoe.jpg"], capital: "47:那覇市", ideology: 0, kuni: ["琉球"] },
      // ---- のちに台頭する人々（開始時は領地なし。src/history-sengoku.ts の出来事で現れる） ----
      { id: "hashiba", ja: "木下藤吉郎（羽柴秀吉）", mon: ["Go-shichi_no_kiri_crest.svg"], capital: "25:長浜市", ideology: 1, dormant: true },
      { id: "akechi", ja: "明智光秀", mon: ["Japanese_crest_Kikyou.svg"], capital: "25:大津市", ideology: 1, dormant: true },
      { id: "niwa", ja: "丹羽長秀（佐和山城）", mon: ["Mon_Niwa.svg"], capital: "25:彦根市", ideology: 1, dormant: true },
      { id: "takigawa", ja: "滝川一益", mon: ["Japanese_Crest_Maru_ni_tate_Mokkou.svg"], capital: "24:桑名市", ideology: 1, dormant: true },
      { id: "maeda", ja: "前田利家", mon: ["Kamon_Maeda.jpg"], capital: "18:越前市", ideology: 1, dormant: true },
      { id: "hosokawa", ja: "細川藤孝（幽斎）・忠興", mon: ["Japanese_Crest_Hosokawa_Kuyou.svg"], capital: "26:長岡京市", ideology: 1, dormant: true },
      { id: "araki", ja: "荒木村重（有岡城）", mon: [], capital: "28:伊丹市", ideology: 1, dormant: true },
      { id: "kuki", ja: "九鬼嘉隆（九鬼水軍）", mon: ["Janome_shichiyo.svg"], capital: "24:鳥羽市", ideology: 1, dormant: true },
      { id: "amago-saiko", ja: "尼子勝久・山中幸盛（尼子再興軍）", mon: ["Nanatsuwari-hira-yotsume.svg"], capital: "32:松江市", ideology: 1, dormant: true },
      { id: "oura", ja: "大浦（津軽）為信", mon: ["Kamon_Tsugaru.jpg"], capital: "2:弘前市", ideology: 1, dormant: true },
      { id: "yoshihiro", ja: "島津義弘（飯野城）", mon: ["Japanese_Crest_Simazu_Jyumonnji.svg"], capital: "45:えびの市", ideology: 1, dormant: true },
      { id: "ishida", ja: "石田三成（佐和山城）", mon: ["Japanese_Crest_Daiichi_Daiman_Daikichi.svg"], capital: "25:彦根市", ideology: 1, dormant: true },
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


// 家紋の索引に無い家の紋。史料で伝わる紋か、無ければ一族・系統の紋（*印。ゲーム内では「系統の紋」と注記）。
// 名前は索引のファイル名か、Japanese_Crest_/Japanese_crest_ を除いた短い名前。char は丸に一字の紋（村上水軍の「丸に上」）
const MON_FILL = {
  genpei: {
    doi: "*Hidari_mitsu_tomoe.jpg", oba: "*mitu_Tomoe_2", kajiwara: "Maru_ni_Yahazu", hatano: "*Maru_ni_chigai_Takanoha", shibuya: "*Hana_Hisi",
    hatakeyama: "Komonmurago", kawagoe: "*mitu_Tomoe_1", edo: "*Gokanimitsudomoe", toshima: "*Kuze_Takanoha", inage: "*onaga_mitu_Tomoe",
    yokoyama: "*Igeta", hiki: "*Sankou", adachi: "*Kiku_ni_Ichimonnji", kumagai: "*Yamauchi_Ichimonji", kazusa: "*Tsuki_ni_Hoshi(Black_background)",
    chida: "*Maru_ni_Sagari_Fuji", shimokobe: "*Futatsudomoe_1", anzai: "*Mitu_Kouhone", shida: "*Kumai_Sasa", taki: "*maru_ni_mitumori_migi_mitu_Tomoe",
    hatta: "Maru_ni_Suhama", oyama: "Hidarifutatsudomoe_1", "ashikaga-toshitsuna": "*Maru_ni_Hidari_Mannji", takayama: "*Kisenikari",
    yamada: "*Kajuuji_Sasa", yukiie: "*Rindou1", suruga: "*Tachibana", suga: "*Nesasa", murayama: "*Murayama_katabami", kasahara: "*Maru_ni_Katabami",
    hiraga: "*Maru_ni_Kumai_Sasa", jo: "*mukai_Chou", miyazaki: "*Kyokkou", togashi: "*Shichiyoumon_rev", "ise-heishi": "*Bizenn_Chou",
    enryakuji: "*Kagejyuuyonngiku", tada: "*Maru_ni_Rindo", ishikawa: "*Kituki_Sasa", kumano: "Emblem_of_Sounomi-Agataniimasu-Jinja_(Mitsugarasu,_Nara).jpg",
    yuasa: "*Hon_moji", seno: "*Kikko_ni_Hana_Hisi", saeki: "mitumori_Kikkou_ni_Hanabishi", taguchi: "*Matukawa_Hisi", mareyoshi: "*Sinosasa",
    hasuike: "*Saiwai_Hisi", harada: "*mitu_Isi", yamaga: "*Mitu_Hosi", usa: "*Coa_Illustration_Elements_Mitsutomoe.svg", ogata: "*Jyanome_Kuyou",
    satsuma: "*Yasudaousunagashi", ryukyu: "Hidari_mitsu_tomoe.jpg", okawa: "*Coa_Illustration_Tomoe_1.svg", ezo: { draw: "moreu" },
  },
  sengoku: {
    sakuma: "Marunouchi_ni_mitu_Hiki", hayashi: "*Kusi_Matu", inuyama: "Mokkou", saji: "*Nakatu_Uchiwa", suganuma: "*Maru_ni_Tuta",
    makino: "Maru_ni_mitu_Kasiwa(White_background)", asahina: "*Arima_Mokkou", kuzuyama: "*Waremokou_ni_Suzume", oyamada: "*kasane_sanngai_Hisi",
    kosaka: "*Hana_Hisi", baba: "*Kumisujikai", akiyama: "*Matu_Kasa_Hishi", ujiteru: "hitotu_Uroko", "toyama-edo": "*Kuji_ni_futatu_Hikiryu",
    narita: "*Wakebe_mitu_Hiki", ueda: "*Yottsuishi_rev", ujikuni: "Mitsu_Uroko_inverted.jpg", yuki: "Hidarifutatsudomoe_1", masaki: "*Mitu_Kouhone",
    yura: "Nitta_hitotu_Hiki", shiroi: "*Jyanome_Kuyou", numata: "*Dakibotan", oyama: "Futatsudomoe_1", sano: "*Maru_ni_Hidari_Mannji",
    mibu: "*Kisenikari", "edo-mito": "*Gokanimitsudomoe", daijo: "*maru_ni_mitumori_migi_mitu_Tomoe", "oda-hitachi": "Ken_Suhama", tagaya: "*Kumai_Sasa",
    shirakawa: "*Coa_Illustration_Tomoe_2.svg", tamura: "*Tachi_Omodaka", nihonmatsu: "*Marunouti_ni_Futatu_Hiki", iwaki: "*Daki_hana_Gyouyou",
    soma: "*kaku_Kuyoh", daihoji: "*daki_Myouga", kasai: "Maru_ni_mitu_Kasiwa(White_background)", onodera: "*Hana_Wachigai", ezo: { draw: "moreu" },
    kitajo: "*Mitu_Hosi", "nagao-ueda": "*Uesugi_Sasa_of_Kenmonshokamon", "shibata-echigo": "*Kikko_ni_Hana_Hisi", honjo: "*mitu_Yama",
    honma: "*Toyamakujisujikai", jinbo: "*kuichigai_nanatu_Hiki", shiina: "*Nesasa", cho: "*Seimei_Kikyou", maeba: "*Tou_uchiwa", awaya: "*Rindou1",
    ujiie: "*Sakasa_Mitsu_Dainoji", inaba: "*折敷に縮三文字.svg", "ando-mino": "*Kagome", takenaka: "*Maru_ni_Kumai_Sasa", endo: "*Gennji_kuruma",
    toyama: "*Igeta", anegakoji: "*Kiku_ni_Ichimonnji", ema: "*Futaba_Aoi", isono: "*Futo_Igeta_ni_Hana_Hisi", gamo: "Mukaituru", koka: "*Hira_Izutu",
    kutsuki: "*Horio_meyui", enryakuji: "*Kagejyuuyonngiku", sogo: "*sanngai_bisi_ni_itutukuginuki", sakai: "*Eirakusenn", kagawa: "*Tahiaoi",
    awaji: "*Mitu_Kouhone", "ikeda-settsu": "*Bizenn_Chou", naito: "*Maru_ni_Tuta", hatano: "*Kuji_ni_futatu_Hikiryu", akai: "*Yanada_Tachi_Samizu_Aoi",
    saika: "Emblem_of_Sounomi-Agataniimasu-Jinja_(Mitsugarasu,_Nara).jpg", negoro: "*Kiritakeyahazujuji", horiuchi: "*Ume", "nagano-ise": "*Gosann_Oni_Kiri",
    kanbe: "*Hon_moji", iga: "*mutu_Suisha", bessho: "*Arima_Tomoe", urakami: "*Kenumebachi", mimura: "*mitu_Isi", nanjo: "Nanjo_Yugao",
    yoshimi: "*Hanayagizakura", murakami: { char: "上" }, "utsunomiya-iyo": "*mitu_Tomoe_1", motoyama: "*Koku_Mochi", aki: "*Tosa_kasiwa",
    tachibana: "Tachibana_Mamori", takahashi: "*kage_Daki_Gyouyou", munakata: "*Sagara_Ka", kamachi: "*Oboroduki", kumabe: "*Kuze_Takanoha",
    omura: "*Hana_Kurusu", kimotsuki: "*Tsuki_ni_Hoshi(Black_background)", araki: "*Maru_ni_Gosan_Kiri",
  },
};
// 短い名前 → 索引のファイル名
function resolveMon(short) {
  if (!INDEX) return short;
  for (const f of [short, ...["Japanese_Crest_", "Japanese_crest_"].flatMap((p) => [".svg", ".png", ".jpg", ".gif"].map((e) => p + short + e))]) if (INDEX.has(f)) return f;
  throw new Error(`家紋が索引に無い: ${short}`);
}

// 家紋が見つからない勢力の旗印（架空）：白地に名前の一字
function generatedMon(clan, spec = {}) {
  if (spec.draw === "moreu") {
    // アイヌ文様（モレウ＝渦巻き）。家紋ではなく、樺太・北海道の衣装に縫われる文様
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20" width="300" height="200"><rect width="30" height="20" fill="#1f2b4a"/><g fill="none" stroke="#f3efe2" stroke-width="1.3" stroke-linecap="round"><path d="M15 10 m-1 0 a1 1 0 1 1 2 0 a2.2 2.2 0 1 1 -4.4 0 a3.6 3.6 0 1 1 7.2 0 a5 5 0 0 1 -5 5 h-6"/><path d="M15 10 m1 0 a1 1 0 1 1 -2 0 a2.2 2.2 0 1 1 4.4 0 a3.6 3.6 0 1 1 -7.2 0 a5 5 0 0 1 5 -5 h6"/><path d="M2 3 h4 l2 2 M28 17 h-4 l-2 -2 M2 17 h4 M28 3 h-4"/></g><g fill="#b3202a"><path d="M3 5.5 l1.5 1.5 l-1.5 1.5 z M27 14.5 l-1.5 -1.5 l1.5 -1.5 z"/></g></svg>\n`;
  }
  const ch = spec.char ?? clan.ja.replace(/[（(].*$/, "").replace(/^(室町幕府|琉球王国)/, "").charAt(0);
  const color = spec.char ? "#1d1d1d" : ["#1d1d1d", "#7a1f1f", "#1f3d6b", "#2f4f2f"][parseInt(crypto.createHash("sha1").update(clan.id).digest("hex").slice(0, 2), 16) % 4];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20" width="300" height="200"><rect width="30" height="20" fill="#f3efe2"/><circle cx="15" cy="10" r="7.6" fill="none" stroke="${color}" stroke-width="${spec.char ? 1.6 : 1.1}"/><text x="15" y="13.4" font-size="9.5" text-anchor="middle" fill="${color}" font-family="serif" font-weight="700">${ch}</text></svg>\n`;
}

async function monFor(clan, credits, stageId) {
  fs.mkdirSync("public/flags/kamon", { recursive: true });
  const fill = clan.mon.length ? null : MON_FILL[stageId]?.[clan.id];
  if (fill && typeof fill === "object") {
    const out = `flags/kamon/gen-${clan.id}.svg`;
    fs.writeFileSync(path.join("public", out), generatedMon(clan, fill));
    credits[out] = { source: fill.char ? `丸に「${fill.char}」の字（このゲームで描いたもの）` : "アイヌ文様（モレウ）をもとにこのゲームで描いたもの", file: "", page: "", license: "CC0" };
    return out;
  }
  const lineage = typeof fill === "string" && fill.startsWith("*");
  const list = fill ? [resolveMon(fill.replace(/^\*/, ""))] : clan.mon;
  for (const c of list) {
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
    credits[out] = { source: "Wikimedia Commons", ...(lineage ? { note: `${clan.ja}：一族・系統の紋（代用）` } : {}), file: c.replace(/_/g, " "), page: `https://commons.wikimedia.org/wiki/File:${c.replace(/ /g, "_")}`, license: "Commons の各ファイル頁を参照（家紋の図案の多くはパブリックドメイン）" };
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
  for (const c of clans) for (const k of c.kuni ?? []) {
    if (byKuni.has(k)) throw new Error(`${id}: ${k} が二つの勢力に入っている`);
    byKuni.set(k, c.id);
  }
  // 国を分け合う家：国ごとの候補（share の家と、その国をまるごと持つ家）の拠点のうち、いちばん近いものの家
  const muni = (ref) => {
    const [pref, name] = ref.split(":");
    const m = munis.find((x) => x.pref === Number(pref) && x.name === name);
    if (!m) throw new Error(`${id}: 市区町村が見つからない ${ref}`);
    return m;
  };
  const seedsOf = new Map(clans.map((c) => [c.id, [c.capital, ...(c.seeds ?? [])].map(muni)]));
  const sharers = new Map();
  for (const c of clans) for (const k of c.share ?? []) sharers.set(k, [...(sharers.get(k) ?? []), c.id]);
  const nearest = (m) => {
    const cands = [...new Set([...(sharers.get(m.kuni) ?? []), ...(byKuni.has(m.kuni) ? [byKuni.get(m.kuni)] : [])])];
    let best = null, bd = Infinity;
    for (const cid of cands) for (const s of seedsOf.get(cid)) {
      const d = Math.hypot((s.lon - m.lon) * Math.cos((m.lat * Math.PI) / 180), s.lat - m.lat);
      if (d < bd) { bd = d; best = cid; }
    }
    return best;
  };
  const owner = munis.map((m) => clans.find((c) => c.take?.(m))?.id ?? (sharers.has(m.kuni) ? nearest(m) : byKuni.get(m.kuni)));
  // 本拠と拠点の町は必ずその家のもの（分け合う国で隣の家に取られないように）
  for (const c of clans) if (!c.dormant) for (const s of seedsOf.get(c.id)) if (!clans.find((o) => o.take?.(s))) owner[s.id] = c.id;
  const missing = munis.filter((_, i) => !owner[i]).map((m) => `${m.kuni}・${m.name}`);
  if (missing.length) throw new Error(`${id}: 勢力の無い町 ${missing.slice(0, 10).join(" ")}`);
  const fid = new Map(clans.map((c, i) => [c.id, i]));

  const countries = [];
  for (const [i, c] of clans.entries()) {
    const own = munis.filter((_, j) => owner[j] === c.id);
    if (!own.length && !c.dormant) throw new Error(`${id}: ${c.ja} に町が無い`);
    if (own.length && c.dormant) throw new Error(`${id}: ${c.ja} はあとで挙兵するのに町がある`);
    const cap = muni(c.capital);
    if (!c.dormant && owner[cap.id] !== c.id) throw new Error(`${id}: ${c.ja} の本拠 ${c.capital} が自領に無い`);
    const at = own.length ? own : [cap];
    const label = [at.reduce((s, m) => s + m.lon, 0) / at.length, at.reduce((s, m) => s + m.lat, 0) / at.length];
    countries.push({ id: c.id, name: c.id, nameJa: c.ja, owner: c.id, subregion: "", capital: [cap.lon, cap.lat], capProvince: cap.id, label, flag: await monFor(c, credits.credits, id), party: null, ideology: c.ideology, region: regionOfKuni(cap.kuni) });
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
