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
