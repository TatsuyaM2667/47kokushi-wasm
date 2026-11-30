// 中世・近世ヨーロッパのシナリオ（1000〜1815年）を作る。
//   node scripts/build-medieval.mjs   → public/data/medieval-<年>.json（欧州・世界と同じ形式）と旗
// 国境：aourednik/historical-basemaps（GPL-3.0）の年代別 GeoJSON を一度だけ取得して使う。
// 州：現代欧州シナリオの州（Natural Earth admin-1）をそのまま使い、州の中心がどの歴史的国家に入るかで持ち主を決める。
// 神聖ローマ帝国などが1つの塊になっている年代は、下の表で諸侯（公国・辺境伯領・選帝侯領…）に分ける（近似）。
// 旗・紋章：手元の旗を優先し、無ければ Wikimedia Commons の静的ファイルを一度だけ取得。見つからない国は
// 架空の紋章旗を自動生成する（実在の紋章ではないと明記）。すべて public/flags に置くので完全オフラインで動く。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const UA = "47kokushi-map-builder/1.0 (one-time static file download)";
const CACHE = ".cache/hbm";
const OFFLINE = process.env.OFFLINE === "1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 年代（ステージ） ----------
export const STAGES = [
  { id: "m1000", year: 1000, title: "ビザンツ帝国の最盛期", lead: "バシレイオス2世のビザンツ帝国とオットー3世の神聖ローマ帝国。キエフ・ルーシ、後ウマイヤ朝、第一次ブルガリア帝国。" },
  { id: "m1200", year: 1200, title: "十字軍の時代", lead: "第4回十字軍の前夜。シュタウフェン朝とヴェルフ家が争う帝国、アンジュー帝国、ルーシ諸公国、シチリア王国。" },
  { id: "m1400", year: 1400, title: "百年戦争とオスマンの台頭", lead: "縮んだビザンツにオスマン朝とティムール朝が迫る。カルマル同盟、ポーランド＝リトアニア、ドイツ騎士団、ブルゴーニュ公国。" },
  { id: "m1530", year: 1530, title: "カール5世とハプスブルク家", lead: "スペインとオーストリアのハプスブルク家、宗教改革の諸侯、スレイマン1世のオスマン帝国。" },
  { id: "m1650", year: 1650, title: "ウェストファリア体制", lead: "三十年戦争の後。分かれた帝国の選帝侯・諸侯、バルト海帝国スウェーデン、ポーランド＝リトアニア共和国。" },
  { id: "m1815", year: 1815, title: "ウィーン体制とドイツ連邦", lead: "ナポレオン後のウィーン会議。ドイツ統一前のオーストリア帝国とプロイセン、ドイツ連邦の諸邦、両シチリア王国。" },
];

// ---------- 国：日本語名・旗の候補・首都（経度, 緯度）・体制（0共和 1封建君主 2絶対王政 3神権） ----------
// 旗の候補は "local:<public からのパス>" か Commons のファイル名。上から順に試す
const P = (ja, flags = [], capital = null, ideology = 1) => ({ ja, flags, capital, ideology });
const POLITIES = {
  "Byzantine Empire": P("ビザンツ帝国", ["Byzantine imperial flag, 14th century.svg", "local:flags/tpl/Golden_Greek_cross_and_discs_of_the_Byzantine_Empire.png"], [28.97, 41.01], 2),
  "Holy Roman Empire": P("神聖ローマ帝国", ["local:flags/tpl/War_flag_of_the_Holy_Roman_Empire_1200_1350.png", "Banner of the Holy Roman Emperor (before 1400).svg", "local:flags/tpl/Banner_of_the_Holy_Roman_Emperor_with_Arms_1437_1493.png"], [11.63, 52.13]),
  "Kingdom of Italy": P("イタリア王国（帝国領）", ["local:flags/tpl/War_flag_of_the_Holy_Roman_Empire_1200_1350.png"], [9.19, 45.46]),
  "Papal States": P("教皇領", ["Flag of the Papal States (pre 1808).svg", "Flag of the Papal States (1825-1870).svg"], [12.48, 41.9], 3),
  "Duchy of Saxony": P("ザクセン公国", ["Coat of arms of Saxony.svg", "Wappen Herzogtum Sachsen.svg"], [10.52, 52.27]),
  "Duchy of Lorraine": P("ロートリンゲン公国", ["Flag of Lorraine.svg", "Blason Lorraine.svg"], [6.08, 50.78]),
  "Duchy of Franconia": P("フランケン公国", ["Franconian rake.svg", "Flag of Franconia.svg"], [8.68, 50.11]),
  "Duchy of Bavaria": P("バイエルン公国", ["Flag of Bavaria (lozengy).svg"], [12.1, 49.02]),
  "Duchy of Carinthia": P("ケルンテン公国", ["Flag of Carinthia.svg"], [14.3, 46.62]),
  "Duchy of Bohemia": P("ボヘミア公国", ["Flag of Bohemia.svg"], [14.42, 50.08]),
  "Kingdom of Bohemia": P("ボヘミア王国", ["Flag of Bohemia.svg"], [14.42, 50.08]),
  "Duchy of Swabia": P("シュヴァーベン公国", ["local:flags/tpl/Flag_of_the_Swabian_League_3_2.png"], [9.18, 48.78]),
  "Duchy of Brunswick": P("ブラウンシュヴァイク公国（ヴェルフ家）", ["Flag of the Duchy of Brunswick.svg"], [10.52, 52.27]),
  "Duchy of Brunswick-Lüneburg": P("ブラウンシュヴァイク＝リューネブルク公国", ["Flag of the Duchy of Brunswick.svg"], [10.52, 52.27]),
  "Landgraviate of Thuringia": P("テューリンゲン方伯領", ["Flag of Thuringia.svg"], [10.32, 50.98]),
  "Margraviate of Meissen": P("マイセン辺境伯領", ["Flag of Saxony.svg"], [13.47, 51.16]),
  "Margraviate of Brandenburg": P("ブランデンブルク辺境伯領", ["Flag of Brandenburg.svg"], [12.55, 52.41]),
  "Brandenburg-Prussia": P("ブランデンブルク＝プロイセン", ["Flag of Brandenburg.svg"], [13.4, 52.52], 2),
  "Duchy of Pomerania": P("ポンメルン公国", ["Flag of Pomerania.svg", "Pomeranian griffin.svg"], [14.55, 53.43]),
  "Archbishopric of Cologne": P("ケルン大司教領", ["Flag of the Electorate of Cologne.svg", "Flag of Cologne.svg"], [6.96, 50.94], 3),
  "Electoral Palatinate": P("プファルツ選帝侯領", ["Flag of the Electoral Palatinate (1604).svg", "Flag of Palatinate.svg"], [8.69, 49.41]),
  "Duchy of Austria": P("オーストリア公国", ["Flag of Austria.svg"], [16.37, 48.2]),
  "Archduchy of Austria": P("オーストリア大公国（ハプスブルク家）", ["local:flags/tpl/Flag_of_the_Habsburg_Monarchy.png", "Flag of Austria.svg"], [16.37, 48.2], 2),
  "Habsburg Monarchy": P("ハプスブルク君主国", ["local:flags/tpl/Flag_of_the_Habsburg_Monarchy.png"], [16.37, 48.2], 2),
  "Duchy of Brabant": P("ブラバント公国", ["Flag of Brabant.svg"], [4.35, 50.85]),
  "County of Flanders": P("フランドル伯領", ["Flag of Flanders.svg"], [3.22, 51.21]),
  "County of Holland": P("ホラント伯領", ["Flag of Holland.svg"], [4.3, 52.07]),
  "Lombard League": P("ロンバルディア同盟", ["Flag of Milan.svg"], [9.19, 45.46], 0),
  "County of Savoy": P("サヴォイア伯領", ["Flag of Savoie.svg"], [5.92, 45.57]),
  "Savoy": P("サヴォイア公国", ["Flag of Savoie.svg"], [7.68, 45.07]),
  "Republic of Genoa": P("ジェノヴァ共和国", ["Flag of Genoa.svg"], [8.93, 44.41], 0),
  "Genoa": P("ジェノヴァ共和国", ["Flag of Genoa.svg"], [8.93, 44.41], 0),
  "March of Tuscany": P("トスカーナ辺境伯領", ["Flag of Tuscany.svg"], [10.4, 43.72]),
  "Florence": P("フィレンツェ", ["Flag of Florence.svg"], [11.25, 43.77], 0),
  "Tuscany": P("トスカーナ大公国", ["Flag of the Grand Duchy of Tuscany (1765-1800; 1814-1860).svg", "Flag of Tuscany.svg"], [11.25, 43.77]),
  "Kingdom of Sicily": P("シチリア王国", ["Flag of the Kingdom of Sicily 4.svg", "Flag of Sicily (revised).svg"], [13.36, 38.12]),
  "Kingdom of Naples": P("ナポリ王国", ["Flag of the Kingdom of Naples.svg"], [14.27, 40.85]),
  "Naples": P("ナポリ王国", ["Flag of the Kingdom of Naples.svg"], [14.27, 40.85]),
  "Duchy of Milan": P("ミラノ公国", ["Flag of Milan.svg"], [9.19, 45.46]),
  "Milan": P("ミラノ公国", ["Flag of Milan.svg"], [9.19, 45.46]),
  "Venice": P("ヴェネツィア共和国", ["local:flags/tpl/Flag_of_Most_Serene_Republic_of_Venice.png"], [12.33, 45.44], 0),
  "Burgundian State": P("ブルゴーニュ公国", ["Flag of the Duke of Burgundy.svg", "Flag of Cross of Burgundy.svg"], [5.04, 47.32]),
  "Swiss Confederation": P("スイス盟約者団", ["Flag of Switzerland (Pantone).svg", "Flag of Switzerland.svg"], [7.45, 46.95], 0),
  "Old Swiss Confederacy": P("スイス盟約者団", ["Flag of Switzerland (Pantone).svg", "Flag of Switzerland.svg"], [7.45, 46.95], 0),
  "Switzerland": P("スイス連邦", ["Flag of Switzerland (Pantone).svg", "Flag of Switzerland.svg"], [7.45, 46.95], 0),
  "Republic of the Seven Zenden": P("ヴァレー七十分区共和国", ["Flag of Valais.svg"], [7.36, 46.23], 0),
  "Duchy of Württemberg": P("ヴュルテンベルク公国", ["Flag of Württemberg.svg"], [9.18, 48.78]),
  "Landgraviate of Hesse": P("ヘッセン方伯領", ["Flag of Hesse.svg"], [9.48, 51.32]),
  "Landgraviate of Hesse-Kassel": P("ヘッセン＝カッセル方伯領", ["Flag of Hesse.svg"], [9.48, 51.32]),
  "Electorate of Saxony": P("ザクセン選帝侯領", ["Flag of Saxony.svg"], [13.74, 51.05]),
  "Electorate of Bavaria": P("バイエルン選帝侯領", ["Flag of Bavaria (lozengy).svg"], [11.58, 48.14], 2),
  "Electorate of Cologne": P("ケルン選帝侯領", ["Flag of the Electorate of Cologne.svg", "Flag of Cologne.svg"], [7.1, 50.73], 3),
  "Jülich-Cleves-Berg": P("ユーリヒ＝クレーフェ＝ベルク連合公国", ["Wappen Jülich-Kleve-Berg.svg"], [6.77, 51.23]),
  "Duchy of Guelders": P("ヘルレ公国", ["Flag of Gelderland.svg"], [5.9, 51.98]),
  "Holstein": P("ホルシュタイン", ["Flag of Schleswig-Holstein.svg"], [10.13, 54.32]),
  "Free City of Hamburg": P("自由都市ハンブルク", ["Flag of Hamburg.svg"], [9.99, 53.55], 0),
  "Hamburg": P("自由都市ハンブルク", ["Flag of Hamburg.svg"], [9.99, 53.55], 0),
  "Bremen": P("自由都市ブレーメン", ["Flag of Bremen.svg"], [8.8, 53.08], 0),
  "Swedish Pomerania": P("スウェーデン領ポンメルン", ["Flag of Sweden.svg"], [13.38, 54.09]),
  "Spanish Netherlands": P("スペイン領ネーデルラント", ["Flag of Cross of Burgundy.svg"], [4.35, 50.85]),
  "Habsburg Netherlands": P("ハプスブルク領ネーデルラント", ["Flag of Cross of Burgundy.svg"], [4.35, 50.85]),
  "United Kingdom of the Netherlands": P("ネーデルラント連合王国", ["Flag of the Netherlands.svg"], [4.9, 52.37]),
  "Dutch Republic": P("ネーデルラント連邦共和国", ["Prinsenvlag.svg", "Statenvlag.svg"], [4.3, 52.07], 0),
  "Luxembourg": P("ルクセンブルク大公国", ["Flag of Luxembourg.svg"], [6.13, 49.61]),
  // 1815 年のドイツ連邦と周辺
  "Austrian Empire": P("オーストリア帝国", ["local:flags/tpl/Flag_of_the_Austrian_Empire_1804_1867.png", "local:flags/tpl/Flag_of_the_Habsburg_Monarchy.png"], [16.37, 48.2], 2),
  "Prussia": P("プロイセン", ["Flag of the Kingdom of Prussia (1803-1892).svg", "local:flags/tpl/Kingdom_of_Prussia.png"], [13.4, 52.52], 2),
  "Hanover": P("ハノーファー王国", ["Flag of Hanover 1837-1866.svg", "Flag of Lower Saxony.svg"], [9.73, 52.37]),
  "Bavaria": P("バイエルン王国", ["Flag of Bavaria (lozengy).svg"], [11.58, 48.14]),
  "Saxony": P("ザクセン王国", ["Flag of Saxony.svg"], [13.74, 51.05]),
  "Württemberg": P("ヴュルテンベルク王国", ["Flagge Königreich Württemberg.svg", "Flag of Württemberg.svg"], [9.18, 48.78]),
  "Grand Duchy of Hesse": P("ヘッセン大公国", ["Flagge Großherzogtum Hessen ohne Wappen.svg", "Flag of Hesse.svg"], [8.65, 49.87]),
  "Mecklenburg-Schwerin": P("メクレンブルク＝シュヴェリーン大公国", ["Flagge Großherzogtum Mecklenburg-Schwerin.svg", "Flag of Mecklenburg-Western Pomerania.svg"], [11.41, 53.63]),
  "Thuringia": P("ザクセン＝ヴァイマル公国（テューリンゲン諸邦）", ["Flag of Thuringia.svg"], [11.33, 50.98]),
  "Palatinate": P("ライン・プファルツ（バイエルン領）", ["Flag of Palatinate.svg"], [8.44, 49.32]),
  "Lombardy": P("ロンバルディア（オーストリア領）", ["Flag of Lombardy.svg"], [9.19, 45.46]),
  "Venetia": P("ヴェネト（オーストリア領）", ["Flag of Veneto.svg"], [12.33, 45.44]),
  "Lombardy–Venetia": P("ロンバルド＝ヴェネト王国", ["Flag of Lombardy.svg"], [9.19, 45.46]),
  "Kingdom of Sardinia": P("サルデーニャ王国", ["Flag of the Kingdom of Sardinia.svg", "Flag of Savoie.svg"], [7.68, 45.07], 2),
  "Kingdom of the Two Sicilies": P("両シチリア王国", ["Flag of the Kingdom of the Two Sicilies (1816).svg", "Flag of the Kingdom of Naples.svg"], [14.27, 40.85], 2),
  "Modena": P("モデナ公国", ["Flag of the Duchy of Modena and Reggio.svg"], [10.93, 44.65]),
  "Sardinia-Piedmont": P("サヴォイア公国（ピエモンテ）", ["Flag of Savoie.svg"], [7.68, 45.07]),
  "Sardinia": P("サルデーニャ", ["Flag of Sardinia, Italy.svg"], [9.11, 39.22]),
  "Sicily": P("シチリア王国", ["Flag of Sicily (revised).svg", "Flag of the Kingdom of Sicily 4.svg"], [13.36, 38.12]),
  "Corsica": P("コルシカ", ["Flag of Corsica.svg"], [8.74, 41.93]),
  "Russian Empire": P("ロシア帝国", ["local:flags/tpl/Flag_of_the_Russian_Empire_1721_1858.png", "Flag of Russia.svg"], [30.31, 59.94], 2),
  "Persia": P("ガージャール朝ペルシア", ["Flag of Persia (1797–1907).svg", "Flag of Iran (1797-1907).svg"], [51.39, 35.69], 2),
  "Ottoman Empire": P("オスマン帝国", ["local:flags/tpl/Flag_of_Ottoman_Empire_1499_1517.png", "local:flags/tpl/1500s_1701_flag_of_the_Ottoman_Empire.png"], [28.97, 41.01], 2),
  "United Kingdom of Great Britain and Ireland": P("グレートブリテン及びアイルランド連合王国", ["Flag of the United Kingdom.svg"], [-0.12, 51.5]),
  "Sweden–Norway": P("スウェーデン＝ノルウェー", ["Flag of Sweden.svg"], [18.07, 59.33]),
  "Kingdom of the Netherlands": P("ネーデルラント連合王国", ["Flag of the Netherlands.svg"], [4.9, 52.37]),
  // 西欧
  "Kingdom of France": P("フランス王国", ["Blason pays fr FranceAncien.svg", "Arms of the Kings of France (France Ancien).svg"], [2.35, 48.85]),
  "France": P("フランス王国", ["Royal Standard of the King of France.svg", "Arms of the Kings of France (France Moderne).svg"], [2.35, 48.85], 2),
  "England": P("イングランド王国", ["Royal Arms of England.svg", "Flag of England.svg"], [-0.12, 51.5]),
  "English territory": P("イングランド王国", ["Royal Arms of England (1340-1367).svg", "Royal Arms of England.svg", "Flag of England.svg"], [-0.12, 51.5]),
  "England and Ireland": P("イングランド王国", ["Flag of England.svg"], [-0.12, 51.5]),
  "Angevin Empire": P("アンジュー帝国", ["Royal Arms of England (1198-1340).svg", "Royal Arms of England.svg"], [-0.12, 51.5]),
  "Scotland": P("スコットランド王国", ["Royal Arms of the Kingdom of Scotland.svg", "Flag of Scotland.svg"], [-3.19, 55.95]),
  "Celtic kingdoms": P("ケルト諸王国（アイルランド・ウェールズ）", ["Flag of Ireland (historical).svg", "Flag of Leinster.svg"], [-6.26, 53.35]),
  "Britany": P("ブルターニュ公国", ["Blason duche fr Bretagne.svg", "Flag of Brittany.svg"], [-1.68, 48.11]),
  "Burgandy": P("ブルグント王国", ["Arms of the Kingdom of Burgundy.svg"], [5.72, 45.19]),
  "Comté de Toulouse": P("トゥールーズ伯領", ["Flag of Occitania.svg"], [1.44, 43.6]),
  "Caliphate of Córdoba": P("後ウマイヤ朝", ["Flag of Cordoba Caliphate.svg"], [-4.78, 37.88], 3),
  "Almohad Caliphate": P("ムワッヒド朝", ["Flag of the Almohad Caliphate.svg"], [-6.0, 37.39], 3),
  "Granada": P("ナスル朝グラナダ王国", ["Flag of Granada (Nasrid dynasty).svg", "Flag of the Nasrid Kingdom of Granada.svg"], [-3.6, 37.18], 3),
  "León": P("レオン王国", ["Royal Banner of the Kingdom of León.svg", "Banner of arms of the kingdom of León.svg"], [-5.57, 42.6]),
  "Castilla": P("カスティーリャ王国", ["Banner of arms of the kingdom of Castile.svg", "Flag of Castile.svg"], [-4.72, 41.65]),
  "Castile": P("カスティーリャ王国", ["Banner of arms of the kingdom of Castile.svg", "Flag of Castile.svg"], [-4.03, 39.86]),
  "Castille": P("カスティーリャ王国", ["Banner of arms of the kingdom of Castile.svg", "Flag of Castile.svg"], [-4.03, 39.86]),
  "Aragón": P("アラゴン連合王国", ["Royal arms of Aragon.svg", "Flag of Aragon.svg"], [-0.88, 41.65]),
  "Navarre": P("ナバラ王国", ["Banner of arms of the kingdom of Navarre.svg", "Flag of Navarre.svg"], [-1.64, 42.82]),
  "Portugal": P("ポルトガル王国", ["Flag of Portugal (1485).svg", "Flag of Portugal (1385).svg", "Flag of Portugal (1830).svg"], [-9.14, 38.72]),
  "Spain": P("スペイン（ハプスブルク朝）", ["Flag of Cross of Burgundy.svg"], [-3.7, 40.42], 2),
  // 北欧
  "Denmark-Norway": P("デンマーク＝ノルウェー", ["Flag of Denmark.svg"], [12.57, 55.68]),
  "Denmark": P("デンマーク王国", ["Flag of Denmark.svg"], [12.57, 55.68]),
  "Norway": P("ノルウェー王国", ["Royal Standard of Norway.svg", "Flag of Norway.svg"], [10.4, 63.43]),
  "Sweden": P("スウェーデン王国", ["Flag of Sweden.svg"], [18.07, 59.33]),
  "Kalmar Union": P("カルマル同盟", ["Flag of the Kalmar Union.svg"], [12.57, 55.68]),
  "Icelandic Commonwealth": P("アイスランド共和国（自由国）", [], [-21.94, 64.15], 0),
  "Suomi": P("フィン人の地", [], [22.27, 60.45]),
  "Karelians": P("カレリア人の地", [], [30.0, 61.7]),
  "Samis": P("サーミ人の地", [], [25.0, 68.5]),
  "Sámi": P("サーミ人の地", [], [25.0, 68.5]),
  "Finno-Ugric taiga hunter-gatherers": P("フィン・ウゴル系の森の民", [], [40.0, 62.0]),
  // 東欧・ルーシ
  "Poland": P("ポーランド王国", ["Herb Polski (XIII w.).svg", "Herb Polski.svg"], [17.0, 52.4]),
  "Poland-Lithuania": P("ポーランド＝リトアニア", ["Herb Rzeczypospolitej Obojga Narodów.svg", "Banner of the Polish-Lithuanian Commonwealth.svg"], [19.94, 50.06]),
  "Polish–Lithuanian Commonwealth": P("ポーランド＝リトアニア共和国", ["Banner of the Polish-Lithuanian Commonwealth.svg", "Herb Rzeczypospolitej Obojga Narodów.svg"], [21.01, 52.23], 0),
  "Lithuania": P("リトアニア大公国", ["Coat of arms of Lithuania.svg", "Flag of Lithuania (state).svg"], [25.28, 54.69]),
  "Teutonic Knights": P("ドイツ騎士団国", ["Flag of the Teutonic Order.svg", "Teutonic cross.svg"], [19.03, 54.04], 3),
  "Prussians": P("プルーセン人の地", [], [20.5, 54.7]),
  "Baltic tribes": P("バルト諸部族", [], [24.1, 56.9]),
  "Kurs": P("クール人の地", [], [21.5, 56.9]),
  "Pomerania": P("ポメラニア", ["Pomeranian griffin.svg"], [14.55, 53.43]),
  "Magyars": P("ハンガリー大公国", ["Flag of Hungary (1000-1301).svg", "Coat of arms of Hungary (Árpád stripes).svg"], [18.74, 47.79]),
  "Hungary": P("ハンガリー王国", ["Coat of arms of Hungary (Árpád stripes).svg", "Flag of Hungary (1000-1301).svg"], [18.74, 47.79]),
  "Kingdom of Hungary": P("ハンガリー王国", ["Coat of arms of Hungary.svg"], [19.04, 47.5]),
  "Imperial Hungary": P("ハンガリー王国", ["Coat of arms of Hungary.svg"], [19.04, 47.5]),
  "Kyivan Rus": P("キエフ・ルーシ", ["Tryzub of Volodymyr the Great.svg", "Coat of arms of Kievan Rus.svg"], [30.52, 50.45]),
  "Principality of Kyiv": P("キエフ公国", ["Tryzub of Volodymyr the Great.svg"], [30.52, 50.45]),
  "Principality of Novgorod": P("ノヴゴロド公国", ["Coat of arms of Veliky Novgorod.svg"], [31.27, 58.52], 0),
  "Novgorod": P("ノヴゴロド共和国", ["Coat of arms of Veliky Novgorod.svg"], [31.27, 58.52], 0),
  "Principality of Vladimir-Suzdal": P("ウラジーミル・スーズダリ大公国", ["Coat of arms of Vladimir.svg"], [40.4, 56.13]),
  "Principality of Galicia-Volhynia": P("ハールィチ・ヴォルィーニ公国", ["Coat of arms of Galicia-Volhynia.svg"], [24.71, 49.12]),
  "Other Rus Principalities": P("ルーシ諸公国", [], [36.0, 54.0]),
  "Grand Duchy of Moscow": P("モスクワ大公国", ["Coat of arms of Moscow.svg"], [37.6, 55.75]),
  "Tsardom of Muscovy": P("モスクワ・ロシア", ["Flag of Tsardom of Russia.svg", "Coat of arms of Moscow.svg"], [37.6, 55.75], 2),
  "Volga Bulgars": P("ヴォルガ・ブルガール", [], [49.08, 55.0]),
  "Khazars": P("ハザール", [], [47.5, 46.3]),
  "Peshemegs": P("ペチェネグ", [], [33.0, 47.0]),
  "Cuman Khanates": P("クマン諸部族", [], [36.0, 47.5]),
  "Kimek-Kipchak khaganate": P("キメク・キプチャク", [], [55.0, 50.0]),
  "Alans": P("アラニア", [], [44.0, 43.5]),
  "Khanate of the Golden Horde": P("ジョチ・ウルス（金帳汗国）", ["Golden Horde flag 1339.svg"], [45.6, 48.7]),
  "Golden Horde": P("ジョチ・ウルス（大オルダ）", ["Golden Horde flag 1339.svg"], [45.6, 48.7]),
  "Blue Horde": P("ジョチ・ウルス（青帳汗国）", ["Golden Horde flag 1339.svg"], [45.6, 48.7]),
  "White Horde": P("白帳汗国", [], [60.0, 50.0]),
  "Nogai Horde": P("ノガイ・オルダ", [], [51.0, 47.0]),
  "Astrakhan Khanate": P("アストラハン・ハン国", [], [48.03, 46.35]),
  "Kazan Khanate": P("カザン・ハン国", [], [49.1, 55.8]),
  "Crimean Khanate": P("クリミア・ハン国", ["Gerae-tamga.svg"], [33.9, 44.75]),
  "Siberians": P("シビル諸部族", [], [60.0, 58.0]),
  "Timurid Empire": P("ティムール朝", [], [44.8, 41.7]),
  // バルカン・コーカサス・アナトリア
  "Bulgar Khanate": P("ブルガリア帝国", ["Flag of the Second Bulgarian Empire.svg"], [26.82, 43.16]),
  "Serbia": P("セルビア", ["Flag of the Serbian Empire.svg"], [20.46, 44.82]),
  "Croatia": P("クロアチア王国", ["Coat of arms of Croatia (chequy).svg"], [16.0, 45.8]),
  "Bosnia": P("ボスニア王国", ["Coat of arms of the Kingdom of Bosnia.svg"], [18.0, 44.0]),
  "Principality of Wallachia": P("ワラキア公国", ["Coat of arms of Wallachia.svg"], [24.9, 44.93]),
  "Moldova": P("モルダヴィア公国", ["Coat of arms of Moldavia.svg"], [26.25, 47.65]),
  "Duchy of Benevento": P("ベネヴェント公国", [], [14.78, 41.13]),
  "Emirate of Sicily": P("シチリア首長国", [], [13.36, 38.12], 3),
  "Armenia": P("アルメニア王国", ["Flag of the Kingdom of Armenia (Bagratid).svg"], [43.84, 40.5]),
  "Kingdom of Georgia": P("ジョージア王国", ["Flag of Georgia.svg"], [44.8, 41.7]),
  "Georgia": P("ジョージア王国", ["Flag of Georgia.svg"], [44.8, 41.7]),
  "Shirvan": P("シルヴァン・シャー国", [], [48.63, 40.63]),
  "Arran": P("アッラーン", [], [46.36, 40.68]),
  "Buwayhid Emirates": P("ブワイフ朝・諸首長国", [], [48.0, 40.3]),
  "Eldiguzids": P("イルデギズ朝", [], [46.36, 40.68]),
  "Seljuk Caliphate": P("アナトリアのベイリク諸侯", [], [32.48, 37.87]),
  "Beylik of Aydin": P("アイドゥン侯国", [], [27.84, 37.85]),
  "Trebizond": P("トレビゾンド帝国", ["Flag of the Empire of Trebizond.svg"], [39.72, 41.0]),
  "Cyprus": P("キプロス", ["Arms of the Kingdom of Cyprus.svg"], [33.37, 35.17]),
};

// ---------- 年代ごとの置き換え：州（"国コード:州名" か "国コード:*"）→ 国 ----------
const S = (...list) => list;
const OVERRIDES = {
  1000: {
    "Holy Roman Empire": S("DEU:Lower Saxony", "DEU:Saxony-Anhalt", "DEU:Hamburg", "DEU:Free Hanseatic Bremen", "DEU:Thuringia", "DEU:Saxony", "DEU:Schleswig-Holstein"),
    "Duchy of Lorraine": S("NLD:*", "BEL:*", "LUX:*", "DEU:North Rhine-Westphalia", "DEU:Saarland"),
    "Duchy of Franconia": S("DEU:Hesse", "DEU:Rhineland-Palatinate"),
    "Duchy of Bavaria": S("DEU:Bavaria", "AUT:Upper Austria", "AUT:Lower Austria", "AUT:Vienna", "AUT:Salzburg", "AUT:Tyrol", "AUT:Burgenland", "ITA:Trentino-Alto Adige"),
    "Duchy of Carinthia": S("AUT:Carinthia", "AUT:Styria", "SVN:*", "ITA:Friuli-Venezia Giulia", "ITA:Veneto", "HRV:Istria"),
    "Kingdom of Italy": S("ITA:Lombardia", "ITA:Piemonte", "ITA:Liguria", "ITA:Emilia-Romagna", "ITA:Toscana", "ITA:Marche", "ITA:Valle d'Aosta", "ITA:Abruzzo", "CHE:Ticino"),
    "Papal States": S("ITA:Lazio", "ITA:Umbria"),
    "Duchy of Bohemia": S("CZE:*"),
    "Croatia": S("HRV:Varaždin", "HRV:Krapina-Zagorje", "HRV:Zagreb", "HRV:Dubrovnik-Neretva"),
    "Duchy of Swabia": S("CHE:Basel-Landschaft"),
  },
  1200: {
    "Holy Roman Empire": S("DEU:Baden-Württemberg", "AUT:Vorarlberg", "CHE:Zürich", "CHE:Schaffhausen", "CHE:Thurgau", "CHE:St. Gallen", "CHE:Appenzell Ausserrhoden", "CHE:Appenzell Innerrhoden", "CHE:Glarus", "CHE:Zug", "CHE:Schwyz", "CHE:Uri", "CHE:Basel-Landschaft", "CHE:Grisons"),
    "Duchy of Saxony": S("DEU:Saxony-Anhalt", "DEU:Schleswig-Holstein", "DEU:Hamburg"),
    "Duchy of Brunswick": S("DEU:Lower Saxony", "DEU:Free Hanseatic Bremen"),
    "Landgraviate of Thuringia": S("DEU:Thuringia", "DEU:Hesse"),
    "Margraviate of Meissen": S("DEU:Saxony"),
    "Margraviate of Brandenburg": S("DEU:Brandenburg", "DEU:Berlin"),
    "Duchy of Pomerania": S("DEU:Mecklenburg-Western Pomerania"),
    "Archbishopric of Cologne": S("DEU:North Rhine-Westphalia"),
    "Electoral Palatinate": S("DEU:Rhineland-Palatinate", "DEU:Saarland"),
    "Duchy of Bavaria": S("DEU:Bavaria", "AUT:Tyrol", "AUT:Salzburg", "ITA:Trentino-Alto Adige"),
    "Duchy of Austria": S("AUT:Upper Austria", "AUT:Lower Austria", "AUT:Vienna", "AUT:Styria", "AUT:Burgenland"),
    "Duchy of Carinthia": S("AUT:Carinthia", "SVN:*", "ITA:Friuli-Venezia Giulia", "HRV:Istria"),
    "Kingdom of Bohemia": S("CZE:*"),
    "Duchy of Brabant": S("BEL:Antwerp", "BEL:Flemish Brabant", "BEL:Walloon Brabant", "BEL:Brussels Capital", "BEL:Namur", "BEL:Liège", "BEL:Limburg", "BEL:Luxembourg", "LUX:*", "NLD:North Brabant", "NLD:Limburg"),
    "County of Flanders": S("BEL:West Flanders", "BEL:East Flanders", "BEL:Hainaut"),
    "County of Holland": S("NLD:North Holland", "NLD:South Holland", "NLD:Zeeland", "NLD:Utrecht", "NLD:Flevoland", "NLD:Gelderland", "NLD:Overijssel", "NLD:Drenthe", "NLD:Friesland", "NLD:Groningen"),
    "Lombard League": S("ITA:Lombardia", "ITA:Emilia-Romagna"),
    "Venice": S("ITA:Veneto"),
    "County of Savoy": S("ITA:Piemonte", "ITA:Valle d'Aosta", "CHE:Ticino"),
    "Republic of Genoa": S("ITA:Liguria"),
    "March of Tuscany": S("ITA:Toscana"),
    "Papal States": S("ITA:Lazio", "ITA:Umbria", "ITA:Marche"),
    "Kingdom of Sicily": S("ITA:Sicily", "ITA:Calabria", "ITA:Campania", "ITA:Basilicata", "ITA:Apulia", "ITA:Molise", "ITA:Abruzzo"),
    "Eldiguzids": S("AZE:*"),
  },
  1400: {
    "Holy Roman Empire": S("DEU:Rhineland-Palatinate", "DEU:Saarland"),
    "Kingdom of Bohemia": S("CZE:*", "POL:Opole Voivodeship", "POL:Lower Silesian Voivodeship"),
    "Duchy of Austria": S("AUT:*", "SVN:*", "ITA:Trentino-Alto Adige", "ITA:Friuli-Venezia Giulia", "HRV:Istria"),
    "Duchy of Bavaria": S("DEU:Bavaria"),
    "Electorate of Saxony": S("DEU:Saxony", "DEU:Thuringia", "DEU:Saxony-Anhalt"),
    "Margraviate of Brandenburg": S("DEU:Brandenburg", "DEU:Berlin", "POL:Lubusz Voivodeship"),
    "Duchy of Pomerania": S("DEU:Mecklenburg-Western Pomerania", "POL:West Pomeranian Voivodeship"),
    "Duchy of Brunswick-Lüneburg": S("DEU:Lower Saxony", "DEU:Free Hanseatic Bremen"),
    "Holstein": S("DEU:Schleswig-Holstein", "DEU:Hamburg"),
    "Archbishopric of Cologne": S("DEU:North Rhine-Westphalia"),
    "Landgraviate of Hesse": S("DEU:Hesse"),
    "Duchy of Württemberg": S("DEU:Baden-Württemberg"),
    "Burgundian State": S("BEL:*", "LUX:*", "FRA:Bourgogne-Franche-Comté"),
    "County of Holland": S("NLD:*"),
    "Old Swiss Confederacy": S("CHE:*"),
    "Duchy of Milan": S("ITA:Lombardia", "ITA:Emilia-Romagna"),
    "County of Savoy": S("ITA:Piemonte", "ITA:Valle d'Aosta"),
    "Republic of Genoa": S("ITA:Liguria"),
    "Florence": S("ITA:Toscana"),
    "Venice": S("ITA:Veneto"),
    "Papal States": S("ITA:Lazio", "ITA:Umbria", "ITA:Marche"),
    "Kingdom of Naples": S("ITA:Campania", "ITA:Calabria", "ITA:Basilicata", "ITA:Apulia", "ITA:Molise", "ITA:Abruzzo"),
    "Kingdom of Hungary": S("HUN:Western Transdanubia", "SVK:Bratislava"),
  },
  1530: {
    "Archduchy of Austria": S("AUT:*", "SVN:*", "ITA:Trentino-Alto Adige", "HRV:Istria", "HRV:Varaždin", "HRV:Krapina-Zagorje", "HRV:Zagreb", "HRV:Međimurje", "SVK:Trnava", "SVK:Trenčín", "SVK:Bratislava", "HUN:Western Transdanubia"),
    "Kingdom of Bohemia": S("CZE:*", "POL:Opole Voivodeship", "POL:Lower Silesian Voivodeship"),
    "Electorate of Saxony": S("DEU:Saxony", "DEU:Thuringia", "DEU:Saxony-Anhalt"),
    "Margraviate of Brandenburg": S("DEU:Brandenburg", "DEU:Berlin", "POL:Lubusz Voivodeship"),
    "Duchy of Pomerania": S("DEU:Mecklenburg-Western Pomerania", "POL:West Pomeranian Voivodeship"),
    "Duchy of Bavaria": S("DEU:Bavaria"),
    "Duchy of Württemberg": S("DEU:Baden-Württemberg"),
    "Landgraviate of Hesse": S("DEU:Hesse"),
    "Electoral Palatinate": S("DEU:Rhineland-Palatinate", "DEU:Saarland"),
    "Jülich-Cleves-Berg": S("DEU:North Rhine-Westphalia"),
    "Duchy of Brunswick-Lüneburg": S("DEU:Lower Saxony", "DEU:Free Hanseatic Bremen"),
    "Holstein": S("DEU:Schleswig-Holstein"),
    "Free City of Hamburg": S("DEU:Hamburg"),
    "Duchy of Guelders": S("NLD:Gelderland", "NLD:Overijssel", "NLD:Drenthe"),
    "Habsburg Netherlands": S("NLD:Friesland", "NLD:Groningen", "NLD:Flevoland"),
    "Venice": S("ITA:Friuli-Venezia Giulia"),
    "Genoa": S("FRA:Corse", "ITA:Liguria"),
  },
  1650: {
    "Habsburg Monarchy": S("AUT:*", "SVN:*", "ITA:Trentino-Alto Adige", "HRV:Istria", "HRV:Varaždin", "HRV:Krapina-Zagorje", "HRV:Zagreb", "HRV:Međimurje", "SVK:Trnava", "SVK:Trenčín", "SVK:Bratislava", "HUN:Western Transdanubia"),
    "Kingdom of Bohemia": S("CZE:*", "POL:Opole Voivodeship", "POL:Lower Silesian Voivodeship"),
    "Electorate of Saxony": S("DEU:Saxony", "DEU:Thuringia"),
    "Brandenburg-Prussia": S("DEU:Brandenburg", "DEU:Berlin", "DEU:Saxony-Anhalt", "POL:Lubusz Voivodeship"),
    "Swedish Pomerania": S("DEU:Mecklenburg-Western Pomerania", "POL:West Pomeranian Voivodeship", "DEU:Free Hanseatic Bremen"),
    "Electorate of Bavaria": S("DEU:Bavaria"),
    "Electoral Palatinate": S("DEU:Rhineland-Palatinate", "DEU:Saarland"),
    "Duchy of Württemberg": S("DEU:Baden-Württemberg"),
    "Landgraviate of Hesse-Kassel": S("DEU:Hesse"),
    "Electorate of Cologne": S("DEU:North Rhine-Westphalia"),
    "Duchy of Brunswick-Lüneburg": S("DEU:Lower Saxony"),
    "Holstein": S("DEU:Schleswig-Holstein"),
    "Hamburg": S("DEU:Hamburg"),
    "Spanish Netherlands": S("BEL:*", "LUX:*"),
    "Genoa": S("FRA:Corse", "ITA:Liguria"),
  },
  1815: {
    "United Kingdom of the Netherlands": S("NLD:*", "BEL:*"),
  },
};

// 他国の支配下で始まる国（ハプスブルク家の同君連合など）：国 → 支配する国
const SUBJECTS = {
  1000: { "Kingdom of Italy": "Holy Roman Empire" },
  1200: {},
  1400: {},
  1530: { "Habsburg Netherlands": "Spain", Naples: "Spain", Sicily: "Spain", Sardinia: "Spain", "Kingdom of Bohemia": "Archduchy of Austria", "Duchy of Württemberg": "Archduchy of Austria", Holstein: "Denmark-Norway", Prussia: "Poland-Lithuania" },
  1650: { "Spanish Netherlands": "Spain", Naples: "Spain", Sicily: "Spain", Sardinia: "Spain", Milan: "Spain", "Kingdom of Bohemia": "Habsburg Monarchy", Prussia: "Brandenburg-Prussia", "Swedish Pomerania": "Sweden", Holstein: "Denmark-Norway" },
  1815: { Lombardy: "Austrian Empire", Venetia: "Austrian Empire", Palatinate: "Bavaria", Holstein: "Denmark", Luxembourg: "United Kingdom of the Netherlands" },
};

// 開始時の同盟・戦争は src/treaties.ts（エンジンと画面が共通で読む）

// ---------- 道具 ----------
const inRing = (x, y, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const inPoly = (x, y, rings) => inRing(x, y, rings[0]) && !rings.slice(1).some((h) => inRing(x, y, h));
const contains = (g, x, y) => (g.type === "Polygon" ? inPoly(x, y, g.coordinates) : g.type === "MultiPolygon" ? g.coordinates.some((p) => inPoly(x, y, p)) : false);
const slug = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
const km = (a, b) => Math.hypot((a[0] - b[0]) * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180)), a[1] - b[1]) * 111;

let last = 0;
async function politeFetch(url) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = last + 1100 - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) }).catch((e) => ({ status: 0, ok: false, error: e }));
    if (res.status !== 429 && res.status !== 0) return res;
    // 待ちは最大30秒（長い Retry-After で黙って止まらないように）
    const pause = Math.min(30, Number(res.headers?.get("retry-after")) || 5 * (attempt + 1));
    console.log(`  ${res.status || "timeout"} 待ち ${pause}s ${decodeURIComponent(url.split("/").pop())}`);
    await sleep(pause * 1000);
  }
  return { ok: false, status: 429 }; // 諦めて次の候補へ（無いとは記録しない）
}
// 原寸は未キャッシュだと 429（Retry-After 600秒）になるので、静的サムネイル（250px の PNG）を取る
const commonsUrl = (name) => {
  const file = name.replace(/ /g, "_");
  const h = crypto.createHash("md5").update(file).digest("hex");
  const enc = encodeURIComponent(file);
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${h[0]}/${h.slice(0, 2)}/${enc}/250px-${enc}${/\.svg$/i.test(file) ? ".png" : ""}`;
};

// 集めた歴史上の旗・紋章（scripts/build-heraldry.mjs）から国名で探す
const HERALDRY = fs.existsSync("public/data/heraldry.json") ? JSON.parse(fs.readFileSync("public/data/heraldry.json", "utf8")).templates : [];
const GENERIC = new Set(["of", "the", "kingdom", "duchy", "empire", "principality", "county", "republic", "grand", "electorate", "margraviate", "landgraviate", "archduchy", "and", "de", "free", "city", "march", "khanate", "caliphate", "state", "states", "territory"]);
// 当時の旗・紋章として明らかに違うもの（近代の政体・行事・絵画など）
const NOT_HISTORICAL = /olympic|protectorate|regiment|social|ssr|people|giovine|soviet|communist|nazi|fascist|wolfgang|painting|meyerpeck|autonomous|province of|serbia and montenegro|naval jack|football|sport|colonial|nueva|condominium|santiago|austrian bosnia/i;
function heraldryFor(name, year) {
  const words = name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z]+/).filter((w) => w.length > 2 && !GENERIC.has(w));
  if (!words.length) return null;
  let best = null, bestScore = 0;
  for (const t of HERALDRY) {
    const hay = `${t.credit} ${t.cat}`.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    // 単語として含むこと（"leon" が "Sierra Leone" に当たらないように）
    const tokens = new Set(hay.split(/[^a-z]+/));
    if (!words.every((w) => tokens.has(w))) continue;
    if (/fictional|conjectural|proposed|variant|alternative/.test(hay) || NOT_HISTORICAL.test(t.credit)) continue;
    // ファイル名の年号がその年代より50年以上新しいものは当時の旗ではない
    const years = (t.credit.match(/\b1[0-9]{3}\b|\b20[0-9]{2}\b/g) ?? []).map(Number);
    if (years.length && Math.min(...years) > year + 50) continue;
    const file = t.credit.toLowerCase();
    // 旗・旗印を優先し、年号がその年代に近いほど高く
    const near = years.length ? (years.some((y) => Math.abs(y - year) <= 100) ? 2 : 0) : 1;
    const score = (/flag of|banner of|royal standard/.test(file) ? 3 : /coat of arms|arms of/.test(file) ? 2 : 1) + (file.includes(name.toLowerCase()) ? 2 : 0) + near;
    if (score > bestScore) { bestScore = score; best = t; }
  }
  return best;
}

// 架空の紋章旗（実在の紋章ではない）：名前から決まる分割と色
const METALS = ["#f2c230", "#f3f1ea"];
const COLOURS = ["#b3221f", "#1f4d9a", "#1f6b3a", "#222222", "#6b2a73"];
function generatedBanner(name) {
  const h = crypto.createHash("sha1").update(name).digest();
  const metal = METALS[h[0] % 2], colour = COLOURS[h[1] % COLOURS.length], colour2 = COLOURS[(h[1] + 1 + (h[2] % 4)) % COLOURS.length];
  const [a, b] = h[3] % 2 ? [metal, colour] : [colour, metal];
  const shapes = [
    `<rect width="30" height="20" fill="${a}"/><rect x="15" width="15" height="20" fill="${b}"/>`, // 縦二分
    `<rect width="30" height="20" fill="${a}"/><rect y="10" width="30" height="10" fill="${b}"/>`, // 横二分
    `<rect width="30" height="20" fill="${a}"/><rect x="15" width="15" height="10" fill="${b}"/><rect y="10" width="15" height="10" fill="${b}"/>`, // 四分
    `<rect width="30" height="20" fill="${a}"/><path d="M0 0L30 20V14L9 0z" fill="${b}"/>`, // 斜帯
    `<rect width="30" height="20" fill="${a}"/><path d="M0 20L15 6L30 20V14L15 0L0 14z" fill="${b}"/>`, // 山形
    `<rect width="30" height="20" fill="${a}"/><rect x="12" width="6" height="20" fill="${b}"/><rect y="7" width="30" height="6" fill="${b}"/>`, // 十字
    `<rect width="30" height="20" fill="${a}"/><path d="M0 0L30 20M30 0L0 20" stroke="${b}" stroke-width="4"/>`, // 斜十字
    `<rect width="30" height="20" fill="${b}"/><rect x="3" y="3" width="24" height="14" fill="${a}"/>`, // 縁取り
    `<rect width="30" height="20" fill="${a}"/><rect width="30" height="6" fill="${b}"/>`, // 上部
  ];
  const charge = h[5] % 3 === 0 ? `<circle cx="15" cy="10" r="3.2" fill="${colour2 === a ? b : colour2}" stroke="${metal}" stroke-width="0.6"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20" width="300" height="200">${shapes[h[4] % shapes.length]}${charge}</svg>\n`;
}

// 同じ国でも年代で呼び名が違うもの
const ERA_NAMES = { 1815: { Spain: "スペイン王国（ブルボン朝）" }, 1650: { Spain: "スペイン（ハプスブルク朝）" } };

// 同じ国でも年代で旗が違うもの（年 → 国 → 候補）
const ERA_FLAGS = {
  1530: { Prussia: ["Flag of Ducal Prussia.svg", "Banner of Ducal Prussia.svg"] },
  1650: { Prussia: ["Flag of Ducal Prussia.svg", "Banner of Ducal Prussia.svg"], Spain: ["Flag of Cross of Burgundy.svg"] },
  1815: {
    Spain: ["Flag of Spain (1785–1873, 1875–1931).svg", "Flag of Spain (1785-1873 and 1875-1931).svg"],
    Portugal: ["Flag of Portugal (1830).svg", "Flag of the Kingdom of Portugal (1816–1830).svg"],
    "Kingdom of Sardinia": ["Flag of the Kingdom of Sardinia (1816-1848).svg", "Flag of the Kingdom of Sardinia.svg"],
    France: ["Flag of the Kingdom of France (1814-1830).svg", "Royal Standard of the King of France.svg"],
  },
};

async function flagFor(name, info, credits, year) {
  info = { ...info, flags: [...(ERA_FLAGS[year]?.[name] ?? []), ...info.flags] };
  // 1) 選んでおいた旗（手元・Commons のファイル名）→ 2) 集めた旗・紋章から国名と年代で探す → 3) 架空の紋章旗
  const her = heraldryFor(name, year);
  const candidates = [...info.flags, ...(her ? [`local:${her.src}`] : [])];
  if (her) credits[her.src] ??= { source: "Wikimedia Commons", file: her.credit.replace(/^Wikimedia Commons: /, ""), page: her.page, license: "Commons の各ファイル頁を参照（歴史的な旗・紋章の多くはパブリックドメイン）" };
  for (const c of candidates) {
    if (c.startsWith("local:")) {
      const p = c.slice(6);
      if (fs.existsSync(path.join("public", p))) return p;
      continue;
    }
    const out = `flags/hist/${slug(c.replace(/\.[a-z]+$/i, ""))}.png`;
    const dest = path.join("public", out);
    const miss = path.join(CACHE, "missing", slug(c));
    if (fs.existsSync(dest)) { credits[out] ??= credit(c); return out; }
    if (OFFLINE || fs.existsSync(miss)) continue;
    const t0 = Date.now();
    let res = await politeFetch(commonsUrl(c));
    // 名前が転送されているファイル（例：Flag of the United Kingdom → … (1-2).svg）は、説明ページから本当の名前を読む
    if (res.status === 404) {
      const page = await politeFetch(`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(c.replace(/ /g, "_"))}`);
      const real = page.ok ? (await page.text()).match(/upload\.wikimedia\.org\/wikipedia\/commons\/[0-9a-f]\/[0-9a-f]{2}\/([^"'?\s<>]+?\.(?:svg|png))/i)?.[1] : null;
      if (real) res = await politeFetch(commonsUrl(decodeURIComponent(real)));
    }
    console.log(`  ${res.status} ${c} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    if (!res.ok) { if (res.status === 404) fs.writeFileSync(miss, "404"); continue; }
    const body = Buffer.from(await res.arrayBuffer());
    if (body.subarray(1, 4).toString() !== "PNG") continue;
    fs.writeFileSync(dest, body);
    credits[out] = credit(c);
    return out;
  }
  const out = `flags/gen/${slug(name)}.svg`;
  fs.writeFileSync(path.join("public", out), generatedBanner(name));
  credits[out] = { source: "自動生成", file: `${info.ja}（架空の紋章旗）`, page: "", license: "実在の旗・紋章ではない（史料の旗が見つからない国の目印）" };
  return out;
}
const credit = (file) => ({ source: "Wikimedia Commons", file, page: `https://commons.wikimedia.org/wiki/File:${file.replace(/ /g, "_")}`, license: "Commons の各ファイル頁を参照（歴史的な旗・紋章の多くはパブリックドメイン）" });

// ---------- 本体 ----------
async function geojsonOf(year) {
  const file = path.join(CACHE, `world_${year}.geojson`);
  if (!fs.existsSync(file)) {
    if (OFFLINE) throw new Error(`${file} が無い（OFFLINE=1）`);
    const res = await fetch(`https://raw.githubusercontent.com/aourednik/historical-basemaps/master/geojson/world_${year}.geojson`, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error(`historical-basemaps ${year}: ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return JSON.parse(fs.readFileSync(file, "utf8")).features.filter((f) => f.geometry);
}

async function build(stage, base, credits) {
  const shapes = await geojsonOf(stage.year);
  const provinces = base.provinces;
  // 1) 州の中心が入る歴史的国家
  const owner = provinces.map((p) => {
    const name = shapes.find((f) => contains(f.geometry, p.lon, p.lat))?.properties.NAME?.trim();
    return name || null;
  });
  // 1650 の「Luxembourg」の塊は実際にはスペイン領ネーデルラント
  if (stage.year === 1650) owner.forEach((o, i) => { if (o === "Luxembourg") owner[i] = "Spanish Netherlands"; });
  // 2) 年代ごとの置き換え（帝国の分割など）
  for (const [polity, keys] of Object.entries(OVERRIDES[stage.year] ?? {})) {
    for (const key of keys) {
      const [cc, name] = key.split(":");
      provinces.forEach((p, i) => { if (p.country === cc && (name === "*" || p.name === name)) owner[i] = polity; });
    }
  }
  // 1815 の神聖ローマ帝国の残り（データの境界ずれ）は最寄りへ
  owner.forEach((o, i) => { if (o === "Holy Roman Empire" && stage.year >= 1530) owner[i] = null; });
  // 3) 海上の州・名前の無い州・表に無い国は、いちばん近い（表にある国の）州へ
  owner.forEach((o, i) => { if (o && !POLITIES[o]) { console.warn(`  ${stage.year}: 表に無い国 ${o}（最寄りへ）`); owner[i] = null; } });
  for (let pass = 0; pass < 3 && owner.some((o) => !o); pass++) {
    const fixed = owner.map((o, i) => [o, i]).filter(([o]) => o);
    owner.forEach((o, i) => {
      if (o) return;
      let best = null, bd = Infinity;
      for (const [po, j] of fixed) { const d = km([provinces[i].lon, provinces[i].lat], [provinces[j].lon, provinces[j].lat]); if (d < bd) { bd = d; best = po; } }
      owner[i] = best;
    });
  }
  // 4) 国の一覧
  const names = [...new Set(owner)];
  const subjects = SUBJECTS[stage.year] ?? {};
  for (const lord of Object.values(subjects)) if (!names.includes(lord) && names.some((n) => subjects[n] === lord)) throw new Error(`${stage.year}: 宗主 ${lord} が地図に無い`);
  const countries = [];
  for (const name of names) {
    const info = POLITIES[name];
    const mine = provinces.filter((_, i) => owner[i] === name);
    const cx = mine.reduce((s, p) => s + p.lon, 0) / mine.length, cy = mine.reduce((s, p) => s + p.lat, 0) / mine.length;
    const at = info.capital ?? [cx, cy];
    const cap = mine.reduce((b, p) => (km([p.lon, p.lat], at) < km([b.lon, b.lat], at) ? p : b), mine[0]);
    countries.push({
      id: slug(name), name, nameJa: ERA_NAMES[stage.year]?.[name] ?? info.ja, owner: slug(subjects[name] && names.includes(subjects[name]) ? subjects[name] : name),
      subregion: "", capital: [cap.lon, cap.lat], capProvince: cap.id, label: [cx, cy],
      // 絶対王政は近世から（中世のフランス・イングランドなどは封建君主制）
      flag: await flagFor(name, info, credits, stage.year), party: null,
      ideology: info.ideology === 2 && stage.year < 1600 && !["Byzantine Empire", "Ottoman Empire", "Spain", "Archduchy of Austria"].includes(name) ? 1 : info.ideology,
    });
  }
  // 5) 国どうしの隣接（陸：州の境界、海：300km 以内の海岸の州）
  const idOf = (i) => slug(owner[i]);
  const adjacency = Object.fromEntries(countries.map((c) => [c.id, new Set()]));
  const arcsOf = (g) => (g.type === "Polygon" ? g.arcs.flat() : g.type === "MultiPolygon" ? g.arcs.flat(2) : []).map((a) => (a < 0 ? ~a : a));
  const users = new Map();
  for (const g of base.topology.objects.raw.geometries) for (const a of new Set(arcsOf(g))) (users.get(a) ?? users.set(a, []).get(a)).push(g.properties.id);
  const coastal = new Set();
  for (const list of users.values()) {
    if (list.length === 1) coastal.add(list[0]);
    for (const a of list) for (const b of list) if (idOf(a) !== idOf(b)) adjacency[idOf(a)].add(idOf(b));
  }
  const coast = [...coastal];
  for (const a of coast) for (const b of coast) {
    if (idOf(a) === idOf(b) || adjacency[idOf(a)].has(idOf(b))) continue;
    if (km([provinces[a].lon, provinces[a].lat], [provinces[b].lon, provinces[b].lat]) < 300) { adjacency[idOf(a)].add(idOf(b)); adjacency[idOf(b)].add(idOf(a)); }
  }
  const data = {
    meta: { title: `欧州 ${stage.year}年 ${stage.title}`, date: `${stage.year}`, sources: ["国境: aourednik/historical-basemaps (GPL-3.0)", "州: Natural Earth 10m admin-1 (public domain)", "神聖ローマ帝国の諸侯への分割は近似", "旗・紋章: Wikimedia Commons ほか（flags.json）／見つからない国は架空の紋章旗"] },
    countries,
    provinces: provinces.map((p, i) => ({ ...p, country: idOf(i), flag: null })),
    adjacency: Object.fromEntries(Object.entries(adjacency).map(([k, v]) => [k, [...v].sort()])),
    // 地図の地域番号（pref）は国の並び順（1 始まり）。現代の国の番号のままだと国名ラベルが別の国に出る
    topology: {
      ...base.topology,
      objects: { raw: { ...base.topology.objects.raw, geometries: base.topology.objects.raw.geometries.map((g) => ({ ...g, properties: { ...g.properties, pref: countries.findIndex((c) => c.id === idOf(g.properties.id)) + 1 } })) } },
    },
  };
  fs.writeFileSync(`public/data/medieval-${stage.year}.json`, JSON.stringify(data));
  const gen = countries.filter((c) => c.flag.startsWith("flags/gen/")).length;
  console.log(`medieval-${stage.year}: ${countries.length} か国（自前の旗 ${countries.length - gen}・架空の紋章旗 ${gen}）`);
  // 自己チェック
  if (data.provinces.some((p) => !adjacency[p.country])) throw new Error(`${stage.year}: 国の無い州がある`);
  if (data.topology.objects.raw.geometries.some((g) => g.properties.pref < 1)) throw new Error(`${stage.year}: 地図の地域番号が国と合わない`);
  for (const c of countries) if (!fs.existsSync(path.join("public", c.flag))) throw new Error(`${stage.year}: ${c.name} の旗ファイルが無い`);
}

for (const dir of [CACHE, path.join(CACHE, "missing"), "public/flags/hist", "public/flags/gen"]) fs.mkdirSync(dir, { recursive: true });
const base = JSON.parse(fs.readFileSync("public/data/europe-modern.json", "utf8"));
const flagsJson = JSON.parse(fs.readFileSync("public/data/flags.json", "utf8"));
// 作り直す旗の出典は一度消して付け直す（消えたファイルの出典を残さない）
for (const k of Object.keys(flagsJson.credits)) if (/^flags\/(hist|gen|her)\//.test(k)) delete flagsJson.credits[k];
const only = process.argv.slice(2).map(Number);
for (const stage of STAGES) if (!only.length || only.includes(stage.year)) await build(stage, base, flagsJson.credits);
fs.writeFileSync("public/data/flags.json", JSON.stringify(flagsJson));
