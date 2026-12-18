import {
  PREF_COUNT, PREF_NAMES, SPECIALS, PERSONALITIES,
  NAVAL, REGIONS, REGION_NAMES, STARS, LAND_PAIRS, SEA_PAIRS,
  START_YEAR, START_MONTH, TYPHOON_LAT, TERRAIN_SCALE, WORD_TOWN, WORD_CAPITAL, WORD_ELECTION,
  WIN_TEXT, PICKED_TEXT, INITIAL_OWNER, INITIAL_IDEOLOGY, seedRelations, INTRIGUE, PASSIVE, PROTECT_UNTIL,
} from "./data";
import {
  REAL_TOWN_COUNT, REAL_NAMES, REAL_PREF, REAL_POP, REAL_LON, REAL_LAT,
  REAL_TAX, REAL_GROWTH, REAL_ELDER, REAL_CAPITAL, REAL_PORT, REAL_SPECIAL,
  REAL_LAND_EDGES, REAL_SEA_EDGES, REAL_PREF_POP,
} from "./realdata";

// 研究系統（航空は従来の airTech）
export const TECH_INFANTRY: i32 = 0;
export const TECH_FORT: i32 = 1;
export const TECH_NAVY: i32 = 2;
export const TECH_INDUSTRY: i32 = 3;
export const TECH_MAX: i32 = 3;
// イデオロギー
export const IDEO_DEMOCRACY: i32 = 0;
export const IDEO_MONARCHY: i32 = 1;
export const IDEO_FASCISM: i32 = 2;
export const IDEO_COMMUNISM: i32 = 3;

export class Town {
  id: i32 = 0;
  pref: i32 = 0;
  name: string = "";
  owner: i32 = 0;
  pop: f64 = 0;
  lon: f64 = 0;
  lat: f64 = 0;
  tax: f64 = 0;
  growth: f64 = 0;
  elder: f64 = 0;
  troops: i32 = 0;
  morale: i32 = 60;
  castle: i32 = 0;
  commerce: i32 = 0;
  farm: i32 = 0;
  industry: i32 = 0;
  port: i32 = 0;
  capitalTown: i32 = 0;
  specialty: i32 = -1;
  fortify: i32 = 0;
  supplyCut: i32 = 0;
  initialOwner: i32 = 0;
  /** インフラ 0〜3（道路・鉄道・港湾）。収入と補給の届く距離に効く */
  infra: i32 = 0;
  /** 補給拠点 */
  hub: i32 = 0;
}

export class Faction {
  id: i32 = 0;
  name: string = "";
  capitalTown: i32 = 0;
  budget: f64 = 0;
  food: i32 = 0;
  equip: i32 = 0;
  ships: i32 = 0;
  air: i32 = 0;
  airTech: i32 = 0;
  morale: i32 = 60;
  moraleBase: i32 = 60;
  support: f64 = 60;
  momentum: i32 = 0;
  goodMonths: i32 = 0;
  personality: i32 = 0;
  alive: i32 = 1;
  chaos: i32 = 0;
  towns: i32 = 0;
  pop: f64 = 0;
  gained: i32 = 0;
  captured: i32 = 0;
  lost: i32 = 0;
  tech: i32[] = [0, 0, 0, 0];
  ideology: i32 = 0;
  /** AIが今狙っている勢力 */
  warTarget: i32 = 0;
  /** 首都を落とした勢力（降伏の相手） */
  capitalTakenBy: i32 = 0;
  /** 首都を落とされた回数 */
  capitalFalls: i32 = 0;
}

export class Order {
  id: i32 = 0;
  owner: i32 = 0;
  from: i32 = 0;
  to: i32 = 0;
  troops: i32 = 0;
  eta: i32 = 0;
  sea: i32 = 0;
}

export class News {
  turn: i32 = 0;
  kind: i32 = 0;
  text: string = "";
}

export class Game {
  seed: i32 = 0;
  turn: i32 = 0;
  difficulty: i32 = 1;
  length: i32 = 1;
  /** 0=最初のルール 1=占領しやすいルール（命令 99 で切り替え。古いセーブの再生結果を変えないため） */
  rules: i32 = 0;
  /** 1=観察モード（プレイヤーも AI が動かし、人は操作しない。命令 98） */
  observe: i32 = 0;
  player: i32 = 13;
  ap: i32 = 0;
  apMax: i32 = 0;
  result: i32 = 0;
  rng: u32 = 1;
  lastOk: i32 = 1;
  lastMsg: string = "";
  towns: Town[] = [];
  neighborStart: i32[] = [];
  neighborTo: i32[] = [];
  neighborKind: i32[] = [];
  factions: Faction[] = [];
  orders: Order[] = [];
  news: News[] = [];
  rel: i32[] = [];
  treaty: i32[] = [];
  treatyTurns: i32[] = [];
  proposals: i32[] = [];
  battleReport: string = "";
  orderSeq: i32 = 0;
  rank: i32[] = [];
  brand: i32[] = [];
}

export let game: Game = new Game();

function clamp(v: f64, lo: f64, hi: f64): f64 {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

function clampI(v: i32, lo: i32, hi: i32): i32 {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

function rnd(): u32 {
  let x: u32 = game.rng;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  game.rng = x;
  return x;
}

function rndInt(n: i32): i32 {
  if (n <= 0) return 0;
  return <i32>(rnd() % <u32>n);
}

function rndF(): f64 {
  return <f64>rnd() / 4294967296.0;
}

function f1(v: f64): string {
  let n = Math.round(v * 10.0) / 10.0;
  if (n == 0) return "0";
  return n.toString();
}

function q(s: string): string {
  // ほとんどの文字列はエスケープ不要なので、そのまま囲む（1文字ずつ継ぎ足すと遅い）
  let plain = true;
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c == 34 || c == 92 || c < 32) { plain = false; break; }
  }
  if (plain) return "\"" + s + "\"";
  let out = "\"";
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c == 34) out += "\\\"";
    else if (c == 92) out += "\\\\";
    else if (c == 10) out += "\\n";
    else if (c == 13) out += "\\r";
    else if (c == 9) out += "\\t";
    else out += s.charAt(i);
  }
  return out + "\"";
}

function field(buf: string, name: string, value: string, comma: bool): string {
  if (comma) buf += ",";
  buf += "\"" + name + "\":" + value; // キー名は定数でエスケープ不要
  return buf;
}

export function faction(id: i32): Faction {
  return game.factions[id - 1];
}

export function playerFaction(): Faction {
  return faction(game.player);
}

export function town(id: i32): Town {
  return game.towns[id];
}

function idx(a: i32, b: i32): i32 {
  return a * (PREF_COUNT + 1) + b;
}

function naval(p: i32): bool {
  for (let i = 0; i < NAVAL.length; i++) if (NAVAL[i] == p) return true;
  return false;
}

function region(p: i32): i32 {
  if (p >= 1 && p <= PREF_COUNT) return REGIONS[p - 1];
  return 0;
}

function regionName(p: i32): string {
  return REGION_NAMES[region(p)];
}

function applyPairRelations(pairs: i32[], delta: i32): void {
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    let a = pairs[i];
    let b = pairs[i + 1];
    if (a >= 1 && a <= PREF_COUNT && b >= 1 && b <= PREF_COUNT && a != b)
      adjustRel(a, b, delta);
  }
}

/** 同盟・約束・因縁を消し、地理だけで決まる最初の仲に戻す（観察モードの「一旦リセット」） */
function resetDiplomacy(): void {
  for (let i = 0; i < game.rel.length; i++) {
    game.rel[i] = 0;
    game.treaty[i] = 0;
    game.treatyTurns[i] = 0;
  }
  game.proposals = [];
  for (let fid = 1; fid <= PREF_COUNT; fid++) faction(fid).warTarget = 0;
  applyHistoricalRelations(false);
}

function applyHistoricalRelations(history: bool = true): void {
  for (let a = 1; a <= PREF_COUNT; a++) {
    for (let b = a + 1; b <= PREF_COUNT; b++) {
      adjustRel(a, b, region(a) == region(b) ? 18 : -4);
    }
  }
  applyPairRelations(LAND_PAIRS, 24);
  applyPairRelations(SEA_PAIRS, 10);
  if (history) seedRelations(adjustRel, setTreaty);
}

function hasTreaty(a: i32, b: i32, bit: i32): bool {
  if (a == b) return false;
  let k = idx(a, b);
  return (game.treaty[k] & bit) != 0 && game.treatyTurns[k] > 0;
}

/** 約束の種類の名前（1同盟 2停戦 4交易） */
function treatyText(bits: i32): string {
  let names: string[] = [];
  if ((bits & 1) != 0) names.push("同盟");
  if ((bits & 2) != 0) names.push("停戦・不可侵");
  if ((bits & 4) != 0) names.push("交易");
  return names.join("・");
}

function setTreaty(a: i32, b: i32, bit: i32, months: i32): void {
  let k = idx(a, b);
  game.treaty[k] |= bit;
  game.treatyTurns[k] = <i32>Math.max(<f64>game.treatyTurns[k], <f64>months);
  let k2 = idx(b, a);
  game.treaty[k2] |= bit;
  game.treatyTurns[k2] = <i32>Math.max(<f64>game.treatyTurns[k2], <f64>months);
}

function adjustRel(a: i32, b: i32, delta: i32): void {
  let k = idx(a, b);
  game.rel[k] = clampI(game.rel[k] + delta, -100, 100);
  game.rel[idx(b, a)] = game.rel[k];
}

function buildNeighbors(): void {
  let count = REAL_TOWN_COUNT;
  game.neighborStart = new Array<i32>(count + 1);
  let counts = new Array<i32>(count);
  let i: i32;
  for (i = 0; i < count; i++) counts[i] = 0;
  for (i = 0; i < REAL_LAND_EDGES.length; i += 2) {
    counts[REAL_LAND_EDGES[i]]++;
    counts[REAL_LAND_EDGES[i + 1]]++;
  }
  for (i = 0; i < REAL_SEA_EDGES.length; i += 2) {
    counts[REAL_SEA_EDGES[i]]++;
    counts[REAL_SEA_EDGES[i + 1]]++;
  }
  game.neighborStart[0] = 0;
  for (i = 0; i < count; i++) game.neighborStart[i + 1] = game.neighborStart[i] + counts[i];
  let total = game.neighborStart[count];
  game.neighborTo = new Array<i32>(total);
  game.neighborKind = new Array<i32>(total);
  let cursor = new Array<i32>(count);
  for (i = 0; i < count; i++) cursor[i] = game.neighborStart[i];
  for (i = 0; i < REAL_LAND_EDGES.length; i += 2) {
    let a = REAL_LAND_EDGES[i];
    let b = REAL_LAND_EDGES[i + 1];
    let pa = cursor[a]++;
    game.neighborTo[pa] = b;
    game.neighborKind[pa] = 1;
    let pb = cursor[b]++;
    game.neighborTo[pb] = a;
    game.neighborKind[pb] = 1;
  }
  for (i = 0; i < REAL_SEA_EDGES.length; i += 2) {
    let a = REAL_SEA_EDGES[i];
    let b = REAL_SEA_EDGES[i + 1];
    if (REAL_PORT[a] == 0 || REAL_PORT[b] == 0) continue;
    let pa = cursor[a]++;
    game.neighborTo[pa] = b;
    game.neighborKind[pa] = 2;
    let pb = cursor[b]++;
    game.neighborTo[pb] = a;
    game.neighborKind[pb] = 2;
  }
}

/** 攻め込める経路：隣り合う町（1=陸続き、2=決まった航路）だけ。離れた町へいきなり上陸はできない */
export function reach(from: i32, to: i32): i32 {
  return adjacent(from, to);
}

function attackMod(f: Faction): f64 {
  return (1.0 + <f64>f.tech[TECH_INFANTRY] * 0.08) * (f.ideology == IDEO_FASCISM ? 1.1 : 1.0);
}

function defenseMod(f: Faction): f64 {
  return (1.0 + <f64>f.tech[TECH_FORT] * 0.08) * (f.ideology == IDEO_MONARCHY ? 1.05 : 1.0);
}

/** 航路での渡海の攻撃力の割引。海軍研究で小さくなる */
function seaMod(f: Faction, link: i32): f64 {
  if (link == 2) return Math.min(1.0, 0.8 + <f64>f.tech[TECH_NAVY] * 0.06);
  return 1.0;
}

export function adjacent(from: i32, to: i32): i32 {
  if (from == to || from < 0 || to < 0 || from >= REAL_TOWN_COUNT || to >= REAL_TOWN_COUNT) return 0;
  for (let k = game.neighborStart[from]; k < game.neighborStart[from + 1]; k++) {
    if (game.neighborTo[k] == to) return game.neighborKind[k];
  }
  return 0;
}

function addNews(kind: i32, text: string): void {
  game.news.unshift(new News());
  game.news[0].turn = game.turn;
  game.news[0].kind = kind;
  game.news[0].text = text;
  if (game.news.length > 40) game.news.pop();
}

function message(ok: bool, text: string): void {
  game.lastOk = ok ? 1 : 0;
  game.lastMsg = text;
  if (!ok) addNews(5, text);
}

export function newGame(seed: i32, playerPref: i32, difficulty: i32, length: i32): void {
  game = new Game();
  for (let i = 0; i < (PREF_COUNT + 1) * SPECIALS.length; i++) game.brand.push(0);
  game.seed = seed;
  game.rng = <u32>(seed * 2654435761 + 12345) | 1;
  game.player = clampI(playerPref, 1, PREF_COUNT);
  game.rules = 0;
  game.observe = 0;
  game.difficulty = clampI(difficulty, 0, 2);
  game.length = clampI(length, 1, 3);
  game.turn = 0;

  for (let i = 0; i <= PREF_COUNT; i++) {
    for (let j = 0; j <= PREF_COUNT; j++) {
      game.rel.push(0);
      game.treaty.push(0);
      game.treatyTurns.push(0);
    }
  }
  applyHistoricalRelations();
  for (let i = 0; i <= PREF_COUNT; i++) {
    game.factions.push(new Faction());
  }

  for (let p = 1; p <= PREF_COUNT; p++) {
    let f = faction(p);
    f.id = p;
    f.name = PREF_NAMES[p - 1];
    f.capitalTown = REAL_CAPITAL[p - 1];
    f.budget = 70.0 + REAL_PREF_POP[p - 1] * 0.12;
    f.food = <i32>(REAL_PREF_POP[p - 1] * 1.4);
    f.equip = <i32>(REAL_PREF_POP[p - 1] * 0.3);
    f.ships = naval(p) ? 3 : 0;
    f.air = 6 + <i32>(REAL_PREF_POP[p - 1] * 0.08);
    f.airTech = 0;
    f.morale = 60;
    f.moraleBase = 60;
    f.support = 62.0;
    f.personality = (p * 7 + <i32>(seed % 11)) % 5;
    // 気質から体制を決める（好戦的→ファシズム、慎重・義理堅い→君主制、商人→民主、野心家→共産）。プレイヤーは民主主義で始まる
    f.ideology = INITIAL_IDEOLOGY.length > 0 ? INITIAL_IDEOLOGY[p - 1] : p == game.player ? IDEO_DEMOCRACY
      : f.personality == 0 ? IDEO_FASCISM : f.personality == 4 ? IDEO_COMMUNISM : f.personality == 2 ? IDEO_DEMOCRACY : IDEO_MONARCHY;
    f.tech = [0, 0, 0, 0];
    f.alive = 1;
    f.gained = 0;
  }

  for (let i = 0; i < REAL_TOWN_COUNT; i++) {
    let t = new Town();
    t.id = i;
    t.pref = REAL_PREF[i];
    t.name = REAL_NAMES[i];
    t.owner = INITIAL_OWNER.length > 0 ? INITIAL_OWNER[i] : t.pref;
    t.initialOwner = t.owner;
    t.pop = REAL_POP[i];
    t.lon = REAL_LON[i];
    t.lat = REAL_LAT[i];
    t.tax = REAL_TAX[i];
    t.growth = REAL_GROWTH[i];
    t.elder = REAL_ELDER[i];
    t.troops = <i32>(t.pop * (80.0 + rndF() * 30.0));
    t.morale = 62 + rndInt(12);
    t.capitalTown = i == REAL_CAPITAL[t.owner - 1] ? 1 : 0;
    t.castle = t.capitalTown == 1 ? 2 : (t.pop > 80.0 ? 1 : 0);
    t.commerce = clampI(<i32>(t.tax / 6000.0), 0, 4) + t.capitalTown;
    t.farm = clampI(<i32>(t.elder / 30.0), 0, 2) + (REAL_SPECIAL[i] == 1 ? 1 : 0);
    t.industry = clampI(<i32>(t.tax / 9000.0), 0, 4);
    t.port = REAL_PORT[i];
    // 初期インフラ：県庁3、港・大都市2、町1、小村0
    t.infra = t.capitalTown == 1 ? 3 : t.port == 1 || t.pop > 30.0 ? 2 : t.pop > 6.0 ? 1 : 0;
    t.specialty = REAL_SPECIAL[i];
    game.towns.push(t);
  }

  buildNeighbors();
  // 開始時に領土の無い勢力（植民地など、他国の支配下で始まる国）は最初から表に出ない
  for (let i = 0; i < game.towns.length; i++) faction(game.towns[i].owner).towns++;
  for (let p = 1; p <= PREF_COUNT; p++) if (faction(p).towns == 0) faction(p).alive = 0;
  recount();
  game.apMax = apFor(playerFaction());
  game.ap = game.apMax;
  game.rank = ranking();
  addNews(0, "「" + PREF_NAMES[game.player - 1] + "」で天下取りが始まった。まずは地固めを。");
  addNews(1, "開幕から半年はどの勢力も攻めてこない。");
  game.lastMsg = PICKED_TEXT;
}

function recount(): void {
  for (let i = 0; i < game.brand.length; i++) game.brand[i] = 0;
  for (let i = 1; i <= PREF_COUNT; i++) {
    let f = faction(i);
    f.towns = 0;
    f.pop = 0;
  }
  for (let i = 0; i < game.towns.length; i++) {
    let t = game.towns[i];
    let f = faction(t.owner);
    f.towns++;
    f.pop += t.pop;
    if (t.specialty >= 0 && t.specialty < SPECIALS.length) {
      game.brand[t.owner * SPECIALS.length + t.specialty]++;
    }
  }
  for (let i = 1; i <= PREF_COUNT; i++) {
    let f = faction(i);
    if (f.towns == 0 && f.alive == 1) {
      f.alive = 0;
      addNews(4, f.name + "勢が滅んだ。");
    }
    if (f.towns > 0) f.alive = 1;
  }
}

/** 地方ごとの持ち主（全県を一つの勢力が持っていればその番号、混在や空きなら -1） */
function regionOwners(): Int32Array {
  let prefOwner = new Int32Array(PREF_COUNT + 1);
  for (let i = 0; i < game.towns.length; i++) {
    let t = game.towns[i];
    if (prefOwner[t.pref] == 0) prefOwner[t.pref] = t.owner;
    else if (prefOwner[t.pref] != t.owner) prefOwner[t.pref] = -1;
  }
  let ro = new Int32Array(REGION_NAMES.length);
  for (let r = 0; r < ro.length; r++) ro[r] = -2; // まだ見ていない
  for (let p = 1; p <= PREF_COUNT; p++) {
    let r = region(p);
    if (r == 0 || REGION_NAMES[r].length == 0) continue;
    let o = prefOwner[p] > 0 ? prefOwner[p] : -1;
    ro[r] = ro[r] == -2 || ro[r] == o ? o : -1;
  }
  return ro;
}

function apFor(f: Faction, ro: Int32Array = regionOwners()): i32 {
  let ap = 3 + <i32>Math.floor(f.pop / 120.0) + <i32>Math.floor(<f64>f.towns / 30.0);
  if (f.chaos > 0) ap = <i32>Math.floor(<f64>ap / 2.0);
  // 地方を丸ごと押さえていれば行動力+1（最大2）
  let n = 0;
  for (let r = 1; r < ro.length; r++) if (ro[r] == f.id) n++;
  ap += clampI(n, 0, 2);
  return clampI(ap, 2, 12);
}

function ranking(): i32[] {
  let ids: i32[] = [];
  for (let i = 1; i <= PREF_COUNT; i++) ids.push(i);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      let a = faction(ids[i]);
      let b = faction(ids[j]);
      let av = a.alive == 1 ? a.pop + <f64>a.gained * 3.0 : -1.0;
      let bv = b.alive == 1 ? b.pop + <f64>b.gained * 3.0 : -1.0;
      if (bv > av) {
        let tmp = ids[i];
        ids[i] = ids[j];
        ids[j] = tmp;
      }
    }
  }
  return ids;
}

function playerRank(): i32 {
  for (let i = 0; i < game.rank.length; i++) if (game.rank[i] == game.player) return i + 1;
  return PREF_COUNT;
}

function ownedTowns(fid: i32): i32[] {
  let out: i32[] = [];
  for (let i = 0; i < game.towns.length; i++) if (game.towns[i].owner == fid) out.push(i);
  return out;
}

function brandLevel(fid: i32, sp: i32): i32 {
  let k = fid * SPECIALS.length + sp;
  if (k < 0 || k >= game.brand.length) return 0;
  return clampI(game.brand[k] / 3, 0, 3);
}

function moraleFactor(m: i32): f64 {
  return 0.7 + <f64>m / 200.0;
}

function airFactor(f: Faction, troops: i32): f64 {
  if (troops <= 0) return 1.0;
  let coverage = clamp(<f64>f.air / <f64>troops, 0.0, 0.5);
  return 1.0 + <f64>f.airTech * 0.05 + coverage * 0.35;
}

function terrainPenalty(from: i32, to: i32, season: i32): f64 {
  let a = town(from);
  let b = town(to);
  let diff = Math.abs(a.lat - b.lat) + Math.abs(a.lon - b.lon) * 0.6;
  let penalty = clamp(diff * TERRAIN_SCALE, 0.0, 0.3);
  if (season == 3 && diff * TERRAIN_SCALE > 0.1) penalty += 0.08;
  return 1.0 - penalty;
}

export function season(): i32 {
  let m = month();
  return <i32>Math.floor((<f64>m - 1.0) / 3.0);
}

export function year(): i32 {
  // turn 0 が開始月。1月で年が繰り上がる
  return START_YEAR + <i32>Math.floor(<f64>(game.turn + START_MONTH - 1) / 12.0);
}

export function month(): i32 {
  return ((game.turn + START_MONTH - 1) % 12) + 1;
}

let estAtk = 0.0;
let estDef = 0.0;

/** 攻めと守りの強さを estAtk・estDef に入れ、勝つ見込み（0〜1）を返す。CPU は文字列を経ずにこれを使う */
function estimateOdds(from: i32, to: i32, troops: i32, link: i32): f64 {
  let a = town(from);
  let b = town(to);
  let f = faction(a.owner);
  let df = faction(b.owner);
  let sent = clampI(troops, 0, a.troops);
  let need = <f64>sent / 400.0;
  let equip = f.equip;
  // 先に出した隊が使う装備は残らない（複数の町から攻めるとき、後の隊ほど見込みが甘く出ないように）
  if (game.rules > 0 && human(f.id))
    for (let i = 0; i < game.orders.length; i++) if (game.orders[i].owner == f.id) equip -= game.orders[i].troops / 400;
  let eratio = need <= 0 ? 1.0 : clamp(<f64>equip / need, 0.0, 1.0);
  let atk = <f64>sent * moraleFactor(f.morale) * (1.0 + <f64>brandLevel(f.id, 5) * 0.01)
    * (f.momentum == 1 ? 1.1 : 1.0) * terrainPenalty(from, to, season())
    * seaMod(f, link) * (0.6 + 0.4 * eratio) * airFactor(f, sent) * attackMod(f) * (a.supplyCut == 1 ? 0.8 : 1.0);
  let def = <f64>b.troops * (1.0 + <f64>b.castle * 0.25) * moraleFactor(b.morale)
    * (b.fortify > 0 ? 1.0 + <f64>b.fortify * 0.25 : 1.0)
    * (b.supplyCut == 1 ? 0.85 : 1.0) * airFactor(df, b.troops) * defenseMod(df);
  estAtk = atk;
  estDef = def;
  return clamp(atk / (atk + def + 1.0), 0.02, 0.98);
}

/** 難易度ごとの値（イージー・ノーマル・ハード） */
/** 人が操作している勢力か（観察モードではどの勢力も AI） */
function human(fid: i32): bool {
  return fid == game.player && game.observe == 0;
}

function byDifficulty(easy: f64, normal: f64, hard: f64): f64 {
  return game.difficulty == 0 ? easy : game.difficulty == 2 ? hard : normal;
}

/** プレイヤーが攻めるときの勝つ見込み。強さの比がはっきり効く：1.5倍で77%、2倍で89%、3倍で96% */
function playerOdds(atk: f64, def: f64): f64 {
  if (game.rules == 0) return atk / (atk + def + 1.0);
  let r = (def + 1.0) / Math.max(atk, 1.0);
  return 1.0 / (1.0 + r * r * r);
}

export function estimate(from: i32, to: i32, troops: i32): string {
  if (from < 0 || to < 0 || from >= game.towns.length || to >= game.towns.length) return "{\"ok\":0}";
  let a = town(from);
  let link = reach(from, to);
  let odds = estimateOdds(from, to, troops, link);
  let atk = estAtk;
  let def = estDef;
  if (game.rules > 0) odds = clamp(playerOdds(atk, def), 0.02, 0.99);
  let label = "不利";
  if (odds >= (game.rules > 0 ? 0.88 : 0.8)) label = "ほぼ確実";
  else if (odds >= (game.rules > 0 ? 0.72 : 0.65)) label = "大勝";
  else if (odds >= 0.53) label = "有利";
  else if (odds >= 0.42) label = "五分";
  let s = "{";
  s = field(s, "ok", link == 0 ? "0" : "1", false);
  s = field(s, "link", link.toString(), true);
  s = field(s, "attack", q(f1(atk)), true);
  s = field(s, "defense", q(f1(def)), true);
  s = field(s, "odds", q(f1(odds * 100.0)), true);
  s = field(s, "label", q(label), true);
  s = field(s, "max", a.troops.toString(), true);
  s += "}";
  return s;
}

function canAct(f: Faction): bool {
  return f.alive == 1 && game.ap > 0 && game.result == 0;
}

function spend(fid: i32): void {
  if (fid == game.player) game.ap--;
}

// お金は研究にだけ使う。ほかの命令は行動力（と装備）だけで行える
function pay(_f: Faction, _amount: f64): bool {
  return true;
}

function payResearch(f: Faction, amount: f64): bool {
  if (f.budget < amount) return false;
  f.budget -= amount;
  return true;
}

export function command(kind: i32, a: i32, b: i32, c: i32): string {
  let f = playerFaction();
  if (kind == 99) { game.rules = a; return snapshot(); }
  if (kind == 98) {
    game.observe = a;
    if (a == 1 && b == 1) resetDiplomacy();
    if (a == 1) addNews(0, b == 1 ? "観察を始めた。同盟も因縁もいったん白紙に戻し、どの勢力も AI が動かす。" : "観察を始めた。どの勢力も AI が動かす。");
    return snapshot();
  }
  if (game.observe == 1) { message(false, "観察中は命令を出せない。"); return snapshot(); }
  if (game.result != 0) {
    message(false, "このゲームは終わっている。");
    return snapshot();
  }
  // 出陣（8）と約束の破棄（11 の種類4）は行動力を使わない
  if (game.ap <= 0 && kind != 8 && !(kind == 11 && c == 4)) {
    message(false, "行動力が足りない。月を進めよう。");
    return snapshot();
  }
  let t: Town;
  switch (kind) {
    case 0:
    case 1:
    case 2:
    case 4:
    case 5:
    case 6:
    case 7:
      t = town(a);
      if (t.owner != game.player) { message(false, "自領の" + WORD_TOWN + "を選んでほしい。"); break; }
      doDevelop(kind, t, f, b);
      break;
    case 3:
      t = town(a);
      if (t.owner != game.player) { message(false, "自領の" + WORD_TOWN + "を選んでほしい。"); break; }

      t.morale = clampI(t.morale + 16, 0, 100);
      f.morale = clampI(f.morale + 3, 10, 100);
      spend(game.player);
      message(true, t.name + "で祭りを開いた。民心が上がった。");
      break;
    case 8:
      doAttack(a, b, c, f, game.player);
      break;
    case 9:
      t = town(a);
      if (t.owner != game.player || town(b).owner != game.player) { message(false, "自領どうしでしか移動できない。"); break; }
      // 自領どうしなら鉄道・道路で、離れた町へも移せる
      if (a == b) { message(false, "同じ" + WORD_TOWN + "だ。"); break; }
      let amount = clampI(c, 0, t.troops);
      t.troops -= amount;
      town(b).troops += amount;
      spend(game.player);
      message(true, f1(<f64>amount) + "兵を" + town(b).name + "へ移した。");
      break;
    case 10:
      doGather(a, f);
      break;
    case 11:
      doDiplomacy(b, c, f);
      break;
    case 12:
      doProposal(a, b, f);
      break;
    case 13:
      if (b < 1 || b > PREF_COUNT) { message(false, "勢力を選んでほしい。"); break; }
      spend(game.player);
      let ef = faction(b);
      let intel = "物見：" + ef.name + " 兵約" + f1(<f64>totalTroops(b)) + " 予算約" + f1(ef.budget)
        + " 兵糧約" + f1(<f64>ef.food) + " 気質" + PERSONALITIES[ef.personality];
      message(true, intel);
      break;
    case 14:
      doTotalOffensive(f);
      break;
    case 16: {
      let amount = clampI(a, 1, 10);
      let aircraft = b == 1 ? 1 : 0;
      let unitCost = aircraft == 1 ? 18.0 : 8.0;
      let cost = <f64>amount * unitCost;
      if (!pay(f, cost)) { message(false, "予算が足りない。"); break; }
      if (aircraft == 1) f.air += amount;
      else f.equip += amount * 5;
      spend(game.player);
      message(true, aircraft == 1
        ? "戦闘機" + amount.toString() + "機を配備した。"
        : "武器" + (amount * 5).toString() + "を調達した。");
      break;
    }
    case 17: {
      let target = clampI(a, 1, 3);
      if (target <= f.airTech) { message(false, "これ以上の航空技術はない。"); break; }
      let cost = <f64>(target * 45);
      if (!payResearch(f, cost)) { message(false, "予算が足りない（要 " + f1(cost) + "）。"); break; }
      f.airTech = target;
      spend(game.player);
      message(true, "航空技術を段階" + target.toString() + "へ更新した。");
      break;
    }
    case 20: {
      // インフラ整備：a=町
      t = town(a);
      if (t.owner != game.player) { message(false, "自領の" + WORD_TOWN + "を選んでほしい。"); break; }
      if (t.infra >= 3) { message(false, "インフラはこれ以上上げられない。"); break; }
      let cost = <f64>(20 * (t.infra + 1));
      if (!pay(f, cost)) { message(false, "予算が足りない（要 " + f1(cost) + "）。"); break; }
      t.infra++;
      spend(game.player);
      message(true, t.name + "のインフラを" + t.infra.toString() + "段階にした。");
      break;
    }
    case 21: {
      // 補給拠点の設置：a=町（インフラ1以上）
      t = town(a);
      if (t.owner != game.player) { message(false, "自領の" + WORD_TOWN + "を選んでほしい。"); break; }
      if (t.hub == 1) { message(false, "すでに補給拠点だ。"); break; }
      if (t.infra < 1) { message(false, "補給拠点にはインフラ1以上が要る。"); break; }
      if (!pay(f, 45.0)) { message(false, "予算が足りない（要 45）。"); break; }
      t.hub = 1;
      spend(game.player);
      supplyUpdate();
      message(true, t.name + "に補給拠点を置いた。周り" + (3 + t.infra * 2).toString() + WORD_TOWN + "まで補給が届く。");
      break;
    }
    case 18: {
      // 研究：a=系統(0歩兵 1要塞 2海軍 3産業)
      let branch = clampI(a, 0, 3);
      let level = f.tech[branch];
      if (level >= TECH_MAX) { message(false, "この系統は研究し尽くした。"); break; }
      let cost = <f64>(40 * (level + 1));
      if (!payResearch(f, cost)) { message(false, "予算が足りない（要 " + f1(cost) + "）。"); break; }
      f.tech[branch] = level + 1;
      spend(game.player);
      message(true, techName(branch) + "の研究が第" + (level + 1).toString() + "段階に達した。");
      break;
    }
    case 19: {
      // 政体の転換：a=イデオロギー
      let next = clampI(a, 0, 3);
      if (next == f.ideology) { message(false, "すでにその体制だ。"); break; }
      if (!pay(f, 60.0)) { message(false, "予算が足りない（要 60）。"); break; }
      f.ideology = next;
      f.morale = clampI(f.morale - 10, 5, 100);
      f.chaos = clampI(f.chaos + 1, 0, 6);
      spend(game.player);
      message(true, "体制を「" + ideologyName(next) + "」へ転換した。混乱で士気が下がった。");
      break;
    }
    default:
      message(false, "不明な命令。");
  }
  recount();
  game.apMax = apFor(playerFaction());
  game.rank = ranking();
  return snapshot();
}

function techName(branch: i32): string {
  if (branch == TECH_INFANTRY) return "歩兵装備";
  if (branch == TECH_FORT) return "要塞";
  if (branch == TECH_NAVY) return "海軍";
  return "産業";
}

function ideologyName(id: i32): string {
  if (id == IDEO_MONARCHY) return "君主制";
  if (id == IDEO_FASCISM) return "ファシズム";
  if (id == IDEO_COMMUNISM) return "共産主義";
  return "民主主義";
}

function doDevelop(kind: i32, t: Town, f: Faction, level: i32): void {
  let mult = clampI(level, 1, 3);
  let cost: f64 = 0;
  let eq: i32 = 0;
  let name = "";
  let isMax = false;
  if (kind == 0) {
    cost = (12.0 + t.pop * 0.06) * <f64>mult;
    name = "商業";
    if (t.commerce >= 5) isMax = true;
    else t.commerce += mult;
  } else if (kind == 1) {
    cost = 14.0 * <f64>mult;
    name = "開墾";
    if (t.farm >= 5) isMax = true;
    else t.farm = clampI(t.farm + mult, 0, 5);
  } else if (kind == 2) {
    cost = (22.0 + t.pop * 0.05) * <f64>mult;
    name = "殖産";
    if (t.industry >= 5) isMax = true;
    else t.industry = clampI(t.industry + mult, 0, 5);
  } else if (kind == 4) {
    cost = 28.0 * <f64>mult;
    eq = 4 * mult;
    name = "築城";
    if (t.castle >= 3) isMax = true;
    else t.castle = clampI(t.castle + mult, 0, 3);
  } else if (kind == 5) {
    let n = <i32>(<f64>(clampI(<i32>(t.pop * 1.2), 300, 6000) * mult) * (f.ideology == IDEO_COMMUNISM ? 1.25 : 1.0));
    cost = 8.0 * <f64>mult;
    eq = mult * 2;
    name = "徴兵";
    if (isMax) {}
    t.troops += n;
    t.morale = clampI(t.morale - 6 * mult, 0, 100);
    if (f.equip < eq) {
      cost += <f64>(eq - f.equip) * 4.0;
      eq = 0;
    }
    spend(game.player);
    f.equip -= eq;
    if (!pay(f, cost)) { message(false, "予算が足りない。"); return; }
    message(true, t.name + "で" + f1(<f64>n) + "兵を徴兵した。民心が下がった。");
    return;
  } else if (kind == 6) {
    let n = <i32>(<f64>(4000 * mult) * (f.ideology == IDEO_COMMUNISM ? 1.25 : 1.0));
    name = "募兵";
    t.troops += n;
    spend(game.player);
    message(true, t.name + "で" + f1(<f64>n) + "兵を雇った。");
    return;
  } else if (kind == 7) {
    if (t.port != 1) { message(false, "港の" + WORD_TOWN + "でしか造船できない。"); return; }
    cost = naval(f.id) ? 24.0 : 35.0;
    eq = 10;
    name = "造船";
    f.ships++;
  }
  if (isMax) { message(false, name + "はこれ以上上げられない。"); return; }
  if (f.equip < eq) { message(false, "装備が足りない（要 装備" + eq.toString() + "）。"); return; }
  f.equip -= eq;
  spend(game.player);
  message(true, t.name + "で" + name + "を行った。");
}

function doGather(target: i32, f: Faction): void {
  let t = town(target);
  if (t.owner != game.player) { message(false, "自領の" + WORD_TOWN + "を選んでほしい。"); return; }
  let gathered = 0;
  let used: i32[] = [];
  for (let i = 0; i < game.towns.length; i++) {
    let s = game.towns[i];
    if (s.id == target || s.owner != game.player) continue;
    if (adjacent(s.id, target) != 1) continue;
    let enemyNear = false;
    for (let j = 0; j < game.towns.length; j++) {
      let e = game.towns[j];
      if (e.owner == game.player) continue;
      if (adjacent(s.id, e.id) > 0) enemyNear = true;
    }
    if (enemyNear) continue;
    let n = <i32>(<f64>s.troops * 0.6);
    if (n <= 500) continue;
    s.troops -= 500;
    n -= 500;
    gathered += n;
    used.push(s.id);
  }
  if (gathered < 1000) { message(false, "集められる兵が足りない。"); return; }
  t.troops += gathered;
  spend(game.player);
  message(true, used.length.toString() + "か所から" + f1(<f64>gathered) + "兵を集結した。");
}

function totalTroops(fid: i32): i32 {
  let n = 0;
  for (let i = 0; i < game.towns.length; i++) if (game.towns[i].owner == fid) n += game.towns[i].troops;
  for (let i = 0; i < game.orders.length; i++) if (game.orders[i].owner == fid) n += game.orders[i].troops;
  return n;
}

function queueOrder(owner: i32, from: i32, to: i32, troops: i32, eta: i32, sea: i32): void {
  let o = new Order();
  o.id = ++game.orderSeq;
  o.owner = owner;
  o.from = from;
  o.to = to;
  o.troops = troops;
  o.eta = eta;
  o.sea = sea;
  game.orders.push(o);
}

function doAttack(from: i32, to: i32, troops: i32, f: Faction, fid: i32): bool {
  let a = town(from);
  let b = town(to);
  if (a.owner != fid || b.owner == fid) { message(false, "出陣できない" + WORD_TOWN + "だ。"); return false; }
  let link = reach(from, to);
  if (link == 0) { message(false, "隣り合った" + WORD_TOWN + "にしか攻め込めない。"); return false; }
  if (hasTreaty(fid, b.owner, 1) || hasTreaty(fid, b.owner, 2)) {
    let k = idx(fid, b.owner);
    message(false, faction(b.owner).name + "とは" + treatyText(game.treaty[k] & 3) + "（あと" + game.treatyTurns[k].toString()
      + "か月）があるので攻められない。外交から破棄できる。");
    return false;
  }
  let sent = clampI(troops, 100, a.troops);
  if (sent < 100) { message(false, "兵が足りない。"); return false; }
  let eta = 0;
  let ships = 0;
  if (link == 2) {
    ships = 1;
    if (a.lat < TYPHOON_LAT && (month() == 8 || month() == 9)) eta = 1;
    if (season() == 3 && rndF() < 0.2) eta = 1;
    if (f.ships < ships) { message(false, "船が足りない。"); return false; }
    f.ships -= ships;
  }
  let est = estimate(from, to, sent);
  a.troops -= sent;
  queueOrder(fid, from, to, sent, eta, link == 2 ? 1 : 0);
  let odds = "?";
  let p = est.indexOf("\"odds\":\"");
  if (p >= 0) {
    let s = est.substring(p + 8);
    let e = s.indexOf("\"");
    if (e > 0) odds = s.substring(0, e);
  }
  let label = "五分";
  if (est.indexOf("ほぼ確実") >= 0) label = "ほぼ確実";
  else if (est.indexOf("大勝") >= 0) label = "大勝";
  else if (est.indexOf("有利") >= 0) label = "有利";
  else if (est.indexOf("不利") >= 0) label = "不利";
  if (fid == game.player) message(true, a.name + "から" + b.name + "へ" + f1(<f64>sent) + "兵出陣（" + label + " 勝算" + odds + "%）。");
  return true;
}

function doTotalOffensive(f: Faction): void {
  let count = 0;
  let report = "";
  for (let i = 0; i < game.towns.length && count < 8; i++) {
    let a = game.towns[i];
    if (a.owner != game.player || a.troops < 1200) continue;
    let best = -1;
    let bestOdds = 0.0;
    for (let j = 0; j < game.towns.length; j++) {
      let b = game.towns[j];
      if (b.owner == game.player || adjacent(a.id, b.id) == 0) continue;
      if (hasTreaty(game.player, b.owner, 1) || hasTreaty(game.player, b.owner, 2)) continue;
      let est = estimate(a.id, b.id, a.troops);
      let p = est.indexOf("\"odds\":\"");
      if (p < 0) continue;
      let s = est.substring(p + 8);
      let e = s.indexOf("\"");
      if (e < 0) continue;
      let odds = <f64>parseFloat(s.substring(0, e)) / 100.0;
      if (odds > bestOdds) { bestOdds = odds; best = j; }
    }
    if (best >= 0 && bestOdds >= 0.58) {
      let sent = <i32>(<f64>a.troops * 0.8);
      if (doAttack(a.id, best, sent, f, game.player)) {
        count++;
        report += game.towns[best].name + " ";
      }
    }
  }
  if (count == 0) { message(false, "有利な攻め先がない。"); return; }
  game.ap = <i32>Math.max(<f64>(game.ap - <i32>Math.ceil(<f64>count / 2.0)), 0.0);
  message(true, "総攻め！ " + report + "へ出陣した。");
}

function doDiplomacy(target: i32, type: i32, f: Faction): void {
  if (target < 1 || target > PREF_COUNT || target == game.player) { message(false, "相手を選んでほしい。"); return; }
  let ef = faction(target);
  if (ef.alive == 0) { message(false, "すでに滅んだ勢力だ。"); return; }
  let cost = 0.0;
  if (type == 0) cost = 20.0;
  else if (type == 1) cost = 10.0;
  else if (type == 3) cost = 30.0;
  else if (type == 4) cost = 0.0;
  else cost = 0.0;
  if (type == 4) {
    // 約束の破棄：行動力は使わないが、相手とその同盟国の信用、国内の支持を失う
    let k = idx(game.player, target);
    let names = treatyText(game.treaty[k]);
    if (names.length == 0) { message(false, ef.name + "とは何の約束もない。"); return; }
    game.treaty[k] = 0;
    game.treatyTurns[k] = 0;
    let k2 = idx(target, game.player);
    game.treaty[k2] = 0;
    game.treatyTurns[k2] = 0;
    adjustRel(game.player, target, -40);
    for (let o = 1; o <= PREF_COUNT; o++) {
      if (o != target && o != game.player && hasTreaty(o, target, 1)) adjustRel(game.player, o, -8);
    }
    f.support = clamp(f.support - 3.0, 5.0, 95.0);
    addNews(4, f.name + "が" + ef.name + "との" + names + "を破棄した。");
    message(true, ef.name + "との" + names + "を破棄した。相手とその同盟国の信用、国内の支持が下がった。");
    return;
  }
  let rel = game.rel[idx(game.player, target)];
  let chance = 0.28 + <f64>rel / 260.0 + <f64>brandLevel(game.player, 6) * 0.05;
  if (ef.personality == 2) chance += 0.12;
  if (ef.personality == 3) chance += 0.06;
  if (ef.personality == 4) chance -= 0.08;
  if (type == 1) chance -= 0.08;
  if (type == 0) chance -= 0.12;
  if (ef.chaos > 0) chance -= 0.12;
  chance = clamp(chance, 0.06, 0.92);
  spend(game.player);
  if (rndF() < chance) {
    if (type == 0) setTreaty(game.player, target, 1, 12);
    else if (type == 1) setTreaty(game.player, target, 2, 6);
    else if (type == 2) setTreaty(game.player, target, 4, 12);
    adjustRel(game.player, target, 12);
    let label = type == 0 ? "同盟" : type == 1 ? "停戦" : type == 2 ? "交易" : "友好";
    message(true, ef.name + "と" + label + "を結んだ。");
    if (type <= 2) addNews(3, playerFaction().name + "と" + ef.name + "が" + label + "を結んだ。");
  } else {
    adjustRel(game.player, target, -4);
    message(false, ef.name + "に断られた。行動力は戻らない。");
  }
}

function doProposal(a: i32, accept: i32, f: Faction): void {
  if (a < 0 || a >= game.proposals.length) { message(false, "申し出がない。"); return; }
  let code = game.proposals[a];
  let from = <i32>Math.floor(<f64>code / 10.0);
  let type = code % 10;
  game.proposals.splice(a, 1);
  if (accept == 1) {
    if (type == 0) setTreaty(game.player, from, 1, 12);
    else if (type == 1) setTreaty(game.player, from, 2, 6);
    else setTreaty(game.player, from, 4, 12);
    adjustRel(game.player, from, 15);
    let label = type == 0 ? "同盟" : type == 1 ? "停戦" : "交易";
    message(true, faction(from).name + "との" + label + "を受けた。");
  } else {
    adjustRel(game.player, from, -8);
    message(true, faction(from).name + "の申し出を断った。");
  }
}

function relocateCapital(oldOwner: i32, lostId: i32): void {
  if (oldOwner < 1 || oldOwner > PREF_COUNT) return;
  let oldf = faction(oldOwner);
  if (oldf.capitalTown != lostId) return;
  game.towns[lostId].capitalTown = 0;
  let best = -1;
  let bestScore = -1.0;
  for (let i = 0; i < game.towns.length; i++) {
    let c = game.towns[i];
    if (c.owner != oldOwner || i == lostId) continue;
    let score = <f64>c.pop * 0.6 + <f64>c.commerce * 1.4 + <f64>c.industry * 2.0
      + <f64>c.castle * 8.0 + (c.port > 0 ? 5.0 : 0.0) + <f64>c.troops * 0.01;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  oldf.chaos = 3;
  oldf.morale = clampI(oldf.morale - 8, 5, 100);
  if (best < 0) {
    oldf.capitalTown = -1;
    addNews(4, oldf.name + "は拠点をすべて失った。");
    return;
  }
  oldf.capitalTown = best;
  game.towns[best].capitalTown = 1;
  addNews(4, oldf.name + "の" + WORD_CAPITAL + "が陥落！ " + game.towns[best].name + "へ移った。");
}

/** 首都陥落の動揺：民心の低い町が近くの勢力へ寝返る */
function secedeAfterCapitalFall(fid: i32): void {
  let names: string[] = [];
  for (let i = 0; i < game.towns.length; i++) {
    let t = game.towns[i];
    if (t.owner != fid || t.capitalTown == 1 || t.morale >= 50) continue;
    if (rndF() > 0.4) continue;
    let target = defectionTarget(i, fid);
    if (target == 0) continue;
    defectTown(i, target, fid);
    if (names.length < 4) names.push(t.name);
  }
  if (names.length > 0) addNews(4, faction(fid).name + "の首都陥落で" + names.join("・") + "などが離反した。");
}

/** 無条件降伏：首都を3回（領土が開戦時の半分以下なら2回）落とされた勢力は、最後に首都を落とした勢力に全土を明け渡す。プレイヤーが落としたときは2回（3分の2以下なら1回） */
function surrenders(): void {
  for (let fid = 1; fid <= PREF_COUNT; fid++) {
    let f = faction(fid);
    let captor = f.capitalTakenBy;
    f.capitalTakenBy = 0;
    if (captor == 0 || human(fid) || f.alive == 0 || f.towns == 0 || faction(captor).alive == 0) continue;
    let initial = 0;
    for (let i = 0; i < game.towns.length; i++) if (game.towns[i].initialOwner == fid) initial++;
    if (game.rules > 0 && human(captor)) {
      if (f.capitalFalls < 2 && f.towns * 3 > initial * 2) continue;
    } else if (f.capitalFalls < 2 || (f.capitalFalls < 3 && f.towns * 2 > initial)) continue;
    let count = 0;
    for (let i = 0; i < game.towns.length; i++) {
      let t = game.towns[i];
      if (t.owner != fid) continue;
      t.owner = captor;
      t.capitalTown = 0;
      t.morale = <i32>Math.min(<f64>t.morale, 45.0);
      count++;
    }
    f.capitalTown = -1;
    addNews(4, f.name + "が" + faction(captor).name + "に無条件降伏した。" + count.toString() + WORD_TOWN + "すべてが占領下に入る。");
  }
}

function defectionTarget(id: i32, oldOwner: i32): i32 {
  let best = 0;
  let bestScore = -1e9;
  for (let k = game.neighborStart[id]; k < game.neighborStart[id + 1]; k++) {
    let e = game.towns[game.neighborTo[k]];
    if (e.owner == oldOwner || e.owner < 1 || e.owner > PREF_COUNT) continue;
    if (faction(e.owner).alive == 0 || PASSIVE.includes(e.owner)) continue;
    if (hasTreaty(oldOwner, e.owner, 1) || hasTreaty(oldOwner, e.owner, 2)) continue;
    let score = <f64>faction(e.owner).towns * 12.0 + <f64>e.troops * 0.02
      - <f64>game.rel[idx(oldOwner, e.owner)] * 0.6;
    if (score > bestScore) {
      bestScore = score;
      best = e.owner;
    }
  }
  return best;
}

function defectTown(id: i32, newOwner: i32, oldOwner: i32): void {
  if (id < 0 || id >= game.towns.length) return;
  if (newOwner < 1 || newOwner > PREF_COUNT || newOwner == oldOwner) return;
  if (faction(newOwner).alive == 0) return;
  let t = game.towns[id];
  let oldf = faction(oldOwner);
  let newf = faction(newOwner);
  t.owner = newOwner;
  t.troops = <i32>(<f64>t.troops * 0.75);
  t.morale = 42;
  t.fortify = 2;
  oldf.lost++;
  newf.gained++;
  oldf.towns--;
  newf.towns++;
  adjustRel(oldOwner, newOwner, -10);
  addNews(2, t.name + "が民心を失い、" + newf.name + "へ寝返った。");
  if (t.capitalTown == 1 && oldf.capitalTown == id) relocateCapital(oldOwner, id);
}

function resolveBattles(): string {
  let report = "";
  let survivors: Order[] = [];
  if (game.rules > 0) {
    // プレイヤーの隊から先に戦う（敵の隊が先に動いて、見込みと違う相手にならないように）
    let mine: Order[] = [];
    let others: Order[] = [];
    for (let i = 0; i < game.orders.length; i++) (human(game.orders[i].owner) ? mine : others).push(game.orders[i]);
    game.orders = mine.concat(others);
  }
  for (let oi = 0; oi < game.orders.length; oi++) {
    let o = game.orders[oi];
    if (o.eta > 0) {
      o.eta--;
      survivors.push(o);
      continue;
    }
    let from = town(o.from);
    let to = town(o.to);
    let f = faction(o.owner);
    let defFaction = faction(to.owner);
    // 兵は命令を出した時点で町から出ている（ここで二重に引かない）
    let sent = o.troops;
    if (f.alive == 0 || sent <= 0) continue;
    if (to.owner == o.owner) { to.troops += sent; continue; } // 先に別の隊が取っていたら合流
    if (from.owner != o.owner) continue;
    let need = <f64>sent / 400.0;
    let eratio = need <= 0 ? 1.0 : clamp(<f64>f.equip / need, 0.0, 1.0);
    if (f.equip >= <i32>need) f.equip -= <i32>need;
    else f.equip = 0;
    let airSpent = clampI(<i32>(<f64>sent / 600.0), 0, f.air);
    f.air -= airSpent;
    let atk = <f64>sent * moraleFactor(f.morale) * (1.0 + <f64>brandLevel(f.id, 5) * 0.01)
      * (f.momentum == 1 ? 1.1 : 1.0) * terrainPenalty(o.from, o.to, season())
      * seaMod(f, o.sea == 2 ? 3 : o.sea == 1 ? 2 : 1) * (0.6 + 0.4 * eratio) * airFactor(f, sent) * attackMod(f)
      * (from.supplyCut == 1 ? 0.8 : 1.0)
      * (0.92 + rndF() * 0.16);
    let fort = to.fortify > 0 ? 1.0 + <f64>to.fortify * 0.25 : 1.0;
    let def = <f64>to.troops * (1.0 + <f64>to.castle * 0.25) * moraleFactor(to.morale)
      * fort * (to.supplyCut == 1 ? 0.85 : 1.0) * airFactor(defFaction, to.troops) * defenseMod(defFaction)
      * (0.92 + rndF() * 0.16);
    let easier = game.rules > 0 && human(o.owner);
    if (game.rules > 0 && human(to.owner)) atk *= byDifficulty(0.45, 0.55, 0.85);
    if (o.sea >= 1 && rndF() < 0.12) {
      let lost = <i32>(<f64>sent * (easier ? 0.15 : 0.35));
      sent -= lost;
      atk *= easier ? 0.85 : 0.6;
      addNews(2, f.name + "の船団が時化に遭い、" + f1(<f64>lost) + "兵を失った。");
    }
    let odds = easier ? clamp(playerOdds(atk, def), 0.02, 0.99) : clamp(atk / (atk + def + 1.0), 0.03, 0.97);
    let win = rndF() < odds;
    let atkLoss = clampI(<i32>(<f64>sent * (easier ? (win ? 0.15 : 0.28) : win ? 0.24 : 0.38)), 0, sent);
    let defLoss = clampI(<i32>(<f64>to.troops * (win ? 0.62 : 0.4)), 0, to.troops);
    let outcome = f.name + " " + from.name + "→" + to.name + " " + f1(atk) + "対" + f1(def);
    if (win) {
      let oldOwner = to.owner;
      let oldf = faction(oldOwner);
      to.troops = sent - atkLoss;
      to.owner = o.owner;
      to.morale = 40;
      to.castle = <i32>Math.max(<f64>(to.castle - 1), 0.0);
      to.fortify = easier ? 8 : 4; // 取ったばかりの町をすぐ取り返されないように
      f.captured++;
      oldf.lost++;
      f.morale = clampI(f.morale + 7, 5, 100);
      oldf.morale = clampI(oldf.morale - 9, 5, 100);
      adjustRel(o.owner, oldOwner, -6);
      outcome += " 占領";
      addNews(2, f.name + "が" + to.name + "を占領した！（" + f1(atk) + "対" + f1(def) + "）");
      if (to.capitalTown == 1 && oldf.capitalTown == to.id) {
        oldf.capitalTakenBy = o.owner;
        oldf.capitalFalls++;
        relocateCapital(oldOwner, to.id);
        secedeAfterCapitalFall(oldOwner);
      }
    } else {
      to.troops = <i32>Math.max(<f64>(to.troops - defLoss), 0.0);
      from.troops += sent - atkLoss;
      let df = faction(to.owner);
      df.morale = clampI(df.morale + 5, 5, 100);
      f.morale = clampI(f.morale - 5, 5, 100);
      outcome += " 撃退";
      addNews(2, to.name + "の守りが" + f.name + "を撃退した。（" + f1(atk) + "対" + f1(def) + "）");
    }
    if (o.owner == game.player || to.owner == game.player || from.owner == game.player) {
      report += outcome + " / ";
    }
  }
  game.orders = survivors;
  return report;
}

/** 兵站：県庁と補給拠点から自領を伝って補給が届く。届く距離は拠点のインフラで決まる（県庁は無制限） */
function supplyUpdate(): void {
  let n = game.towns.length;
  let depth = new Int32Array(n);
  // 持ち主ごとの町の一覧（勢力ごとに全町を走査しないように）
  let start = new Int32Array(PREF_COUNT + 2);
  for (let i = 0; i < n; i++) {
    game.towns[i].supplyCut = 0;
    depth[i] = -1;
    start[game.towns[i].owner + 1]++;
  }
  for (let f = 1; f <= PREF_COUNT + 1; f++) start[f] += start[f - 1];
  let fill = new Int32Array(PREF_COUNT + 1);
  let byOwner = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let o = game.towns[i].owner;
    byOwner[start[o] + fill[o]++] = i;
  }
  let queue: i32[] = [];
  for (let fid = 1; fid <= PREF_COUNT; fid++) {
    let f = faction(fid);
    if (f.alive == 0 || f.towns == 0) continue;
    // 多始点BFS：depth に「残り何歩届くか」を入れる
    queue.length = 0;
    for (let k = start[fid]; k < start[fid + 1]; k++) {
      let i = byOwner[k];
      let t = game.towns[i];
      if (i == f.capitalTown) { depth[i] = 9999; queue.push(i); }
      else if (t.hub == 1) { depth[i] = 3 + t.infra * 2; queue.push(i); }
    }
    let head = 0;
    while (head < queue.length) {
      let cur = queue[head++];
      let reach = depth[cur] - 1;
      if (reach < 0) continue;
      for (let k = game.neighborStart[cur]; k < game.neighborStart[cur + 1]; k++) {
        let next = game.neighborTo[k];
        if (game.towns[next].owner != fid || depth[next] >= reach) continue;
        depth[next] = reach;
        queue.push(next);
      }
    }
    for (let k = start[fid]; k < start[fid + 1]; k++) {
      let i = byOwner[k];
      if (depth[i] < 0) game.towns[i].supplyCut = 1;
    }
  }
}

function economyTurn(): void {
  let diffMul = game.difficulty == 0 ? 1.25 : game.difficulty == 2 ? 0.9 : 1.0;
  for (let fid = 1; fid <= PREF_COUNT; fid++) {
    let f = faction(fid);
    if (f.alive == 0 || f.towns == 0) continue;
    let income = 0.0;
    let harvest = 0.0;
    let equipGain = 4.0;
    let airGain = 1.0;
    for (let i = 0; i < game.towns.length; i++) {
      let t = game.towns[i];
      if (t.owner != fid) continue;
      income += 1.0 + <f64>t.commerce * 1.4 + t.pop * 0.010 + <f64>t.infra * 0.5;
      if (t.specialty >= 0) income += 1.2;
      if (month() == 10) harvest += t.pop * (<f64>t.farm * 0.10 + 0.15);
      equipGain += <f64>t.industry * 0.9;
      airGain += <f64>t.industry * 0.35;
      if (t.supplyCut == 1) {
        t.morale = clampI(t.morale - 2, 0, 100);
        if (f.towns > 1 && f.chaos == 0 && rndF() < 0.03) {
          let target = defectionTarget(t.id, fid);
          if (target > 0) {
            defectTown(t.id, target, fid);
            continue;
          }
        }
      }
      if (t.morale < 24 && f.towns > 1 && f.chaos == 0 && rndF() < 0.002) {
        let target = defectionTarget(t.id, fid);
        if (target > 0) {
          defectTown(t.id, target, fid);
          continue;
        }
      }
      t.morale = clampI(t.morale + (70 - t.morale) / 12, 0, 100);
      if (t.fortify > 0) t.fortify--;
    }
    income *= diffMul * (1.0 + <f64>brandLevel(fid, 0) * 0.04);
    income += <f64>brandLevel(fid, 2) * 3.0 + <f64>brandLevel(fid, 8) * 2.0;
    if (hasTreaty(fid, game.player, 4)) income += 2.0;
    for (let p = 1; p <= PREF_COUNT; p++) {
      if (p == fid || !hasTreaty(fid, p, 4)) continue;
      let n = 0;
      for (let i = 0; i < game.towns.length; i++) {
        if (game.towns[i].owner == p && game.towns[i].specialty >= 0) n++;
      }
      income += Math.min(n, 6) * 1.5;
    }
    if (month() == 10) {
      harvest *= 1.0 + <f64>brandLevel(fid, 1) * 0.06 + <f64>brandLevel(fid, 3) * 0.04;
      f.food += <i32>harvest;
    }
    // 兵糧が問題になるのは補給が途切れた町だけ：そこの兵は飢えて減り、民心も落ちる
    let starving = 0;
    for (let i = 0; i < game.towns.length; i++) {
      let t = game.towns[i];
      if (t.owner != fid || t.supplyCut != 1 || t.troops <= 0) continue;
      t.troops = <i32>(<f64>t.troops * 0.93);
      t.morale = clampI(t.morale - 4, 0, 100);
      starving++;
    }
    if (fid == game.player && starving > 0) addNews(5, "補給が途切れた" + starving.toString() + WORD_TOWN + "で兵糧が尽き、兵が飢えている。");
    income *= (1.0 + <f64>f.tech[TECH_INDUSTRY] * 0.06)
      * (f.ideology == IDEO_DEMOCRACY ? 1.05 : f.ideology == IDEO_COMMUNISM ? 0.95 : 1.0);
    f.budget += income;
    equipGain *= 1.0 + <f64>brandLevel(fid, 7) * 0.1;
    f.equip += <i32>equipGain;
    f.air += <i32>airGain;
    if (f.chaos > 0) f.chaos--;
    f.moraleBase = 60 + brandLevel(fid, 5) * 3 + (f.ideology == IDEO_MONARCHY ? 5 : 0);
    f.morale = clampI(f.morale + (f.moraleBase - f.morale) / 8 + (f.momentum == 1 ? 1 : 0), 5, 100);
    let gained = f.captured - f.lost;
    if (gained > 0) {
      f.goodMonths++;
      if (f.goodMonths >= 3 && f.momentum == 0) {
        f.momentum = 1;
        f.morale = clampI(f.morale + 12, 5, 100);
        if (fid == game.player) addNews(4, "勢いに乗った！ 攻めが強くなる。");
      }
    } else if (gained < 0) {
      f.goodMonths = 0;
      f.momentum = 0;
    }
    f.captured = 0;
    f.lost = 0;
  }
}

function updateSupport(): void {
  let f = playerFaction();
  let total = 0.0;
  let owned = 0.0;
  let moraleSum = 0.0;
  for (let i = 0; i < game.towns.length; i++) {
    let t = game.towns[i];
    if (t.pref != game.player) continue;
    total += t.pop;
    if (t.owner == game.player) {
      owned += t.pop;
      moraleSum += t.pop * <f64>t.morale;
    }
  }
  let base = total > 0 ? owned / total * 100.0 : 0.0;
  let mor = owned > 0 ? moraleSum / owned : 0.0;
  let val = base * 0.68 + mor * 0.32;
  val += <f64>brandLevel(game.player, 9) * 1.5;
  if (game.difficulty == 0) val += 5.0;
  if (game.difficulty == 2) val -= 3.0;
  if (f.chaos > 0) val -= 8.0;
  // 民主主義は支持を得やすく、ファシズムと共産主義は失いやすい
  if (f.ideology == IDEO_DEMOCRACY) val += 4.0;
  else if (f.ideology == IDEO_FASCISM) val -= 4.0;
  else if (f.ideology == IDEO_COMMUNISM) val -= 2.0;
  f.support = clamp(val, 0.0, 100.0);
}

/** 源平・戦国：CPU どうしの裏切り（同盟を破って攻める）と結託（共通の敵に対して手を組む） */
function intrigue(): void {
  if (game.turn < 6) return;
  let n = PREF_COUNT + 1;
  // 勢力どうしが隣り合っているか（陸・海の隣接から）
  let border = new Uint8Array(n * n);
  for (let i = 0; i < game.towns.length; i++) {
    let a = game.towns[i].owner;
    for (let k = game.neighborStart[i]; k < game.neighborStart[i + 1]; k++) {
      let b = game.towns[game.neighborTo[k]].owner;
      if (a != b) border[a * n + b] = 1;
    }
  }
  let totals = new Int32Array(n);
  for (let i = 0; i < game.towns.length; i++) totals[game.towns[i].owner] += game.towns[i].troops;
  let events = 0;
  for (let fid = 1; fid <= PREF_COUNT && events < 1; fid++) {
    if (human(fid)) continue;
    let f = faction(fid);
    if (f.alive == 0) continue;
    // 裏切り：好戦的・野心家は、仲の冷えた弱い同盟相手を攻める（義理堅い家は裏切らない）
    if (f.personality == 0 || f.personality == 4) {
      for (let g = 1; g <= PREF_COUNT; g++) {
        if (g == fid || faction(g).alive == 0 || border[fid * n + g] == 0 || !hasTreaty(fid, g, 1)) continue;
        if (game.rel[idx(fid, g)] >= 10 || totals[fid] < totals[g] || rndF() > 0.05) continue;
        game.treaty[idx(fid, g)] = 0;
        game.treaty[idx(g, fid)] = 0;
        adjustRel(fid, g, -50);
        f.warTarget = g;
        addNews(4, f.name + "が" + faction(g).name + "を裏切った！ 同盟を破って兵を向けた。");
        events++;
        break;
      }
    }
    // 結託：狙っている敵と仲の悪い第三の勢力と手を組む
    let e = f.warTarget;
    if (e < 1 || e > PREF_COUNT || faction(e).alive == 0 || rndF() > 0.02) continue;
    for (let h = 1; h <= PREF_COUNT; h++) {
      if (h == fid || h == e || human(h) || faction(h).alive == 0 || border[h * n + e] == 0) continue;
      if (hasTreaty(fid, h, 1) || hasTreaty(h, e, 1) || game.rel[idx(h, e)] > -20 || game.rel[idx(fid, h)] < 0) continue;
      setTreaty(fid, h, 1, 24);
      adjustRel(fid, h, 20);
      faction(h).warTarget = e;
      addNews(3, f.name + "と" + faction(h).name + "が、" + faction(e).name + "を討つために結託した。");
      events++;
      break;
    }
  }
}

function cpuTurn(): void {
  if (game.turn < 6) return;
  // 勢力ごとの総兵力は一度だけ数える（相手選びで何度も使う）
  let totals = new Int32Array(PREF_COUNT + 1);
  for (let i = 0; i < game.towns.length; i++) totals[game.towns[i].owner] += game.towns[i].troops;
  // CPU の手番では町の持ち主は変わらない（出陣は月末に決着）ので地方の持ち主は一度だけ求める
  let ro = regionOwners();
  for (let fid = 1; fid <= PREF_COUNT; fid++) {
    if (human(fid)) continue;
    let f = faction(fid);
    if (f.alive == 0 || f.towns == 0) continue;
    let own = ownedTowns(fid);
    if (own.length == 0) continue;
    let front = frontTowns(fid);
    // 蝦夷・琉球など、自分からは攻め込まない勢力（守りを固めるだけ）
    if (PASSIVE.includes(fid)) { reinforceFront(fid, own, front); continue; }
    chooseWarTarget(fid, front, totals);
    reinforceFront(fid, own, front);
    let ap = clampI(apFor(f, ro), 1, 6);
    let attacks = 0;
    // 好戦的・野心家は月に2回まで攻める
    let maxAttacks = f.personality == 0 || f.personality == 4 ? 2 : 1;
    while (ap > 0) {
      ap--;
      // 前線の町を優先して動かす
      let t = front.length > 0 && rndF() < 0.7 ? front[rndInt(front.length)] : own[rndInt(own.length)];
      let tw = game.towns[t];
      let threshold = f.personality == 0 ? 0.5 : f.personality == 4 ? 0.55 : f.personality == 3 ? 0.64 : f.personality == 2 ? 0.72 : 0.68;
      if (game.difficulty == 0) threshold += 0.12;
      if (game.difficulty == 2) threshold -= 0.06;
      let caution = game.rules > 0 ? byDifficulty(0.22, 0.16, 0.0) : 0.0; // プレイヤーの町は慎重に狙う
      let bestTarget = -1;
      let bestOdds = 0.0;
      for (let k = game.neighborStart[t]; k < game.neighborStart[t + 1]; k++) {
        let j = game.neighborTo[k];
        let b = game.towns[j];
        if (b.owner == fid || game.neighborKind[k] == 0) continue;
        if (hasTreaty(fid, b.owner, 1) || hasTreaty(fid, b.owner, 2)) continue;
        if (INTRIGUE && !hostile(fid, b.owner)) continue;
        // 史実の主役の居城は、史実で滅ぶ年月まで CPU どうしの戦では落ちない（大河の筋を保つ。プレイヤーは攻められる）
        if (b.capitalTown == 1 && !human(b.owner) && PROTECT_UNTIL.length > 0 && PROTECT_UNTIL[b.owner - 1] > year() * 12 + month()) continue;
        if (game.turn < 18 && human(b.owner)) continue;
        let sent = <i32>(<f64>tw.troops * 0.75);
        if (sent < 800) continue;
        // 表示と同じく百分率の小数1桁に丸める（以前の文字列経由と同じ値。セーブの再生がずれないように）
        let pct = Math.round(estimateOdds(t, j, sent, reach(t, j)) * 100.0 * 10.0) / 10.0;
        // 狙っている勢力の町を優先する
        let odds = pct / 100.0 + (b.owner == f.warTarget ? 0.08 : 0.0) - (human(b.owner) ? caution : 0.0);
        if (odds > bestOdds) { bestOdds = odds; bestTarget = j; }
      }
      // 狙っている勢力には隣の自領から兵を集めてから攻める（兵力の集中）
      if (bestTarget >= 0 && game.towns[bestTarget].owner == f.warTarget && bestOdds < threshold + 0.05) {
        concentrate(fid, t);
      }
      if (bestTarget >= 0 && bestOdds >= threshold - (game.towns[bestTarget].owner == f.warTarget ? 0.04 : -0.05) && tw.troops > 1800 && attacks < maxAttacks) {
        let sent = <i32>(<f64>tw.troops * 0.75);
        if (doAttackCpu(fid, t, bestTarget, sent)) {
          attacks++;
          continue;
        }
      }
      // 行動にお金はかからない。脅かされた前線は守りを固め、それ以外は内政と兵の補充
      if (threatOn(t, fid) > <f64>tw.troops * 1.4) {
        if (tw.castle < 3) tw.castle++;
        else tw.troops += clampI(<i32>(tw.pop * 1.2), 300, 6000);
      } else if (tw.commerce < 5 && rndF() < 0.5) {
        tw.commerce++;
      } else if (tw.troops < 2500) {
        tw.troops += clampI(<i32>(tw.pop * 1.2), 300, 6000);
        tw.morale = clampI(tw.morale - 4, 0, 100);
      } else if (tw.castle < 2 && f.equip >= 4) {
        f.equip -= 4;
        tw.castle++;
      } else if (tw.industry < 4) {
        tw.industry++;
      } else if (tw.farm < 5) {
        tw.farm++;
      }
    }
    // 余裕があれば研究する（乱数を使わず、手番と勢力番号で決める）
    if (f.budget > 160 && (game.turn + fid) % 6 == 0) {
      let branch = (game.turn / 6 + fid) % 4;
      if (f.tech[branch] < TECH_MAX) {
        f.budget -= <f64>(40 * (f.tech[branch] + 1));
        f.tech[branch]++;
      }
    }
    // 毎月1回、最も脅かされている前線で募兵（プレイヤーの募兵と同じく無料）
    if (front.length > 0) {
      let best = front[0];
      for (let m = 1; m < front.length; m++) if (threatOn(front[m], fid) > threatOn(best, fid)) best = front[m];
      game.towns[best].troops += game.rules > 0 && facesPlayer(best) ? <i32>byDifficulty(1200.0, 2000.0, 4000.0) : 4000;
    }
    if (game.turn >= 12 && game.turn % 9 == 0 && rndF() < 0.22 && f.alive == 1) {
      let type = f.personality == 2 ? 2 : rndInt(2);
      game.proposals.push(fid * 10 + type);
      addNews(3, faction(fid).name + "から使者が来た。書状が届いている。");
    }
  }
}

function facesPlayer(id: i32): bool {
  for (let k = game.neighborStart[id]; k < game.neighborStart[id + 1]; k++) if (game.towns[game.neighborTo[k]].owner == game.player && human(game.player)) return true;
  return false;
}

/** 隣の自領（前線でない町）から兵の半分を集める */
function concentrate(fid: i32, target: i32): void {
  let t = game.towns[target];
  for (let k = game.neighborStart[target]; k < game.neighborStart[target + 1]; k++) {
    let n = game.towns[game.neighborTo[k]];
    if (n.owner != fid || n.capitalTown == 1 || threatOn(n.id, fid) > 0.0) continue;
    let moved = n.troops / 2;
    n.troops -= moved;
    t.troops += moved;
  }
}

/** 他勢力と接している自領の町 */
function frontTowns(fid: i32): i32[] {
  let out: i32[] = [];
  for (let i = 0; i < game.towns.length; i++) {
    if (game.towns[i].owner != fid) continue;
    for (let k = game.neighborStart[i]; k < game.neighborStart[i + 1]; k++) {
      let o = game.towns[game.neighborTo[k]].owner;
      if (o != fid && faction(o).alive == 1) { out.push(i); break; }
    }
  }
  return out;
}

/** 隣の町に構える敵兵の合計 */
function threatOn(id: i32, fid: i32): f64 {
  let sum = 0.0;
  for (let k = game.neighborStart[id]; k < game.neighborStart[id + 1]; k++) {
    let e = game.towns[game.neighborTo[k]];
    if (e.owner != fid && !hasTreaty(fid, e.owner, 1) && !hasTreaty(fid, e.owner, 2)) sum += <f64>e.troops;
  }
  return sum;
}

/** 戦略目標：接している勢力のうち、自分に比べて最も弱い相手を狙う（約束・保護関係は除く） */
/** 源平・戦国で戦を仕掛けられる相手か：好戦的・野心家は仲が少し冷えただけで、他は敵意が育ってから */
function hostile(fid: i32, o: i32): bool {
  let p = faction(fid).personality;
  return game.rel[idx(fid, o)] < (p == 0 || p == 4 ? 20 : 5);
}

function chooseWarTarget(fid: i32, front: i32[], totals: Int32Array): void {
  let f = faction(fid);
  let mine = <f64>Math.max(1, totals[fid]);
  let best = 0;
  let bestRatio = 1e9;
  let currentRatio = -1.0;
  for (let n = 0; n < front.length; n++) {
    let i = front[n];
    for (let k = game.neighborStart[i]; k < game.neighborStart[i + 1]; k++) {
      let o = game.towns[game.neighborTo[k]].owner;
      if (o == fid || o < 1 || faction(o).alive == 0) continue;
      if (hasTreaty(fid, o, 1) || hasTreaty(fid, o, 2)) continue;
      if (INTRIGUE) {
        // 源平・戦国：国境の小競り合いで少しずつ仲が冷え、敵意が育った相手とだけ戦を始める
        if (rndF() < 0.02) adjustRel(fid, o, -1);
        if (!hostile(fid, o)) continue;
      }
      let ratio = <f64>totals[o] / mine;
      if (o == f.warTarget) currentRatio = ratio;
      if (ratio < bestRatio) { bestRatio = ratio; best = o; }
    }
  }
  // 今の相手が隣にいる間は、ずっと有利な相手が現れたときだけ乗り換える（報せが溢れないように）
  if (currentRatio >= 0.0 && bestRatio > currentRatio * 0.6) return;
  if (best != 0 && best != f.warTarget) addNews(4, f.name + "が" + faction(best).name + "への侵攻を開始した。");
  f.warTarget = best;
}

/** 内陸の兵を前線へ一歩ずつ送る（前線からの距離が小さい隣の自領へ） */
function reinforceFront(fid: i32, own: i32[], front: i32[]): void {
  let n = game.towns.length;
  let dist = new Int32Array(n);
  for (let i = 0; i < n; i++) dist[i] = -1;
  let queue: i32[] = [];
  for (let i = 0; i < front.length; i++) { dist[front[i]] = 0; queue.push(front[i]); }
  let head = 0;
  while (head < queue.length) {
    let cur = queue[head++];
    for (let k = game.neighborStart[cur]; k < game.neighborStart[cur + 1]; k++) {
      let next = game.neighborTo[k];
      if (game.towns[next].owner != fid || dist[next] >= 0) continue;
      dist[next] = dist[cur] + 1;
      queue.push(next);
    }
  }
  for (let m = 0; m < own.length; m++) {
    let i = own[m];
    let t = game.towns[i];
    if (dist[i] <= 0 || t.troops < 1200 || t.capitalTown == 1) continue;
    for (let k = game.neighborStart[i]; k < game.neighborStart[i + 1]; k++) {
      let next = game.neighborTo[k];
      if (game.towns[next].owner == fid && dist[next] >= 0 && dist[next] < dist[i]) {
        let moved = t.troops / 2;
        t.troops -= moved;
        game.towns[next].troops += moved;
        break;
      }
    }
  }
}

function troopsOf(fid: i32): i32 {
  let n = 0;
  for (let i = 0; i < game.towns.length; i++) if (game.towns[i].owner == fid) n += game.towns[i].troops;
  return n;
}

function doAttackCpu(fid: i32, from: i32, to: i32, sent: i32): bool {
  let a = town(from);
  let b = town(to);
  let f = faction(fid);
  let link = adjacent(from, to);
  if (link == 0 || a.owner != fid || b.owner == fid) return false;
  let eta = 0;
  if (link == 2) {
    if (f.ships < 1) return false;
    f.ships--;
    eta = (a.lat < TYPHOON_LAT && (month() == 8 || month() == 9)) ? 1 : 0;
  }
  a.troops -= sent;
  queueOrder(fid, from, to, sent, eta, link == 2 ? 1 : 0);
  return true;
}

function checkEvents(): void {
  if (game.observe == 1) {
    // 観察：一つの勢力が全土をまとめるか、期間が尽きたら終わり
    let first = game.towns.length > 0 ? game.towns[0].owner : 0;
    let united = true;
    for (let i = 1; i < game.towns.length; i++) if (game.towns[i].owner != first) { united = false; break; }
    let limit = game.length == 1 ? 120 : game.length == 2 ? 240 : -1;
    if (united) {
      game.result = 1;
      addNews(4, faction(first).name + "が全土をまとめた。");
    } else if (limit > 0 && game.turn >= limit) {
      game.result = 3;
      addNews(4, "年代が終わった。1位は" + faction(game.rank[0]).name + "。");
    }
    return;
  }
  if (game.turn > 0 && game.turn % 48 == 0) {
    updateSupport();
    if (playerFaction().support < 50.0) {
      game.result = 2;
      addNews(4, WORD_ELECTION + "に落選した。天下取りはここまで。");
    } else {
      playerFaction().morale = clampI(playerFaction().morale + 6, 5, 100);
      addNews(4, WORD_ELECTION + "に勝った！ 支持は" + f1(playerFaction().support) + "%。");
    }
  }
  let pf = playerFaction();
  let ownedAll = true;
  for (let i = 0; i < game.towns.length; i++) if (game.towns[i].owner != game.player) ownedAll = false;
  if (ownedAll) {
    game.result = 1;
    addNews(4, WIN_TEXT);
  } else if (pf.alive == 0 || pf.towns == 0) {
    game.result = 2;
    addNews(4, "本拠を失い、勢力は滅んだ。");
  } else {
    let limit = game.length == 1 ? 120 : game.length == 2 ? 240 : -1;
    if (limit > 0 && game.turn >= limit) {
      game.result = 3;
      addNews(4, playerRank() == 1 ? "年代が終わった。見事1位！" : ("年代が終わった。順位は" + playerRank().toString() + "位。"));
    }
  }
}

export function endMonth(): string {
  if (game.result != 0) {
    message(false, "ゲームは終わっている。");
    return snapshot();
  }
  let report = resolveBattles();
  recount();
  surrenders();
  recount();
  supplyUpdate();
  economyTurn();
  cpuTurn();
  if (INTRIGUE) intrigue();
  recount();
  supplyUpdate();
  updateSupport();
  game.turn++;
  for (let i = 0; i < game.treatyTurns.length; i++) {
    if (game.treatyTurns[i] > 0) {
      game.treatyTurns[i]--;
      if (game.treatyTurns[i] == 0) game.treaty[i] = 0;
    }
  }
  game.apMax = apFor(playerFaction());
  game.ap = game.apMax;
  game.rank = ranking();
  checkEvents();
  let prefix = year().toString() + "年" + month().toString() + "月：";
  if (report.length > 0) message(true, prefix + report);
  else message(true, prefix + "特に大きな動きはなかった。");
  game.battleReport = report;
  return snapshot();
}

function numArray(nums: i32[]): string {
  let parts: string[] = [];
  for (let i = 0; i < nums.length; i++) parts.push(nums[i].toString());
  return "[" + parts.join(",") + "]";
}

function f64Array(nums: f64[]): string {
  let parts: string[] = [];
  for (let i = 0; i < nums.length; i++) parts.push(f1(nums[i]));
  return "[" + parts.join(",") + "]";
}

let quietMode = false;

/** セーブの再生中は画面用の JSON を作らない（最後に1回だけ作る） */
export function setQuiet(on: bool): void {
  quietMode = on;
}

export function snapshot(): string {
  if (quietMode) return "{}";
  let s = "{";
  s = field(s, "v", "1", false);
  s = field(s, "seed", game.seed.toString(), true);
  s = field(s, "turn", game.turn.toString(), true);
  s = field(s, "year", year().toString(), true);
  s = field(s, "month", month().toString(), true);
  s = field(s, "season", season().toString(), true);
  s = field(s, "player", game.player.toString(), true);
  s = field(s, "difficulty", game.difficulty.toString(), true);
  s = field(s, "length", game.length.toString(), true);
  s = field(s, "ap", game.ap.toString(), true);
  s = field(s, "apMax", game.apMax.toString(), true);
  s = field(s, "result", game.result.toString(), true);
  s = field(s, "rank", playerRank().toString(), true);
  s = field(s, "observe", game.observe.toString(), true);
  s = field(s, "ok", game.lastOk.toString(), true);
  s = field(s, "msg", q(game.lastMsg), true);
  s = field(s, "report", q(game.battleReport), true);

  let pf = playerFaction();
  let sfield = ",\"self\":{";
  sfield = field(sfield, "budget", f1(pf.budget), false);
  sfield = field(sfield, "food", pf.food.toString(), true);
  sfield = field(sfield, "equip", pf.equip.toString(), true);
  sfield = field(sfield, "ships", pf.ships.toString(), true);
  sfield = field(sfield, "air", pf.air.toString(), true);
  sfield = field(sfield, "airTech", pf.airTech.toString(), true);
  sfield = field(sfield, "morale", pf.morale.toString(), true);
  sfield = field(sfield, "support", f1(pf.support), true);
  sfield = field(sfield, "momentum", pf.momentum.toString(), true);
  sfield = field(sfield, "chaos", pf.chaos.toString(), true);
  sfield = field(sfield, "towns", pf.towns.toString(), true);
  sfield = field(sfield, "pop", f1(pf.pop), true);
  sfield = field(sfield, "ideology", pf.ideology.toString(), true);
  sfield = field(sfield, "tech", "[" + pf.tech.join(",") + "]", true);
  sfield += "}";
  s += sfield;

  // 町（1741件）は断片を配列に積んで最後に一度だけ結合する（継ぎ足しは遅い）
  let tb: string[] = [];
  for (let i = 0; i < game.towns.length; i++) {
    let t = game.towns[i];
    tb.push(i == 0 ? "{\"id\":" : ",{\"id\":"); tb.push(t.id.toString());
    tb.push(",\"p\":"); tb.push(t.pref.toString());
    tb.push(",\"n\":"); tb.push(q(t.name));
    tb.push(",\"o\":"); tb.push(t.owner.toString());
    tb.push(",\"pop\":"); tb.push(f1(t.pop));
    tb.push(",\"lon\":"); tb.push(f1(t.lon));
    tb.push(",\"lat\":"); tb.push(f1(t.lat));
    tb.push(",\"tax\":"); tb.push(f1(t.tax));
    tb.push(",\"growth\":"); tb.push(f1(t.growth));
    tb.push(",\"elder\":"); tb.push(f1(t.elder));
    tb.push(",\"tr\":"); tb.push(t.troops.toString());
    tb.push(",\"mo\":"); tb.push(t.morale.toString());
    tb.push(",\"ca\":"); tb.push(t.castle.toString());
    tb.push(",\"co\":"); tb.push(t.commerce.toString());
    tb.push(",\"fa\":"); tb.push(t.farm.toString());
    tb.push(",\"in\":"); tb.push(t.industry.toString());
    tb.push(",\"po\":"); tb.push(t.port.toString());
    tb.push(",\"cp\":"); tb.push(t.capitalTown.toString());
    tb.push(",\"sp\":"); tb.push(t.specialty.toString());
    tb.push(",\"fo\":"); tb.push(t.fortify.toString());
    tb.push(",\"sc\":"); tb.push(t.supplyCut.toString());
    tb.push(",\"inf\":"); tb.push(t.infra.toString());
    tb.push(",\"hb\":"); tb.push(t.hub.toString());
    tb.push("}");
  }
  s += ",\"towns\":[" + tb.join("") + "]";

  let prefs: string[] = [];
  for (let p = 1; p <= PREF_COUNT; p++) {
    // 町をすべて失った勢力は首都が -1 になる。元の県庁所在地を返す（-1 のまま読むと範囲外で Wasm が止まる）
    let cap = faction(p).capitalTown >= 0 ? faction(p).capitalTown : REAL_CAPITAL[p - 1];
    let owner = town(cap).owner;
    let o = "{";
    o = field(o, "id", p.toString(), false);
    o = field(o, "name", q(PREF_NAMES[p - 1]), true);
    o = field(o, "owner", owner.toString(), true);
    o = field(o, "stars", STARS[p - 1].toString(), true);
    o = field(o, "cap", cap.toString(), true);
    o += "}";
    prefs.push(o);
  }
  s += ",\"prefs\":[" + prefs.join(",") + "]";

  let fs: string[] = [];
  for (let i = 1; i <= PREF_COUNT; i++) {
    let f = faction(i);
    let o = "{";
    o = field(o, "id", f.id.toString(), false);
    o = field(o, "name", q(f.name), true);
    o = field(o, "budget", f1(f.budget), true);
    o = field(o, "food", f.food.toString(), true);
    o = field(o, "equip", f.equip.toString(), true);
    o = field(o, "ships", f.ships.toString(), true);
    o = field(o, "air", f.air.toString(), true);
    o = field(o, "airTech", f.airTech.toString(), true);
    o = field(o, "troops", troopsOf(f.id).toString(), true);
    o = field(o, "morale", f.morale.toString(), true);
    o = field(o, "support", f1(f.support), true);
    o = field(o, "personality", f.personality.toString(), true);
    o = field(o, "alive", f.alive.toString(), true);
    o = field(o, "towns", f.towns.toString(), true);
    o = field(o, "momentum", f.momentum.toString(), true);
    o = field(o, "chaos", f.chaos.toString(), true);
    o = field(o, "gained", f.gained.toString(), true);
    o = field(o, "lost", f.lost.toString(), true);
    o = field(o, "captured", f.captured.toString(), true);
    o = field(o, "ideology", f.ideology.toString(), true);
    o = field(o, "tech", "[" + f.tech.join(",") + "]", true);
    o += "}";
    fs.push(o);
  }
  s += ",\"factions\":[" + fs.join(",") + "]";

  let orders: string[] = [];
  for (let i = 0; i < game.orders.length; i++) {
    let o = game.orders[i];
    let x = "{";
    x = field(x, "id", o.id.toString(), false);
    x = field(x, "owner", o.owner.toString(), true);
    x = field(x, "from", o.from.toString(), true);
    x = field(x, "to", o.to.toString(), true);
    x = field(x, "troops", o.troops.toString(), true);
    x = field(x, "eta", o.eta.toString(), true);
    x = field(x, "sea", o.sea.toString(), true);
    x += "}";
    orders.push(x);
  }
  s += ",\"orders\":[" + orders.join(",") + "]";

  let news: string[] = [];
  for (let i = 0; i < game.news.length; i++) {
    let n = game.news[i];
    let o = "{";
    o = field(o, "turn", n.turn.toString(), false);
    o = field(o, "kind", n.kind.toString(), true);
    o = field(o, "text", q(n.text), true);
    o += "}";
    news.push(o);
  }
  s += ",\"news\":[" + news.join(",") + "]";
  s += ",\"proposals\":" + numArray(game.proposals);
  s += ",\"rel\":" + numArray(game.rel);
  s += ",\"treaty\":" + numArray(game.treaty);
  s += ",\"treatyTurns\":" + numArray(game.treatyTurns);
  s += ",\"rankIds\":" + numArray(game.rank);
  s += "}";
  return s;
}

/** 史実イベント（画面側が日付を見て呼ぶ。セーブの再生にも記録される）
 *  kind 1=侵攻（value=国境の町から出す兵の割合%） 2=併合（国境が接しているときだけ） 3=士気・支持 4=同盟 */
export function historyEvent(kind: i32, actor: i32, target: i32, value: i32): string {
  if (actor < 1 || actor > PREF_COUNT || game.result != 0) return snapshot();
  let f = faction(actor);
  if (kind == 7) {
    // 町を渡す（挙兵・恩賞・寝返り）。滅んだ・まだ現れていない勢力はここで蘇る
    if (value < 0 || value >= game.towns.length) return snapshot();
    let t = game.towns[value];
    let old = t.owner;
    if (old == actor) return snapshot();
    t.owner = actor;
    t.troops = <i32>Math.max(<f64>t.troops, 2000.0);
    t.morale = clampI(t.morale, 60, 100);
    if (old >= 1 && old <= PREF_COUNT && faction(old).capitalTown == value) relocateCapital(old, value);
    if (f.alive == 0 || f.capitalTown < 0) {
      f.alive = 1;
      f.capitalTown = value;
      t.capitalTown = 1;
      f.morale = clampI(f.morale, 60, 100);
      addNews(4, f.name + "が" + t.name + "で兵を挙げた！");
    } else {
      t.capitalTown = 0;
      addNews(2, t.name + "が" + f.name + "のものになった。");
    }
    recount();
    return snapshot();
  }
  if (f.alive == 0) return snapshot();
  if (kind == 6) {
    // 本拠を移す（自分の町だけ）
    if (value < 0 || value >= game.towns.length || game.towns[value].owner != actor) return snapshot();
    if (f.capitalTown >= 0) game.towns[f.capitalTown].capitalTown = 0;
    f.capitalTown = value;
    let c = game.towns[value];
    c.capitalTown = 1;
    c.castle = clampI(c.castle, 2, 4);
    addNews(3, f.name + "が" + WORD_CAPITAL + "を" + c.name + "へ移した。");
    return snapshot();
  }
  if (kind == 8) {
    // 寝返り：今の同盟・停戦をすべて解く（元の味方との関係は冷える）
    let left = 0;
    for (let g = 1; g <= PREF_COUNT; g++) {
      if (g == actor || (game.treaty[idx(actor, g)] & 3) == 0) continue;
      game.treaty[idx(actor, g)] &= ~3;
      game.treaty[idx(g, actor)] &= ~3;
      adjustRel(actor, g, -25);
      left++;
    }
    if (left > 0) addNews(4, f.name + "が寝返った！ これまでの味方と手を切った。");
    return snapshot();
  }
  if (kind == 3) {
    f.morale = clampI(f.morale + value, 5, 100);
    f.support = clamp(f.support + <f64>value, 5.0, 95.0);
    return snapshot();
  }
  if (target < 1 || target > PREF_COUNT || target == actor || faction(target).alive == 0) return snapshot();
  let e = faction(target);
  if (kind == 5) {
    // 同盟・約束の破棄（史実の手切れ）
    game.treaty[idx(actor, target)] = 0;
    game.treaty[idx(target, actor)] = 0;
    adjustRel(actor, target, -40);
    addNews(3, f.name + "が" + e.name + "との約束を破った。");
    return snapshot();
  }
  if (kind == 9) {
    // 陣営に加わる：相手と、相手の同盟相手すべてと長い同盟を結ぶ（御家人の連合など）
    let joined = 0;
    for (let g = 1; g <= PREF_COUNT; g++) {
      if (g == actor || faction(g).alive == 0 || (g != target && !hasTreaty(target, g, 1))) continue;
      adjustRel(actor, g, g == target ? 40 : 20);
      setTreaty(actor, g, 1, 600);
      joined++;
    }
    addNews(3, f.name + "が" + e.name + "の陣営に加わった（" + joined.toString() + "家と同盟）。");
    return snapshot();
  }
  if (kind == 4) {
    adjustRel(actor, target, 40);
    setTreaty(actor, target, 1, 120);
    addNews(3, f.name + "と" + e.name + "が同盟を結んだ。");
    return snapshot();
  }
  // 侵攻・併合は国境が接しているときだけ（離れた国にいきなり攻め込まない）
  let launched = 0;
  let border = false;
  for (let i = 0; i < game.towns.length; i++) {
    let a = game.towns[i];
    if (a.owner != actor) continue;
    let best = -1;
    for (let k = game.neighborStart[i]; k < game.neighborStart[i + 1]; k++) {
      let j = game.neighborTo[k];
      if (game.towns[j].owner != target) continue;
      border = true;
      if (best < 0 || game.towns[j].troops < game.towns[best].troops) best = j;
    }
    if (kind != 1 || best < 0) continue;
    let sent = <i32>(<f64>a.troops * <f64>clampI(value, 5, 95) / 100.0);
    if (sent < 100) continue;
    a.troops -= sent;
    queueOrder(actor, i, best, sent, 0, adjacent(i, best) == 2 ? 1 : 0);
    launched++;
  }
  // 粛清・所領の没収（kind 2・value 1）は国境が無くてもできる
  if (!border && !(kind == 2 && value == 1)) return snapshot();
  // 約束は破られ、関係は冷え込む
  let k1 = idx(actor, target), k2 = idx(target, actor);
  game.treaty[k1] = 0;
  game.treaty[k2] = 0;
  adjustRel(actor, target, -60);
  if (kind == 2) {
    let count = 0;
    for (let i = 0; i < game.towns.length; i++) {
      let t = game.towns[i];
      if (t.owner != target) continue;
      t.owner = actor;
      t.capitalTown = 0;
      count++;
    }
    e.capitalTown = -1;
    addNews(4, f.name + "が" + e.name + "を併合した（" + count.toString() + WORD_TOWN + "）。");
    recount();
  } else if (launched > 0) {
    f.warTarget = target;
    addNews(4, f.name + "が" + e.name + "への侵攻を開始した！");
  }
  return snapshot();
}
