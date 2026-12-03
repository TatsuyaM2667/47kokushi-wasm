// 史実イベント（1939年・源平合戦・戦国時代）。日付になったとき、当事国が生きていれば起きる。
// 当事国（actor）がプレイヤーで choice があるときは、実行するか見送るかを選べる。
// 効果はエンジンの event 呼び出しになり、セーブの再生にも記録される。侵攻・併合は国境が接しているときだけ。
import type { WorldScenario } from "./scenarios";

export type HistoryEffect =
  | { type: "attack"; target: string; ratio: number }
  | { type: "annex"; target: string }
  | { type: "stability"; target: string; delta: number }
  | { type: "ally"; target: string }
  /** 同盟・約束を破る（攻め込みはしない） */
  | { type: "break"; target: string };

export interface HistoryEvent {
  id: string;
  date: [number, number];
  scenarios: WorldScenario[];
  actor: string;
  title: string;
  text: string;
  /** プレイヤーが当事国のときの選択肢（無ければ自動で起きる） */
  choice?: string;
  effects: HistoryEffect[];
}

const BOTH: WorldScenario[] = ["1939", "world1939"];
const WORLD: WorldScenario[] = ["world1939"];
const GENPEI: WorldScenario[] = ["genpei"];
const SENGOKU: WorldScenario[] = ["sengoku"];

export const HISTORY_EVENTS: HistoryEvent[] = [
  {
    id: "1939-poland",
    date: [1939, 9],
    scenarios: BOTH,
    actor: "GER",
    choice: "白作戦を発動する",
    title: "ポーランド侵攻",
    text: "1939年9月1日、ドイツ軍がポーランド国境を越えた。ヨーロッパに再び大戦の火が上がる。",
    effects: [{ type: "attack", target: "POL", ratio: 0.75 }],
  },
  {
    id: "1939-allies",
    date: [1939, 9],
    scenarios: BOTH,
    actor: "GBR",
    title: "英仏の対独宣戦",
    text: "9月3日、イギリスとフランスはドイツに宣戦を布告した。両国の世論は戦争へ固まる。",
    effects: [
      { type: "stability", target: "GBR", delta: 6 },
      { type: "stability", target: "FRA", delta: 6 },
    ],
  },
  {
    id: "1939-soviet-poland",
    date: [1939, 10],
    scenarios: BOTH,
    actor: "SOV",
    choice: "ポーランド東部へ進軍する",
    title: "ソ連のポーランド侵攻",
    text: "独ソ不可侵条約の秘密議定書に従い、赤軍が東からポーランドへ進んだ。",
    effects: [{ type: "attack", target: "POL", ratio: 0.35 }],
  },
  {
    id: "1939-winter-war",
    date: [1939, 12],
    scenarios: BOTH,
    actor: "SOV",
    choice: "フィンランドへ侵攻する",
    title: "冬戦争",
    text: "11月30日、ソ連がフィンランドへ侵攻した。雪と森の中で小国が大国に抗う。",
    effects: [{ type: "attack", target: "FIN", ratio: 0.3 }],
  },
  {
    id: "1940-weserubung",
    date: [1940, 4],
    scenarios: BOTH,
    actor: "GER",
    choice: "ヴェーザー演習作戦を発動する",
    title: "ヴェーザー演習作戦",
    text: "4月9日、ドイツはデンマークとノルウェーに同時に上陸した。北海の航路をめぐる戦い。",
    effects: [
      { type: "attack", target: "DEN", ratio: 0.15 },
      { type: "attack", target: "NOR", ratio: 0.25 },
    ],
  },
  {
    id: "1940-fall-gelb",
    date: [1940, 5],
    scenarios: BOTH,
    actor: "GER",
    choice: "黄色作戦を発動する",
    title: "黄色作戦",
    text: "5月10日、ドイツ軍が低地諸国へなだれ込んだ。主力はアルデンヌの森を抜けてフランスを目指す。",
    effects: [
      { type: "attack", target: "LUX", ratio: 0.05 },
      { type: "attack", target: "NED", ratio: 0.2 },
      { type: "attack", target: "BEL", ratio: 0.2 },
      { type: "attack", target: "FRA", ratio: 0.55 },
    ],
  },
  {
    id: "1940-italy",
    date: [1940, 6],
    scenarios: BOTH,
    actor: "ITA",
    choice: "英仏に宣戦する",
    title: "イタリア参戦",
    text: "6月10日、ムッソリーニはバルコニーから英仏への宣戦を告げた。アルプスで戦端が開く。",
    effects: [{ type: "attack", target: "FRA", ratio: 0.35 }],
  },
  {
    id: "1940-baltic",
    date: [1940, 6],
    scenarios: BOTH,
    actor: "SOV",
    choice: "バルト三国を併合する",
    title: "バルト三国の併合",
    text: "ソ連は最後通牒を突きつけ、エストニア・ラトビア・リトアニアに軍を進めた。",
    effects: [
      { type: "annex", target: "EST" },
      { type: "annex", target: "LAT" },
      { type: "annex", target: "LIT" },
    ],
  },
  {
    id: "1940-greece",
    date: [1940, 10],
    scenarios: BOTH,
    actor: "ITA",
    choice: "ギリシャへ侵攻する",
    title: "伊希戦争",
    text: "10月28日、イタリアはアルバニアからギリシャへ侵攻した。ギリシャは「否（オヒ）」と答えた。",
    effects: [{ type: "attack", target: "GRE", ratio: 0.4 }],
  },
  {
    id: "1941-balkans",
    date: [1941, 4],
    scenarios: BOTH,
    actor: "GER",
    choice: "バルカン作戦を発動する",
    title: "ユーゴスラビア侵攻",
    text: "4月6日、ドイツはユーゴスラビアとギリシャへ同時に攻め込んだ。",
    effects: [
      { type: "attack", target: "YUG", ratio: 0.35 },
      { type: "attack", target: "GRE", ratio: 0.25 },
    ],
  },
  {
    id: "1941-barbarossa",
    date: [1941, 6],
    scenarios: BOTH,
    actor: "GER",
    choice: "バルバロッサ作戦を発動する",
    title: "バルバロッサ作戦",
    text: "6月22日、史上最大の陸上侵攻が始まった。三百万の兵がソ連国境を越える。",
    effects: [{ type: "attack", target: "SOV", ratio: 0.8 }],
  },
  {
    id: "1939-sino",
    date: [1939, 10],
    scenarios: WORLD,
    actor: "G740",
    choice: "大陸の戦線を押し進める",
    title: "日中戦争",
    text: "盧溝橋事件以来の戦いは続く。日本軍は武漢を落としたが、中華民国は重慶に拠って抗戦をやめない。",
    effects: [{ type: "attack", target: "G710", ratio: 0.4 }],
  },
  {
    id: "1940-indochina",
    date: [1940, 9],
    scenarios: WORLD,
    actor: "G740",
    choice: "北部仏印へ進駐する",
    title: "仏印進駐",
    text: "フランスの敗北を受け、日本軍は援蒋ルートを断つため仏領インドシナへ進んだ。",
    effects: [{ type: "attack", target: "G815", ratio: 0.2 }],
  },
  {
    id: "1940-tripartite", date: [1940, 9], scenarios: WORLD, actor: "GER",
    title: "日独伊三国同盟", text: "9月27日、ベルリンで日本・ドイツ・イタリアの三国が軍事同盟を結んだ。枢軸が世界をまたいで手を組む。",
    effects: [{ type: "ally", target: "ITA" }, { type: "ally", target: "G740" }],
  },
  {
    id: "1941-pacific",
    date: [1941, 12],
    scenarios: WORLD,
    actor: "G740",
    choice: "開戦の聖断を下す",
    title: "真珠湾攻撃",
    text: "12月8日（日本時間）、日本海軍の機動部隊が真珠湾を攻撃した。南方ではマレー・フィリピン・蘭印へ同時に進攻する。",
    effects: [
      { type: "attack", target: "G4", ratio: 0.15 },
      { type: "attack", target: "G840", ratio: 0.2 },
      { type: "attack", target: "G821", ratio: 0.2 },
      { type: "attack", target: "G850", ratio: 0.2 },
    ],
  },
  {
    id: "1941-usa",
    date: [1941, 12],
    scenarios: WORLD,
    actor: "G2",
    title: "米国参戦",
    text: "「屈辱の日」。ルーズベルト大統領の演説の後、アメリカ合衆国は日本に宣戦した。",
    effects: [{ type: "stability", target: "G2", delta: 15 }],
  },
  // ---------- 源平合戦（治承・寿永の乱） ----------
  {
    id: "genpei-fujikawa", date: [1180, 10], scenarios: GENPEI, actor: "kai-genji", choice: "駿河へ攻め入る",
    title: "富士川の戦い",
    text: "甲斐源氏の武田信義が駿河の目代を討ち、平維盛の追討軍と富士川で向かい合った。夜、水鳥の羽音に驚いた平家の軍勢は戦わずに退いたという。",
    effects: [{ type: "attack", target: "taira", ratio: 0.6 }, { type: "stability", target: "taira", delta: -8 }],
  },
  {
    id: "genpei-kanasa", date: [1180, 11], scenarios: GENPEI, actor: "yoritomo", choice: "常陸の佐竹を討つ",
    title: "金砂城の戦い",
    text: "富士川から引き返した頼朝は、平家方の佐竹秀義を常陸の金砂城に攻めた。坂東の足元を固めてから西へ向かうという判断だった。",
    effects: [{ type: "attack", target: "satake", ratio: 0.5 }],
  },
  {
    id: "genpei-nanto", date: [1180, 12], scenarios: GENPEI, actor: "taira", choice: "南都を攻める",
    title: "南都焼討",
    text: "平重衡が反平家の拠点となった興福寺・東大寺を攻め、大仏殿まで焼け落ちた。平家への恨みは寺社と公家に深く残った。",
    effects: [{ type: "attack", target: "kofukuji", ratio: 0.7 }, { type: "stability", target: "taira", delta: -5 }],
  },
  {
    id: "genpei-kiyomori", date: [1181, 3], scenarios: GENPEI, actor: "taira",
    title: "平清盛の死",
    text: "閏2月4日、平清盛が熱病で没した。「頼朝の首を我が墓前に供えよ」と遺言したと伝わる。平家は大黒柱を失った。",
    effects: [{ type: "stability", target: "taira", delta: -15 }],
  },
  {
    id: "genpei-yokotagawara", date: [1181, 6], scenarios: GENPEI, actor: "yoshinaka", choice: "越後の城氏を討つ",
    title: "横田河原の戦い",
    text: "越後の城長茂が大軍で信濃へ攻め込んだが、木曾義仲は千曲川の横田河原でこれを破った。義仲は北陸へ勢力を伸ばしていく。",
    effects: [{ type: "attack", target: "jo", ratio: 0.6 }],
  },
  {
    id: "genpei-famine", date: [1181, 9], scenarios: GENPEI, actor: "taira",
    title: "養和の飢饉",
    text: "日照りと長雨で西国は大飢饉となった。都には餓死者があふれ、西国を地盤とする平家は兵糧の調達に苦しんだ。",
    effects: [{ type: "stability", target: "taira", delta: -8 }],
  },
  {
    id: "genpei-wabo", date: [1183, 3], scenarios: GENPEI, actor: "yoritomo", choice: "義仲と和睦する（義高を人質に）",
    title: "頼朝と義仲の和睦",
    text: "対立しかけた頼朝と義仲は、義仲の嫡男・義高を頼朝の娘・大姫の婿として鎌倉へ送ることで和睦した。",
    effects: [{ type: "ally", target: "yoshinaka" }],
  },
  {
    id: "genpei-kurikara", date: [1183, 5], scenarios: GENPEI, actor: "yoshinaka", choice: "倶利伽羅峠で夜襲をかける",
    title: "倶利伽羅峠の戦い",
    text: "平維盛の十万ともいう北陸追討軍を、義仲は砺波山の倶利伽羅峠で夜襲し、谷へ追い落とした。平家の主力はここで崩れた。",
    effects: [{ type: "attack", target: "taira", ratio: 0.8 }, { type: "stability", target: "taira", delta: -12 }],
  },
  {
    id: "genpei-miyakoochi", date: [1183, 7], scenarios: GENPEI, actor: "yoshinaka", choice: "都へ攻め上る",
    title: "平家の都落ちと義仲の入京",
    text: "平家は安徳天皇と三種の神器を奉じて西国へ落ちた。後白河法皇は比叡山に逃れて平家と別れ、義仲が都に入った。",
    effects: [{ type: "attack", target: "taira", ratio: 0.7 }, { type: "stability", target: "taira", delta: -10 }],
  },
  {
    id: "genpei-juei-senji", date: [1183, 10], scenarios: GENPEI, actor: "yoritomo",
    title: "寿永二年十月宣旨",
    text: "後白河法皇は宣旨を下し、東海・東山道の支配を頼朝に認めた。都で乱暴を働く義仲を見限り、院は頼朝を頼みとした。",
    effects: [{ type: "stability", target: "yoritomo", delta: 12 }, { type: "stability", target: "yoshinaka", delta: -10 }],
  },
  {
    id: "genpei-ujigawa", date: [1184, 1], scenarios: GENPEI, actor: "yoritomo", choice: "義仲追討の院宣を受け、範頼・義経を差し向ける",
    title: "義仲追討の院宣と宇治川の戦い",
    text: "法住寺合戦で院を襲った義仲に対し、法皇は追討の院宣を下した。源範頼・義経の軍は宇治川を押し渡り、義仲は粟津で討たれた。",
    effects: [{ type: "break", target: "yoshinaka" }, { type: "attack", target: "yoshinaka", ratio: 0.85 }, { type: "stability", target: "yoshinaka", delta: -25 }],
  },
  {
    id: "genpei-ichinotani", date: [1184, 2], scenarios: GENPEI, actor: "yoritomo", choice: "平家追討の院宣を受けて福原を攻める",
    title: "一ノ谷の戦い",
    text: "平家追討の院宣を得た範頼・義経は摂津の一ノ谷を攻めた。義経は鵯越から背後を突き、平家は海へ逃れた。",
    effects: [{ type: "attack", target: "taira", ratio: 0.7 }, { type: "stability", target: "taira", delta: -8 }],
  },
  {
    id: "genpei-yashima", date: [1185, 2], scenarios: GENPEI, actor: "yoritomo", choice: "嵐を突いて四国へ渡る",
    title: "屋島の戦い",
    text: "義経はわずかな船で嵐の中を阿波へ渡り、讃岐の屋島の平家の本陣を背後から襲った。那須与一の扇の的の逸話が残る。",
    effects: [{ type: "attack", target: "taira", ratio: 0.7 }],
  },
  {
    id: "genpei-dannoura", date: [1185, 3], scenarios: GENPEI, actor: "yoritomo", choice: "壇ノ浦で決戦する",
    title: "壇ノ浦の戦い",
    text: "関門海峡の壇ノ浦で源平最後の海戦が行われた。潮の流れが変わると平家は敗れ、安徳天皇は二位尼に抱かれて入水した。",
    effects: [{ type: "attack", target: "taira", ratio: 0.9 }, { type: "stability", target: "taira", delta: -30 }],
  },
  {
    id: "genpei-shugo-jito", date: [1185, 11], scenarios: GENPEI, actor: "yoritomo",
    title: "義経追討の院宣と文治の勅許",
    text: "法皇は一度は義経に頼朝追討の院宣を与えたが、北条時政の上洛で一転、義経追討の院宣を下し、守護・地頭の設置を頼朝に許した。武家政権の礎となる。",
    effects: [{ type: "stability", target: "yoritomo", delta: 15 }],
  },
  {
    id: "genpei-oshu", date: [1189, 7], scenarios: GENPEI, actor: "yoritomo", choice: "奥州へ出陣する",
    title: "奥州合戦",
    text: "藤原泰衡は頼朝の圧力に屈して義経を討ったが、頼朝は匿った罪を問うて自ら大軍を率いて奥州へ攻め入った。平泉の栄華は終わる。",
    effects: [{ type: "attack", target: "oshu", ratio: 0.85 }, { type: "stability", target: "oshu", delta: -20 }],
  },
  {
    id: "genpei-shogun", date: [1192, 7], scenarios: GENPEI, actor: "yoritomo",
    title: "征夷大将軍",
    text: "後白河法皇の崩御の後、頼朝は征夷大将軍に任じられた。鎌倉に武家の政権が開かれた。",
    effects: [{ type: "stability", target: "yoritomo", delta: 15 }],
  },
  // ---------- 戦国時代 ----------
  {
    id: "sengoku-okehazama", date: [1560, 5], scenarios: SENGOKU, actor: "oda", choice: "桶狭間の今川本陣を急襲する",
    title: "桶狭間の戦い",
    text: "5月19日、尾張へ攻め入った今川義元の本陣を、織田信長がわずかな手勢で急襲した。雨の中、義元は討ち取られた。今川家は当主を失い、松平元康は岡崎城に戻って自立する。",
    effects: [{ type: "stability", target: "imagawa", delta: -25 }, { type: "stability", target: "oda", delta: 12 }],
  },
  {
    id: "sengoku-matsudaira-independence", date: [1560, 6], scenarios: SENGOKU, actor: "matsudaira",
    title: "松平元康の自立",
    text: "義元の死を聞いた松平元康は、今川方が退いた岡崎城に入った。人質の身からようやく三河の主となる。",
    effects: [{ type: "break", target: "imagawa" }, { type: "stability", target: "matsudaira", delta: 10 }],
  },
  {
    id: "sengoku-norada", date: [1560, 8], scenarios: SENGOKU, actor: "azai", choice: "六角家に戦いを挑む",
    title: "野良田の戦い",
    text: "15歳の浅井賢政（のちの長政）が六角家の臣従から離れ、野良田で六角義賢の大軍を破った。北近江の自立が決まる。",
    effects: [{ type: "attack", target: "rokkaku", ratio: 0.6 }],
  },
  {
    id: "sengoku-etsuzan", date: [1560, 9], scenarios: SENGOKU, actor: "nagao", choice: "三国峠を越えて関東へ出陣する",
    title: "長尾景虎の関東出兵",
    text: "関東管領上杉憲政を奉じた長尾景虎が三国峠を越えた。関東の諸将が続々と加わり、翌春には十万ともいう大軍で小田原城を囲む。",
    effects: [{ type: "attack", target: "hojo", ratio: 0.6 }],
  },
  {
    id: "sengoku-kawanakajima", date: [1561, 9], scenarios: SENGOKU, actor: "takeda", choice: "八幡原で決戦する",
    title: "第四次川中島の戦い",
    text: "上杉政虎（謙信）と武田信玄が八幡原で激突した。啄木鳥戦法は見破られ、信玄の弟・信繁や山本勘助が討ち死にする激戦となった。",
    effects: [{ type: "attack", target: "nagao", ratio: 0.5 }, { type: "stability", target: "takeda", delta: -6 }, { type: "stability", target: "nagao", delta: -6 }],
  },
  {
    id: "sengoku-kiyosu", date: [1562, 1], scenarios: SENGOKU, actor: "oda", choice: "松平元康と同盟を結ぶ",
    title: "清洲同盟",
    text: "織田信長と松平元康が清洲城で同盟を結んだ。西の信長、東の元康が背中を預け合い、この同盟は本能寺まで20年続く。",
    effects: [{ type: "ally", target: "matsudaira" }],
  },
  {
    id: "sengoku-eiroku", date: [1565, 5], scenarios: SENGOKU, actor: "miyoshi", choice: "将軍御所を襲う",
    title: "永禄の変",
    text: "三好義継・三好三人衆と松永久通の軍勢が二条御所を襲い、将軍足利義輝を討った。剣豪将軍は自ら刀を振るって戦ったという。",
    effects: [{ type: "annex", target: "ashikaga" }],
  },
  {
    id: "sengoku-gassantoda", date: [1566, 11], scenarios: SENGOKU, actor: "mori", choice: "月山富田城の降伏を受け入れる",
    title: "月山富田城の開城",
    text: "毛利元就の長い兵糧攻めの末、尼子義久は月山富田城を開いて降った。毛利家は中国地方の覇者となる。",
    effects: [{ type: "attack", target: "amago", ratio: 0.85 }, { type: "stability", target: "amago", delta: -25 }],
  },
  {
    id: "sengoku-inabayama", date: [1567, 8], scenarios: SENGOKU, actor: "oda", choice: "稲葉山城を攻める",
    title: "稲葉山城の戦い",
    text: "西美濃三人衆を味方につけた信長が稲葉山城を落とし、斎藤龍興は伊勢長島へ逃れた。信長は城下を岐阜と改め、「天下布武」の印を使い始める。",
    effects: [{ type: "attack", target: "saito", ratio: 0.85 }, { type: "stability", target: "oda", delta: 8 }],
  },
  {
    id: "sengoku-oichi", date: [1567, 9], scenarios: SENGOKU, actor: "oda", choice: "妹・市を浅井長政に嫁がせる",
    title: "織田・浅井の同盟",
    text: "信長は妹の市を浅井長政に嫁がせ、上洛の道となる北近江と結んだ。浅井家には「朝倉を攻めない」という約束があったという。",
    effects: [{ type: "ally", target: "azai" }],
  },
  {
    id: "sengoku-joraku", date: [1568, 9], scenarios: SENGOKU, actor: "oda", choice: "足利義昭を奉じて上洛する",
    title: "信長の上洛",
    text: "信長は足利義昭を奉じて上洛の軍を起こし、観音寺城の六角義賢を追い、三好三人衆を畿内から退けた。義昭は第15代将軍となる。",
    effects: [{ type: "attack", target: "rokkaku", ratio: 0.8 }, { type: "attack", target: "miyoshi", ratio: 0.5 }, { type: "stability", target: "oda", delta: 10 }],
  },
  {
    id: "sengoku-suruga", date: [1568, 12], scenarios: SENGOKU, actor: "takeda", choice: "三国同盟を破って駿河へ攻め入る",
    title: "武田信玄の駿河侵攻",
    text: "信玄は甲相駿三国同盟を破って駿河へ攻め入り、今川氏真は掛川城へ逃れた。東からは徳川家康も遠江へ進んだ。北条氏康は怒って武田と手を切る。",
    effects: [{ type: "break", target: "imagawa" }, { type: "break", target: "hojo" }, { type: "attack", target: "imagawa", ratio: 0.75 }],
  },
  {
    id: "sengoku-kanegasaki", date: [1570, 4], scenarios: SENGOKU, actor: "azai", choice: "信長を裏切り、朝倉家に味方する",
    title: "金ヶ崎の退き口（浅井の離反）",
    text: "信長が越前の朝倉を攻めると、浅井長政は盟約を破って背後を突いた。信長は殿を羽柴秀吉らに任せ、朽木越えで京へ逃げ戻った。",
    effects: [{ type: "break", target: "oda" }, { type: "attack", target: "oda", ratio: 0.4 }],
  },
  {
    id: "sengoku-ishiyama", date: [1570, 9], scenarios: SENGOKU, actor: "honganji", choice: "門徒に檄を飛ばし、信長と戦う",
    title: "石山合戦の始まり",
    text: "本願寺顕如は諸国の門徒に檄を飛ばして信長に兵を挙げた。十年に及ぶ石山合戦の始まりである。",
    effects: [{ type: "attack", target: "oda", ratio: 0.4 }, { type: "stability", target: "honganji", delta: 10 }],
  },
  {
    id: "sengoku-mikatagahara", date: [1572, 12], scenarios: SENGOKU, actor: "takeda", choice: "西上作戦を進め、三方ヶ原で家康を討つ",
    title: "三方ヶ原の戦い",
    text: "信長包囲網に応じて西へ進んだ信玄は、浜松城から誘い出した徳川家康を三方ヶ原で大破した。",
    effects: [{ type: "attack", target: "matsudaira", ratio: 0.7 }, { type: "stability", target: "matsudaira", delta: -10 }],
  },
  {
    id: "sengoku-shingen-death", date: [1573, 4], scenarios: SENGOKU, actor: "takeda",
    title: "武田信玄の死",
    text: "西上の途中、信玄は病が重くなり信濃駒場で没した。「三年は喪を秘せ」と遺言したという。",
    effects: [{ type: "stability", target: "takeda", delta: -20 }],
  },
  {
    id: "sengoku-asakura-azai", date: [1573, 8], scenarios: SENGOKU, actor: "oda", choice: "朝倉・浅井を滅ぼす",
    title: "一乗谷と小谷城の落城",
    text: "信長は朝倉義景を一乗谷まで追って滅ぼし、返す刀で小谷城の浅井長政を攻め落とした。市と三人の娘は救い出された。",
    effects: [{ type: "attack", target: "asakura", ratio: 0.85 }, { type: "attack", target: "azai", ratio: 0.85 }],
  },
  {
    id: "sengoku-nagashino", date: [1575, 5], scenarios: SENGOKU, actor: "oda", choice: "設楽原で武田勢を迎え撃つ",
    title: "長篠の戦い",
    text: "織田・徳川の連合軍は設楽原に馬防柵を築き、攻め寄せた武田勝頼の軍を鉄砲で迎え撃った。武田家は多くの重臣を失う。",
    effects: [{ type: "attack", target: "takeda", ratio: 0.6 }, { type: "stability", target: "takeda", delta: -20 }],
  },
  {
    id: "sengoku-kenshin-death", date: [1578, 3], scenarios: SENGOKU, actor: "nagao",
    title: "上杉謙信の死",
    text: "関東への出陣を前に、謙信は春日山城で倒れ急死した。二人の養子が家督を争う御館の乱が始まる。",
    effects: [{ type: "stability", target: "nagao", delta: -25 }],
  },
  {
    id: "sengoku-koshu", date: [1582, 3], scenarios: SENGOKU, actor: "oda", choice: "甲州征伐を発する",
    title: "甲州征伐",
    text: "木曾義昌の寝返りを機に、織田信忠の軍が信濃・甲斐へ攻め入った。武田勝頼は天目山で自害し、武田家は滅んだ。",
    effects: [{ type: "attack", target: "takeda", ratio: 0.9 }, { type: "stability", target: "takeda", delta: -30 }],
  },
  {
    id: "sengoku-honnoji", date: [1582, 6], scenarios: SENGOKU, actor: "oda",
    title: "本能寺の変",
    text: "6月2日未明、明智光秀が京の本能寺を囲んだ。「是非に及ばず」。天下統一を目前にして、織田信長は炎の中に消えた。",
    effects: [{ type: "stability", target: "oda", delta: -35 }],
  },
];

/** エンジンの event 呼び出し（kind 1=侵攻 2=併合 3=士気 4=同盟 5=約束の破棄） */
export interface EventCall {
  kind: number;
  actor: number;
  target: number;
  value: number;
}

/** その月に起きる史実イベント */
export function dueEvents(scenario: string, year: number, month: number): HistoryEvent[] {
  return HISTORY_EVENTS.filter((e) => e.scenarios.includes(scenario as WorldScenario) && e.date[0] === year && e.date[1] === month);
}

/** イベントの効果をエンジンへの呼び出しに直す。faction は国 id → 勢力番号（無ければ 0） */
export function eventCalls(event: HistoryEvent, faction: (id: string) => number): EventCall[] {
  const actor = faction(event.actor);
  if (!actor) return [];
  return event.effects.flatMap((e): EventCall[] => {
    const target = faction(e.target);
    if (!target) return [];
    if (e.type === "attack") return [{ kind: 1, actor, target, value: Math.round(e.ratio * 100) }];
    if (e.type === "annex") return [{ kind: 2, actor, target, value: 0 }];
    if (e.type === "ally") return [{ kind: 4, actor, target, value: 0 }];
    if (e.type === "break") return [{ kind: 5, actor, target, value: 0 }];
    return [{ kind: 3, actor: target, target: 0, value: e.delta }];
  });
}
