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
  // 源平合戦（1180年8月、頼朝の挙兵）。id は scripts/build-japan-history.mjs の勢力 id。
  // 源氏方・平家方は御家人どうしの同盟（連合）として表す。寝返りは src/history-genpei.ts の出来事で起きる
  genpei: {
    frames: [
      { name: "源氏方（以仁王の令旨・伊豆と相模の挙兵）", members: ["yoritomo", "hojo", "miura", "wada", "doi"], months: 600 },
      {
        name: "平家方（平家一門と家人・目代）",
        members: ["taira", "ike", "ise-heishi", "oba", "ito", "hatano", "shibuya", "kajiwara", "kumagai", "hatakeyama", "kawagoe", "edo", "inage",
          "chida", "satake", "ashikaga-toshitsuna", "utsunomiya", "suruga", "jo", "kasahara", "suga", "harada", "yamaga", "usa", "taguchi", "seno",
          "saeki", "yuasa", "hasuike", "satsuma"],
        months: 600,
      },
      { name: "甲斐源氏の一門", members: ["takeda", "ichijo", "yasuda", "kagami"] },
      { name: "木曾義仲と信濃の味方", members: ["yoshinaka", "shigeno", "murayama"] },
      { name: "源氏の一門（頼朝・甲斐源氏・義仲）", members: ["yoritomo", "takeda", "yoshinaka", "hiraga", "nitta", "shida", "yukiie", "mino-genji", "omi-genji", "tada", "ishikawa"], kind: "friendship" },
      { name: "比企尼の恩（流人頼朝への仕送り）", members: ["yoritomo", "hiki"], kind: "friendship" },
      { name: "寒河尼（頼朝の乳母）と小山一族", members: ["yoritomo", "oyama", "shimokobe"], kind: "friendship" },
      { name: "房総平氏（千葉・上総）", members: ["chiba", "kazusa"], kind: "friendship" },
      { name: "南都北嶺（反平家の寺社）", members: ["kofukuji", "enryakuji", "kumano", "koya"], kind: "friendship" },
      { name: "鎮西の反平家（菊池・阿蘇・緒方）", members: ["kikuchi", "aso", "ogata"], kind: "friendship" },
    ],
    wars: [
      ["oba", "yoritomo", "石橋山の戦い前夜"],
      ["ito", "yoritomo", "八重姫と千鶴丸の因縁"],
      ["oba", "miura", "相模の争い"],
      ["hatakeyama", "miura", "衣笠城合戦前夜（小坪合戦）"],
      ["chiba", "chida", "結城浜の戦い前夜"],
      ["takeda", "suruga", "駿河の目代"],
      ["takeda", "suga", "伊那の菅冠者"],
      ["murayama", "kasahara", "市原の戦い前夜"],
      ["taira", "kofukuji", "南都の反平家"],
      ["taira", "in", "治承三年の政変（法皇の幽閉）"],
      ["kikuchi", "harada", "鎮西の反乱"],
      ["kono", "taira", "伊予の反乱"],
      ["mareyoshi", "hasuike", "土佐の源平"],
      ["satake", "kazusa", "常陸と上総の争い"],
    ],
  },
  // 戦国時代（1560年5月、桶狭間の戦いの直前）
  sengoku: {
    frames: [
      { name: "甲相駿三国同盟", members: ["takeda", "hojo", "imagawa"] },
      { name: "今川家と松平家（主従）", members: ["imagawa", "matsudaira"] },
      { name: "浅井・朝倉の盟約", members: ["azai", "asakura"] },
      { name: "三好長慶と将軍足利義輝の和睦（永禄元年）", members: ["miyoshi", "ashikaga"], months: 60 },
      { name: "関東管領方（長尾景虎と上野の国衆）", members: ["nagao", "nagano"] },
      { name: "毛利・大友の和議（のち破綻）", members: ["mori", "otomo"], kind: "pact", months: 12 },
    ],
    wars: [
      ["oda", "imagawa", "桶狭間の戦い前夜（尾張侵攻）"],
      ["oda", "saito", "美濃攻め"],
      ["takeda", "nagao", "川中島の戦い"],
      ["hojo", "satomi", "房総の争い"],
      ["hojo", "nagano", "上野をめぐる争い"],
      ["mori", "amago", "石見銀山の争奪"],
      ["shimazu", "ito", "日向・大隅の争い"],
      ["honganji", "asakura", "加賀一向一揆と朝倉家"],
      ["miyoshi", "hatakeyama", "河内攻め"],
      ["miyoshi", "tsutsui", "大和攻め（松永久秀）"],
      ["ryuzoji", "otomo", "肥前の争い"],
    ],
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
