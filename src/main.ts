import "./ui.css";
import { GameEngine, saveRevOk } from "./engine";

const OLD_SAVE = "このセーブは勢力を組み替える前のもの（源平は和田義盛を三浦党にまとめた）なので、続きから遊べない。新しく始めてほしい。";
import { cloudCode, cloudEnabled, conflicts, keepLocal, pullSave, pushSave, syncSaves, useCloudCode } from "./cloud";
import { colorOf } from "./map";
import type { TileMode } from "./map";
import { War3D } from "./war3d";
import { handleAudioInput, play, renderAudioSettings } from "./audio";
import type { Theater } from "./war3d";
import { isJapanHistory, isMedieval, isPreModern, loadScenario, type ScenarioData, type WorldScenario } from "./scenarios";
import { ERA_SITES, eraSiteState, type EraSite } from "./era-sites";
import { dueEvents, eventCalls, type HistoryEvent } from "./history";
import { treatiesOf } from "./treaties";
import { FLAG_ERAS, erasOf } from "./flag-era";
import { isColor, tintFlag } from "./tint";
import { animate } from "animejs";
import type { Odds, SaveData, Snapshot, TownView } from "./types";
import { PREF_NAMES, SPECIALS, STARS } from "../engine/data";

// ---------- 小道具 ----------
const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`要素が見つかりません: ${selector}`);
  return found;
};

const html = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

const NUM = (value: number): string => Math.round(value).toLocaleString("ja-JP");

const icon = (id: string): string => `<svg class="icon" aria-hidden="true"><use href="#i-${id}"></use></svg>`;

function flagImg(url: string | null | undefined, cls = "", color = "#555"): string {
  return url
    ? `<img class="flag ${cls}" src="${html(url)}" alt="" loading="lazy" decoding="async">`
    : `<span class="flag flag-blank ${cls}" style="background:${color}"></span>`;
}

// ---------- 旗データ ----------
interface FlagCredit {
  source: string;
  file: string;
  page?: string;
  license: string;
}
interface FlagsData {
  japan: { national: string | null; prefectures: (string | null)[] };
  credits: Record<string, FlagCredit>;
}
let flagsData: FlagsData = { japan: { national: null, prefectures: [] }, credits: {} };
/** 実際の県旗（変更前） */
const realPrefFlag = (pref: number): string | null => realm?.flags[pref - 1] ?? null;
/** 色を変える前の旗：プレイヤーが選んだ旗があればそれ */
const plainFlag = (pref: number): string | null => prefProfiles[pref - 1]?.img || realPrefFlag(pref);
/** 塗り直した旗（元の旗＋2色 → 画像）。prepareTints が作る */
const tinted = new Map<string, string>();
const tintKey = (src: string, p: PrefProfile): string => `${src}|${p.ink}|${p.bg}`;
/** 表示する旗 */
const prefFlag = (pref: number): string | null => {
  const src = plainFlag(pref), p = prefProfiles[pref - 1];
  return (src && p?.ink && tinted.get(tintKey(src, p))) || src;
};
async function prepareTints(): Promise<void> {
  for (const [i, p] of prefProfiles.entries()) {
    const src = p.ink ? plainFlag(i + 1) : null;
    if (!src || tinted.has(tintKey(src, p))) continue;
    try {
      tinted.set(tintKey(src, p), await tintFlag(src, p.ink, p.bg));
    } catch (error) {
      console.warn("旗の色を変えられなかった", src, error); // 元の色のまま出す
    }
  }
}

/** 旗画像として受け入れるのはこのサイト内の旗フォルダのファイルだけ（localStorage は改ざんされうる） */
const safeFlagPath = (value: unknown): string =>
  typeof value === "string" && /^flags\/[\w\-/]+\.(svg|png|webp)$/.test(value) && !value.includes("..") ? value : "";

// ---------- 県名・独自旗（この端末だけの表示設定） ----------
interface PrefProfile {
  name: string;
  /** 旗の代わりの印（絵文字など） */
  flag: string;
  /** 選んだ旗画像（flags/…）。空なら実際の県旗 */
  img: string;
  /** 紋の色と背景の色（#rrggbb）。空なら元の色 */
  ink: string;
  bg: string;
}
const DEFAULT_INK = "#1c1b18", DEFAULT_BG = "#f3efe2";
const PREF_PROFILE_KEY = "47kokushi.prefProfiles.v1";

function defaultPrefProfile(pref: number): PrefProfile {
  return { name: realm.names[pref - 1] ?? `${realm.words.unit}${pref}`, flag: "", img: "", ink: "", bg: "" };
}

function cleanPrefProfile(value: unknown, pref: number): PrefProfile {
  const source = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const name = typeof source.name === "string" ? source.name.trim().slice(0, 24) : "";
  const flag = typeof source.flag === "string" ? source.flag.trim().slice(0, 8) : "";
  const colored = isColor(source.ink) && isColor(source.bg);
  return { name: name || defaultPrefProfile(pref).name, flag, img: safeFlagPath(source.img), ink: colored ? String(source.ink) : "", bg: colored ? String(source.bg) : "" };
}

function loadPrefProfiles(): PrefProfile[] {
  const defaults = realm.names.map((_, i) => defaultPrefProfile(i + 1));
  try {
    const raw = localStorage.getItem(profileKey());
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults;
    return defaults.map((_, i) => cleanPrefProfile(parsed[i], i + 1));
  } catch {
    return defaults;
  }
}

/** 名前・旗の設定はシナリオごと（日本は以前からの保存場所のまま） */
const profileKey = (): string => (realm.id === "japan" ? PREF_PROFILE_KEY : `47kokushi.profiles.${realm.id}`);
let prefProfiles: PrefProfile[] = [];

function savePrefProfiles(): void {
  try {
    localStorage.setItem(profileKey(), JSON.stringify(prefProfiles));
  } catch {
    return;
  }
}

function prefLabel(pref: number): string {
  const profile = prefProfiles[pref - 1] ?? defaultPrefProfile(pref);
  return profile.flag ? `${profile.flag} ${profile.name}` : profile.name;
}

/** 地図の国名。源平・戦国は短く（「源頼朝（鎌倉殿）」→「源頼朝」） */
const mapLabels = (): string[] => realm.names.map((_, i) => (isJapanHistory(realm.id) ? prefLabel(i + 1).replace(/（[^）]*）/g, "") : prefLabel(i + 1)));

async function applyPrefProfiles(): Promise<void> {
  savePrefProfiles();
  await prepareTints();
  if (theaterLoaded === realm.id) {
    war.setPrefLabels(mapLabels());
    void war.setFlags([null, ...realm.names.map((_, i) => prefFlag(i + 1))]);
  }
  renderAll();
}

// ---------- 定数 ----------
const DIFFICULTY_LONG = ["イージー", "ノーマル", "ハード"];
const LENGTH_NAMES: Record<number, string> = { 1: "10年", 2: "20年", 3: "期限なし" };
const PERSONALITY_NAMES = ["好戦的", "慎重", "商人気質", "義理堅い", "野心家"];
const LEFT_TABS = [
  { id: "news", label: "報せ" },
  { id: "report", label: "戦果" },
  { id: "rank", label: "順位" },
  { id: "diplo", label: "外交" },
  { id: "talent", label: "人材" },
  { id: "brand", label: "名産" },
  { id: "research", label: "研究" },
  { id: "flag", label: "国旗" },
  { id: "menu", label: "記録" },
];

type Scenario = "japan" | WorldScenario;
const SCENARIOS: { id: Scenario; title: string; date: string; lead: string }[] = [
  { id: "japan", title: "列島統一", date: "2027年4月", lead: "47都道府県・1,741市区町村。知事として隣県を併せ、日本をひとつにまとめる。" },
  { id: "1939", title: "欧州の嵐", date: "1939年9月1日", lead: "ポーランド侵攻前夜の実際の国境。併合されたオーストリア、保護領ボヘミア、ダンツィヒ自由市まで。" },
  { id: "modern", title: "現代欧州", date: "現在", lead: "今日の国境と州。45か国・736州を、国旗と州旗とともに。" },
  { id: "world1939", title: "世界大戦前夜", date: "1939年9月1日", lead: "植民地帝国の時代の全世界。英仏の植民地、大日本帝国、満洲国、中華民国まで。" },
  { id: "worldmodern", title: "現代世界", date: "現在", lead: "今日の全世界の国と州。" },
  // 中世・近世ヨーロッパ（題と説明は scripts/build-medieval.mjs の STAGES と同じ）
  // 日本の歴史（題と説明は scripts/build-japan-history.mjs の STAGES と同じ）
  { id: "genpei", title: "源平合戦と鎌倉殿", date: "1180年（治承4年）8月", lead: "頼朝の挙兵から承久の乱まで。北条・三浦党（三浦・和田）・畠山・梶原・比企…坂東の御家人ひとりひとりが一つの家。寝返りと粛清の時代。" },
  { id: "sengoku", title: "戦国時代", date: "1560年（永禄3年）5月", lead: "桶狭間から関ヶ原まで。柴田・丹羽・真田・穴山・松永・荒木・宇喜多…武将ひとりひとりが一つの家。下剋上と寝返りの百年。" },
  { id: "m1000", title: "ビザンツ帝国の最盛期", date: "1000年", lead: "バシレイオス2世のビザンツ帝国とオットー3世の神聖ローマ帝国。キエフ・ルーシ、後ウマイヤ朝、第一次ブルガリア帝国。" },
  { id: "m1200", title: "十字軍の時代", date: "1200年", lead: "第4回十字軍の前夜。シュタウフェン朝とヴェルフ家が争う帝国、アンジュー帝国、ルーシ諸公国、シチリア王国。" },
  { id: "m1400", title: "百年戦争とオスマンの台頭", date: "1400年", lead: "縮んだビザンツにオスマン朝とティムール朝が迫る。カルマル同盟、ポーランド＝リトアニア、ドイツ騎士団、ブルゴーニュ公国。" },
  { id: "m1530", title: "カール5世とハプスブルク家", date: "1530年", lead: "スペインとオーストリアのハプスブルク家、宗教改革の諸侯、スレイマン1世のオスマン帝国。" },
  { id: "m1650", title: "ウェストファリア体制", date: "1650年", lead: "三十年戦争の後。分かれた帝国の選帝侯・諸侯、バルト海帝国スウェーデン、ポーランド＝リトアニア共和国。" },
  { id: "m1815", title: "ウィーン体制とドイツ連邦", date: "1815年", lead: "ナポレオン後のウィーン会議。ドイツ統一前のオーストリア帝国とプロイセン、ドイツ連邦の諸邦、両シチリア王国。" },
];
/** シナリオ選びの札に出す旗（すべて同梱のファイル） */
const SCENARIO_EMBLEMS: Partial<Record<Scenario, string>> = {
  genpei: "flags/kamon/sasa-rindo.png", sengoku: "flags/kamon/oda-emblem.png",
  "1939": "flags/Flag_of_Poland_1928_1980.svg", modern: "flags/iso-EU.svg", world1939: "flags/iso-UN.svg", worldmodern: "flags/iso-UN.svg",
  m1000: "flags/tpl/Golden_Greek_cross_and_discs_of_the_Byzantine_Empire.png", m1200: "flags/tpl/War_flag_of_the_Holy_Roman_Empire_1200_1350.png",
  m1400: "flags/tpl/Flag_of_Ottoman_Empire_1499_1517.png", m1530: "flags/tpl/Banner_of_Charles_V_as_Holy_Roman_Emperor.png",
  m1650: "flags/tpl/Flag_of_the_Habsburg_Monarchy.png", m1815: "flags/tpl/Flag_of_the_Austrian_Empire_1804_1867.png",
};

const JAPAN_THEATER: Theater = {
  id: "japan", topology: "data/municipalities.json", routes: "data/routes.json",
  center: [137.5, 36.5], scale: 4, home: [136.2, 36.4, 66], maxDistance: 150, unitBase: 0.045, dem: "data/dem-japan.json",
};

// ---------- シナリオ（日本・欧州・世界で同じルールと画面。勢力名・旗・地図・言葉だけが違う） ----------
interface Realm {
  id: Scenario;
  names: string[];
  stars: number[];
  flags: (string | null)[];
  /** 選べる勢力（開始時に領土を持つ国）と、開始時の町の数 */
  playable: number[];
  startTowns: number[];
  /** 国 id（史実イベント用。日本は空） */
  ids: string[];
  data: ScenarioData | null;
  words: { unit: string; town: string; towns: string; capital: string; election: string; start: string; official: string };
}
const JAPAN_WORDS: Realm["words"] = { unit: "県", town: "町", towns: "市町村", capital: "県庁", election: "知事選", start: "この県で始める", official: "知事として天下を目指す" };
const MEDIEVAL_WORDS: Realm["words"] = { unit: "国", town: "地域", towns: "地域", capital: "首都", election: "諸侯会議", start: "この国で始める", official: "君主として欧州の覇権を目指す" };
const JAPAN_HISTORY_WORDS: Realm["words"] = { unit: "家", town: "郷", towns: "郷", capital: "居城", election: "評定", start: "この家で始める", official: "大名として天下統一を目指す" };
const WORLD_WORDS: Realm["words"] = { unit: "国", town: "地域", towns: "地域", capital: "首都", election: "総選挙", start: "この国で始める", official: "国の指導者として覇権を目指す" };

function japanRealm(startTowns: number[]): Realm {
  return {
    id: "japan", names: PREF_NAMES, stars: STARS, flags: PREF_NAMES.map((_, i) => flagsData.japan.prefectures[i] ?? null),
    playable: PREF_NAMES.map((_, i) => i + 1), startTowns, ids: [], data: null, words: JAPAN_WORDS,
  };
}
let japan: Realm;

async function loadRealm(id: Scenario): Promise<Realm> {
  if (id === "japan") return japan;
  const data = await loadScenario(id);
  const index = new Map(data.countries.map((c, i) => [c.id, i + 1]));
  // 植民地などは開始時の支配国の領土として数える（エンジンの INITIAL_OWNER と同じ）
  const startTowns = data.countries.map(() => 0);
  for (const p of data.provinces) {
    const own = index.get(p.country) ?? 0;
    const owner = index.get(data.countries[own - 1]?.owner ?? "") ?? own;
    if (owner) startTowns[owner - 1]++;
  }
  return {
    id, names: data.countries.map((c) => c.nameJa || c.name), flags: data.countries.map((c) => c.flag),
    stars: startTowns.map((n) => (n > 120 ? 1 : n > 40 ? 2 : n > 15 ? 3 : n > 5 ? 4 : 5)),
    playable: data.countries.map((_, i) => i + 1).filter((f) => startTowns[f - 1] > 0), startTowns,
    ids: data.countries.map((c) => c.id), data, words: isJapanHistory(id) ? JAPAN_HISTORY_WORDS : isMedieval(id) ? MEDIEVAL_WORDS : WORLD_WORDS,
  };
}

let realm: Realm;
function setRealm(next: Realm): void {
  if (realm === next) return;
  realm = next;
  prefProfiles = loadPrefProfiles();
  adjacencyCache.clear();
  reachCache.clear();
}

const engines = new Map<Scenario, GameEngine>();
async function engineFor(id: Scenario): Promise<GameEngine> {
  let found = engines.get(id);
  if (!found) {
    found = await GameEngine.create(id);
    engines.set(id, found);
  }
  return found;
}

// ---------- 状態 ----------
let war: War3D;
let engine: GameEngine;
let snap: Snapshot;
let setupScenario: Scenario = "japan";
let theaterLoaded: Scenario | null = null;
let selectedPref = 13;
let selectedTown = 0;
/** 町を選ぶ。旗や名前の編集は、その土地の元の国ではなく、今の持ち主（地図に出ている旗）が対象になる */
function selectTown(id: number): void {
  selectedTown = id;
  const town = snap?.towns[id];
  if (town) selectedPref = town.o || town.p;
}
let selectedLength = 1;
let selectedDifficulty = 1;
/** 観察モード：人は操作せず、AI どうしの動きを眺める */
let selectedObserve = 0;
let autoPlay = false;
let autoSpeed = 1;
const MODE_NAMES = ["自分で遊ぶ", "観察（AIどうし）"];
/** 観察を始めるとき同盟・因縁を白紙に戻すシナリオ */
const BLANK_START = ["genpei", "sengoku"];
let leftTab = "news";
let attackFrom = -1;
/** 兵を移す行き先を地図で選んでいる間の、移す元と兵の数 */
let movePick: { from: number; amount: number } | null = null;
const pickBanner = document.createElement("div");
pickBanner.className = "pick-banner hidden";
function setMovePick(next: { from: number; amount: number } | null): void {
  movePick = next;
  if (next) {
    pickBanner.textContent = `${snap.towns[next.from]?.n ?? ""}から${NUM(next.amount)}兵を移す。地図で行き先の自領をクリック（Esc で取り消し）`;
    document.getElementById("map")?.append(pickBanner);
  }
  pickBanner.classList.toggle("hidden", !next);
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && movePick) {
    setMovePick(null);
    renderAll();
  }
});
let attackTroops = 0;
let lastResult = 0;
let townsByPref = new Map<number, TownView[]>();
let townIndexKey = "";
let engineReady = false;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const townById = (id: number): TownView | undefined => snap?.towns[id];
const factionById = (id: number) => snap.factions[id - 1] ?? snap.factions[0];
/** ターン番号 → 年月（開始年月はシナリオごとに違うので、今の日付から逆算する） */
const dateOf = (turn: number): string => {
  const m = snap.year * 12 + snap.month - 1 - snap.turn + turn;
  return `${Math.floor(m / 12)}年${(m % 12) + 1}月`;
};
const relationAt = (a: number, b: number): number => snap.rel[a * (snap.factions.length + 1) + b] ?? 0;
const treatyAt = (a: number, b: number): number => snap.treaty[a * (snap.factions.length + 1) + b] ?? 0;
function treatyNames(a: number, b: number): string {
  const t = treatyAt(a, b);
  const names: string[] = [];
  if (t & 1) names.push("同盟");
  if (t & 2) names.push("停戦");
  if (t & 4) names.push("交易");
  return names.join("・") || "なし";
}

/** 勢力番号 → 条約表の id（欧州・世界は国 id、日本は県の番号） */
const factionKey = (n: number): string => realm.ids[n - 1] ?? String(n);

/** 2勢力が共に入っている条約の枠組み（NATO・ドイツ連邦など） */
function treatyFrames(a: number, b: number): string[] {
  const ka = factionKey(a), kb = factionKey(b);
  return treatiesOf(realm.id).frames.filter((f) => f.kind !== "friendship" && f.members.includes(ka) && f.members.includes(kb)).map((f) => f.name);
}

/** 約束の中身：種類・枠組み・残りの月数 */
function treatyDetail(a: number, b: number): string {
  if (!treatyAt(a, b)) return "なし";
  const frames = treatyFrames(a, b);
  const months = snap.treatyTurns[a * (snap.factions.length + 1) + b] ?? 0;
  return `${treatyNames(a, b)}${frames.map((f) => `「${f}」`).join("")}・あと${months}か月`;
}

const reachCache = new Map<number, number>();
/** 攻め込める経路：0=不可 1=陸 2=航路（隣り合う町だけ） */
function reachTown(a: TownView, b: TownView): number {
  const key = a.id * 4096 + b.id;
  let value = reachCache.get(key);
  if (value === undefined) {
    value = engine.reachable(a.id, b.id);
    reachCache.set(key, value);
  }
  return value;
}
const ROUTE_NAMES = ["", "", "航路"];

const IDEOLOGIES = [
  { name: "民主主義", color: "#4f86b8", note: "収入+5%・支持+4" },
  { name: "君主制", color: "#b8954c", note: "士気の基準+5・守り+5%" },
  { name: "ファシズム", color: "#3b3b3b", note: "攻め+10%・支持-4" },
  { name: "共産主義", color: "#a32a1f", note: "徴兵・募兵+25%・収入-5%" },
];
// 中世・近世では同じ4つの体制を当時の呼び名で出す（効果は同じ）
const MEDIEVAL_IDEOLOGIES = [
  { ...IDEOLOGIES[0], name: "共和制" },
  { ...IDEOLOGIES[1], name: "封建君主制" },
  { ...IDEOLOGIES[2], name: "絶対王政" },
  { ...IDEOLOGIES[3], name: "神権政治" },
];
// 源平・戦国の日本では当時の政体の呼び名で
const JAPAN_HISTORY_IDEOLOGIES = [
  { ...IDEOLOGIES[0], name: "公家・朝廷" },
  { ...IDEOLOGIES[1], name: "武家（守護・御家人）" },
  { ...IDEOLOGIES[2], name: "戦国大名" },
  { ...IDEOLOGIES[3], name: "寺社・一揆" },
];
const ideologies = () => (isJapanHistory(realm.id) ? JAPAN_HISTORY_IDEOLOGIES : isMedieval(realm.id) ? MEDIEVAL_IDEOLOGIES : IDEOLOGIES);
/** 航空（飛行機）は中世では騎兵として見せる */
const AIR = () => (isPreModern(realm.id) ? "騎兵" : "航空");
const TECHS = [
  { name: "歩兵装備", note: "攻め +8%/段階" },
  { name: "要塞", note: "守り +8%/段階" },
  { name: "海軍", note: "航路での渡海の不利を軽減" },
  { name: "産業", note: "収入 +6%/段階" },
];

const adjacencyCache = new Map<number, number>();
function adjacentTown(a: TownView, b: TownView): boolean {
  const key = a.id * 4096 + b.id;
  const cached = adjacencyCache.get(key);
  if (cached !== undefined) return cached === 1;
  const value = engine.adjacent(a.id, b.id);
  adjacencyCache.set(key, value);
  return value > 0;
}

// ---------- 戦域 ----------
function worldTheater(r: Realm): Theater {
  const topology = r.data?.topology as Theater["topology"];
  if (isJapanHistory(r.id)) {
    // 源平・戦国：日本の地形に、当時の勢力で塗った市区町村。鉄道・近代の街並み・飛行機は無し
    return { ...JAPAN_THEATER, id: r.id, topology, routes: undefined, medieval: true, townStyle: "machiya" };
  }
  if (isMedieval(r.id)) {
    // 中世・近世：鉄道・近代都市・旅客機は無し。地形は欧州と同じ
    return { id: r.id, topology, center: [15, 50], scale: 2, home: [13, 50, 92], maxDistance: 240, unitBase: 0.16, dem: "data/dem-europe.json", demExag: 6, medieval: true, townStyle: "europe" };
  }
  if (r.id.startsWith("world")) {
    return {
      id: r.id, topology, center: [10, 20], scale: 1, home: [20, 30, 300], maxDistance: 700, unitBase: 0.5,
      dem: "data/dem-world.json", demExag: 10, routes: "data/rail-world.json", cities: "data/cities-world.json",
    };
  }
  return {
    id: r.id, topology, center: [15, 50], scale: 2, home: [13, 50, 92], maxDistance: 240, unitBase: 0.16,
    dem: "data/dem-europe.json", demExag: 6, routes: "data/rail-europe.json", cities: "data/cities-europe.json",
  };
}

/** 全国の名所（観光資源）：町ID → [種類, 名称] */
let sitesByTown = new Map<number, [string, string][]>();
/** 源平・戦国の社寺・城：町ID → その町にあるもの */
let eraSitesByTown = new Map<number, EraSite[]>();
/** 社寺の名前 → 神紋・寺紋 */
let shrineMons = new Map<string, FlagTemplate>();
const ERA_KIND_NAMES: Record<string, string> = {
  jinja: "神社", taisha: "大社", itsukushima: "神社", tera: "寺", pagoda: "塔", daibutsuden: "大仏殿", daibutsu: "大仏", konjikido: "阿弥陀堂",
  hoodo: "阿弥陀堂", sanjusangendo: "仏堂", yakata: "館", gosho: "御所", yamajiro: "城", tenshu: "城", nanbanji: "教会", shuri: "王城",
};

async function ensureTheater(target: Scenario): Promise<void> {
  if (theaterLoaded === target) return;
  eraSitesByTown = new Map();
  if (target === "japan") {
    await war.setTheater(JAPAN_THEATER);
    war.setEraSites([]);
    const res = await fetch(new URL("data/landmarks.json", document.baseURI));
    if (res.ok) {
      const data = (await res.json()) as { types: string[]; items: [number, number, number, string, number][] };
      war.setSites(data.items);
      sitesByTown = new Map();
      for (const [, , type, name, town] of data.items) {
        const list = sitesByTown.get(town) ?? [];
        list.push([data.types[type], name]);
        sitesByTown.set(town, list);
      }
    }
  } else {
    await war.setTheater(worldTheater(realm));
    sitesByTown = new Map();
    // 世界の名所（欧州は範囲内のものだけ）
    const sites = await fetch(new URL("data/landmarks-world.json", document.baseURI)).then((r) => (r.ok ? r.json() : { items: [] })) as { items: [number, number, number, string, number][] };
    // 中世・近世は近代の名所（エッフェル塔など）を出さない
    // 源平・戦国：その時代の社寺・城・館。いちばん近い町に結びつける
    const era = isJapanHistory(target) ? ERA_SITES : [];
    war.setEraSites(era);
    if (era.length) shrineMons = new Map((await loadShinmon()).map((t) => [t.place ?? "", t]));
    for (const site of era) {
      let best = -1, bd = Infinity;
      realm.data?.provinces.forEach((p, i) => {
        const d = (p.lon - site.lon) ** 2 + (p.lat - site.lat) ** 2;
        if (d < bd) { bd = d; best = i; }
      });
      if (best >= 0) eraSitesByTown.set(best, [...(eraSitesByTown.get(best) ?? []), site]);
    }
    war.setSites(isPreModern(target) ? [] : sites.items.filter(([lon, lat]) => target.startsWith("world") || (lon > -25 && lon < 60 && lat > 34 && lat < 72)));
  }
  await prepareTints();
  await war.setFlags([null, ...realm.names.map((_, i) => prefFlag(i + 1))]);
  war.setPrefLabels(mapLabels());
  theaterLoaded = target;
}

// ---------- タイトルと設定 ----------
function setLoad(text: string, ratio: number): void {
  $("#loadStatus").textContent = text;
  $<HTMLElement>("#loadBar").style.width = `${Math.round(ratio * 100)}%`;
}

function renderTitleFlags(): void {
  const urls = [...flagsData.japan.prefectures, ...Object.keys(flagsData.credits).filter((k) => k.startsWith("flags/iso-"))].filter(Boolean) as string[];
  // 毎回同じ並びにならないよう軽く混ぜる（表示だけでゲーム状態には入らない）
  const pick = urls.sort(() => Math.random() - 0.5).slice(0, 36);
  $("#titleFlags").innerHTML = [...pick, ...pick].map((u) => flagImg(u)).join("");
}

function hasSave(s: Scenario): boolean {
  return !!localStorage.getItem(GameEngine.saveKeyFor(s));
}

async function renderSetup(): Promise<void> {
  $("#scenarioCards").innerHTML = SCENARIOS.map((s) => {
    const emblem = s.id === "japan" ? flagsData.japan.national : SCENARIO_EMBLEMS[s.id] ?? null;
    return `<button class="scenario-card frame${s.id === setupScenario ? " selected" : ""}" data-action="pickScenario" data-scenario="${s.id}">
      ${flagImg(emblem, "scenario-emblem")}
      <span class="scenario-date">${s.date}</span>
      <strong>${s.title}</strong>
      <small>${s.lead}</small>
      ${hasSave(s.id) ? '<em class="save-mark">セーブあり</em>' : ""}
    </button>`;
  }).join("");

  const grid = $("#nationGrid");
  grid.innerHTML = `<p class="hint">地図を読み込んでいます…</p>`;
  const r = await loadRealm(setupScenario);
  if (r.id !== setupScenario) return; // 読み込み中に別のシナリオが選ばれた
  setRealm(r);
  await prepareTints();
  if (!r.playable.includes(selectedPref)) selectedPref = r.playable[0] ?? 1;
  $("#nationHeading").textContent = r.id === "japan" ? "都道府県を選ぶ" : "国を選ぶ";
  // 世界は大国から順に並べる
  const order = r.id === "japan" ? r.playable : [...r.playable].sort((a, b) => r.startTowns[b - 1] - r.startTowns[a - 1]);
  grid.innerHTML = order.map((id) => `<button class="nation-card${id === selectedPref ? " selected" : ""}" data-action="pickPref" data-pref="${id}">
      ${flagImg(prefFlag(id), "", colorOf(id))}<span>${html(prefLabel(id))}</span><i class="stars">${"★".repeat(r.stars[id - 1])}</i>
    </button>`).join("");
  renderNationDetail();
}

function choiceRow(action: string, values: number[], names: Record<number, string> | string[], current: number): string {
  return `<div class="choice-row">${values.map((v) => `<button class="${v === current ? "selected" : ""}" data-action="${action}" data-value="${v}">${(names as Record<number, string>)[v]}</button>`).join("")}</div>`;
}

function renderNationDetail(): void {
  const id = selectedPref;
  const meta = realm.data?.countries[id - 1];
  const subjects = meta ? realm.data?.countries.filter((x) => x.owner === meta.id && x.id !== meta.id) ?? [] : [];
  const head = `${flagImg(prefFlag(id), "flag-hero", colorOf(id))}
    <h3>${html(prefLabel(id))}</h3><p class="official">${html(meta ? meta.name : `${realm.names[id - 1]}${realm.words.official}`)}</p>`;
  const facts = `<dl class="facts"><dt>${realm.words.towns}</dt><dd>${realm.startTowns[id - 1] ?? 0}</dd><dt>難しさ</dt><dd>${"★".repeat(realm.stars[id - 1] ?? 3)}</dd>
    ${subjects.length ? `<dt>支配下</dt><dd>${subjects.slice(0, 12).map((x) => `${flagImg(x.flag, "flag-inline")}${html(x.nameJa)}`).join("<br>")}${subjects.length > 12 ? `<br>ほか${subjects.length - 12}` : ""}</dd>` : ""}
    ${meta?.party ? `<dt>与党</dt><dd>${flagImg(meta.party.flag, "flag-inline", "#333")}${html(meta.party.nameJa)}<small>${html(meta.party.name)}</small></dd>` : ""}
  </dl>`;
  $("#nationDetail").innerHTML = `<div class="detail-head">${head}</div>${facts}
    <h4>期間</h4>${choiceRow("selectLength", [1, 2, 3], LENGTH_NAMES, selectedLength)}
    <h4>難易度</h4>${choiceRow("selectDifficulty", [0, 1, 2], DIFFICULTY_LONG, selectedDifficulty)}
    <h4>遊び方</h4>${choiceRow("selectMode", [0, 1], MODE_NAMES, selectedObserve)}
    ${selectedObserve ? `<p class="hint">選んだ${realm.id === "japan" ? "県" : "国"}は視点になるだけで、ほかと同じく AI が動かす。月は自動で進む。${BLANK_START.includes(realm.id) ? "始めるときに同盟・因縁はいったん白紙に戻る。" : ""}</p>` : ""}
    <div class="detail-actions">
      <button class="primary big" data-action="start"${engineReady ? "" : " disabled"}>${realm.words.start}</button>
      ${hasSave(setupScenario) ? `<button data-action="continue" data-scenario="${setupScenario}">つづきから</button>` : ""}
    </div>`;
}

function showScreen(id: "title" | "setup" | "app"): void {
  for (const s of ["title", "setup", "app"]) $(`#${s}`).classList.toggle("hidden", s !== id);
  // Web版はセーブが無くても開ける（別の端末の引き継ぎコードを入れる）
  if (id === "title") $("#continueMenuBtn").toggleAttribute("disabled", !cloudEnabled && !SCENARIOS.some((s) => hasSave(s.id)));
  if (id === "app") requestAnimationFrame(() => war.resize());
}

// ---------- 上部バー ----------
interface Res {
  icon: string;
  label: string;
  value: string;
  cls?: string;
}

function renderTopbar(flag: string | null, color: string, name: string, sub: string, res: Res[], date: string, done: boolean): void {
  $("#hud").innerHTML = `
    <button class="nation-plate" data-action="leftTab" data-tab="rank">
      ${flagImg(flag, "flag-plate", color)}
      <span><strong>${html(name)}</strong><small>${html(sub)}</small></span>
    </button>
    <div class="res-strip">${res.map((r) => `<div class="res ${r.cls ?? ""}" title="${html(r.label)}">${icon(r.icon)}<span>${html(r.label)}</span><b>${r.value}</b></div>`).join("")}</div>
    <div class="clock">
      <div class="clock-date">${date}</div>
      ${done
        ? '<button class="end-turn done" data-action="showResult">決着・結果を見る</button>'
        : snap?.observe
          ? `<button class="end-turn" data-action="autoPlay">${autoPlay ? "❚❚ 止める" : "▶ 自動で進める"}</button><button class="speed-button" data-action="autoSpeed" title="速さ">×${autoSpeed}</button>${autoPlay ? "" : '<button class="speed-button" data-action="next" title="1か月だけ進める">+1月</button>'}`
          : '<button class="end-turn" data-action="next">月を進める</button>'}
    </div>
    <button class="menu-button" data-action="leftTab" data-tab="menu" aria-label="メニュー">≡</button>`;
}

function renderHud(): void {
  const self = snap.self;
  renderTopbar(prefFlag(snap.player), colorOf(snap.player), prefLabel(snap.player), `${ideologies()[self.ideology]?.name ?? ""}・${DIFFICULTY_LONG[snap.difficulty]}${snap.observe ? "・観察中" : ""}`, [
    { icon: "gold", label: "研究費", value: NUM(self.budget) },
    { icon: "rifle", label: "装備", value: NUM(self.equip) },
    { icon: "ship", label: "船", value: String(self.ships) },
    { icon: "plane", label: AIR(), value: `${self.air}<small>T${self.airTech}</small>` },
    { icon: "morale", label: "士気", value: String(self.morale) },
    { icon: "people", label: "支持", value: `${Math.round(self.support)}%`, cls: self.support < 52 ? "warn" : "good" },
    { icon: "hourglass", label: "行動力", value: `${snap.ap}/${snap.apMax}`, cls: "ap" },
    { icon: "map", label: "領土", value: `${self.towns}` },
    { icon: "medal", label: "順位", value: `${snap.rank}位` },
  ], `${snap.year}年<b>${snap.month}</b>月`, snap.result !== 0);
  $("#bottomInfo").innerHTML = `<span class="log-stamp">${dateOf(snap.turn)}</span>${html(snap.msg)}`;
}

function renderMap(): void {
  // 地図の吹き出しにもプレイヤーが付けた県名を出す
  war.update({ ...snap, factions: snap.factions.map((f) => ({ ...f, name: prefLabel(f.id) })) }, selectedTown);
  const selected = townById(selectedTown);
  const flagOwner = selected?.o ?? snap.player;
  war.setFlagLabel(prefProfiles[flagOwner - 1]?.flag ?? "", colorOf(flagOwner), flagOwner);
  $("#mapTitle").innerHTML = selected
    ? `${flagImg(prefFlag(selected.o), "flag-inline", colorOf(selected.o))}${html(prefLabel(selected.o))}<span>／${html(selected.n)}</span>`
    : html(prefLabel(selectedPref));
  $("#mapFooter").textContent = selected ? `${selected.n}　人口${selected.pop.toFixed(1)}万　${NUM(selected.tr)}兵` : `${realm.words.towns}を選んで命令を出す`;
  const rivals = snap.factions.filter((f) => f.alive && f.id !== snap.player).sort((a, b) => b.towns - a.towns).slice(0, 5);
  $("#mapLegend").innerHTML = [factionById(snap.player), ...rivals]
    .map((f) => `<span class="legend-item">${flagImg(prefFlag(f.id), "flag-inline", colorOf(f.id))}${html(prefLabel(f.id))}<b>${f.towns}</b></span>`)
    .join("");
  renderBlocs();
}

/** 町の社寺・城（その月にあるもの。焼けていれば焼け跡と書く） */
function eraSitesPanel(townId: number): string {
  const here = (eraSitesByTown.get(townId) ?? []).map((site) => [site, eraSiteState(site, snap.year, snap.month)] as const).filter(([, st]) => st > 0);
  if (!here.length) return "";
  return `<div class="panel-section"><h3>社寺・城<small>${here.length}</small></h3><ul class="site-list">${here
    .map(([site, st]) => {
      const mon = shrineMons.get(site.name);
      return `<li>${mon ? `<img class="site-mon" src="${html(mon.src)}" alt="${html(mon.kind)}" title="${html(mon.name)}" loading="lazy">` : ""}<em>${ERA_KIND_NAMES[site.kind] ?? ""}</em>${html(site.name)}${st === 2 ? "（焼け跡）" : ""}${mon?.mon ? `<small>　${html(mon.kind)}：${html(mon.mon)}</small>` : ""}<br><small>${html(site.note)}</small></li>`;
    })
    .join("")}</ul></div>`;
}

/** 同盟でつながった勢力の組（陣営）。代表は町のいちばん多い家 */
function blocs(): { leader: number; members: number[] }[] {
  const n = snap.factions.length;
  const parent = Array.from({ length: n + 1 }, (_, i) => i);
  const find = (a: number): number => (parent[a] === a ? a : (parent[a] = find(parent[a])));
  for (let a = 1; a <= n; a++) {
    if (!snap.factions[a - 1]?.alive) continue;
    for (let b = a + 1; b <= n; b++) if (snap.factions[b - 1]?.alive && treatyAt(a, b) & 1) parent[find(a)] = find(b);
  }
  const groups = new Map<number, number[]>();
  for (let a = 1; a <= n; a++) if (snap.factions[a - 1]?.alive) groups.set(find(a), [...(groups.get(find(a)) ?? []), a]);
  return [...groups.values()].map((members) => ({
    leader: members.reduce((x, y) => (factionById(y).towns > factionById(x).towns ? y : x)),
    members,
  }));
}

/** 源平の陣営名：頼朝（亡ければ北条）の陣営が源氏方、平家の陣営が平家方 */
function genpeiSide(members: number[]): 0 | 1 | 2 {
  if (realm.id !== "genpei") return 0;
  const id = (key: string) => realm.ids.indexOf(key) + 1;
  const genji = snap.factions[id("yoritomo") - 1]?.alive ? id("yoritomo") : id("hojo");
  if (members.includes(genji) && !members.includes(id("taira"))) return 1;
  if (members.includes(id("taira")) && !members.includes(genji)) return 2;
  return 0;
}

let blocMode = false;

function renderBlocs(): void {
  const list = blocs();
  const sides: number[] = [];
  const colors: string[] = [];
  for (const b of list) {
    const side = genpeiSide(b.members);
    const color = b.members.includes(snap.player) ? colorOf(snap.player) : colorOf(b.leader);
    for (const m of b.members) {
      sides[m] = side;
      if (b.members.length > 1) colors[m] = color;
    }
  }
  war.setBannerSides(sides);
  war.setOwnerColors(blocMode ? colors : null);
  if (!blocMode) return;
  const towns = (b: { members: number[] }) => b.members.reduce((sum, m) => sum + factionById(m).towns, 0);
  const shown = list.filter((b) => b.members.length > 1).sort((a, b) => towns(b) - towns(a)).slice(0, 6);
  $("#mapLegend").innerHTML = shown
    .map((b) => {
      const side = genpeiSide(b.members);
      const name = side === 1 ? "源氏方" : side === 2 ? "平家方" : `${prefLabel(b.leader)}の陣営`;
      return `<span class="legend-item">${flagImg(prefFlag(b.leader), "flag-inline", colorOf(b.leader))}${html(name)}<small>${b.members.length}家</small><b>${towns(b)}</b></span>`;
    })
    .join("") || `<span class="legend-item">同盟を結んだ陣営は無い</span>`;
}

// ---------- 日本：左パネル ----------
function advice(): string {
  const self = snap.self;
  const tips: string[] = [];
  const cut = snap.towns.filter((t) => t.o === snap.player && t.sc).length;
  if (cut > 0) tips.push(`補給が途切れた町が${cut}あり、兵が飢えている。補給拠点を置くか、${realm.words.capital}とつなぎ直す。`);
  if (self.budget < 60) tips.push("財源が苦しい。商業都市を優先して内政を回す。");
  if (self.support < 55) tips.push("支持が低下している。祭りと勝戦で民心を戻す。");
  if (snap.orders.length > 0) tips.push(`出陣中 ${snap.orders.length} 件。補給線が切れていないか確かめる。`);
  if (tips.length === 0) tips.push("領内は安定している。隣接する弱い町から少しずつ広げる好機。");
  return `<div class="panel-section advisor"><h3>参謀の進言</h3><ul class="advice-list">${tips.map((t) => `<li>${html(t)}</li>`).join("")}</ul></div>`;
}

function renderNewsPanel(): string {
  const items = snap.news.slice(0, 20).map((n) => `<li class="k${n.kind}"><em>${dateOf(n.turn)}</em>${html(n.text)}</li>`).join("");
  return `${advice()}<div class="panel-section"><h3>報せ</h3><ul class="news-list">${items || "<li>まだ報せはない。</li>"}</ul></div>`;
}

function renderReportPanel(): string {
  const rows = snap.factions
    .filter((f) => f.alive || f.towns > 0)
    .map((f) => `<tr class="${f.id === snap.player ? "mine" : ""}"><td>${flagImg(prefFlag(f.id), "flag-inline", colorOf(f.id))}${html(prefLabel(f.id))}</td>
      <td class="num">+${f.gained}</td><td class="num">-${f.lost}</td><td class="num">${f.captured}</td></tr>`)
    .join("");
  return `<div class="panel-section"><h3>今月の戦果</h3><p>${snap.report ? html(snap.report) : "大きな合戦はなかった。"}</p></div>
    <div class="panel-section"><h3>天下の戦果</h3>
    <table class="table"><thead><tr><th>勢力</th><th>得</th><th>失</th><th>攻略</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderRankPanel(): string {
  const rows = snap.rankIds.slice(0, 20).map((id, i) => {
    const f = factionById(id);
    return `<tr class="${id === snap.player ? "mine" : ""}"><td>${i + 1}</td><td>${flagImg(prefFlag(id), "flag-inline", colorOf(id))}${html(prefLabel(id))}</td>
      <td class="num">${f.towns}</td><td class="num">${NUM(f.troops)}</td></tr>`;
  }).join("");
  return `<div class="panel-section"><h3>列強順位</h3>
    <table class="table"><thead><tr><th>#</th><th>勢力</th><th>${realm.words.town}</th><th>兵</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderDiplomacyPanel(): string {
  const proposals = snap.proposals.map((code, i) => {
    const from = Math.floor(code / 10);
    const type = code % 10;
    const label = type === 0 ? "同盟" : type === 1 ? "停戦" : "交易";
    return `<div class="panel-section letter"><h3>${flagImg(prefFlag(from), "flag-inline", colorOf(from))}${html(prefLabel(from))}より書状</h3>
      <p>${label}の申し出が届いている。</p>
      <div class="row"><button class="small primary" data-action="proposal" data-index="${i}" data-accept="1">受ける</button>
      <button class="small" data-action="proposal" data-index="${i}" data-accept="0">断る</button></div></div>`;
  }).join("");
  const own = snap.towns.filter((t) => t.o === snap.player);
  const seen = new Set<number>();
  const rows: string[] = [];
  for (const target of snap.towns) {
    if (target.o === snap.player || seen.has(target.o)) continue;
    if (!own.some((t) => adjacentTown(t, target))) continue;
    seen.add(target.o);
    const f = factionById(target.o);
    const rel = relationAt(snap.player, target.o);
    rows.push(`<tr><td>${flagImg(prefFlag(f.id), "flag-inline", colorOf(f.id))}${html(prefLabel(f.id))}</td><td>${PERSONALITY_NAMES[f.personality]}<br><small>${ideologies()[f.ideology]?.name ?? ""}</small></td>
      <td class="num ${rel >= 0 ? "good" : "warn"}">${rel > 0 ? "+" : ""}${rel}</td><td>${treatyNames(snap.player, target.o)}</td>
      <td class="actions"><button class="small" data-action="diplo" data-target="${target.o}" data-type="0">同盟</button>
      <button class="small" data-action="diplo" data-target="${target.o}" data-type="1">停戦</button>
      <button class="small" data-action="diplo" data-target="${target.o}" data-type="2">交易</button></td></tr>`);
  }
  // 結んでいる約束（隣り合っていない相手も含む）と、プレイヤーが入っている枠組み
  const partners = snap.factions.filter((f) => f.alive && f.id !== snap.player && treatyAt(snap.player, f.id));
  const myFrames = treatiesOf(realm.id).frames.filter((f) => f.kind !== "friendship" && f.members.includes(factionKey(snap.player))
    && partners.some((p) => f.members.includes(factionKey(p.id))));
  const treatyRows = partners.map((f) => `<tr><td>${flagImg(prefFlag(f.id), "flag-inline", colorOf(f.id))}${html(prefLabel(f.id))}</td>
    <td>${html(treatyDetail(snap.player, f.id))}</td>
    <td class="actions"><button class="small danger" data-action="breakTreaty" data-target="${f.id}">破棄</button></td></tr>`).join("");
  const treaties = partners.length ? `<div class="panel-section"><h3>結んでいる約束<small>破棄は行動力不要</small></h3>
    <table class="table"><thead><tr><th>相手</th><th>約束</th><th></th></tr></thead><tbody>${treatyRows}</tbody></table>
    ${myFrames.map((f) => `<div class="row"><span class="grow">${html(f.name)}</span><button class="small danger" data-action="leaveFrame" data-frame="${html(f.name)}">枠組みから離脱</button></div>`).join("")}
    <p class="hint">同盟・停戦の相手には攻め込めない。破棄すると相手との関係が大きく下がり、相手の同盟国の信用と国内の支持も下がる。</p></div>` : "";
  return `${proposals}${treaties}<div class="panel-section"><h3>外交（行動力1）</h3>
    <table class="table"><thead><tr><th>勢力</th><th>気質</th><th>関係</th><th>約束</th><th></th></tr></thead>
    <tbody>${rows.join("") || "<tr><td colspan='5'>隣り合う勢力がない。</td></tr>"}</tbody></table>
    <p class="hint">申し出は行動力1。断られても行動力は戻らない。</p>
    <div class="row"><span class="grow">贈り物は申し出の画面から送る。</span><button class="small" data-action="giftToMenu">贈り物 (30)</button></div></div>`;
}

function renderTalentPanel(): string {
  const own = snap.towns.filter((t) => t.o === snap.player);
  const leaders = [...own].sort((a, b) => b.pop * (1 + b.co * 0.1) - a.pop * (1 + a.co * 0.1)).slice(0, 10);
  const scouts = [...own].sort((a, b) => b.growth - a.growth).slice(0, 6);
  const leaderRows = leaders.map((t, i) => `<tr class="${t.id === selectedTown ? "mine" : ""}"><td>${i + 1}</td>
    <td><button class="link-button" data-action="town" data-town="${t.id}">${html(t.n)}</button></td>
    <td class="num">${t.pop.toFixed(1)}</td><td>${SPECIALS[t.sp] ?? "—"}</td></tr>`).join("");
  const scoutRows = scouts.map((t) => `<li>${html(t.n)}（人口増 ${t.growth > 0 ? "+" : ""}${t.growth}%）</li>`).join("");
  return `<div class="panel-section"><h3>人材（有力都市）</h3>
    <table class="table"><thead><tr><th>#</th><th>町</th><th>万人</th><th>名産</th></tr></thead><tbody>${leaderRows}</tbody></table></div>
    <div class="panel-section"><h3>伸びる町</h3><ul class="news-list">${scoutRows}</ul></div>`;
}

function renderBrandPanel(): string {
  const counts = SPECIALS.map((_, i) => snap.towns.filter((t) => t.o === snap.player && t.sp === i).length);
  const rows = SPECIALS.map((name, i) => {
    const level = Math.min(Math.floor(counts[i] / 3), 3);
    return `<tr><td>${html(name)}</td><td class="num">${counts[i]}</td><td class="num pips">${"●".repeat(level)}${"○".repeat(3 - level)}</td></tr>`;
  }).join("");
  return `<div class="panel-section"><h3>名産とブランド</h3><p class="hint">同じ種類を3・6・10町でLv1・2・3。効果は重なる。</p>
    <table class="table"><thead><tr><th>種類</th><th>町</th><th>Lv</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderMenuPanel(): string {
  return `<div class="panel-section"><h3>記録</h3>
    <div class="stack">
      <button data-action="saveLocal">セーブする（自動保存あり）</button>
      <button data-action="loadLocal">セーブを読み込む</button>
      <button data-action="exportSave">セーブを書き出す</button>
      <button data-action="importSave">セーブを読み込む（ファイル）</button>
      <button data-action="credits">旗と地図の出典</button>
      ${cloudEnabled ? '<button data-action="continueMenu">別の端末で続ける</button>' : ""}
      ${offlineButton()}
      <button data-action="restart" class="danger">タイトルへ戻る</button>
    </div></div>
    ${renderAudioSettings()}
    <div class="panel-section"><h3>遊び方</h3>
      <p>毎月、行動力を使って内政・徴兵・出陣・外交を行う。月を進めると合戦と収入が解決し、他の勢力も動く。</p>
      <p>4年ごとの知事選で支持が50%を切ると落選。すべての町を取れば天下統一。</p></div>`;
}

function renderResearchPanel(): string {
  const self = snap.self;
  const ideo = ideologies()[self.ideology] ?? ideologies()[0];
  const pip = (level: number, max: number): string => `<span class="pips">${"◆".repeat(level)}${"◇".repeat(max - level)}</span>`;
  const rows = TECHS.map((t, i) => {
    const level = self.tech[i] ?? 0;
    return `<div class="tech-row"><div><b>${t.name}</b>${pip(level, 3)}<small>${t.note}</small></div>
      ${level < 3 ? `<button class="small" data-action="cmd" data-kind="18" data-a="${i}" data-b="0">研究<small>${40 * (level + 1)}</small></button>` : "<span class='hint'>完了</span>"}</div>`;
  }).join("");
  const air = `<div class="tech-row"><div><b>${AIR()}</b>${pip(self.airTech, 3)}<small>${AIR()}の力 +5%/段階</small></div>
    ${self.airTech < 3 ? `<button class="small" data-action="cmd" data-kind="17" data-a="${self.airTech + 1}" data-b="0">研究<small>${(self.airTech + 1) * 45}</small></button>` : "<span class='hint'>完了</span>"}</div>`;
  const choices = ideologies().map((d, i) => `<button class="ideology${i === self.ideology ? " selected" : ""}" data-action="cmd" data-kind="19" data-a="${i}" data-b="0"${i === self.ideology ? " disabled" : ""}>
    <i style="background:${d.color}"></i><b>${d.name}</b><small>${d.note}</small></button>`).join("");
  return `<div class="panel-section"><h3>研究<small>行動力1</small></h3><div class="tech-tree">${rows}${air}</div></div>
    <div class="panel-section"><h3>体制<small>転換 行動力1・士気-10</small></h3>
      <p class="current-ideology"><i style="background:${ideo.color}"></i>現在：<b>${ideo.name}</b></p>
      <div class="ideology-grid">${choices}</div>
      <p class="hint">転換すると士気が下がり、しばらく混乱する。</p></div>`;
}

function tintEditor(p: PrefProfile): string {
  const colors: [string, string][] = [["墨", "#1c1b18"], ["生成り", "#f3efe2"], ["白", "#ffffff"], ["朱", "#d3381c"], ["深紅", "#8e1b2c"], ["金", "#c9a227"], ["山吹", "#f8b500"], ["萌葱", "#006e54"], ["浅葱", "#00a3af"], ["紺", "#1d2a5b"], ["江戸紫", "#745399"], ["桜", "#f5c9d3"]];
  return `<div class="tint-editor">
    <label>紋の色<input type="color" id="tintInk" value="${p.ink || DEFAULT_INK}" list="tintColors"></label>
    <label>背景の色<input type="color" id="tintBg" value="${p.bg || DEFAULT_BG}" list="tintColors"></label>
    <button data-action="swapTint">色を入れ替える</button>
    <button data-action="resetTint"${p.ink ? "" : " disabled"}>元の色に戻す</button>
    <datalist id="tintColors">${colors.map(([name, c]) => `<option value="${c}">${name}</option>`).join("")}</datalist>
  </div>`;
}

const tintInputs = (): { ink: string; bg: string } => ({ ink: $<HTMLInputElement>("#tintInk").value, bg: $<HTMLInputElement>("#tintBg").value });
async function setTint(ink: string, bg: string): Promise<void> {
  prefProfiles[selectedPref - 1] = { ...(prefProfiles[selectedPref - 1] ?? defaultPrefProfile(selectedPref)), ink, bg };
  await applyPrefProfiles();
}

function renderFlagPanel(): string {
  const profile = prefProfiles[selectedPref - 1] ?? defaultPrefProfile(selectedPref);
  const options = realm.names.map((_, i) => `<option value="${i + 1}"${i + 1 === selectedPref ? " selected" : ""}>${html(prefLabel(i + 1))}</option>`).join("");
  return `<div class="panel-section"><h3>国名と旗</h3>
    <label class="field">対象<select id="prefProfileSelect">${options}</select></label>
    <div class="flag-showcase">${flagImg(prefFlag(selectedPref), "flag-hero", colorOf(selectedPref))}
      <button class="primary" data-action="openFlagPicker">旗を選ぶ（家紋・神紋・旗印・歴史の旗）</button></div>
    ${plainFlag(selectedPref) ? tintEditor(profile) : ""}
    <div class="pref-editor">
      <label>名前<input id="prefNameInput" maxlength="24" value="${html(profile.name)}"></label>
      <label>名前に添える印（絵文字など）<input id="prefFlagInput" maxlength="8" value="${html(profile.flag)}" placeholder="なし"></label>
    </div>
    <div class="row">
      <button class="primary" data-action="savePrefProfile">名前を反映</button>
      <button data-action="resetPrefFlag"${profile.img ? "" : " disabled"}>元の${realm.words.unit}旗に戻す</button>
      <button data-action="resetPrefProfile">この${realm.words.unit}を戻す</button>
      <button data-action="resetAllPrefProfiles">すべて戻す</button>
    </div>
    <p class="hint">この端末だけの表示設定で、セーブには含まれない。</p></div>`;
}

// ---------- 旗の検索ピッカー ----------
interface FlagTemplate {
  src: string;
  name: string;
  kind: string;
  era: string;
  tags?: string[];
  kana?: string;
  /** 神紋・寺紋だけ：社寺の名前と紋の名前 */
  place?: string;
  mon?: string;
  /** 使われていた時代（名前の年から） */
  eras?: string[];
}
/** 地の決まっていない紋。選んだら 墨色・生成りの旗に仕立てる（黒い紋が暗い画面に沈まないように） */
const CREST_KINDS = ["家紋", "神紋", "寺紋"];
let shinmon: Promise<FlagTemplate[]> | null = null;
const loadShinmon = (): Promise<FlagTemplate[]> =>
  (shinmon ??= fetch(new URL("data/shinmon.json", document.baseURI)).then((r) => (r.ok ? r.json() : { templates: [] })).then((d: { templates: FlagTemplate[] }) => d.templates)
    .catch(() => { shinmon = null; return []; }));
let templates: FlagTemplate[] | null = null;
let flagKind = "すべて";
let flagEra = "";
const FLAG_PAGE = 240;
let flagLimit = FLAG_PAGE;

async function loadTemplates(): Promise<FlagTemplate[]> {
  if (templates) return templates;
  // 家紋・旗印などのテンプレートと、集めた歴史上の国旗・紋章（heraldry.json）
  const [data, heraldry] = await Promise.all(["data/templates.json", "data/heraldry.json"].map(async (file) => {
    const res = await fetch(new URL(file, document.baseURI));
    return res.ok ? ((await res.json()) as { templates: FlagTemplate[] }) : { templates: [] };
  }));
  data.templates = [...(await loadShinmon()), ...data.templates, ...heraldry.templates];
  const prefs = PREF_NAMES.map((name, i) => ({ src: flagsData.japan.prefectures[i] ?? "", name: `${name}の県旗`, kind: "都道府県旗", era: "現代" })).filter((t) => t.src);
  const real = Object.entries(flagsData.credits)
    .filter(([src]) => !flagsData.japan.prefectures.includes(src))
    .map(([src, c]) => ({ src, name: c.file.replace(/\.svg$/i, "").replace(/^Flag of /, "").replace(/_/g, " "), kind: src.startsWith("flags/iso-") ? "国旗" : "国旗・州旗・党旗", era: "" }));
  templates = [...data.templates, ...prefs, ...real];
  for (const t of templates) t.eras = erasOf(t.name, t.src);
  return templates;
}

/** カタカナ→ひらがな、全角英数→半角、小文字化（検索の表記ゆれを吸収） */
const normalize = (s: string): string =>
  s.normalize("NFKC").toLowerCase().replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

function renderFlagResults(): void {
  const box = document.querySelector<HTMLElement>("#flagResults");
  if (!box || !templates) return;
  const query = normalize(document.querySelector<HTMLInputElement>("#flagSearch")?.value ?? "").trim();
  const words = query.split(/\s+/).filter(Boolean);
  const hits = templates.filter((t) => {
    if (flagKind !== "すべて" && t.kind !== flagKind) return false;
    if (flagEra && !t.eras?.includes(flagEra)) return false;
    if (!words.length) return true;
    const hay = normalize(`${t.name} ${t.kind} ${t.era} ${(t.eras ?? []).join(" ")} ${(t.tags ?? []).join(" ")} ${t.kana ?? ""} ${t.src}`);
    return words.every((w) => hay.includes(w));
  });
  // 時代で絞ったときは同じ国の旗を並べる（英字だけの名前は後ろ）
  const latin = (t: FlagTemplate): number => Number(/^[\x00-\x7f]/.test(t.name));
  if (flagEra) hits.sort((a, b) => latin(a) - latin(b) || (a.name < b.name ? -1 : 1));
  box.innerHTML = hits.slice(0, flagLimit).map((t) => `<button class="flag-choice" data-action="pickFlag" data-src="${html(t.src)}" title="${html(t.name)}">
    <img src="${html(t.src)}" alt="" loading="lazy" decoding="async"><span>${html(t.name)}</span><small>${html([t.kind, t.era].filter(Boolean).join("・"))}</small></button>`).join("")
    || "<p class='hint'>見つからない。別の言葉で探す（例：徳川、葵、菱、ローマ、とくがわ）。</p>";
  if (hits.length > flagLimit) box.innerHTML += `<button class="flag-more" data-action="flagMore">もっと見る（残り${NUM(hits.length - flagLimit)}件）</button>`;
  $("#flagCount").textContent = `${NUM(hits.length)}件`;
}

async function openFlagPicker(): Promise<void> {
  const list = await loadTemplates();
  const kinds = ["すべて", ...new Set(list.map((t) => t.kind))];
  flagLimit = FLAG_PAGE;
  showModal(`${prefLabel(selectedPref)}の旗を選ぶ`, `
    <input id="flagSearch" class="flag-search" type="search" placeholder="名前・時代・紋の形で探す（例：徳川、葵、武田菱、戦国、ローマ、オスマン、とくがわ）" autocomplete="off">
    <div class="chip-row">${kinds.map((k) => `<button class="small${k === flagKind ? " selected" : ""}" data-action="flagKind" data-kind="${html(k)}">${html(k)}</button>`).join("")}</div>
    <div class="chip-row">${["", ...FLAG_ERAS.map((e) => e.label)].map((e) => `<button class="small${e === flagEra ? " selected" : ""}" data-action="flagEra" data-era="${html(e)}">${html(e || "全時代")}</button>`).join("")}</div>
    <p class="hint" id="flagCount"></p>
    <div id="flagResults" class="flag-results"></div>`);
  $("#modal").classList.add("wide");
  renderFlagResults();
  document.querySelector<HTMLInputElement>("#flagSearch")?.focus();
}

function pickFlag(src: string): void {
  const safe = safeFlagPath(src);
  if (!safe) return;
  const before = prefProfiles[selectedPref - 1] ?? defaultPrefProfile(selectedPref);
  // 紋から紋へ替えるときは選んだ色を引き継ぐ。国旗などは元の色で出す
  const crest = CREST_KINDS.includes(templates?.find((t) => t.src === safe)?.kind ?? "");
  prefProfiles[selectedPref - 1] = { ...before, img: safe, ink: crest ? before.ink || DEFAULT_INK : "", bg: crest ? before.bg || DEFAULT_BG : "" };
  void applyPrefProfiles();
  hideModal();
}

function renderLeft(): void {
  // 名産は日本だけ
  $("#leftTabs").innerHTML = LEFT_TABS.filter((tab) => tab.id !== "brand" || realm.id === "japan").map((tab) => `<button class="${tab.id === leftTab ? "selected" : ""}" data-action="leftTab" data-tab="${tab.id}">${tab.label}</button>`).join("");
  const renderers: Record<string, () => string> = {
    news: renderNewsPanel, report: renderReportPanel, rank: renderRankPanel, diplo: renderDiplomacyPanel,
    talent: renderTalentPanel, brand: renderBrandPanel, research: renderResearchPanel, flag: renderFlagPanel, menu: renderMenuPanel,
  };
  $("#leftPanel").innerHTML = (renderers[leftTab] ?? renderNewsPanel)();
}

// ---------- 日本：右パネル ----------
function commandButton(label: string, note: string, kind: number, a: number, b = 1): string {
  return `<button class="cmd" data-action="cmd" data-kind="${kind}" data-a="${a}" data-b="${b}">${label}<small>${note}</small></button>`;
}

function prepareAttack(): void {
  const target = townById(selectedTown);
  if (!target || target.o === snap.player) {
    attackFrom = -1;
    attackTroops = 0;
    return;
  }
  const candidates = snap.towns.filter((t) => t.o === snap.player && reachTown(t, target) > 0);
  if (!candidates.some((t) => t.id === attackFrom)) {
    // 陸続きを優先し、その中で兵の多い町
    candidates.sort((a, b) => Number(reachTown(a, target) === 3) - Number(reachTown(b, target) === 3) || b.tr - a.tr);
    attackFrom = candidates[0]?.id ?? -1;
  }
  const from = townById(attackFrom);
  attackTroops = from ? Math.max(100, Math.floor((from.tr * 0.75) / 100) * 100) : 0;
}

function renderEstimate(): string {
  if (attackFrom < 0 || selectedTown < 0) return "<div class='estimate'>出陣できる自領の町がない。</div>";
  const odds: Odds = engine.odds(attackFrom, selectedTown, attackTroops);
  if (!odds.ok) return "<div class='estimate'>隣り合っていないか、港が必要。</div>";
  const value = Number(odds.odds);
  return `<div class="estimate">
    <div class="odds-bar"><i style="width:${Math.min(100, value)}%"></i><b>${html(odds.label)} ${value.toFixed(1)}%</b></div>
    <div>攻め ${html(odds.attack)} ／ 守り ${html(odds.defense)}</div>
    <div class="hint">送れる兵の上限 ${NUM(odds.max)}。月末に結果が出る。</div></div>`;
}

function renderRight(): void {
  const t = townById(selectedTown);
  if (!t) {
    $("#rightPanel").innerHTML = `<p class='hint'>地図の${realm.words.towns}を選ぶ。</p>`;
    return;
  }
  const owner = factionById(t.o);
  const own = t.o === snap.player;
  const badges: string[] = [];
  if (t.cp) badges.push(`<span class="badge red">${realm.words.capital}</span>`);
  if (t.po) badges.push(`<span class="badge blue">港</span>`);
  if (t.fo) badges.push(`<span class="badge">陣 ×${t.fo}</span>`);
  if (t.sc) badges.push(`<span class="badge red">補給線なし（攻め-20%）</span>`);
  if (t.hb) badges.push(`<span class="badge blue">補給拠点</span>`);
  if (t.sp >= 0) badges.push(`<span class="badge">${html(SPECIALS[t.sp])}</span>`);
  if (t.growth > 20) badges.push(`<span class="badge">人口増 ${t.growth}%</span>`);

  let commands = "";
  if (own) {
    commands = `<div class="panel-section"><h3>内政・軍令<small>行動力1</small></h3>
      <div class="command-grid">
        ${commandButton("商業 +1", "研究費の収入が増える", 0, t.id)}
        ${commandButton("商業 +3", "研究費の収入が増える", 0, t.id, 3)}
        ${commandButton("開墾 +1", "収穫が増える", 1, t.id)}
        ${commandButton("開墾 +3", "収穫が増える", 1, t.id, 3)}
        ${commandButton("殖産 +1", "装備・航空が増える", 2, t.id)}
        ${commandButton("殖産 +3", "装備・航空が増える", 2, t.id, 3)}
        ${commandButton("祭り", "民心+", 3, t.id)}
        ${commandButton("築城 +1", "装備5", 4, t.id)}
        ${commandButton("徴兵", "装備2・民心-6", 5, t.id)}
        ${commandButton("募兵", "4000兵", 6, t.id)}
        ${t.po ? commandButton("造船", "装備10", 7, t.id) : ""}
        ${commandButton("集結", "奥の町から兵を集める", 10, t.id)}
      </div></div>
      <div class="panel-section"><h3>インフラ・兵站<small>行動力1</small></h3>
        <div class="command-grid">
          ${t.inf < 3 ? commandButton(`インフラ整備 ${t.inf + 1}`, "収入と補給の距離が伸びる", 20, t.id) : `<button class="cmd" disabled>インフラ 最高<small>3段階</small></button>`}
          ${t.hb ? `<button class="cmd" disabled>補給拠点<small>設置済み</small></button>` : commandButton("補給拠点を置く", `周り${3 + t.inf * 2}町へ補給`, 21, t.id)}
        </div>
        <p class="hint">補給は県庁と補給拠点から自領を伝って届く。届かない町は兵糧が尽きて毎月兵が減り、守りも攻めも弱まる。</p></div>
      <div class="panel-section"><h3>兵を移す<small>行動力1</small></h3>
        <div class="row"><span>兵</span><input id="moveRange" class="grow" type="range" min="100" max="${Math.max(100, t.tr)}" step="100" value="${Math.max(100, Math.floor(t.tr / 2 / 100) * 100)}" />
          <b id="moveValue">${NUM(Math.max(100, Math.floor(t.tr / 2 / 100) * 100))}</b></div>
        ${movePick?.from === t.id
          ? `<button class="grow" data-action="moveCancel">行き先選びをやめる</button><p class="hint">地図で行き先の自領をクリック（Esc で取り消し）</p>`
          : `<button class="primary grow" data-action="movePick" data-from="${t.id}">${icon("map")}地図で行き先を選ぶ</button>`}</div>
      <div class="panel-section"><h3>調達・${AIR()}<small>行動力1</small></h3>
        <div class="command-grid">
          ${commandButton("武器 +20", "装備を補充", 16, 4, 0)}
          ${commandButton(isPreModern(realm.id) ? "騎兵 +3" : "戦闘機 +3", `${AIR()}を補充`, 16, 3, 1)}
          ${snap.self.airTech < 3
            ? commandButton(`${AIR()}技術 T${snap.self.airTech + 1}`, `予算 ${(snap.self.airTech + 1) * 45}`, 17, snap.self.airTech + 1)
            : `<button class="cmd" disabled>航空技術 最高<small>T3</small></button>`}
        </div></div>`;
  } else {
    const sources = snap.towns.filter((s) => s.o === snap.player && reachTown(s, t) > 0)
      .sort((a, b) => b.tr - a.tr);
    const options = sources.map((s) => {
      const route = ROUTE_NAMES[reachTown(s, t)];
      return `<option value="${s.id}"${s.id === attackFrom ? " selected" : ""}>${route ? `【${route}】` : ""}${html(s.n)}（${NUM(s.tr)}兵）</option>`;
    }).join("");
    const max = townById(attackFrom)?.tr ?? 0;
    const blocked = (treatyAt(snap.player, t.o) & 3) !== 0;
    const treatyBox = blocked ? `<div class="treaty-block"><p>${icon("shield")}<b>${html(prefLabel(t.o))}</b>とは<b>${html(treatyDetail(snap.player, t.o))}</b>があるので攻め込めない。</p>
      <button class="small danger" data-action="breakTreaty" data-target="${t.o}">約束を破棄する</button></div>` : "";
    commands = `<div class="panel-section"><h3>出陣<small>行動力不要</small></h3>${treatyBox}
      ${sources.length
        ? `<label class="field">出撃元<select id="fromTown">${options}</select></label>
          <div class="row"><span>兵</span><input id="troopsRange" class="grow" type="range" min="100" max="${Math.max(100, max)}" step="100" value="${Math.min(attackTroops, Math.max(100, max))}" />
          <b id="troopsValue">${NUM(attackTroops)}</b></div>
          <div id="estimateBox">${renderEstimate()}</div>
          <div class="row"><button class="primary grow" data-action="attack">${icon("sword")}出陣する</button>
          <button data-action="scout" data-target="${t.o}">物見</button></div>`
        : `<p>この町へ出陣できる自領の町がない。隣り合った町からしか攻め込めない。</p>`}
    </div>`;
  }
  const list = townsByPref.get(t.p) ?? [];
  const townList = list.slice(0, 80).map((item) => `<button class="${item.id === selectedTown ? "selected" : ""}" data-action="town" data-town="${item.id}">
      <span>${flagImg(prefFlag(item.o), "flag-inline", colorOf(item.o))}${html(item.n)}</span><span>${NUM(item.tr)}</span></button>`).join("");
  if (snap.observe) commands = "";
  $("#rightPanel").innerHTML = `
    <div class="panel-section province-head">
      ${flagImg(prefFlag(t.o), "flag-banner", colorOf(t.o))}
      <div><strong>${html(t.n)}</strong><span>${html(prefLabel(t.p))}</span></div>
    </div>
    <div class="panel-section">
      <div class="owner-row">${flagImg(prefFlag(t.o), "flag-inline", colorOf(t.o))}支配：<b>${html(prefLabel(owner.id))}</b></div>
      <div class="badges">${badges.join("")}</div>
      <dl class="kv">
        <dt>人口</dt><dd>${t.pop.toFixed(1)}万人</dd>
        <dt>兵</dt><dd>${NUM(t.tr)}</dd>
        <dt>民心・士気</dt><dd>${t.mo}</dd>
        <dt>城・商・農・工</dt><dd>${t.ca}・${t.co}・${t.fa}・${t.in}</dd>
        <dt>税・伸び</dt><dd>${NUM(t.tax)}・${t.growth}%</dd>
        <dt>インフラ</dt><dd>${"◆".repeat(t.inf)}${"◇".repeat(3 - t.inf)}</dd>
      </dl>
    </div>
    ${commands}
    ${(sitesByTown.get(t.id)?.length ?? 0) > 0 ? `<div class="panel-section"><h3>名所<small>${sitesByTown.get(t.id)?.length}</small></h3>
      <ul class="site-list">${(sitesByTown.get(t.id) ?? []).slice(0, 40).map(([type, name]) => `<li><em>${html(type)}</em>${html(name)}</li>`).join("")}</ul></div>` : ""}
    ${eraSitesPanel(t.id)}
    <div class="panel-section"><h3>${html(prefLabel(t.p))}の${realm.words.towns}<small>${list.length}</small></h3><div class="town-list">${townList}</div></div>`;
}

function downloadJson(data: unknown, name: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

// ---------- 情勢の通知（HOI4の重要事件のようなカード） ----------
let seenNews = new Set<string>();
const IMPORTANT = /侵攻を開始|陥落|降伏|滅ん|離反|同盟|停戦|交易を結|併合|【|拠点をすべて失った|知事選/;

/** 新しく入った報せのうち重要なものをカードで出す。first のときは既読にするだけ */
function notifyNews(news: { turn: number; text: string; kind?: number }[], myName: string, flagFor: (text: string) => string | null, first = false): void {
  const fresh = news.filter((n) => !seenNews.has(`${n.turn}|${n.text}`));
  seenNews = new Set(news.map((n) => `${n.turn}|${n.text}`));
  if (first) return;
  const mine = (t: string) => t.includes(myName);
  const picks = fresh
    .filter((n) => IMPORTANT.test(n.text) || (mine(n.text) && /占領|制圧|撃退/.test(n.text)))
    .sort((a, b) => Number(mine(b.text)) - Number(mine(a.text)));
  const box = document.querySelector("#toasts") ?? document.body.appendChild(Object.assign(document.createElement("div"), { id: "toasts", className: "toasts" }));
  const show = (text: string, flag: string | null, urgent: boolean): void => {
    const card = document.createElement("div");
    card.className = `toast frame${urgent ? " urgent" : ""}`;
    card.innerHTML = `${flagImg(flag, "flag-inline", "#555")}<p>${html(text)}</p>`;
    card.addEventListener("click", () => card.remove());
    box.prepend(card);
    window.setTimeout(() => card.classList.add("leaving"), 7000);
    window.setTimeout(() => card.remove(), 7600);
  };
  if (picks.length) play("alert");
  for (const n of picks.slice(0, 4)) show(n.text, flagFor(n.text), mine(n.text));
  if (picks.length > 4) show(`ほかにも情勢が${picks.length - 4}件動いた（報せタブで確認）`, null, false);
}

/** 報せの文に最初に出てくる勢力の旗 */
/** 報せの文に最初に出てくる勢力の旗 */
function flagFor(text: string): string | null {
  let best = -1;
  let at = Infinity;
  realm.names.forEach((name, i) => {
    const k = text.indexOf(name);
    if (k >= 0 && k < at) { at = k; best = i + 1; }
  });
  return best > 0 ? prefFlag(best) : null;
}

// ---------- 全体 ----------
function renderAll(): void {
  if (!snap) return;
  const key = `${snap.towns.length}:${snap.player}`;
  if (key !== townIndexKey) {
    townIndexKey = key;
    townsByPref = new Map();
    for (const t of snap.towns) {
      const list = townsByPref.get(t.p) ?? [];
      list.push(t);
      townsByPref.set(t.p, list);
    }
  }
  renderHud();
  renderMap();
  renderLeft();
  prepareAttack();
  renderRight();
}

function apply(next: Snapshot): void {
  snap = next;
  renderAll();
  notifyNews(snap.news, realm.names[snap.player - 1], flagFor); // 報せは元の名前で書かれる
  try {
    engine.saveLocal();
  } catch {
    // 保存できない環境でもゲームは続けられる
  }
  if (snap.result !== 0 && snap.result !== lastResult) {
    lastResult = snap.result;
    showResult();
  }
}

function showResult(): void {
  if (snap.observe) {
    play("victory");
    const top = [...snap.factions].sort((a, b) => b.towns - a.towns).slice(0, 5);
    showModal(snap.result === 1 ? "統一" : "観察の終わり", `<p>${html(snap.news[0]?.text ?? "")}</p>
      <ol>${top.map((f) => `<li>${flagImg(prefFlag(f.id), "flag-inline", colorOf(f.id))}${html(prefLabel(f.id))}　${f.towns}${realm.words.town}</li>`).join("")}</ol>
      <button data-action="restart" class="primary">タイトルへ</button>`, true);
    return;
  }
  play(snap.result === 1 || (snap.result === 3 && snap.rank === 1) ? "victory" : "defeat");
  const japanese = realm.id === "japan";
  const titles: Record<number, string> = { 1: japanese ? "天下統一" : "覇権確立", 2: japanese ? "天下取りの終わり" : "国家の終わり", 3: "年代の決着" };
  const bodies: Record<number, string> = {
    1: japanese ? "47都道府県をひとつにまとめた。日本の主はあなただ。" : "すべての地域を手中に収めた。世界の主はあなただ。",
    2: snap.self.towns === 0 ? `すべての${realm.words.town}を失った。` : `${realm.words.election}に敗れた。民の心を取り戻せなかった。`,
    3: `${snap.rank}位で年代を終えた。増やした町の数が評価される。`,
  };
  showModal(titles[snap.result], `<p>${bodies[snap.result]}</p><p class="hint">${html(snap.msg)}</p>
    <button data-action="restart" class="primary">タイトルへ</button>`, true);
}

function showModal(title: string, body: string, cutin = false): void {
  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = body;
  $("#modal").classList.toggle("cutin", cutin);
  $("#modal").classList.remove("hidden");
  if (reduceMotion) return;
  animate(".modal-card", { opacity: [0, 1], translateY: [24, 0], scale: [0.97, 1], duration: 480, ease: "outExpo" });
  if (cutin) animate(".cutin-line", { opacity: [0, 1], translateY: [12, 0], duration: 520, delay: 120, ease: "outExpo" });
}

function hideModal(): void {
  $("#modal").classList.add("hidden");
  $("#modal").classList.remove("cutin", "wide");
}

async function showCredits(): Promise<void> {
  const list = await loadTemplates().catch(() => [] as FlagTemplate[]);
  const tpl = (list as (FlagTemplate & { credit?: string; page?: string })[]).filter((t) => t.credit);
  const rows = Object.entries(flagsData.credits).sort((a, b) => a[1].file.localeCompare(b[1].file)).map(([path, c]) => `<tr>
    <td>${flagImg(path, "flag-inline")}</td>
    <td>${c.page ? `<a href="${html(c.page)}" target="_blank" rel="noopener">${html(c.file)}</a>` : html(c.file)}</td>
    <td>${html(c.source)}</td><td>${html(c.license)}</td></tr>`).join("");
  showModal("旗と地図の出典", `
    <h3>地図</h3>
    <ul class="credit-list">
      <li>日本：国土交通省 国土数値情報 行政区域データ（N03、CC BY 4.0）。人口は総務省 国勢調査（machi-report 整理）。</li>
      <li>欧州 1939年：CShapes 2.0（Schvitz, Rüegger, Girardin, Cederman, Weidmann, Gleditsch, CC BY-NC-SA 4.0）。オストマルク、ベーメン・メーレン保護領、スロバキア、カルパト・ウクライナ、メーメル地方の帰属は1939年9月1日時点に合わせて分割。この派生データも CC BY-NC-SA 4.0。</li>
      <li>欧州の州と現代の国境：Natural Earth 10m（パブリックドメイン）。</li>
      <li>源平合戦・戦国時代：市区町村を令制国に振り分け、国ごとに当時の勢力へ割り当てた近似（国の中の細かい支配は省略）。家紋は Wikimedia Commons。見つからない家は架空の旗印（名前の一字）。</li>
      <li>中世・近世ヨーロッパの国境：aourednik/historical-basemaps（GPL-3.0）。神聖ローマ帝国の諸侯への分割は近似。史料の旗が見つからない国は架空の紋章旗（自動生成）。</li>
      <li>欧州・世界の地形：Mapzen Terrain Tiles（SRTM, GMTED2010, ETOPO1 ほか）。都市・鉄道：Natural Earth 10m（パブリックドメイン）。全国の名所：国土数値情報 観光資源 P12-14（国土交通省）。</li>
      <li>日本の地形：国土地理院 標高タイル（DEM）。鉄道（JR在来線・新幹線）：国土数値情報 鉄道データ N02-23（国土交通省、CC BY 4.0）。</li>
    </ul>
    <h3>旗（${Object.keys(flagsData.credits).length}点）</h3>
    <p class="hint">すべてこのサイト内のファイルから表示している。外部への問い合わせはしない。</p>
    <div class="credit-table"><table class="table"><tbody>${rows}</tbody></table></div>
    <h3>旗テンプレート（${tpl.length}点）</h3>
    <p class="hint">家紋・旗印・馬印・藩旗・歴史上の国旗。Wikimedia Commons の画像を縮小して同梱（各ファイル頁にライセンスあり）。</p>
    <details><summary>一覧を開く</summary><ul class="credit-list">${tpl.map((t) => `<li><a href="${html((t as { page?: string }).page ?? "")}" target="_blank" rel="noopener">${html(t.name)}</a></li>`).join("")}</ul></details>`);
}

function showContinueMenu(): void {
  const saves = SCENARIOS.filter((s) => hasSave(s.id));
  showModal("つづきから", `${saves.length
    ? `<div class="stack">${saves.map((s) => `<button data-action="continue" data-scenario="${s.id}">${s.title}（${s.date}〜）</button>`).join("")}</div>`
    : "<p>セーブが見つからない。</p>"}${cloudSection()}`);
}

function cloudSection(): string {
  if (!cloudEnabled) return "";
  const code = cloudCode();
  return `<h3>別の端末で続ける</h3>
    ${code ? `<p>この端末の引き継ぎコード：<b>${html(code)}</b></p><p class="hint">コードを知っている人は、このセーブを読み書きできる。</p>` : ""}
    <div class="row"><input id="cloudCodeInput" class="grow" aria-label="別の端末の引き継ぎコード" placeholder="別の端末の引き継ぎコード" autocomplete="off" maxlength="30">
      <button data-action="useCloudCode">引き継ぐ</button></div>`;
}

const syncAll = (): Promise<void> =>
  syncSaves(SCENARIOS.map((s) => s.id)).catch((error: unknown) => console.warn("Cloudflare のセーブと揃えられなかった", error));

/** 月の終わりなどに送る。送れなければ端末に残り、次の機会に送る */
function pushCurrent(): void {
  const id = realm.id;
  pushSave(id).then((ok) => { if (!ok) showConflict(id); }, (error: unknown) => console.warn(error));
}

/** 2台で別々に進めたとき：どちらを残すかは本人が選ぶ */
function showConflict(id: Scenario): void {
  showModal("セーブの食い違い", `<p>「${SCENARIOS.find((s) => s.id === id)?.title ?? ""}」は別の端末でも進められている（${html(new Date(conflicts.get(id) ?? "").toLocaleString("ja-JP"))}）。どちらを残すか選んでほしい。選ばなかった方は消える。</p>
    <div class="stack"><button data-action="cloudKeepLocal" data-scenario="${id}">この端末のセーブを残す</button>
    <button data-action="cloudTakeRemote" data-scenario="${id}">別の端末のセーブを使う</button></div>`);
}

// ---------- オフライン ----------
/** Service Worker はWebページのときだけ（デスクトップ版はファイルを同梱している） */
const canWorkOffline = "serviceWorker" in navigator && location.protocol.startsWith("http");
/** 起動が終わってから呼ぶ（全データの保存は約10MBあり、最初の読み込みと回線を取り合うため） */
function enableOffline(): void {
  if (canWorkOffline) navigator.serviceWorker.register("sw.js").catch((error: unknown) => console.warn("オフライン機能を有効にできなかった", error));
}

function offlineButton(): string {
  return canWorkOffline ? '<button data-action="cacheAll">オフライン用にすべて保存（旗・家紋を含む）</button>' : "";
}

async function cacheAll(): Promise<void> {
  const reg = await navigator.serviceWorker.ready;
  if (!reg.active) throw new Error("オフライン機能がまだ準備できていない。少し待ってからもう一度。");
  showModal("オフライン用に保存", `<p id="cacheProgress">保存しています…</p><div class="load-bar"><i id="cacheBar"></i></div>`);
  const channel = new MessageChannel();
  channel.port1.onmessage = (event: MessageEvent<{ done: number; total: number; finished?: boolean }>) => {
    const { done, total, finished } = event.data;
    const text = document.querySelector("#cacheProgress");
    const bar = document.querySelector<HTMLElement>("#cacheBar");
    if (text) text.textContent = finished ? `完了。${total}個のファイルを保存した。通信がなくても遊べる。` : `${done} / ${total}`;
    if (bar) bar.style.width = `${Math.round((done / total) * 100)}%`;
  };
  reg.active.postMessage({ type: "cache-all" }, [channel.port2]);
}

// ---------- 開始 ----------
async function enterGame(target: Scenario, boot: () => void): Promise<void> {
  seenNews = new Set();
  document.querySelector("#toasts")?.replaceChildren();
  showScreen("app");
  setMobilePanel("map");
  $("#bottomInfo").textContent = "地図を構築しています…";
  await ensureTheater(target);
  lastResult = 0;
  boot();
  renderAll();
  notifyNews(snap.news, "", flagFor, true);
}

async function startGame(seed: number): Promise<void> {
  engine = await engineFor(realm.id);
  await enterGame(realm.id, () => {
    snap = engine.boot(seed, selectedPref, selectedDifficulty, selectedLength);
    // 源平・戦国の観察は、同盟・因縁をいったん白紙にしてから（その後の史実の出来事は起きる）
    if (selectedObserve) snap = engine.cmd(98, 1, BLANK_START.includes(realm.id) ? 1 : 0);
    selectedTown = snap.prefs[selectedPref - 1].cap;
  });
  war.focusTown(selectedTown);
  if (snap.observe) {
    autoPlay = true;
    renderHud();
    void runAuto().catch(reportError);
    return;
  }
  const events = runHistory();
  if (events.length) showEvents(events);
}

async function continueGame(target: Scenario): Promise<void> {
  hideModal();
  const [data] = await Promise.all([loadRealm(target), syncAll()]);
  if (conflicts.has(target)) return showConflict(target);
  setRealm(data);
  engine = await engineFor(target);
  const saved = engine.hasSave();
  if (!saved) return;
  if (!saveRevOk(saved)) return showModal("つづきから", `<p>${OLD_SAVE}</p>`);
  await enterGame(target, () => {
    snap = engine.replay(saved);
    selectedPref = snap.player;
    selectedTown = snap.prefs[snap.player - 1].cap;
  });
  war.focusTown(selectedTown);
}

// ---------- 史実イベント（欧州・世界の1939年） ----------
let pendingEvent: HistoryEvent | null = null;

/** 国 id → 生きている勢力の番号（いなければ 0） */
function factionOfId(id: string): number {
  const i = realm.ids.indexOf(id) + 1;
  return i > 0 && snap.factions[i - 1]?.alive ? i : 0;
}

function applyEvent(event: HistoryEvent): void {
  let next = snap;
  const any = (id: string): number => realm.ids.indexOf(id) + 1;
  const town = (name: string): number => realm.data?.provinces.findIndex((p) => p.nameJa === name) ?? -1;
  for (const c of eventCalls(event, factionOfId, any, town)) next = engine.event(c.kind, c.actor, c.target, c.value);
  apply(next);
}

/** 今月の史実イベントを起こす。プレイヤーが当事国で選択肢があるものは決断を待つ。起きたものを返す */
function runHistory(): HistoryEvent[] {
  pendingEvent = null;
  if (realm.id === "japan" || snap.result !== 0) return [];
  const shown: HistoryEvent[] = [];
  for (const e of dueEvents(realm.id, snap.year, snap.month)) {
    const actor = e.rise ? realm.ids.indexOf(e.actor) + 1 : factionOfId(e.actor);
    if (!actor) continue;
    shown.push(e);
    // 選べるのは月に一つ（ほかは史実どおりに起きる）
    if (actor === snap.player && e.choice && !pendingEvent && !snap.observe) pendingEvent = e;
    else applyEvent(e);
  }
  return shown;
}

function showEvents(events: HistoryEvent[], report = ""): void {
  const cards = events.map((e) => {
    const actor = realm.ids.indexOf(e.actor) + 1;
    const pending = pendingEvent === e;
    return `<article class="event-card">
      <header>${flagImg(prefFlag(actor), "flag-banner", colorOf(actor))}<div><small>${e.date[0]}年${e.date[1]}月・${html(prefLabel(actor))}</small><h3>${html(e.title)}</h3></div></header>
      <p>${html(e.text)}</p>
      ${pending ? `<div class="row"><button class="primary grow" data-action="eventChoice" data-accept="1">${html(e.choice ?? "実行する")}</button>
        <button data-action="eventChoice" data-accept="0">見送る</button></div>` : ""}
    </article>`;
  }).join("");
  showModal("歴史の転換点", `${cards}${report ? `<p class="cutin-line">${html(report)}</p>` : ""}`, true);
}

function setMobilePanel(panel: string): void {
  const app = document.getElementById("app");
  if (!app) return;
  app.dataset.mobilePanel = panel;
  document.querySelectorAll<HTMLButtonElement>("[data-action='mobilePanel']").forEach((button) => {
    const selected = button.dataset.panel === panel;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  requestAnimationFrame(() => war?.resize());
}

/** 観察モード：止めるまで月を進め続ける（合戦の演出を待ってから次の月へ） */
async function runAuto(): Promise<void> {
  while (autoPlay && snap.observe && snap.result === 0 && !$("#app").classList.contains("hidden")) {
    await handleAction("next", document.body);
    const fx = Math.min(war.pendingFxMs(), 3600 / autoSpeed);
    await new Promise((resolve) => window.setTimeout(resolve, fx + 1400 / autoSpeed));
  }
  autoPlay = false;
  if (snap) renderHud();
}

async function waitForBattle(): Promise<void> {
  const wait = Math.min(war.pendingFxMs(), 4500);
  if (wait > 0) await new Promise((resolve) => window.setTimeout(resolve, wait));
}

// ---------- 操作 ----------
async function handleAction(action: string, el: Element): Promise<void> {
  const attr = (name: string): number => Number(el.getAttribute(name) ?? 0);
  switch (action) {
    case "newGame":
      if (!engineReady) return;
      showScreen("setup");
      await renderSetup();
      break;
    case "continueMenu":
      if (engineReady) showContinueMenu();
      break;
    case "credits":
      await showCredits();
      break;
    case "audioSettings":
      showModal("音の設定", `${renderAudioSettings()}<p class="hint">この端末だけの設定。BGMと効果音は最初はオフ。</p>`);
      break;
    case "cacheAll":
      await cacheAll();
      break;
    case "backToTitle":
      showScreen("title");
      break;
    case "pickScenario":
      setupScenario = (el.getAttribute("data-scenario") as Scenario) ?? "japan";
      await renderSetup();
      break;
    case "pickPref":
      selectedPref = attr("data-pref");
      await renderSetup();
      break;
    case "selectLength":
      selectedLength = attr("data-value");
      renderNationDetail();
      break;
    case "selectDifficulty":
      selectedDifficulty = attr("data-value");
      renderNationDetail();
      break;
    case "selectMode":
      selectedObserve = attr("data-value");
      renderNationDetail();
      break;
    case "autoPlay":
      autoPlay = !autoPlay;
      renderHud();
      if (autoPlay) void runAuto().catch(reportError);
      else pushCurrent();
      break;
    case "autoSpeed":
      autoSpeed = autoSpeed >= 8 ? 1 : autoSpeed * 2;
      renderHud();
      break;
    case "start": {
      const seed = Math.floor(Math.random() * 1_000_000_000);
      await startGame(seed);
      break;
    }
    case "continue":
      await continueGame((el.getAttribute("data-scenario") as Scenario) ?? "japan");
      break;
    case "restart":
      hideModal();
      showScreen("title");
      lastResult = 0;
      break;
    case "mobilePanel":
      setMobilePanel(el.getAttribute("data-panel") ?? "map");
      break;
    case "pref":
      selectedPref = attr("data-pref");
      selectedTown = snap.prefs[selectedPref - 1].cap;
      war.focusPref(selectedPref);
      renderAll();
      break;
    case "town":
      selectTown(attr("data-town"));
      war.focusTown(selectedTown);
      renderAll();
      break;
    case "mapReset":
      war.resetView();
      break;
    case "mapFocus":
      war.focusTown(snap.prefs[snap.player - 1]?.cap ?? selectedTown);
      break;
    case "tile": {
      const mode = el.getAttribute("data-mode") as TileMode;
      war.setTileMode(mode);
      document.querySelectorAll("[data-action='tile']").forEach((b) => b.classList.toggle("selected", b.getAttribute("data-mode") === mode));
      break;
    }
    case "bloc": {
      blocMode = !blocMode;
      el.classList.toggle("selected", blocMode);
      renderMap();
      break;
    }
    case "units3d": {
      const button = el as HTMLElement;
      const next = !button.classList.contains("selected");
      button.classList.toggle("selected", next);
      war.setUnitsVisible(next);
      break;
    }
    case "leftTab":
      leftTab = el.getAttribute("data-tab") ?? "news";
      renderLeft();
      break;
    case "next": {
      war.nightAndDay();
      play("month");
      const previousTowns = snap.self.towns;
      apply(engine.nextMonth());
      const events = runHistory();
      // 観察中は月ごとには送らない（年に1回と、止めたとき・閉じたとき）
      if (!snap.observe || snap.month === 1) pushCurrent();
      if (snap.observe) break;
      const gained = snap.self.towns - previousTowns;
      if (events.length && snap.result === 0) {
        const report = snap;
        await waitForBattle();
        if (snap === report) showEvents(events, snap.report);
      } else if (snap.report && snap.result === 0) {
        const cutin = gained > 0 || /落とし|制圧|天下/.test(snap.report);
        const report = snap;
        await waitForBattle(); // 砲撃・占領の3D演出を見せてから戦果報告を出す
        if (snap !== report) break;
        showModal(`${snap.year}年${snap.month}月の戦果${gained > 0 ? ` ＋${gained}町` : ""}`,
          `<p class="cutin-line">${html(snap.report)}</p><p class="hint">${html(snap.news.slice(0, 4).map((n) => n.text).join("／"))}</p>`, cutin);
      }
      break;
    }
    case "breakTreaty": {
      const target = attr("data-target");
      showModal("約束の破棄", `<p><b>${html(prefLabel(target))}</b>との<b>${html(treatyDetail(snap.player, target))}</b>を破棄する。</p>
        <ul class="advice-list"><li>相手との関係 -40</li><li>相手の同盟国からの信用 -8</li><li>国内の支持 -3</li><li>行動力は使わない</li></ul>
        <div class="row"><button class="primary danger grow" data-action="breakConfirm" data-target="${target}">破棄する</button><button data-action="closeModal">やめる</button></div>`);
      break;
    }
    case "breakConfirm":
      hideModal();
      apply(engine.cmd(11, 0, attr("data-target"), 4));
      break;
    case "leaveFrame": {
      const frame = treatiesOf(realm.id).frames.find((f) => f.name === el.getAttribute("data-frame"));
      if (!frame) break;
      const members = snap.factions.filter((f) => f.alive && f.id !== snap.player && treatyAt(snap.player, f.id) && frame.members.includes(factionKey(f.id)));
      showModal(`${frame.name}から離脱`, `<p>次の${members.length}か国との約束をすべて破棄する。</p>
        <p>${members.map((f) => `${flagImg(prefFlag(f.id), "flag-inline", colorOf(f.id))}${html(prefLabel(f.id))}`).join("　")}</p>
        <p class="hint">それぞれとの関係 -40、国内の支持 -3（国ごと）。行動力は使わない。</p>
        <div class="row"><button class="primary danger grow" data-action="leaveConfirm" data-frame="${html(frame.name)}">離脱する</button><button data-action="closeModal">やめる</button></div>`);
      break;
    }
    case "leaveConfirm": {
      hideModal();
      const frame = treatiesOf(realm.id).frames.find((f) => f.name === el.getAttribute("data-frame"));
      let next = snap;
      for (const f of snap.factions) {
        if (f.alive && f.id !== snap.player && treatyAt(snap.player, f.id) && frame?.members.includes(factionKey(f.id))) next = engine.cmd(11, 0, f.id, 4);
      }
      apply(next);
      break;
    }
    case "eventChoice":
      hideModal();
      if (pendingEvent && el.getAttribute("data-accept") === "1") applyEvent(pendingEvent);
      pendingEvent = null;
      break;
    case "cmd":
      apply(engine.cmd(attr("data-kind"), attr("data-a"), attr("data-b"), 0));
      break;
    case "movePick":
      setMovePick({ from: attr("data-from"), amount: Number(document.querySelector<HTMLInputElement>("#moveRange")?.value ?? 0) });
      renderAll();
      break;
    case "moveCancel":
      setMovePick(null);
      renderAll();
      break;
    case "attack":
      apply(engine.cmd(8, attackFrom, selectedTown, attackTroops));
      break;
    case "scout":
      apply(engine.cmd(13, 0, attr("data-target"), 0));
      break;
    case "diplo": {
      const target = attr("data-target");
      $("#rightPanel").insertAdjacentHTML("afterbegin", `<div class="panel-section letter"><h3>${html(prefLabel(target))}への申し出</h3>
        <div class="row"><button class="small primary" data-action="diploSend" data-target="${target}" data-type="${attr("data-type")}">送る</button>
        <button class="small" data-action="giftTo" data-target="${target}">贈り物（30）</button></div></div>`);
      setMobilePanel("right");
      break;
    }
    case "diploSend":
      apply(engine.cmd(11, 0, attr("data-target"), attr("data-type")));
      break;
    case "giftTo":
      apply(engine.cmd(11, 0, attr("data-target"), 3));
      break;
    case "giftToMenu":
      leftTab = "diplo";
      renderLeft();
      showModal("贈り物", "<p>外交の表で相手の「同盟」などを押し、出てきた申し出の画面から贈り物を送る。関係が上がり、同盟が通りやすくなる。</p>");
      break;
    case "proposal":
      apply(engine.cmd(12, attr("data-index"), attr("data-accept"), 0));
      break;
    case "saveLocal":
      engine.saveLocal();
      showModal("セーブ", "<p>セーブした。タイトルの「つづきから」で再開できる。</p>");
      pushCurrent();
      break;
    case "useCloudCode": {
      const found = await useCloudCode($<HTMLInputElement>("#cloudCodeInput").value);
      if (found) await syncAll();
      showContinueMenu();
      if (!found) $("#modalBody").insertAdjacentHTML("beforeend", '<p role="alert">このコードのセーブは見つからない。</p>');
      break;
    }
    case "cloudKeepLocal":
    case "cloudTakeRemote": {
      const id = (el.getAttribute("data-scenario") as Scenario) ?? "japan";
      if (action === "cloudTakeRemote") await pullSave(id);
      else await keepLocal(id);
      await continueGame(id);
      break;
    }
    case "loadLocal": {
      const saved = engine.hasSave();
      if (saved && !saveRevOk(saved)) showModal("セーブ", `<p>${OLD_SAVE}</p>`);
      else if (saved) {
        lastResult = 0;
        apply(engine.replay(saved));
      } else showModal("セーブ", "<p>セーブが見つからない。</p>");
      break;
    }
    case "exportSave":
      downloadJson(engine.exportSave(), `47kokushi-${realm.id}-${snap.year}${String(snap.month).padStart(2, "0")}.json`);
      break;
    case "importSave":
      $("#fileInput").click();
      break;
    case "savePrefProfile":
      prefProfiles[selectedPref - 1] = cleanPrefProfile(
        { ...prefProfiles[selectedPref - 1], name: $<HTMLInputElement>("#prefNameInput").value, flag: $<HTMLInputElement>("#prefFlagInput").value },
        selectedPref,
      );
      await applyPrefProfiles();
      break;
    case "resetPrefProfile":
      prefProfiles[selectedPref - 1] = defaultPrefProfile(selectedPref);
      await applyPrefProfiles();
      break;
    case "resetAllPrefProfiles":
      prefProfiles = realm.names.map((_, i) => defaultPrefProfile(i + 1));
      await applyPrefProfiles();
      break;
    case "closeModal":
      hideModal();
      break;
    case "showResult":
      showResult();
      break;
    case "openFlagPicker":
      await openFlagPicker();
      break;
    case "flagKind":
      flagKind = el.getAttribute("data-kind") ?? "すべて";
      flagLimit = FLAG_PAGE;
      document.querySelectorAll("[data-action='flagKind']").forEach((b) => b.classList.toggle("selected", b.getAttribute("data-kind") === flagKind));
      renderFlagResults();
      break;
    case "flagEra":
      flagEra = el.getAttribute("data-era") ?? "";
      flagLimit = FLAG_PAGE;
      document.querySelectorAll("[data-action='flagEra']").forEach((b) => b.classList.toggle("selected", b.getAttribute("data-era") === flagEra));
      renderFlagResults();
      break;
    case "flagMore":
      flagLimit += FLAG_PAGE;
      renderFlagResults();
      break;
    case "pickFlag":
      pickFlag(el.getAttribute("data-src") ?? "");
      break;
    case "resetPrefFlag":
      prefProfiles[selectedPref - 1] = { ...(prefProfiles[selectedPref - 1] ?? defaultPrefProfile(selectedPref)), img: "", ink: "", bg: "" };
      await applyPrefProfiles();
      break;
    case "swapTint": {
      const { ink, bg } = tintInputs();
      await setTint(bg, ink);
      break;
    }
    case "resetTint":
      await setTint("", "");
      break;
  }
}

async function main(): Promise<void> {
  war = new War3D("map", {
    onTown: (id) => {
      // 兵の移動先を地図で選んでいるとき
      if (movePick) {
        const town = snap?.towns[id];
        if (!town || town.o !== snap.player || id === movePick.from) {
          pickBanner.textContent = "自領のほかの町を選んでほしい（Esc で取り消し）";
          return;
        }
        const { from, amount } = movePick;
        setMovePick(null);
        selectTown(id);
        apply(engine.cmd(9, from, id, amount));
        return;
      }
      selectTown(id);
      renderAll();
    },
  });
  war.onSound = play;
  setLoad("演算エンジンを起動しています…", 0.15);
  const [created, flags] = await Promise.all([
    GameEngine.create(),
    fetch(new URL("data/flags.json", document.baseURI)).then((r) => (r.ok ? (r.json() as Promise<FlagsData>) : flagsData)),
  ]);
  engine = created;
  engines.set("japan", created);
  flagsData = flags;
  snap = engine.boot(1, selectedPref, 1, 1);
  japan = japanRealm(PREF_NAMES.map((_, i) => snap.towns.filter((t) => t.p === i + 1).length));
  setRealm(japan);
  engineReady = true;
  renderTitleFlags();
  setLoad("日本列島を構築しています…", 0.55);
  showScreen("title");
  // 最初の戦域は待ち時間の間に裏で用意しておく
  await ensureTheater("japan");
  setLoad("準備完了", 1);
  $(".title-screen").classList.add("ready");
  enableOffline();
  void syncAll();
}

// 想定外のエラーは黙って止まらず画面に出す（同じ内容は一度だけ）
let lastError = "";
function reportError(error: unknown): void {
  const text = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  if (text === lastError) return;
  lastError = text;
  console.error(error);
  showModal("エラーが起きました", `<p>ゲームの処理中に問題が起きた。この画面のスクリーンショットを送ってもらえると直せる。セーブは自動で残っている。</p>
    <pre class="error-text">${html(text.slice(0, 1200))}</pre>`);
}
window.addEventListener("error", (event) => reportError(event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => reportError(event.reason));

document.addEventListener("click", (event) => {
  const el = (event.target as Element).closest<Element>("[data-action]");
  if (!el || (el as HTMLButtonElement).disabled) return;
  play("click");
  void handleAction(el.getAttribute("data-action") ?? "", el).catch(reportError);
});

document.addEventListener("input", (event) => {
  const target = event.target as HTMLInputElement;
  if (target.type === "range" && handleAudioInput(target)) return;
  if (target.id === "flagSearch") {
    flagLimit = FLAG_PAGE;
    renderFlagResults();
  }
  // 色を選んでいる間は見本だけ塗り替える（地図に反映するのは決めたとき＝change）
  if (target.id === "tintInk" || target.id === "tintBg") {
    const src = plainFlag(selectedPref), { ink, bg } = tintInputs();
    if (src) void tintFlag(src, ink, bg).then((url) => {
      const now = document.querySelector("#tintInk") ? tintInputs() : null;
      const hero = document.querySelector<HTMLImageElement>(".flag-showcase img");
      if (hero && now?.ink === ink && now.bg === bg) hero.src = url;
    }).catch(() => undefined);
  }
  if (target.id === "moveRange") $("#moveValue").textContent = NUM(Number(target.value));
  if (target.id === "troopsRange") {
    attackTroops = Number(target.value);
    $("#troopsValue").textContent = NUM(attackTroops);
    $("#estimateBox").innerHTML = renderEstimate();
  }
});

document.addEventListener("change", (event) => {
  const target = event.target as HTMLSelectElement;
  if ((target as HTMLElement as HTMLInputElement).type !== "range" && handleAudioInput(target)) return;
  if (target.id === "tintInk" || target.id === "tintBg") {
    const { ink, bg } = tintInputs();
    void setTint(ink, bg);
  }
  if (target.id === "prefProfileSelect") {
    selectedPref = Number(target.value);
    renderLeft();
  }
  if (target.id === "fromTown") {
    attackFrom = Number(target.value);
    const from = townById(attackFrom);
    attackTroops = from ? Math.max(100, Math.floor((from.tr * 0.75) / 100) * 100) : 0;
    renderRight();
  }
});

// 月の途中で閉じたり別のアプリに移ったりしたとき、そこまでを送る
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") for (const s of SCENARIOS) void pushSave(s.id, true).catch(() => undefined);
});

$("#fileInput").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text()) as SaveData;
    if (!Array.isArray(data.calls) || data.version !== 1) throw new Error("形式が違う（旧版の欧州セーブは読み込めない）");
    if (!saveRevOk(data)) throw new Error(OLD_SAVE);
    const target = (data.scenario ?? "japan") as Scenario;
    setRealm(await loadRealm(target));
    engine = await engineFor(target);
    await enterGame(target, () => {
      snap = engine.replay(data);
      selectedPref = snap.player;
      selectedTown = snap.prefs[snap.player - 1].cap;
    });
    hideModal();
  } catch (error) {
    showModal("読み込み失敗", `<p>${html(String(error))}</p>`);
  }
  input.value = "";
});

main().catch((error: unknown) => {
  setLoad(`起動に失敗しました: ${String(error)}`, 0);
});
