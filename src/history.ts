// 史実イベント（1939年・源平合戦・戦国時代）。日付になったとき、当事国が生きていれば起きる。
// 当事国（actor）がプレイヤーで choice があるときは、実行するか見送るかを選べる。
// 効果はエンジンの event 呼び出しになり、セーブの再生にも記録される。侵攻・併合は国境が接しているときだけ。
import type { WorldScenario } from "./scenarios";
import { GENPEI_EVENTS } from "./history-genpei";

export type HistoryEffect = (
  | { type: "attack"; target: string; ratio: number }
  /** 併合。anywhere は国境が無くても（粛清・所領没収など） */
  | { type: "annex"; target: string; anywhere?: boolean }
  | { type: "stability"; target: string; delta: number }
  | { type: "ally"; target: string }
  /** 同盟・約束を破る（攻め込みはしない） */
  | { type: "break"; target: string }
  /** 寝返り：今の同盟をすべて解き、target の陣営に加わる（target が無ければ離れるだけ） */
  | { type: "defect"; target?: string }
  /** target の陣営に加わる（target とその同盟相手すべてと結ぶ） */
  | { type: "join"; target: string }
  /** 町を渡す（挙兵・恩賞）。town は「国・市区町村」。滅んだ・まだ現れていない家はここで蘇る */
  | { type: "town"; town: string }
  /** 本拠を移す */
  | { type: "capital"; town: string }
) & {
  /** この効果だけ別の家が行う（無ければイベントの当事者） */
  from?: string;
};

export interface HistoryEvent {
  id: string;
  date: [number, number];
  scenarios: WorldScenario[];
  actor: string;
  title: string;
  text: string;
  /** プレイヤーが当事国のときの選択肢（無ければ自動で起きる） */
  choice?: string;
  /** 当事者がまだ現れていない（滅んでいる）ときにも起きる（挙兵） */
  rise?: boolean;
  effects: HistoryEffect[];
}

const BOTH: WorldScenario[] = ["1939", "world1939"];
const WORLD: WorldScenario[] = ["world1939"];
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
  ...GENPEI_EVENTS,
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

/** エンジンの event 呼び出し（kind 1=侵攻 2=併合 3=士気 4=同盟 5=約束の破棄 6=本拠を移す 7=町を渡す・挙兵 8=寝返り 9=陣営に加わる） */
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

/**
 * イベントの効果をエンジンへの呼び出しに直す。
 * faction は家 id → 勢力番号（滅んでいれば 0）、any は滅んでいても番号を返す、town は「国・市区町村」→ 町番号（無ければ -1）
 */
export function eventCalls(event: HistoryEvent, faction: (id: string) => number, any: (id: string) => number = faction, town: (name: string) => number = () => -1): EventCall[] {
  return event.effects.flatMap((e): EventCall[] => {
    const who = e.from ?? event.actor;
    // 町を渡す・挙兵は、滅んだ家（まだ現れていない家）にもできる
    if (e.type === "town") {
      const actor = any(who), t = town(e.town);
      return actor && t >= 0 ? [{ kind: 7, actor, target: 0, value: t }] : [];
    }
    const actor = event.rise ? any(who) : faction(who);
    if (!actor) return [];
    if (e.type === "capital") {
      const t = town(e.town);
      return t >= 0 ? [{ kind: 6, actor, target: 0, value: t }] : [];
    }
    if (e.type === "defect") {
      const target = e.target ? faction(e.target) : 0;
      return [{ kind: 8, actor, target: 0, value: 0 }, ...(target ? [{ kind: 9, actor, target, value: 0 }] : [])];
    }
    const target = faction(e.target);
    if (!target) return [];
    if (e.type === "attack") return [{ kind: 1, actor, target, value: Math.round(e.ratio * 100) }];
    if (e.type === "annex") return [{ kind: 2, actor, target, value: e.anywhere ? 1 : 0 }];
    if (e.type === "ally") return [{ kind: 4, actor, target, value: 0 }];
    if (e.type === "join") return [{ kind: 9, actor, target, value: 0 }];
    if (e.type === "break") return [{ kind: 5, actor, target, value: 0 }];
    return [{ kind: 3, actor: target, target: 0, value: e.delta }];
  });
}
