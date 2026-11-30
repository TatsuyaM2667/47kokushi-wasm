// シナリオ開始時の条約・同盟の枠組みと戦争。エンジンのデータ（scripts/build-engines.mjs）と画面の両方がここを読む。
// members はシナリオの国 id（日本は県の番号を文字列で）。
//   alliance = 同盟（攻め合えない）、pact = 停戦・不可侵（攻め合えない）、friendship = 関係が良いだけ（攻められる）

export interface TreatyFrame {
  name: string;
  members: string[];
  kind?: "alliance" | "pact" | "friendship";
  /** 有効な月数（既定 120） */
  months?: number;
}

export interface ScenarioTreaties {
  frames: TreatyFrame[];
  /** 開始時に戦争中の組（名前つき） */
  wars: [string, string, string][];
}

const NATO = ["USA", "GBR", "FRA", "DEU", "ITA", "POL", "CAN", "ESP", "NLD", "BEL", "NOR", "DNK", "PRT", "TUR", "GRC", "CZE", "HUN", "ROU", "BGR", "SVK", "SVN", "HRV", "EST", "LVA", "LTU", "FIN", "SWE", "ALB", "MNE", "MKD", "LUX", "ISL"];

const SCENARIO_TREATIES: Record<string, ScenarioTreaties> = {
  japan: { frames: [{ name: "薩長同盟", members: ["35", "42", "43", "45"], months: 24 }], wars: [] },
  "1939": {
    frames: [
      { name: "鋼鉄協約（独伊同盟）", members: ["GER", "ITA"] },
      { name: "英仏ポーランド相互援助条約", members: ["GBR", "FRA", "POL"] },
      { name: "独ソ不可侵条約", members: ["GER", "SOV"], kind: "pact", months: 21 },
      { name: "日独防共協定", members: ["G740", "GER"], kind: "friendship" },
    ],
    wars: [["GER", "POL", "ポーランド侵攻"], ["G740", "G710", "日中戦争"]],
  },
  modern: {
    frames: [
      { name: "北大西洋条約機構（NATO）", members: NATO },
      { name: "集団安全保障条約（ロシア・ベラルーシ）", members: ["RUS", "BLR"] },
    ],
    wars: [["RUS", "UKR", "ロシア・ウクライナ戦争"]],
  },
  m1000: {
    frames: [{ name: "帝国の諸侯（オットー朝の神聖ローマ帝国）", members: ["holy-roman-empire", "duchy-of-bavaria", "duchy-of-swabia", "duchy-of-franconia", "duchy-of-lorraine", "duchy-of-carinthia", "papal-states"], months: 36 }],
    wars: [["byzantine-empire", "bulgar-khanate", "ビザンツ・ブルガリア戦争"], ["caliphate-of-cordoba", "leon", "レコンキスタ"], ["caliphate-of-cordoba", "navarre", "レコンキスタ"]],
  },
  m1200: {
    frames: [
      { name: "シュタウフェン派", members: ["holy-roman-empire", "kingdom-of-sicily", "kingdom-of-france"] },
      { name: "ヴェルフ派", members: ["duchy-of-brunswick", "angevin-empire", "archbishopric-of-cologne"] },
    ],
    wars: [["angevin-empire", "kingdom-of-france", "アンジュー＝カペー戦争"], ["holy-roman-empire", "duchy-of-brunswick", "ドイツ王位争い"], ["castilla", "almohad-caliphate", "レコンキスタ"]],
  },
  m1400: {
    frames: [{ name: "ポーランド・ハンガリー友好", members: ["poland-lithuania", "kingdom-of-hungary"] }],
    wars: [["english-territory", "france", "百年戦争"], ["scotland", "english-territory", "スコットランド独立戦争"], ["ottoman-empire", "byzantine-empire", "コンスタンティノープル包囲"], ["teutonic-knights", "poland-lithuania", "ドイツ騎士団戦争"], ["castile", "granada", "レコンキスタ"]],
  },
  m1530: {
    frames: [
      { name: "ハプスブルク家（カール5世とフェルディナント1世）", members: ["spain", "archduchy-of-austria", "papal-states"] },
      { name: "シュマルカルデン同盟（プロテスタント諸侯）", members: ["electorate-of-saxony", "landgraviate-of-hesse"] },
      { name: "古き同盟（フランス・スコットランド）", members: ["france", "scotland"] },
    ],
    wars: [["ottoman-empire", "archduchy-of-austria", "オスマン・ハプスブルク戦争"], ["spain", "france", "イタリア戦争"]],
  },
  m1650: {
    frames: [
      { name: "ハプスブルク同盟", members: ["spain", "habsburg-monarchy", "electorate-of-bavaria"] },
      { name: "フランス・スウェーデン同盟", members: ["france", "sweden"] },
    ],
    wars: [["spain", "france", "西仏戦争"], ["ottoman-empire", "venice", "クレタ戦争"], ["polish-lithuanian-commonwealth", "tsardom-of-muscovy", "ロシア・ポーランド戦争"]],
  },
  m1815: {
    frames: [
      { name: "四国同盟", members: ["austrian-empire", "prussia", "russian-empire", "united-kingdom-of-great-britain-and-ireland"] },
      { name: "ドイツ連邦", members: ["austrian-empire", "prussia", "bavaria", "saxony", "hanover", "wurttemberg", "grand-duchy-of-hesse", "mecklenburg-schwerin", "thuringia"] },
    ],
    wars: [["russian-empire", "persia", "ロシア・ペルシア戦争"]],
  },
};

/** シナリオの条約（欧州・世界の 1939 年と現代は同じ国 id を使う） */
export function treatiesOf(scenario: string): ScenarioTreaties {
  const key = scenario === "world1939" ? "1939" : scenario === "worldmodern" ? "modern" : scenario;
  return SCENARIO_TREATIES[key] ?? { frames: [], wars: [] };
}
