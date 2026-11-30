import type { CallArgs } from "./types";
import { HISTORY_EVENTS, type HistoryEvent } from "./history";

export type EuropeScenario = "1939" | "modern" | "world1939" | "worldmodern";

/** シナリオ → データファイル */
export const SCENARIO_FILES: Record<EuropeScenario, string> = {
  "1939": "data/europe-1939.json",
  modern: "data/europe-modern.json",
  world1939: "data/world-1939.json",
  worldmodern: "data/world-modern.json",
};

export interface EuropeCountryMeta {
  id: string;
  name: string;
  nameJa: string;
  /** シナリオ開始時の実効支配者（例：1939年のオストマルクはドイツ） */
  owner: string;
  subregion: string;
  capital: [number, number];
  capProvince: number;
  label: [number, number];
  flag: string | null;
  party: { name: string; nameJa: string; flag: string | null } | null;
}

export interface EuropeProvince {
  id: number;
  name: string;
  nameJa: string;
  country: string;
  flag: string | null;
  lon: number;
  lat: number;
}

export interface EuropeData {
  meta: {
    title: string;
    date: string;
    sources: string[];
  };
  countries: EuropeCountryMeta[];
  provinces: EuropeProvince[];
  adjacency: Record<string, string[]>;
  topology: unknown;
}

export interface EuropeNation {
  id: string;
  owner: string;
  troops: number;
  economy: number;
  stability: number;
  industry: number;
}

export interface EuropeNews {
  turn: number;
  text: string;
}

export interface EuropeSnapshot {
  seed: number;
  turn: number;
  year: number;
  month: number;
  player: string;
  selected: string;
  difficulty: number;
  length: number;
  ap: number;
  apMax: number;
  budget: number;
  food: number;
  nations: EuropeNation[];
  news: EuropeNews[];
  rng: number;
  result: number;
  msg: string;
  report: string;
  /** 起きた（または条件を満たさず流れた）史実イベント */
  fired: string[];
  /** プレイヤーの決断待ちのイベント */
  pending: string | null;
  /** この月に起きたイベント（画面に出す） */
  events: string[];
}

export interface EuropeCall {
  name: "cmd" | "nextMonth";
  args: CallArgs;
}

export interface EuropeSave {
  version: number;
  mode: "europe";
  scenario?: EuropeScenario;
  setup: CallArgs;
  calls: EuropeCall[];
  savedAt: string;
}

export interface EuropeOdds {
  ok: number;
  odds: string;
  label: string;
  max: number;
}

const SAVE_KEYS: Record<EuropeScenario, string> = {
  "1939": "47kokushi-europe1939-save-v1",
  modern: "47kokushi-europe-modern-save-v1",
  world1939: "47kokushi-world1939-save-v1",
  worldmodern: "47kokushi-worldmodern-save-v1",
};
const COMMAND_NAMES = ["経済", "安定", "動員", "攻撃"] as const;

function hashString(value: string): number {
  let hash = 2166136261;
  for (const char of value) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// ゲームバランス用の国力の重み（史実の兵力・GDPの再現ではない）。載っていない国は1
const POWER: Record<string, number> = {
  GER: 2.3,
  SOV: 2.0,
  FRA: 1.7,
  GBR: 1.6,
  ITA: 1.45,
  POL: 1.2,
  SPA: 1.05,
  ROM: 1.05,
  YUG: 1.0,
  TUR: 0.9,
  RUS: 2.0,
  DEU: 1.6,
  UKR: 1.25,
  // 世界1939（欧州以外は CShapes の GW コード）
  G2: 2.3,
  G740: 2.1,
  G710: 1.5,
  G20: 1.1,
  G900: 1.0,
  G560: 0.9,
  G140: 1.0,
  G70: 0.9,
  MAN: 0.9,
  // 世界現代
  USA: 2.6,
  CHN: 2.3,
  IND: 1.7,
  JPN: 1.4,
  BRA: 1.2,
  KOR: 1.15,
  PAK: 1.1,
  ISR: 1.1,
  IRN: 1.1,
  EGY: 1.05,
  SAU: 1.05,
  AUS: 1.05,
  CAN: 1.05,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export class EuropeGame {
  private payload: EuropeData | null = null;
  private readonly cache = new Map<EuropeScenario, EuropeData>();
  scenario: EuropeScenario = "1939";
  private setup: CallArgs = [0, 0, 1, 1];
  private calls: EuropeCall[] = [];
  private recording = true;
  private snap: EuropeSnapshot | null = null;

  async load(scenario: EuropeScenario): Promise<EuropeData> {
    let data = this.cache.get(scenario);
    if (!data) {
      const response = await fetch(
        new URL(SCENARIO_FILES[scenario], document.baseURI),
      );
      if (!response.ok)
        throw new Error(
          `欧州データの読み込みに失敗しました (${response.status})`,
        );
      data = (await response.json()) as EuropeData;
      this.cache.set(scenario, data);
    }
    this.scenario = scenario;
    this.payload = data;
    return data;
  }

  /** 自分で旗を持つ（開始時に独立している）国だけが操作できる */
  playable(): EuropeCountryMeta[] {
    return this.payload?.countries.filter((c) => c.owner === c.id) ?? [];
  }

  country(id: string): EuropeCountryMeta | undefined {
    return this.payload?.countries.find((c) => c.id === id);
  }

  get data(): EuropeData {
    if (!this.payload) throw new Error("欧州データがまだ読み込まれていない");
    return this.payload;
  }

  get countries(): EuropeCountryMeta[] {
    return this.data.countries;
  }

  indexOf(id: string): number {
    return this.countries.findIndex((country) => country.id === id);
  }

  idAt(index: number): string {
    return this.countries[index]?.id ?? "";
  }

  /** 画面上の国名（プレイヤーが付けた名前があればそれ）。ゲームの計算には使わない */
  names: Record<string, string> = {};

  nameOf(id: string): string {
    return (
      this.names[id] ||
      (this.countries.find((country) => country.id === id)?.nameJa ?? id)
    );
  }

  adjacent(from: string, to: string): boolean {
    return this.payload?.adjacency[from]?.includes(to) ?? false;
  }

  boot(
    seed: number,
    playerIndex: number,
    difficulty: number,
    length: number,
  ): EuropeSnapshot {
    this.setup = [seed, playerIndex, difficulty, length];
    this.calls = [];
    this.recording = true;
    this.reset();
    return this.copy();
  }

  private requireData(): EuropeData {
    return this.data;
  }

  private reset(): void {
    const data = this.requireData();
    const [seed, playerIndex, difficulty, length] = this.setup;
    const player = this.idAt(playerIndex) || data.countries[0]?.id || "";
    let rng = seed >>> 0 || 1;
    const next = (): number => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    };
    const size = new Map<string, number>();
    for (const p of data.provinces)
      size.set(p.country, (size.get(p.country) ?? 0) + 1);
    const nations = data.countries.map((country) => {
      const h = hashString(country.id);
      const provinces = size.get(country.id) ?? 1;
      return {
        id: country.id,
        owner: country.owner,
        // 州の数（国の大きさ）と国力の重みから決める。史実の兵力ではない
        troops: Math.round(
          (1300 +
            Math.min(provinces, 40) * 70 +
            (h % 7) * 160 +
            Math.floor(next() * 400)) *
            (POWER[country.id] ?? 1),
        ),
        economy:
          2 +
          (h % 3) +
          ((POWER[country.id] ?? 1) > 1.4 ? 2 : provinces > 20 ? 1 : 0),
        stability: 54 + (h % 15),
        industry: 1 + (h % 3) + Math.round(((POWER[country.id] ?? 1) - 1) * 3),
      };
    });
    const [year, month] = data.meta.date.split("-").map(Number);
    this.snap = {
      seed,
      turn: 0,
      year,
      month,
      player,
      selected: player,
      difficulty,
      length,
      ap: 3,
      apMax: 3,
      budget: 180,
      food: 220,
      nations,
      news: [{ turn: 0, text: `${this.nameOf(player)}が欧州情勢に介入した。` }],
      rng,
      result: 0,
      msg: "国境を選び、内政と出陣で欧州を制する。",
      report: "",
      fired: [],
      pending: null,
      events: [],
    };
    this.runEvents();
  }

  private copy(): EuropeSnapshot {
    this.requireState();
    return JSON.parse(JSON.stringify(this.snap)) as EuropeSnapshot;
  }

  private requireState(): EuropeSnapshot {
    if (!this.snap) throw new Error("欧州ゲームが開始されていない");
    return this.snap;
  }

  private random(): number {
    const state = this.requireState();
    state.rng = (Math.imul(state.rng, 1664525) + 1013904223) >>> 0;
    return state.rng / 4294967296;
  }

  private nation(id: string): EuropeNation | undefined {
    return this.snap?.nations.find((nation) => nation.id === id);
  }

  private owned(player: string): EuropeNation[] {
    return this.snap?.nations.filter((nation) => nation.owner === player) ?? [];
  }

  private log(text: string): void {
    const state = this.requireState();
    state.report = text;
    state.msg = text;
    state.news.unshift({ turn: state.turn, text });
    state.news.length = Math.min(state.news.length, 28);
  }

  private oddsOf(
    from: EuropeNation,
    target: EuropeNation,
    troops: number,
  ): number {
    const sent = clamp(troops, 1, from.troops);
    const ratio = sent / Math.max(1, target.troops);
    const morale = (from.stability - target.stability) * 0.003;
    return clamp(0.52 + (ratio - 1) * 0.22 + morale, 0.08, 0.93);
  }

  odds(fromIndex: number, toIndex: number, troops: number): EuropeOdds {
    const from = this.nation(this.idAt(fromIndex));
    const target = this.nation(this.idAt(toIndex));
    if (
      !from ||
      !target ||
      from.id === target.id ||
      from.owner === target.owner ||
      !this.adjacent(from.id, target.id)
    ) {
      return { ok: 0, odds: "0", label: "不可", max: from?.troops ?? 0 };
    }
    const value = this.oddsOf(from, target, Math.max(1, troops));
    return {
      ok: 1,
      odds: (value * 100).toFixed(1),
      label: value > 0.6 ? "有利" : value > 0.43 ? "拮抗" : "劣勢",
      max: Math.floor(from.troops),
    };
  }

  private resolveAttack(
    fromId: string,
    toId: string,
    requested: number,
  ): string {
    const from = this.nation(fromId);
    const target = this.nation(toId);
    // 隣り合う地域（陸続きか決まった航路）にしか攻め込めない。史実イベントも同じ
    if (
      !from ||
      !target ||
      from.owner === target.owner ||
      !this.adjacent(fromId, toId)
    ) {
      return "攻撃できる国境ではない。";
    }
    const troops = clamp(
      Math.floor(requested || from.troops * 0.7),
      1,
      Math.floor(from.troops),
    );
    const odds = this.oddsOf(from, target, troops);
    const win = this.random() < odds;
    const attackerLoss = Math.floor(troops * (0.16 + (1 - odds) * 0.3));
    const defenderLoss = Math.floor(target.troops * (0.28 + odds * 0.28));
    if (win) {
      const survivors = Math.max(
        120,
        Math.floor(troops - attackerLoss - target.troops * 0.34),
      );
      const loser = target.owner;
      target.owner = from.owner;
      // 本国（首都）を落とされた国は無条件降伏し、残る占領地もすべて明け渡す（プレイヤーは除く）
      if (target.id === loser && loser !== this.requireState().player) {
        const rest = this.owned(loser);
        for (const nation of rest) nation.owner = from.owner;
        this.log(
          `${this.nameOf(loser)}が${this.nameOf(from.owner)}に無条件降伏した。${rest.length ? `${rest.length}地域も明け渡す。` : ""}`,
        );
      }
      target.troops = survivors;
      target.stability = clamp(target.stability - 12, 12, 90);
      from.troops -= troops;
    } else {
      from.troops = Math.max(
        80,
        from.troops - troops + Math.floor(troops * 0.35),
      );
      target.troops = Math.max(100, target.troops - defenderLoss);
      target.stability = clamp(target.stability + 3, 12, 90);
    }
    const chance = `（勝算 ${(odds * 100).toFixed(0)}%）`;
    return win
      ? `${this.nameOf(from.owner)}が${this.nameOf(target.id)}を制圧した${chance}。`
      : `${this.nameOf(from.owner)}は${this.nameOf(target.id)}に撃退された${chance}。`;
  }

  private perform(call: EuropeCall): void {
    if (call.name === "nextMonth") {
      this.advanceMonth();
      return;
    }
    const [kind, a, b, c] = call.args;
    const state = this.requireState();
    if (kind === 4 || kind === 5) {
      // 史実イベントの決断：4=実行する 5=見送る（行動力は使わない）
      const event = HISTORY_EVENTS.find((e) => e.id === state.pending);
      state.pending = null;
      if (event && kind === 4) this.applyEvent(event);
      else if (event)
        this.log(`${this.nameOf(event.actor)}は「${event.title}」を見送った。`);
      this.checkResult();
      return;
    }
    const from = this.nation(this.idAt(a));
    if (kind === 3) {
      if (!from || from.owner !== state.player) return;
      // 侵攻は行動力を使わない
      this.log(this.resolveAttack(from.id, this.idAt(b), c));
      this.checkResult();
      return;
    }
    if (!from || from.owner !== state.player || state.ap <= 0) return;
    // 行動は行動力だけで行える（お金・兵糧は使わない）
    if (kind === 0) {
      state.ap -= 1;
      from.economy += 1;
      from.stability = clamp(from.stability - 2, 10, 95);
      this.log(`${this.nameOf(from.id)}の産業に投資した。`);
    } else if (kind === 1) {
      state.ap -= 1;
      from.stability = clamp(from.stability + 8, 10, 95);
      this.log(`${this.nameOf(from.id)}の民心を安定させた。`);
    } else if (kind === 2) {
      state.ap -= 1;
      from.troops += 900 + from.industry * 180;
      from.stability = clamp(from.stability - 4, 10, 95);
      this.log(`${this.nameOf(from.id)}で動員した。`);
    }
  }

  cmd(kind: number, a: number, b: number, c: number): EuropeSnapshot {
    const args: CallArgs = [kind, a, b, c];
    if (this.recording) this.calls.push({ name: "cmd", args });
    this.perform({ name: "cmd", args });
    return this.copy();
  }

  private advanceMonth(): void {
    const state = this.requireState();
    const owned = this.owned(state.player);
    let income = 0;
    let food = 0;
    for (const nation of owned) {
      income +=
        nation.economy * 9 + nation.industry * 4 + nation.stability * 0.08;
      food += nation.economy * 6;
      nation.troops += Math.floor(
        80 + nation.economy * 40 + nation.stability * 0.6,
      );
      nation.stability = clamp(nation.stability + 1, 10, 95);
    }
    state.budget += Math.floor(income);
    state.food += Math.floor(food);
    state.turn += 1;
    state.month = (state.month % 12) + 1;
    if (state.month === 1) state.year += 1;
    state.ap = state.apMax;
    state.pending = null; // 決めないまま月を越えたら見送り
    state.events = [];
    this.runEvents();

    const aggression = 0.16 + state.difficulty * 0.12;
    const rivals = state.nations
      .filter((nation) => nation.owner !== state.player && nation.troops > 1500)
      .sort((a, b) => b.troops - a.troops)
      .slice(0, 3);
    for (const rival of rivals) {
      if (this.random() > aggression) continue;
      const targets = state.nations.filter(
        (nation) =>
          nation.owner !== rival.owner &&
          nation.troops < rival.troops * 0.82 &&
          this.adjacent(rival.id, nation.id),
      );
      if (targets.length === 0) continue;
      targets.sort((a, b) => a.troops - b.troops);
      const target =
        targets[Math.floor(this.random() * Math.min(3, targets.length))];
      if (target)
        this.log(this.resolveAttack(rival.id, target.id, rival.troops * 0.62));
    }
    this.checkResult();
  }

  /** 今月の史実イベントを起こす。プレイヤーが当事国なら決断待ちにする */
  private runEvents(): void {
    const state = this.requireState();
    for (const event of HISTORY_EVENTS) {
      if (
        state.fired.includes(event.id) ||
        !event.scenarios.includes(this.scenario)
      )
        continue;
      if (event.date[0] !== state.year || event.date[1] !== state.month)
        continue;
      state.fired.push(event.id);
      const actor = this.nation(event.actor);
      // 当事国が既に他国に併合されていれば起きない
      if (!actor || actor.owner !== actor.id) continue;
      const live = event.effects.some(
        (e) =>
          e.type === "stability" || this.nation(e.target)?.owner === e.target,
      );
      if (!live) continue;
      state.events.push(event.id);
      if (event.actor === state.player && event.choice && !state.pending)
        state.pending = event.id;
      else if (event.actor !== state.player || !event.choice)
        this.applyEvent(event);
    }
  }

  private applyEvent(event: HistoryEvent): void {
    const actor = this.nation(event.actor);
    if (!actor) return;
    const notes: string[] = [];
    for (const effect of event.effects) {
      const target = this.nation(effect.target);
      if (!target) continue;
      // 当事国が持つ地域のうち、目標に隣り合う最も兵の多い地域から動く。国境が無ければ起きない
      const front = this.requireState()
        .nations.filter((n) => n.owner === actor.owner && this.adjacent(n.id, target.id))
        .sort((a, b) => b.troops - a.troops)[0];
      if (effect.type === "stability") {
        target.stability = clamp(target.stability + effect.delta, 10, 95);
      } else if (effect.type === "annex") {
        if (
          !front ||
          target.owner !== target.id ||
          target.owner === this.requireState().player
        )
          continue;
        target.owner = actor.owner;
        notes.push(`${this.nameOf(target.id)}を併合した`);
      } else if (front && target.owner === target.id && target.owner !== actor.owner) {
        notes.push(
          this.resolveAttack(front.id, target.id, front.troops * effect.ratio),
        );
      }
    }
    this.log(`【${event.title}】${notes.join(" ") || event.text}`);
  }

  eventInfo(id: string): HistoryEvent | undefined {
    return HISTORY_EVENTS.find((e) => e.id === id);
  }

  nextMonth(): EuropeSnapshot {
    if (this.recording)
      this.calls.push({ name: "nextMonth", args: [0, 0, 0, 0] });
    this.advanceMonth();
    return this.copy();
  }

  private checkResult(): void {
    const state = this.requireState();
    const held = this.owned(state.player).length;
    if (held === state.nations.length) {
      state.result = 1;
      state.msg = "欧州をひとつの旗の下にまとめた。";
    } else if (held === 0) {
      state.result = 2;
      state.msg = "本拠を失い、戦線が崩壊した。";
    } else if (
      state.length < 3 &&
      state.turn >= (state.length === 1 ? 120 : 240)
    ) {
      state.result = 3;
      state.msg = "期日を迎えた。確保した国境が評価される。";
    }
  }

  exportSave(): EuropeSave {
    return {
      version: 1,
      mode: "europe",
      scenario: this.scenario,
      setup: this.setup.slice() as CallArgs,
      calls: this.calls.map((call) => ({
        name: call.name,
        args: call.args.slice() as CallArgs,
      })),
      savedAt: new Date().toISOString(),
    };
  }

  hasSave(scenario = this.scenario): EuropeSave | null {
    const raw = localStorage.getItem(SAVE_KEYS[scenario]);
    if (!raw) return null;
    try {
      const data = JSON.parse(raw) as EuropeSave;
      return data.version === 1 &&
        data.mode === "europe" &&
        Array.isArray(data.calls)
        ? data
        : null;
    } catch {
      return null;
    }
  }

  saveLocal(): void {
    localStorage.setItem(
      SAVE_KEYS[this.scenario],
      JSON.stringify(this.exportSave()),
    );
  }

  replay(data: EuropeSave): EuropeSnapshot {
    this.requireData();
    this.setup = data.setup.slice() as CallArgs;
    this.calls = data.calls.map((call) => ({
      name: call.name,
      args: call.args.slice() as CallArgs,
    }));
    this.recording = false;
    this.reset();
    for (const call of this.calls) this.perform(call);
    this.recording = true;
    return this.copy();
  }
}

export const EUROPE_COMMAND_NAMES = COMMAND_NAMES;
