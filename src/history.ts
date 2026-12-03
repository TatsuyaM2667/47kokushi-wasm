// 史実イベント（1939年・源平合戦・戦国時代）。日付になったとき、当事国が生きていれば起きる。
// 当事国（actor）がプレイヤーで choice があるときは、実行するか見送るかを選べる。
// 効果はエンジンの event 呼び出しになり、セーブの再生にも記録される。侵攻・併合は国境が接しているときだけ。
import type { WorldScenario } from "./scenarios";
import { GENPEI_EVENTS } from "./history-genpei";
import { SENGOKU_EVENTS } from "./history-sengoku";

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
  ...SENGOKU_EVENTS,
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
