import "./ui.css";
import { GameEngine } from "./engine";
import { colorOf } from "./map";
import type { TileMode } from "./map";
import { War3D } from "./war3d";
import { handleAudioInput, play, renderAudioSettings } from "./audio";
import type { MapSnapshot, Theater } from "./war3d";
import { EuropeGame } from "./europe";
import type { EuropeSave, EuropeScenario, EuropeSnapshot } from "./europe";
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
const realPrefFlag = (pref: number): string | null => flagsData.japan.prefectures[pref - 1] ?? null;
/** 表示する県旗：プレイヤーが選んだ旗があればそれ */
const prefFlag = (pref: number): string | null => prefProfiles[pref - 1]?.img || realPrefFlag(pref);

/** 旗画像として受け入れるのはこのサイト内の旗フォルダのファイルだけ（localStorage は改ざんされうる） */
const safeFlagPath = (value: unknown): string =>
  typeof value === "string" && /^flags\/[\w\-/]+\.(svg|png)$/.test(value) && !value.includes("..") ? value : "";

// ---------- 県名・独自旗（この端末だけの表示設定） ----------
interface PrefProfile {
  name: string;
  /** 旗の代わりの印（絵文字など） */
  flag: string;
  /** 選んだ旗画像（flags/…）。空なら実際の県旗 */
  img: string;
}
const PREF_PROFILE_KEY = "47kokushi.prefProfiles.v1";

function defaultPrefProfile(pref: number): PrefProfile {
  return { name: PREF_NAMES[pref - 1] ?? `県${pref}`, flag: "", img: "" };
}

function cleanPrefProfile(value: unknown, pref: number): PrefProfile {
  const source = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const name = typeof source.name === "string" ? source.name.trim().slice(0, 12) : "";
  const flag = typeof source.flag === "string" ? source.flag.trim().slice(0, 8) : "";
  return { name: name || defaultPrefProfile(pref).name, flag, img: safeFlagPath(source.img) };
}

function loadPrefProfiles(): PrefProfile[] {
  const defaults = PREF_NAMES.map((_, i) => defaultPrefProfile(i + 1));
  try {
    const raw = localStorage.getItem(PREF_PROFILE_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults;
    return defaults.map((_, i) => cleanPrefProfile(parsed[i], i + 1));
  } catch {
    return defaults;
  }
}

let prefProfiles = loadPrefProfiles();

function savePrefProfiles(): void {
  try {
    localStorage.setItem(PREF_PROFILE_KEY, JSON.stringify(prefProfiles));
  } catch {
    return;
  }
}

function prefLabel(pref: number): string {
  const profile = prefProfiles[pref - 1] ?? defaultPrefProfile(pref);
  return profile.flag ? `${profile.flag} ${profile.name}` : profile.name;
}

function applyPrefProfiles(): void {
  savePrefProfiles();
  if (theaterLoaded === "japan") {
    war.setPrefLabels(prefProfiles.map((_, i) => prefLabel(i + 1)));
    void war.setFlags([null, ...PREF_NAMES.map((_, i) => prefFlag(i + 1))]);
  }
  renderAll();
}

// 欧州の国名・国旗（シナリオごと、この端末だけの表示設定）
interface NationProfile {
  name: string;
  img: string;
}
const EURO_PROFILE_KEY = "47kokushi.euroProfiles.v1";
let euroProfiles: Record<string, Record<string, NationProfile>> = (() => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(EURO_PROFILE_KEY) ?? "{}");
    const out: Record<string, Record<string, NationProfile>> = {};
    if (raw && typeof raw === "object") {
      for (const [scen, map] of Object.entries(raw as Record<string, unknown>)) {
        if (!map || typeof map !== "object") continue;
        out[scen] = {};
        for (const [id, v] of Object.entries(map as Record<string, Record<string, unknown>>)) {
          const name = typeof v?.name === "string" ? v.name.trim().slice(0, 24) : "";
          out[scen][id] = { name, img: safeFlagPath(v?.img) };
        }
      }
    }
    return out;
  } catch {
    return {};
  }
})();
const euroProfile = (id: string): NationProfile | undefined => euroProfiles[europeGame.scenario]?.[id];

function applyEuroProfiles(): void {
  try {
    localStorage.setItem(EURO_PROFILE_KEY, JSON.stringify(euroProfiles));
  } catch {
    // 保存できなくても表示は変える
  }
  const map = euroProfiles[europeGame.scenario] ?? {};
  europeGame.names = Object.fromEntries(Object.entries(map).filter(([, v]) => v.name).map(([k, v]) => [k, v.name]));
  if (theaterLoaded === europeGame.scenario) {
    war.setPrefLabels(europeGame.countries.map((c) => europeGame.nameOf(c.id)));
    void war.setFlags([null, ...europeGame.countries.map((c) => euroFlag(c.id))]);
  }
  renderAll();
}

// ---------- 定数 ----------
const DIFFICULTY_LONG = ["イージー", "ノーマル", "ハード"];
const LENGTH_NAMES: Record<number, string> = { 1: "10年", 2: "20年", 3: "期限なし" };
const PERSONALITY_NAMES = ["好戦的", "慎重", "商人気質", "義理堅い", "野心家"];
const EUROPE_LEFT_TABS = [
  { id: "stats", label: "列強" },
  { id: "news", label: "報せ" },
  { id: "identity", label: "国旗" },
  { id: "menu", label: "記録" },
];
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

type Scenario = "japan" | EuropeScenario;
const SCENARIOS: { id: Scenario; title: string; date: string; lead: string }[] = [
  { id: "japan", title: "列島統一", date: "2027年4月", lead: "47都道府県・1,741市区町村。知事として隣県を併せ、日本をひとつにまとめる。" },
  { id: "1939", title: "欧州の嵐", date: "1939年9月1日", lead: "ポーランド侵攻前夜の実際の国境。併合されたオーストリア、保護領ボヘミア、ダンツィヒ自由市まで。" },
  { id: "modern", title: "現代欧州", date: "現在", lead: "今日の国境と州。45か国・736州を、国旗と州旗とともに。" },
  { id: "world1939", title: "世界大戦前夜", date: "1939年9月1日", lead: "植民地帝国の時代の全世界。英仏の植民地、大日本帝国、満洲国、中華民国まで。" },
  { id: "worldmodern", title: "現代世界", date: "現在", lead: "今日の全世界の国と州。" },
];

const JAPAN_THEATER: Theater = {
  id: "japan", topology: "data/municipalities.json", routes: "data/routes.json",
  center: [137.5, 36.5], scale: 4, home: [136.2, 36.4, 66], maxDistance: 150, unitBase: 0.045, dem: "data/dem-japan.json",
};

// ---------- 状態 ----------
let war: War3D;
let engine: GameEngine;
const europeGame = new EuropeGame();
let snap: Snapshot;
let europeSnap: EuropeSnapshot;
let scenario: Scenario = "japan";
let setupScenario: Scenario = "japan";
let theaterLoaded: Scenario | null = null;
let selectedPref = 13;
let selectedTown = 0;
let selectedCountry = "GER";
let selectedProvince = -1;
let europeAttackFrom = -1;
let europeLeftTab = "stats";
let selectedLength = 1;
let selectedDifficulty = 1;
let leftTab = "news";
let attackFrom = -1;
let attackTroops = 0;
let lastResult = 0;
let townsByPref = new Map<number, TownView[]>();
let townIndexKey = "";
let engineReady = false;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const isEurope = (): boolean => scenario !== "japan";
const townById = (id: number): TownView | undefined => snap?.towns[id];
const factionById = (id: number) => snap.factions[id - 1] ?? snap.factions[0];
const dateOf = (turn: number): string => `${2027 + Math.floor((turn + 3) / 12)}年${((turn + 3) % 12) + 1}月`;
const relationAt = (a: number, b: number): number => snap.rel[a * 48 + b] ?? 0;
const treatyAt = (a: number, b: number): number => snap.treaty[a * 48 + b] ?? 0;
function treatyNames(a: number, b: number): string {
  const t = treatyAt(a, b);
  const names: string[] = [];
  if (t & 1) names.push("同盟");
  if (t & 2) names.push("停戦");
  if (t & 4) names.push("交易");
  return names.join("・") || "なし";
}

const reachCache = new Map<number, number>();
/** 攻め込める経路：0=不可 1=陸 2=航路 3=上陸（港から海岸の町へ） */
function reachTown(a: TownView, b: TownView): number {
  const key = a.id * 4096 + b.id;
  let value = reachCache.get(key);
  if (value === undefined) {
    value = engine.reachable(a.id, b.id);
    reachCache.set(key, value);
  }
  return value;
}
const ROUTE_NAMES = ["", "", "航路", "上陸"];

const IDEOLOGIES = [
  { name: "民主主義", color: "#4f86b8", note: "収入+5%・支持+4" },
  { name: "君主制", color: "#b8954c", note: "士気の基準+5・守り+5%" },
  { name: "ファシズム", color: "#3b3b3b", note: "攻め+10%・支持-4" },
  { name: "共産主義", color: "#a32a1f", note: "徴兵・募兵+25%・収入-5%" },
];
const TECHS = [
  { name: "歩兵装備", note: "攻め +8%/段階" },
  { name: "要塞", note: "守り +8%/段階" },
  { name: "海軍", note: "渡海・上陸の不利を軽減。第2段階で上陸が即時に" },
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
function europeTheater(): Theater {
  const topology = europeGame.data.topology as Theater["topology"];
  if (europeGame.scenario.startsWith("world")) {
    return {
      id: europeGame.scenario, topology, center: [10, 20], scale: 1, home: [20, 30, 300], maxDistance: 700, unitBase: 0.5,
      dem: "data/dem-world.json", demExag: 10, routes: "data/rail-world.json", cities: "data/cities-world.json",
    };
  }
  return {
    id: europeGame.scenario, topology, center: [15, 50], scale: 2, home: [13, 50, 92], maxDistance: 240, unitBase: 0.16,
    dem: "data/dem-europe.json", demExag: 6, routes: "data/rail-europe.json", cities: "data/cities-europe.json",
  };
}

/** 全国の名所（観光資源）：町ID → [種類, 名称] */
let sitesByTown = new Map<number, [string, string][]>();

async function ensureTheater(target: Scenario): Promise<void> {
  if (theaterLoaded === target) return;
  if (target === "japan") {
    await war.setTheater(JAPAN_THEATER);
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
    await war.setFlags([null, ...PREF_NAMES.map((_, i) => prefFlag(i + 1))]);
    war.setPrefLabels(prefProfiles.map((_, i) => prefLabel(i + 1)));
  } else {
    await europeGame.load(target);
    applyEuroNames();
    const theater = europeTheater();
    await war.setTheater(theater);
    // 世界の名所（欧州は範囲内のものだけ）
    const sites = await fetch(new URL("data/landmarks-world.json", document.baseURI)).then((r) => (r.ok ? r.json() : { items: [] })) as { items: [number, number, number, string, number][] };
    war.setSites(sites.items.filter(([lon, lat]) => target.startsWith("world") || (lon > -25 && lon < 60 && lat > 34 && lat < 72)));
    const countries = europeGame.countries;
    await war.setFlags([null, ...countries.map((c) => euroFlag(c.id))]);
    war.setPrefLabels(countries.map((c) => europeGame.nameOf(c.id)));
  }
  theaterLoaded = target;
}

function applyEuroNames(): void {
  const map = euroProfiles[europeGame.scenario] ?? {};
  europeGame.names = Object.fromEntries(Object.entries(map).filter(([, v]) => v.name).map(([k, v]) => [k, v.name]));
}

/** 欧州の状態を地図用のスナップショットへ（州＝町、国＝県として扱う） */
function europeMapSnapshot(): MapSnapshot {
  const countries = europeGame.countries;
  const index = new Map(countries.map((c, i) => [c.id, i + 1]));
  const nations = new Map(europeSnap.nations.map((n) => [n.id, n]));
  const towns = europeGame.data.provinces.map((p) => {
    const nation = nations.get(p.country);
    const meta = europeGame.country(p.country);
    return {
      id: p.id, p: index.get(p.country) ?? 0, n: p.nameJa, o: index.get(nation?.owner ?? p.country) ?? 0,
      lat: p.lat, lon: p.lon, tr: meta?.capProvince === p.id ? nation?.troops ?? 0 : 0,
    };
  });
  return {
    seed: europeSnap.seed, turn: europeSnap.turn, player: index.get(europeSnap.player) ?? 1, towns,
    prefs: countries.map((c, i) => ({ id: i + 1, cap: c.capProvince, owner: index.get(nations.get(c.id)?.owner ?? c.id) ?? 0 })),
    factions: countries.map((c, i) => ({ id: i + 1, name: europeGame.nameOf(c.id) })),
    orders: [], self: { air: 36 },
  };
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
  return s === "japan" ? !!engine?.hasSave() : !!europeGame.hasSave(s);
}

async function renderSetup(): Promise<void> {
  $("#scenarioCards").innerHTML = SCENARIOS.map((s) => {
    const emblem = s.id === "japan" ? flagsData.japan.national : s.id === "1939" ? "flags/Flag_of_Poland_1928_1980.svg"
      : s.id === "modern" ? "flags/iso-EU.svg" : "flags/iso-UN.svg";
    return `<button class="scenario-card frame${s.id === setupScenario ? " selected" : ""}" data-action="pickScenario" data-scenario="${s.id}">
      ${flagImg(emblem, "scenario-emblem")}
      <span class="scenario-date">${s.date}</span>
      <strong>${s.title}</strong>
      <small>${s.lead}</small>
      ${hasSave(s.id) ? '<em class="save-mark">セーブあり</em>' : ""}
    </button>`;
  }).join("");

  const grid = $("#nationGrid");
  if (setupScenario === "japan") {
    $("#nationHeading").textContent = "都道府県を選ぶ";
    grid.innerHTML = PREF_NAMES.map((_, i) => {
      const id = i + 1;
      return `<button class="nation-card${id === selectedPref ? " selected" : ""}" data-action="pickPref" data-pref="${id}">
        ${flagImg(prefFlag(id), "", colorOf(id))}<span>${html(prefLabel(id))}</span><i class="stars">${"★".repeat(STARS[i])}</i>
      </button>`;
    }).join("");
  } else {
    $("#nationHeading").textContent = "国を選ぶ";
    grid.innerHTML = `<p class="hint">地図を読み込んでいます…</p>`;
    await europeGame.load(setupScenario);
    const playable = europeGame.playable();
    if (!playable.some((c) => c.id === selectedCountry)) selectedCountry = playable[0]?.id ?? "";
    const size = new Map<string, number>();
    for (const p of europeGame.data.provinces) size.set(p.country, (size.get(p.country) ?? 0) + 1);
    grid.innerHTML = playable.map((c) => {
      const owned = europeGame.countries.filter((x) => x.owner === c.id).reduce((n, x) => n + (size.get(x.id) ?? 0), 0);
      const stars = owned > 60 ? 1 : owned > 15 ? 2 : 3;
      return `<button class="nation-card${c.id === selectedCountry ? " selected" : ""}" data-action="pickCountry" data-country="${html(c.id)}">
        ${flagImg(c.flag)}<span>${html(c.nameJa)}</span><i class="stars">${"★".repeat(stars)}</i>
      </button>`;
    }).join("");
  }
  renderNationDetail();
}

function choiceRow(action: string, values: number[], names: Record<number, string> | string[], current: number): string {
  return `<div class="choice-row">${values.map((v) => `<button class="${v === current ? "selected" : ""}" data-action="${action}" data-value="${v}">${(names as Record<number, string>)[v]}</button>`).join("")}</div>`;
}

function renderNationDetail(): void {
  let head = "";
  let facts = "";
  if (setupScenario === "japan") {
    const towns = snap?.towns.filter((t) => t.p === selectedPref).length ?? 0;
    head = `${flagImg(prefFlag(selectedPref), "flag-hero", colorOf(selectedPref))}
      <h3>${html(prefLabel(selectedPref))}</h3><p class="official">${html(PREF_NAMES[selectedPref - 1])}知事として天下を目指す</p>`;
    facts = `<dl class="facts"><dt>市区町村</dt><dd>${towns}</dd><dt>難しさ</dt><dd>${"★".repeat(STARS[selectedPref - 1])}</dd></dl>`;
  } else {
    const c = europeGame.country(selectedCountry);
    if (!c) {
      $("#nationDetail").innerHTML = "";
      return;
    }
    const provinces = europeGame.data.provinces.filter((p) => p.country === c.id);
    const subjects = europeGame.countries.filter((x) => x.owner === c.id && x.id !== c.id);
    head = `${flagImg(c.flag, "flag-hero")}
      <h3>${html(c.nameJa)}</h3><p class="official">${html(c.name)}</p>`;
    facts = `<dl class="facts">
      <dt>州</dt><dd>${provinces.length}</dd>
      ${subjects.length ? `<dt>支配下</dt><dd>${subjects.map((s) => `${flagImg(s.flag, "flag-inline")}${html(s.nameJa)}`).join("<br>")}</dd>` : ""}
      ${c.party ? `<dt>与党</dt><dd>${flagImg(c.party.flag, "flag-inline", "#333")}${html(c.party.nameJa)}<small>${html(c.party.name)}</small></dd>` : ""}
    </dl>`;
  }
  $("#nationDetail").innerHTML = `<div class="detail-head">${head}</div>${facts}
    <h4>期間</h4>${choiceRow("selectLength", [1, 2, 3], LENGTH_NAMES, selectedLength)}
    <h4>難易度</h4>${choiceRow("selectDifficulty", [0, 1, 2], DIFFICULTY_LONG, selectedDifficulty)}
    <div class="detail-actions">
      <button class="primary big" data-action="start"${engineReady ? "" : " disabled"}>${setupScenario === "japan" ? "この県で始める" : "この国で始める"}</button>
      ${hasSave(setupScenario) ? `<button data-action="continue" data-scenario="${setupScenario}">つづきから</button>` : ""}
    </div>`;
}

function showScreen(id: "title" | "setup" | "app"): void {
  for (const s of ["title", "setup", "app"]) $(`#${s}`).classList.toggle("hidden", s !== id);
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
    <button class="nation-plate" data-action="${isEurope() ? "euroLeftTab" : "leftTab"}" data-tab="${isEurope() ? "stats" : "rank"}">
      ${flagImg(flag, "flag-plate", color)}
      <span><strong>${html(name)}</strong><small>${html(sub)}</small></span>
    </button>
    <div class="res-strip">${res.map((r) => `<div class="res ${r.cls ?? ""}" title="${html(r.label)}">${icon(r.icon)}<span>${html(r.label)}</span><b>${r.value}</b></div>`).join("")}</div>
    <div class="clock">
      <div class="clock-date">${date}</div>
      ${done
        ? '<button class="end-turn done" data-action="showResult">決着・結果を見る</button>'
        : '<button class="end-turn" data-action="next">月を進める</button>'}
    </div>
    <button class="menu-button" data-action="${isEurope() ? "euroLeftTab" : "leftTab"}" data-tab="menu" aria-label="メニュー">≡</button>`;
}

function renderHud(): void {
  const self = snap.self;
  renderTopbar(prefFlag(snap.player), colorOf(snap.player), prefLabel(snap.player), `${IDEOLOGIES[self.ideology]?.name ?? ""}・${DIFFICULTY_LONG[snap.difficulty]}`, [
    { icon: "gold", label: "研究費", value: NUM(self.budget) },
    { icon: "rifle", label: "装備", value: NUM(self.equip) },
    { icon: "ship", label: "船", value: String(self.ships) },
    { icon: "plane", label: "航空", value: `${self.air}<small>T${self.airTech}</small>` },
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
    ? `${flagImg(prefFlag(selected.p), "flag-inline", colorOf(selected.p))}${html(prefLabel(selected.p))}<span>／${html(selected.n)}</span>`
    : html(prefLabel(selectedPref));
  $("#mapFooter").textContent = selected ? `${selected.n}　人口${selected.pop.toFixed(1)}万　${NUM(selected.tr)}兵` : "市町村を選んで命令を出す";
  const rivals = snap.factions.filter((f) => f.alive && f.id !== snap.player).sort((a, b) => b.towns - a.towns).slice(0, 5);
  $("#mapLegend").innerHTML = [factionById(snap.player), ...rivals]
    .map((f) => `<span class="legend-item">${flagImg(prefFlag(f.id), "flag-inline", colorOf(f.id))}${html(prefLabel(f.id))}<b>${f.towns}</b></span>`)
    .join("");
}

// ---------- 日本：左パネル ----------
function advice(): string {
  const self = snap.self;
  const tips: string[] = [];
  const cut = snap.towns.filter((t) => t.o === snap.player && t.sc).length;
  if (cut > 0) tips.push(`補給が途切れた町が${cut}あり、兵が飢えている。補給拠点を置くか、県庁とつなぎ直す。`);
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
    <table class="table"><thead><tr><th>#</th><th>勢力</th><th>町</th><th>兵</th></tr></thead><tbody>${rows}</tbody></table></div>`;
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
    rows.push(`<tr><td>${flagImg(prefFlag(f.id), "flag-inline", colorOf(f.id))}${html(prefLabel(f.id))}</td><td>${PERSONALITY_NAMES[f.personality]}<br><small>${IDEOLOGIES[f.ideology]?.name ?? ""}</small></td>
      <td class="num ${rel >= 0 ? "good" : "warn"}">${rel > 0 ? "+" : ""}${rel}</td><td>${treatyNames(snap.player, target.o)}</td>
      <td class="actions"><button class="small" data-action="diplo" data-target="${target.o}" data-type="0">同盟</button>
      <button class="small" data-action="diplo" data-target="${target.o}" data-type="1">停戦</button>
      <button class="small" data-action="diplo" data-target="${target.o}" data-type="2">交易</button></td></tr>`);
  }
  return `${proposals}<div class="panel-section"><h3>外交（行動力1）</h3>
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
    <td><button class="link-button" data-action="town" data-town="${t.id}" data-pref="${t.p}">${html(t.n)}</button></td>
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
      <button data-action="saveLocal">この端末にセーブ（自動保存あり）</button>
      <button data-action="loadLocal">セーブを読み込む</button>
      <button data-action="exportSave">セーブを書き出す</button>
      <button data-action="importSave">セーブを読み込む（ファイル）</button>
      <button data-action="credits">旗と地図の出典</button>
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
  const ideo = IDEOLOGIES[self.ideology] ?? IDEOLOGIES[0];
  const pip = (level: number, max: number): string => `<span class="pips">${"◆".repeat(level)}${"◇".repeat(max - level)}</span>`;
  const rows = TECHS.map((t, i) => {
    const level = self.tech[i] ?? 0;
    return `<div class="tech-row"><div><b>${t.name}</b>${pip(level, 3)}<small>${t.note}</small></div>
      ${level < 3 ? `<button class="small" data-action="cmd" data-kind="18" data-a="${i}" data-b="0">研究<small>${40 * (level + 1)}</small></button>` : "<span class='hint'>完了</span>"}</div>`;
  }).join("");
  const air = `<div class="tech-row"><div><b>航空</b>${pip(self.airTech, 3)}<small>航空力 +5%/段階</small></div>
    ${self.airTech < 3 ? `<button class="small" data-action="cmd" data-kind="17" data-a="${self.airTech + 1}" data-b="0">研究<small>${(self.airTech + 1) * 45}</small></button>` : "<span class='hint'>完了</span>"}</div>`;
  const ideologies = IDEOLOGIES.map((d, i) => `<button class="ideology${i === self.ideology ? " selected" : ""}" data-action="cmd" data-kind="19" data-a="${i}" data-b="0"${i === self.ideology ? " disabled" : ""}>
    <i style="background:${d.color}"></i><b>${d.name}</b><small>${d.note}</small></button>`).join("");
  return `<div class="panel-section"><h3>研究<small>行動力1</small></h3><div class="tech-tree">${rows}${air}</div></div>
    <div class="panel-section"><h3>体制<small>転換 行動力1・士気-10</small></h3>
      <p class="current-ideology"><i style="background:${ideo.color}"></i>現在：<b>${ideo.name}</b></p>
      <div class="ideology-grid">${ideologies}</div>
      <p class="hint">転換すると士気が下がり、しばらく混乱する。</p></div>`;
}

function renderFlagPanel(): string {
  const profile = prefProfiles[selectedPref - 1] ?? defaultPrefProfile(selectedPref);
  const options = PREF_NAMES.map((_, i) => `<option value="${i + 1}"${i + 1 === selectedPref ? " selected" : ""}>${html(prefLabel(i + 1))}</option>`).join("");
  return `<div class="panel-section"><h3>国名と旗</h3>
    <label class="field">対象<select id="prefProfileSelect">${options}</select></label>
    <div class="flag-showcase">${flagImg(prefFlag(selectedPref), "flag-hero", colorOf(selectedPref))}
      <button class="primary" data-action="openFlagPicker">旗を選ぶ（家紋・旗印・歴史の旗）</button></div>
    <div class="pref-editor">
      <label>名前<input id="prefNameInput" maxlength="12" value="${html(profile.name)}"></label>
      <label>名前に添える印（絵文字など）<input id="prefFlagInput" maxlength="8" value="${html(profile.flag)}" placeholder="なし"></label>
    </div>
    <div class="row">
      <button class="primary" data-action="savePrefProfile">名前を反映</button>
      <button data-action="resetPrefFlag"${profile.img ? "" : " disabled"}>元の県旗に戻す</button>
      <button data-action="resetPrefProfile">この県を戻す</button>
      <button data-action="resetAllPrefProfiles">すべて戻す</button>
    </div>
    <p class="hint">この端末だけの表示設定で、セーブには含まれない。</p></div>`;
}

function renderEuroIdentityPanel(): string {
  const id = identityCountry || europeSnap.player;
  const options = europeGame.countries.map((c) => `<option value="${html(c.id)}"${c.id === id ? " selected" : ""}>${html(europeGame.nameOf(c.id))}</option>`).join("");
  const profile = euroProfile(id);
  return `<div class="panel-section"><h3>国名と国旗</h3>
    <label class="field">対象<select id="euroIdentitySelect">${options}</select></label>
    <div class="flag-showcase">${flagImg(euroFlag(id), "flag-hero", euroColor(id))}
      <button class="primary" data-action="openFlagPicker">旗を選ぶ（家紋・旗印・歴史の旗）</button></div>
    <div class="pref-editor"><label>国名<input id="euroNameInput" maxlength="24" value="${html(europeGame.nameOf(id))}"></label></div>
    <div class="row">
      <button class="primary" data-action="saveEuroName">国名を反映</button>
      <button data-action="resetEuroFlag"${profile?.img ? "" : " disabled"}>元の旗に戻す</button>
      <button data-action="resetEuroProfile">この国を戻す</button>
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
}
let templates: FlagTemplate[] | null = null;
let flagKind = "すべて";
let identityCountry = "";

async function loadTemplates(): Promise<FlagTemplate[]> {
  if (templates) return templates;
  const res = await fetch(new URL("data/templates.json", document.baseURI));
  const data = res.ok ? ((await res.json()) as { templates: FlagTemplate[] }) : { templates: [] };
  const prefs = PREF_NAMES.map((name, i) => ({ src: realPrefFlag(i + 1) ?? "", name: `${name}の県旗`, kind: "都道府県旗", era: "現代" })).filter((t) => t.src);
  const real = Object.entries(flagsData.credits)
    .filter(([src]) => !flagsData.japan.prefectures.includes(src))
    .map(([src, c]) => ({ src, name: c.file.replace(/\.svg$/i, "").replace(/^Flag of /, "").replace(/_/g, " "), kind: src.startsWith("flags/iso-") ? "国旗" : "国旗・州旗・党旗", era: "" }));
  templates = [...data.templates, ...prefs, ...real];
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
    if (!words.length) return true;
    const hay = normalize(`${t.name} ${t.kind} ${t.era} ${(t.tags ?? []).join(" ")} ${t.kana ?? ""} ${t.src}`);
    return words.every((w) => hay.includes(w));
  });
  box.innerHTML = hits.slice(0, 240).map((t) => `<button class="flag-choice" data-action="pickFlag" data-src="${html(t.src)}" title="${html(t.name)}">
    <img src="${html(t.src)}" alt="" loading="lazy" decoding="async"><span>${html(t.name)}</span><small>${html([t.kind, t.era].filter(Boolean).join("・"))}</small></button>`).join("")
    || "<p class='hint'>見つからない。別の言葉で探す（例：徳川、葵、菱、ローマ、とくがわ）。</p>";
  $("#flagCount").textContent = `${hits.length}件${hits.length > 240 ? "（上位240件を表示）" : ""}`;
}

async function openFlagPicker(): Promise<void> {
  const list = await loadTemplates();
  const kinds = ["すべて", ...new Set(list.map((t) => t.kind))];
  showModal("旗を選ぶ", `
    <input id="flagSearch" class="flag-search" type="search" placeholder="名前・時代・紋の形で探す（例：徳川、葵、武田菱、戦国、ローマ、オスマン、とくがわ）" autocomplete="off">
    <div class="chip-row">${kinds.map((k) => `<button class="small${k === flagKind ? " selected" : ""}" data-action="flagKind" data-kind="${html(k)}">${html(k)}</button>`).join("")}</div>
    <p class="hint" id="flagCount"></p>
    <div id="flagResults" class="flag-results"></div>`);
  $("#modal").classList.add("wide");
  renderFlagResults();
  document.querySelector<HTMLInputElement>("#flagSearch")?.focus();
}

function pickFlag(src: string): void {
  const safe = safeFlagPath(src);
  if (!safe) return;
  if (isEurope()) {
    const id = identityCountry || europeSnap.player;
    const scen = europeGame.scenario;
    euroProfiles[scen] ??= {};
    euroProfiles[scen][id] = { name: euroProfiles[scen][id]?.name ?? "", img: safe };
    applyEuroProfiles();
  } else {
    prefProfiles[selectedPref - 1] = { ...(prefProfiles[selectedPref - 1] ?? defaultPrefProfile(selectedPref)), img: safe };
    applyPrefProfiles();
  }
  hideModal();
}

function renderLeft(): void {
  $("#leftTabs").innerHTML = LEFT_TABS.map((tab) => `<button class="${tab.id === leftTab ? "selected" : ""}" data-action="leftTab" data-tab="${tab.id}">${tab.label}</button>`).join("");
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
    $("#rightPanel").innerHTML = "<p class='hint'>地図の市町村を選ぶ。</p>";
    return;
  }
  const owner = factionById(t.o);
  const own = t.o === snap.player;
  const badges: string[] = [];
  if (t.cp) badges.push(`<span class="badge red">県庁</span>`);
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
        <label class="field">行き先<select id="moveTo">${snap.towns.filter((x) => x.o === snap.player && x.id !== t.id)
          .sort((a, b) => Number(b.tr < 1000) - Number(a.tr < 1000) || a.n.localeCompare(b.n, "ja"))
          .map((x) => `<option value="${x.id}">${html(x.n)}（${NUM(x.tr)}兵）</option>`).join("")}</select></label>
        <div class="row"><span>兵</span><input id="moveRange" class="grow" type="range" min="100" max="${Math.max(100, t.tr)}" step="100" value="${Math.max(100, Math.floor(t.tr / 2 / 100) * 100)}" />
          <b id="moveValue">${NUM(Math.max(100, Math.floor(t.tr / 2 / 100) * 100))}</b></div>
        <button class="grow" data-action="moveTroops" data-from="${t.id}">移動する</button></div>
      <div class="panel-section"><h3>調達・航空<small>行動力1</small></h3>
        <div class="command-grid">
          ${commandButton("武器 +20", "装備を補充", 16, 4, 0)}
          ${commandButton("戦闘機 +3", "航空力を補充", 16, 3, 1)}
          ${snap.self.airTech < 3
            ? commandButton(`航空技術 T${snap.self.airTech + 1}`, `予算 ${(snap.self.airTech + 1) * 45}`, 17, snap.self.airTech + 1)
            : `<button class="cmd" disabled>航空技術 最高<small>T3</small></button>`}
        </div></div>`;
  } else {
    const sources = snap.towns.filter((s) => s.o === snap.player && reachTown(s, t) > 0)
      .sort((a, b) => Number(reachTown(a, t) === 3) - Number(reachTown(b, t) === 3) || b.tr - a.tr);
    const options = sources.map((s) => {
      const route = ROUTE_NAMES[reachTown(s, t)];
      return `<option value="${s.id}"${s.id === attackFrom ? " selected" : ""}>${route ? `【${route}】` : ""}${html(s.n)}（${NUM(s.tr)}兵）</option>`;
    }).join("");
    const fromTown = townById(attackFrom);
    const landing = fromTown && reachTown(fromTown, t) === 3;
    const max = townById(attackFrom)?.tr ?? 0;
    commands = `<div class="panel-section"><h3>出陣<small>行動力不要</small></h3>
      ${sources.length
        ? `<label class="field">出撃元<select id="fromTown">${options}</select></label>
          <div class="row"><span>兵</span><input id="troopsRange" class="grow" type="range" min="100" max="${Math.max(100, max)}" step="100" value="${Math.min(attackTroops, Math.max(100, max))}" />
          <b id="troopsValue">${NUM(attackTroops)}</b></div>
          ${landing ? `<p class="hint">${icon("ship")}上陸作戦：船1隻を使い、海軍研究が2段階未満なら翌月に上陸する。攻めは割り引かれる。</p>` : ""}
          <div id="estimateBox">${renderEstimate()}</div>
          <div class="row"><button class="primary grow" data-action="attack">${icon("sword")}出陣する</button>
          <button data-action="scout" data-target="${t.o}">物見</button></div>`
        : `<p>この町へ出陣できる自領の町がない。</p>${snap.self.ships === 0 ? "<p class='hint'>海岸の町なら、港で造船すれば上陸作戦で攻め込める。</p>" : ""}`}
    </div>`;
  }
  const list = townsByPref.get(t.p) ?? [];
  const townList = list.slice(0, 80).map((item) => `<button class="${item.id === selectedTown ? "selected" : ""}" data-action="town" data-town="${item.id}" data-pref="${t.p}">
      <span>${flagImg(prefFlag(item.o), "flag-inline", colorOf(item.o))}${html(item.n)}</span><span>${NUM(item.tr)}</span></button>`).join("");
  $("#rightPanel").innerHTML = `
    <div class="panel-section province-head">
      ${flagImg(prefFlag(t.p), "flag-banner", colorOf(t.p))}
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
    <div class="panel-section"><h3>${html(prefLabel(t.p))}の市町村<small>${list.length}</small></h3><div class="town-list">${townList}</div></div>`;
}

// ---------- 欧州 ----------
const euroNation = (id: string) => europeSnap.nations.find((n) => n.id === id);
const euroOwnedCount = (): number => europeSnap.nations.filter((n) => n.owner === europeSnap.player).length;
const euroFlag = (id: string): string | null => euroProfile(id)?.img || (europeGame.country(id)?.flag ?? null);
const euroColor = (id: string): string => colorOf(europeGame.indexOf(id) + 1);

function prepareEuropeAttack(): void {
  const target = euroNation(selectedCountry);
  if (!target || target.owner === europeSnap.player) {
    europeAttackFrom = -1;
    return;
  }
  const candidates = europeSnap.nations
    .map((nation, index) => ({ nation, index }))
    .filter(({ nation }) => nation.owner === europeSnap.player && europeGame.adjacent(nation.id, target.id))
    .sort((a, b) => b.nation.troops - a.nation.troops);
  if (!candidates.some((c) => c.index === europeAttackFrom)) europeAttackFrom = candidates[0]?.index ?? -1;
}

function renderEuropeEstimate(value?: number): string {
  const targetIndex = europeGame.indexOf(selectedCountry);
  if (europeAttackFrom < 0 || targetIndex < 0) return "<div class='estimate'>接している自領がない。</div>";
  const troops = value ?? Number(document.querySelector<HTMLInputElement>("#europeTroopsRange")?.value ?? 0);
  const odds = europeGame.odds(europeAttackFrom, targetIndex, troops);
  if (!odds.ok) return "<div class='estimate'>国境が接していない。</div>";
  return `<div class="estimate"><div class="odds-bar"><i style="width:${Number(odds.odds)}%"></i><b>${html(odds.label)} ${odds.odds}%</b></div>
    <div class="hint">送れる兵の上限 ${NUM(odds.max)}。攻撃はすぐに決着する。</div></div>`;
}

function renderEuropeHud(): void {
  const me = europeGame.country(europeSnap.player);
  const owned = europeSnap.nations.filter((n) => n.owner === europeSnap.player);
  const troops = owned.reduce((s, n) => s + n.troops, 0);
  const stability = owned.length ? owned.reduce((s, n) => s + n.stability, 0) / owned.length : 0;
  const industry = owned.reduce((s, n) => s + n.industry, 0);
  renderTopbar(euroFlag(europeSnap.player), euroColor(europeSnap.player), europeGame.nameOf(europeSnap.player), me?.party ? me.party.nameJa : DIFFICULTY_LONG[europeSnap.difficulty], [

    { icon: "sword", label: "兵力", value: NUM(troops) },
    { icon: "factory", label: "工業", value: String(industry) },
    { icon: "shield", label: "安定", value: `${Math.round(stability)}%`, cls: stability < 40 ? "warn" : "good" },
    { icon: "hourglass", label: "行動力", value: `${europeSnap.ap}/${europeSnap.apMax}`, cls: "ap" },
    { icon: "map", label: "支配国", value: `${euroOwnedCount()}/${europeSnap.nations.length}` },
  ], `${europeSnap.year}年<b>${europeSnap.month}</b>月`, europeSnap.result !== 0);
  $("#bottomInfo").innerHTML = `<span class="log-stamp">${europeSnap.year}年${europeSnap.month}月</span>${html(europeSnap.msg)}`;
}

function renderEuropeMap(): void {
  const capital = europeGame.country(selectedCountry)?.capProvince ?? -1;
  const province = selectedProvince >= 0 ? europeGame.data.provinces[selectedProvince] : undefined;
  war.update(europeMapSnapshot(), province?.country === selectedCountry ? selectedProvince : capital);
  const owner = euroNation(selectedCountry)?.owner ?? selectedCountry;
  war.setFlagLabel("", euroColor(owner), europeGame.indexOf(owner) + 1);
  const c = europeGame.country(selectedCountry);
  $("#mapTitle").innerHTML = c ? `${flagImg(euroFlag(c.id), "flag-inline")}${html(europeGame.nameOf(c.id))}${province?.country === c.id ? `<span>／${html(province.nameJa)}</span>` : ""}` : "欧州";
  const n = euroNation(selectedCountry);
  $("#mapFooter").textContent = n ? `${europeGame.nameOf(selectedCountry)}　支配 ${europeGame.nameOf(n.owner)}　${NUM(n.troops)}兵` : "国境を選んで命令を出す";
  const powers = new Map<string, number>();
  for (const nation of europeSnap.nations) powers.set(nation.owner, (powers.get(nation.owner) ?? 0) + 1);
  const top = [...powers.entries()].sort((a, b) => Number(b[0] === europeSnap.player) - Number(a[0] === europeSnap.player) || b[1] - a[1]).slice(0, 6);
  $("#mapLegend").innerHTML = top.map(([id, count]) => `<span class="legend-item">${flagImg(euroFlag(id), "flag-inline", euroColor(id))}${html(europeGame.nameOf(id))}<b>${count}</b></span>`).join("");
}

function renderEuropeLeft(): void {
  $("#leftTabs").innerHTML = EUROPE_LEFT_TABS.map((tab) => `<button class="${tab.id === europeLeftTab ? "selected" : ""}" data-action="euroLeftTab" data-tab="${tab.id}">${tab.label}</button>`).join("");
  if (europeLeftTab === "stats") {
    const rows = europeSnap.nations.slice().sort((a, b) => b.troops - a.troops).map((n) => `<button class="${n.id === selectedCountry ? "selected" : ""}" data-action="euroSelect" data-country="${html(n.id)}">
        <span>${flagImg(euroFlag(n.id), "flag-inline")}${html(europeGame.nameOf(n.id))}</span>
        <span>${n.owner !== n.id ? `${flagImg(euroFlag(n.owner), "flag-inline")}` : ""}${NUM(n.troops)}</span></button>`).join("");
    $("#leftPanel").innerHTML = `<div class="panel-section"><h3>列強の戦力</h3><div class="town-list">${rows}</div></div>`;
    return;
  }
  if (europeLeftTab === "identity") {
    $("#leftPanel").innerHTML = renderEuroIdentityPanel();
    return;
  }
  if (europeLeftTab === "news") {
    const news = europeSnap.news.slice(0, 20).map((item) => `<li><em>${item.turn}ヶ月目</em>${html(item.text)}</li>`).join("");
    $("#leftPanel").innerHTML = `<div class="panel-section"><h3>戦線の報せ</h3><ul class="news-list">${news}</ul></div>`;
    return;
  }
  $("#leftPanel").innerHTML = `<div class="panel-section"><h3>記録</h3>
    <div class="stack">
      <button data-action="euroSaveLocal">この端末にセーブ</button>
      <button data-action="euroLoadLocal">セーブを読み込む</button>
      <button data-action="euroExport">セーブを書き出す</button>
      <button data-action="importSave">セーブを読み込む（ファイル）</button>
      <button data-action="credits">旗と地図の出典</button>
      ${offlineButton()}
      <button data-action="restart" class="danger">タイトルへ戻る</button>
    </div><p class="hint">シナリオごとに別々に保存される。</p></div>
    ${renderAudioSettings()}
    <div class="panel-section"><h3>地図</h3><p class="hint">${europeGame.data.meta.sources.map(html).join("<br>")}</p></div>`;
}

function renderEuropeRight(): void {
  const nation = euroNation(selectedCountry);
  const c = europeGame.country(selectedCountry);
  if (!nation || !c) {
    $("#rightPanel").innerHTML = "<p class='hint'>地図から州を選ぶ。</p>";
    return;
  }
  const province = selectedProvince >= 0 ? europeGame.data.provinces[selectedProvince] : undefined;
  const ownerMeta = europeGame.country(nation.owner);
  const index = europeGame.indexOf(nation.id);
  const own = nation.owner === europeSnap.player;
  let commands = "";
  if (own) {
    commands = `<div class="panel-section"><h3>内政・軍令<small>行動力1</small></h3>
      <div class="command-grid">
        <button class="cmd" data-action="euroCmd" data-kind="0" data-a="${index}">経済投資<small>経済+1</small></button>
        <button class="cmd" data-action="euroCmd" data-kind="1" data-a="${index}">民心安定<small>安定+8</small></button>
        <button class="cmd" data-action="euroCmd" data-kind="2" data-a="${index}">動員<small>兵を増やす</small></button>
      </div></div>`;
  } else {
    const sources = europeSnap.nations.map((source, sourceIndex) => ({ source, sourceIndex }))
      .filter(({ source }) => source.owner === europeSnap.player && europeGame.adjacent(source.id, nation.id));
    const options = sources.map(({ source, sourceIndex }) => `<option value="${sourceIndex}"${sourceIndex === europeAttackFrom ? " selected" : ""}>${html(europeGame.nameOf(source.id))}（${NUM(source.troops)}兵）</option>`).join("");
    const from = sources.find(({ sourceIndex }) => sourceIndex === europeAttackFrom)?.source;
    const max = Math.max(100, Math.floor(from?.troops ?? 100));
    const value = Math.max(100, Math.floor(max * 0.7));
    commands = `<div class="panel-section"><h3>国境攻撃<small>行動力不要</small></h3>
      ${sources.length
        ? `<label class="field">出撃元<select id="europeFrom">${options}</select></label>
           <div class="row"><span>兵</span><input id="europeTroopsRange" class="grow" type="range" min="100" max="${max}" step="100" value="${value}" /><b id="europeTroopsValue">${NUM(value)}</b></div>
           <div id="europeEstimateBox">${renderEuropeEstimate(value)}</div>
           <div class="row"><button class="primary grow" data-action="euroAttack" data-from="${europeAttackFrom}">${icon("sword")}攻撃する</button></div>`
        : "<p>この国へ攻め込める自領がない。</p>"}</div>`;
  }
  const provinceBlock = province && province.country === c.id
    ? `<div class="panel-section province-head">
        ${flagImg(province.flag ?? euroFlag(c.id), "flag-banner")}
        <div><strong>${html(province.nameJa)}</strong><span>${province.flag ? "州旗" : "州"}・${html(europeGame.nameOf(c.id))}</span></div>
      </div>`
    : "";
  const provinces = europeGame.data.provinces.filter((p) => p.country === c.id);
  const provinceList = provinces.slice(0, 120).map((p) => `<button class="${p.id === selectedProvince ? "selected" : ""}" data-action="euroProvince" data-province="${p.id}">
    <span>${flagImg(p.flag, "flag-inline", euroColor(c.id))}${html(p.nameJa)}</span></button>`).join("");
  $("#rightPanel").innerHTML = `${provinceBlock}
    <div class="panel-section nation-block">
      ${flagImg(euroFlag(c.id), "flag-hero")}
      <h3 class="nation-name">${html(europeGame.nameOf(c.id))}</h3><p class="official">${html(c.name)}</p>
      ${nation.owner !== nation.id ? `<div class="owner-row">${flagImg(euroFlag(nation.owner), "flag-inline")}支配：<b>${html(europeGame.nameOf(ownerMeta?.id ?? nation.owner))}</b></div>` : ""}
      ${c.party ? `<div class="party-row">${flagImg(c.party.flag, "flag-party", "#2a2a2a")}<div><small>与党</small><b>${html(c.party.nameJa)}</b><i>${html(c.party.name)}</i></div></div>` : ""}
      <dl class="kv">
        <dt>兵</dt><dd>${NUM(nation.troops)}</dd>
        <dt>経済・工業</dt><dd>${nation.economy}・${nation.industry}</dd>
        <dt>安定度</dt><dd>${Math.round(nation.stability)}%</dd>
        <dt>州</dt><dd>${provinces.length}</dd>
      </dl>
    </div>
    ${commands}
    <div class="panel-section"><h3>州<small>${provinces.length}</small></h3><div class="town-list">${provinceList}</div></div>`;
}

function renderEuropeAll(): void {
  if (!europeSnap) return;
  europeSnap.selected = selectedCountry;
  renderEuropeHud();
  renderEuropeMap();
  renderEuropeLeft();
  prepareEuropeAttack();
  renderEuropeRight();
}

/** 今月の史実イベントを出す。決断待ちがあれば選択ボタン付き。出したら true */
function showEuropeEvents(report = ""): boolean {
  const ids = europeSnap.events ?? [];
  if (!ids.length && !europeSnap.pending) return false;
  const cards = ids.map((id) => {
    const e = europeGame.eventInfo(id);
    if (!e) return "";
    const pending = europeSnap.pending === id;
    return `<article class="event-card">
      <header>${flagImg(euroFlag(e.actor), "flag-banner", euroColor(e.actor))}<div><small>${e.date[0]}年${e.date[1]}月・${html(europeGame.nameOf(e.actor))}</small><h3>${html(e.title)}</h3></div></header>
      <p>${html(e.text)}</p>
      ${pending ? `<div class="row"><button class="primary grow" data-action="euroCmd" data-kind="4" data-a="0">${html(e.choice ?? "実行する")}</button>
        <button data-action="euroCmd" data-kind="5" data-a="0">見送る</button></div>` : ""}
    </article>`;
  }).join("");
  showModal("歴史の転換点", `${cards}${report ? `<p class="cutin-line">${html(report)}</p>` : ""}`, true);
  return true;
}

function showEuropeResult(): void {
  play(europeSnap.result === 1 ? "victory" : "defeat");
  const titles: Record<number, string> = { 1: "欧州制圧", 2: "戦線崩壊", 3: "期日の決着" };
  showModal(titles[europeSnap.result] ?? "決着", `<p>${html(europeSnap.msg)}</p><button data-action="restart" class="primary">タイトルへ</button>`, true);
}

function applyEurope(next: EuropeSnapshot): void {
  europeSnap = next;
  selectedCountry = next.selected;
  renderEuropeAll();
  notifyNews(europeSnap.news, europeGame.nameOf(europeSnap.player), europeFlagFor);
  try {
    europeGame.saveLocal();
  } catch {
    // 保存できない環境でもゲームは続けられる
  }
  if (europeSnap.result !== 0 && europeSnap.result !== lastResult) {
    lastResult = europeSnap.result;
    showEuropeResult();
  }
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
function japanFlagFor(text: string): string | null {
  let best = -1;
  let at = Infinity;
  PREF_NAMES.forEach((name, i) => {
    const k = text.indexOf(name);
    if (k >= 0 && k < at) { at = k; best = i + 1; }
  });
  return best > 0 ? prefFlag(best) : null;
}

function europeFlagFor(text: string): string | null {
  let best = "";
  let at = Infinity;
  for (const c of europeGame.countries) {
    const k = text.indexOf(europeGame.nameOf(c.id));
    if (k >= 0 && k < at) { at = k; best = c.id; }
  }
  return best ? euroFlag(best) : null;
}

// ---------- 全体 ----------
function renderAll(): void {
  if (isEurope()) {
    renderEuropeAll();
    return;
  }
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
  notifyNews(snap.news, PREF_NAMES[snap.player - 1], japanFlagFor); // 報せは元の県名で書かれる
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
  play(snap.result === 1 || (snap.result === 3 && snap.rank === 1) ? "victory" : "defeat");
  const titles: Record<number, string> = { 1: "天下統一", 2: "天下取りの終わり", 3: "年代の決着" };
  const bodies: Record<number, string> = {
    1: "47都道府県をひとつにまとめた。日本の主はあなただ。",
    2: snap.self.towns === 0 ? "すべての町を失った。" : "知事選に落ちた。民の心を取り戻せなかった。",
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
  showModal("つづきから", saves.length
    ? `<div class="stack">${saves.map((s) => `<button data-action="continue" data-scenario="${s.id}">${s.title}（${s.date}〜）</button>`).join("")}</div>`
    : "<p>セーブが見つからない。</p>");
}

// ---------- オフライン ----------
/** Service Worker はWebページのときだけ（デスクトップ版はファイルを同梱している） */
const canWorkOffline = "serviceWorker" in navigator && location.protocol.startsWith("http");
if (canWorkOffline) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((error: unknown) => console.warn("オフライン機能を有効にできなかった", error));
  });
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
  $("#app").dataset.mode = target === "japan" ? "japan" : "europe";
  $("#bottomInfo").textContent = "地図を構築しています…";
  scenario = target;
  await ensureTheater(target);
  lastResult = 0;
  boot();
  renderAll();
  if (target === "japan") notifyNews(snap.news, "", japanFlagFor, true);
  else notifyNews(europeSnap.news, "", europeFlagFor, true);
}

async function startJapan(seed: number): Promise<void> {
  await enterGame("japan", () => {
    snap = engine.boot(seed, selectedPref, selectedDifficulty, selectedLength);
    selectedTown = snap.prefs[selectedPref - 1].cap;
    adjacencyCache.clear();
    reachCache.clear();
  });
  war.focusTown(selectedTown);
}

async function startEurope(target: EuropeScenario, seed: number): Promise<void> {
  await europeGame.load(target);
  const index = europeGame.indexOf(selectedCountry);
  if (index < 0) throw new Error("国が見つからない");
  await enterGame(target, () => {
    europeSnap = europeGame.boot(seed, index, selectedDifficulty, selectedLength);
    selectedProvince = -1;
  });
  war.focusTown(europeGame.country(selectedCountry)?.capProvince ?? 0);
  showEuropeEvents();
}

async function continueGame(target: Scenario): Promise<void> {
  hideModal();
  if (target === "japan") {
    const saved = engine.hasSave();
    if (!saved) return;
    await enterGame("japan", () => {
      snap = engine.replay(saved);
      selectedPref = snap.player;
      selectedTown = snap.prefs[snap.player - 1].cap;
      adjacencyCache.clear();
    });
    war.focusTown(selectedTown);
    return;
  }
  await europeGame.load(target);
  const saved = europeGame.hasSave(target);
  if (!saved) return;
  await enterGame(target, () => {
    europeSnap = europeGame.replay(saved);
    selectedCountry = europeSnap.player;
    selectedProvince = -1;
  });
  war.focusTown(europeGame.country(selectedCountry)?.capProvince ?? 0);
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
    case "pickCountry":
      selectedCountry = el.getAttribute("data-country") ?? selectedCountry;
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
    case "start": {
      const seed = Math.floor(Math.random() * 1_000_000_000);
      if (setupScenario === "japan") await startJapan(seed);
      else await startEurope(setupScenario, seed);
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
    case "euroSelect":
      selectedCountry = el.getAttribute("data-country") ?? selectedCountry;
      selectedProvince = -1;
      war.focusTown(europeGame.country(selectedCountry)?.capProvince ?? 0);
      renderAll();
      break;
    case "euroProvince":
      selectedProvince = attr("data-province");
      war.focusTown(selectedProvince);
      renderAll();
      break;
    case "euroLeftTab":
      europeLeftTab = el.getAttribute("data-tab") ?? "stats";
      renderEuropeLeft();
      break;
    case "euroCmd": {
      const kind = attr("data-kind");
      if (kind === 4 || kind === 5) hideModal(); // 史実イベントの決断
      applyEurope(europeGame.cmd(kind, attr("data-a"), attr("data-b"), attr("data-c")));
      break;
    }
    case "euroAttack": {
      const from = Number(el.getAttribute("data-from") ?? europeAttackFrom);
      const troops = Number(document.querySelector<HTMLInputElement>("#europeTroopsRange")?.value ?? 0);
      const target = selectedCountry;
      const before = euroNation(target)?.owner;
      applyEurope(europeGame.cmd(3, from, europeGame.indexOf(target), troops));
      // 占領なら地図側が所有者の変化から演出する。撃退でも砲撃戦は見せる
      if (euroNation(target)?.owner === before) {
        const source = europeGame.country(europeGame.idAt(from))?.capProvince ?? -1;
        war.playBattle(source, europeGame.country(target)?.capProvince ?? -1);
      }
      break;
    }
    case "euroSaveLocal":
      europeGame.saveLocal();
      showModal("セーブ", "<p>この端末に保存した。</p>");
      break;
    case "euroLoadLocal": {
      const saved = europeGame.hasSave();
      if (!saved) {
        showModal("セーブ", "<p>このシナリオのセーブが見つからない。</p>");
        break;
      }
      lastResult = 0;
      applyEurope(europeGame.replay(saved));
      break;
    }
    case "euroExport":
      downloadJson(europeGame.exportSave(), `europe-${europeGame.scenario}-${europeSnap.year}${String(europeSnap.month).padStart(2, "0")}.json`);
      break;
    case "pref":
      selectedPref = attr("data-pref");
      selectedTown = snap.prefs[selectedPref - 1].cap;
      war.focusPref(selectedPref);
      renderAll();
      break;
    case "town":
      selectedTown = attr("data-town");
      selectedPref = attr("data-pref");
      war.focusTown(selectedTown);
      renderAll();
      break;
    case "mapReset":
      war.resetView();
      break;
    case "mapFocus":
      if (isEurope()) war.focusTown(europeGame.country(europeSnap.player)?.capProvince ?? 0);
      else war.focusTown(snap.prefs[snap.player - 1]?.cap ?? selectedTown);
      break;
    case "tile": {
      const mode = el.getAttribute("data-mode") as TileMode;
      war.setTileMode(mode);
      document.querySelectorAll("[data-action='tile']").forEach((b) => b.classList.toggle("selected", b.getAttribute("data-mode") === mode));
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
      if (isEurope()) {
        const before = euroOwnedCount();
        const report = europeGame.nextMonth();
        applyEurope(report);
        const gained = euroOwnedCount() - before;
        if ((europeSnap.report || europeSnap.events?.length) && europeSnap.result === 0) {
          await waitForBattle();
          if (europeSnap !== report) break;
          if (!showEuropeEvents(europeSnap.report)) {
            showModal(`${europeSnap.year}年${europeSnap.month}月の戦報${gained > 0 ? ` ＋${gained}国` : ""}`,
              `<p class="cutin-line">${html(europeSnap.report)}</p>`, true);
          }
        }
        break;
      }
      const previousTowns = snap.self.towns;
      apply(engine.nextMonth());
      const gained = snap.self.towns - previousTowns;
      if (snap.report && snap.result === 0) {
        const cutin = gained > 0 || /落とし|制圧|天下/.test(snap.report);
        const report = snap;
        await waitForBattle(); // 砲撃・占領の3D演出を見せてから戦果報告を出す
        if (snap !== report) break;
        showModal(`${snap.year}年${snap.month}月の戦果${gained > 0 ? ` ＋${gained}町` : ""}`,
          `<p class="cutin-line">${html(snap.report)}</p><p class="hint">${html(snap.news.slice(0, 4).map((n) => n.text).join("／"))}</p>`, cutin);
      }
      break;
    }
    case "cmd":
      apply(engine.cmd(attr("data-kind"), attr("data-a"), attr("data-b"), 0));
      break;
    case "moveTroops": {
      const to = Number(document.querySelector<HTMLSelectElement>("#moveTo")?.value ?? -1);
      const amount = Number(document.querySelector<HTMLInputElement>("#moveRange")?.value ?? 0);
      if (to >= 0) apply(engine.cmd(9, attr("data-from"), to, amount));
      break;
    }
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
      showModal("セーブ", "<p>この端末にセーブした。タイトルの「つづきから」で再開できる。</p>");
      break;
    case "loadLocal": {
      const saved = engine.hasSave();
      if (saved) {
        lastResult = 0;
        apply(engine.replay(saved));
      } else showModal("セーブ", "<p>セーブが見つからない。</p>");
      break;
    }
    case "exportSave":
      downloadJson(engine.exportSave(), `47kokushi-${snap.year}${String(snap.month).padStart(2, "0")}.json`);
      break;
    case "importSave":
      $("#fileInput").click();
      break;
    case "savePrefProfile":
      prefProfiles[selectedPref - 1] = cleanPrefProfile(
        { name: $<HTMLInputElement>("#prefNameInput").value, flag: $<HTMLInputElement>("#prefFlagInput").value },
        selectedPref,
      );
      applyPrefProfiles();
      break;
    case "resetPrefProfile":
      prefProfiles[selectedPref - 1] = defaultPrefProfile(selectedPref);
      applyPrefProfiles();
      break;
    case "resetAllPrefProfiles":
      prefProfiles = PREF_NAMES.map((_, i) => defaultPrefProfile(i + 1));
      applyPrefProfiles();
      break;
    case "closeModal":
      hideModal();
      break;
    case "showResult":
      if (isEurope()) showEuropeResult();
      else showResult();
      break;
    case "openFlagPicker":
      await openFlagPicker();
      break;
    case "flagKind":
      flagKind = el.getAttribute("data-kind") ?? "すべて";
      document.querySelectorAll("[data-action='flagKind']").forEach((b) => b.classList.toggle("selected", b.getAttribute("data-kind") === flagKind));
      renderFlagResults();
      break;
    case "pickFlag":
      pickFlag(el.getAttribute("data-src") ?? "");
      break;
    case "resetPrefFlag":
      prefProfiles[selectedPref - 1] = { ...(prefProfiles[selectedPref - 1] ?? defaultPrefProfile(selectedPref)), img: "" };
      applyPrefProfiles();
      break;
    case "saveEuroName": {
      const id = identityCountry || europeSnap.player;
      const scen = europeGame.scenario;
      euroProfiles[scen] ??= {};
      euroProfiles[scen][id] = { img: euroProfiles[scen][id]?.img ?? "", name: $<HTMLInputElement>("#euroNameInput").value.trim().slice(0, 24) };
      applyEuroProfiles();
      break;
    }
    case "resetEuroFlag":
    case "resetEuroProfile": {
      const id = identityCountry || europeSnap.player;
      const current = euroProfiles[europeGame.scenario]?.[id];
      if (current) {
        if (action === "resetEuroFlag") current.img = "";
        else delete euroProfiles[europeGame.scenario][id];
      }
      applyEuroProfiles();
      break;
    }
  }
}

async function main(): Promise<void> {
  war = new War3D("map", {
    onTown: (id) => {
      if (isEurope()) {
        const p = europeGame.data.provinces[id];
        if (!p) return;
        selectedProvince = id;
        selectedCountry = p.country;
        renderAll();
        return;
      }
      selectedTown = id;
      const town = snap?.towns[id];
      if (town) selectedPref = town.p;
      renderAll();
    },
    onPref: (pref) => {
      if (!isEurope()) selectedPref = pref;
    },
  });
  war.onSound = play;
  setLoad("演算エンジンを起動しています…", 0.15);
  const [created, flags] = await Promise.all([
    GameEngine.create(),
    fetch(new URL("data/flags.json", document.baseURI)).then((r) => (r.ok ? (r.json() as Promise<FlagsData>) : flagsData)),
  ]);
  engine = created;
  flagsData = flags;
  snap = engine.boot(1, selectedPref, 1, 1);
  engineReady = true;
  renderTitleFlags();
  setLoad("日本列島を構築しています…", 0.55);
  $("#continueMenuBtn").toggleAttribute("disabled", !SCENARIOS.some((s) => hasSave(s.id)));
  // 最初の戦域は待ち時間の間に裏で用意しておく
  await ensureTheater("japan");
  setLoad("準備完了", 1);
  $(".title-screen").classList.add("ready");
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
  if (target.id === "flagSearch") renderFlagResults();
  if (target.id === "moveRange") $("#moveValue").textContent = NUM(Number(target.value));
  if (target.id === "troopsRange") {
    attackTroops = Number(target.value);
    $("#troopsValue").textContent = NUM(attackTroops);
    $("#estimateBox").innerHTML = renderEstimate();
  }
  if (target.id === "europeTroopsRange") {
    $("#europeTroopsValue").textContent = NUM(Number(target.value));
    $("#europeEstimateBox").innerHTML = renderEuropeEstimate();
  }
});

document.addEventListener("change", (event) => {
  const target = event.target as HTMLSelectElement;
  if ((target as HTMLElement as HTMLInputElement).type !== "range" && handleAudioInput(target)) return;
  if (target.id === "prefProfileSelect") {
    selectedPref = Number(target.value);
    renderLeft();
  }
  if (target.id === "euroIdentitySelect") {
    identityCountry = target.value;
    renderEuropeLeft();
  }
  if (target.id === "europeFrom") {
    europeAttackFrom = Number(target.value);
    renderEuropeRight();
  }
  if (target.id === "fromTown") {
    attackFrom = Number(target.value);
    const from = townById(attackFrom);
    attackTroops = from ? Math.max(100, Math.floor((from.tr * 0.75) / 100) * 100) : 0;
    renderRight();
  }
});

$("#fileInput").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text()) as (SaveData & { mode?: undefined }) | EuropeSave;
    if (!Array.isArray(data.calls)) throw new Error("形式が違う");
    if (data.mode === "europe") {
      const target = data.scenario ?? "1939";
      await europeGame.load(target);
      await enterGame(target, () => {
        europeSnap = europeGame.replay(data);
        selectedCountry = europeSnap.player;
      });
    } else {
      if (data.version !== 1) throw new Error("形式が違う");
      await enterGame("japan", () => {
        snap = engine.replay(data);
        selectedPref = snap.player;
        selectedTown = snap.prefs[snap.player - 1].cap;
      });
    }
    hideModal();
  } catch (error) {
    showModal("読み込み失敗", `<p>${html(String(error))}</p>`);
  }
  input.value = "";
});

main().catch((error: unknown) => {
  setLoad(`起動に失敗しました: ${String(error)}`, 0);
});
