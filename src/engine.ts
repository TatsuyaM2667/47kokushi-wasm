import type { CallArgs, SaveData, Snapshot } from "./types";

interface WasmExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  boot(seed: number, pref: number, difficulty: number, length: number): number;
  cmd(kind: number, a: number, b: number, c: number): number;
  nextMonth(): number;
  state(): number;
  odds(from: number, to: number, troops: number): number;
  adj(from: number, to: number): number;
  reachable(from: number, to: number): number;
  event(kind: number, actor: number, target: number, value: number): number;
  quiet(on: number): void;
}

const SAVE_KEY = "47kokushi-wasm-save-v1";
/** シナリオのデータの版。勢力の並びを変えたら上げる（genpei 2：和田を三浦党へ） */
export const DATA_REV: Record<string, number> = { genpei: 2 };
export const saveRevOk = (data: { rev?: number; scenario?: string }): boolean => (data.rev ?? 1) === (DATA_REV[data.scenario ?? "japan"] ?? 1);
const decoder = new TextDecoder("utf-16le");

export class GameEngine {
  private readonly exports: WasmExports;
  private readonly saveKey: string;
  readonly scenario: string;
  private recording = true;
  private setup: CallArgs = [0, 13, 1, 1];
  private calls: SaveData["calls"] = [];

  private constructor(exports: WasmExports, scenario: string) {
    this.exports = exports;
    this.scenario = scenario;
    this.saveKey = GameEngine.saveKeyFor(scenario);
  }

  /** シナリオごとのセーブの置き場所（日本は以前からの名前のまま） */
  static saveKeyFor(scenario: string): string {
    return scenario === "japan" ? SAVE_KEY : `${SAVE_KEY}-${scenario}`;
  }

  /** wasm：日本は engine.wasm、欧州・世界は engine-<scenario>.wasm */
  static async create(scenario = "japan"): Promise<GameEngine> {
    const file = scenario === "japan" ? "engine.wasm" : `engine-${scenario}.wasm`;
    const url = new URL(file, document.baseURI);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${file} の読み込みに失敗しました (${response.status})`);
    const bytes = await response.arrayBuffer();
    const imports: WebAssembly.Imports = {
      env: {
        abort(): void {
          throw new Error("Wasmエンジンが異常終了しました");
        },
      },
    };
    const { instance } = await WebAssembly.instantiate(bytes, imports);
    return new GameEngine(instance.exports as unknown as WasmExports, scenario);
  }

  private readString(ptr: number): string {
    const view = new DataView(this.exports.memory.buffer);
    const bytes = view.getUint32(ptr - 4, true);
    return decoder.decode(new Uint8Array(this.exports.memory.buffer, ptr, bytes));
  }

  private invoke(name: "boot" | "cmd" | "nextMonth" | "state" | "event", args: number[]): Snapshot {
    const ptr = (this.exports[name] as (...values: number[]) => number)(...args);
    return JSON.parse(this.readString(ptr)) as Snapshot;
  }

  boot(seed: number, pref: number, difficulty: number, length: number): Snapshot {
    this.setup = [seed, pref, difficulty, length];
    this.calls = [];
    this.recording = true;
    const snap = this.invoke("boot", this.setup);
    return this.easierRules() ?? snap;
  }

  /** 占領しやすいルールに切り替える（命令 99）。記録に残るので、前からのセーブも過去の結果は変わらず、以後だけ易しくなる */
  private easierRules(): Snapshot | null {
    return this.calls.some((c) => c.name === "cmd" && c.args[0] === 99) ? null : this.cmd(99, 1);
  }

  cmd(kind: number, a = 0, b = 0, c = 0): Snapshot {
    const args: CallArgs = [kind, a, b, c];
    if (this.recording) this.calls.push({ name: "cmd", args });
    return this.invoke("cmd", args);
  }

  /** 史実イベント（kind 1=侵攻 2=併合 3=士気 4=同盟） */
  event(kind: number, actor: number, target: number, value: number): Snapshot {
    const args: CallArgs = [kind, actor, target, value];
    if (this.recording) this.calls.push({ name: "event", args });
    return this.invoke("event", args);
  }

  nextMonth(): Snapshot {
    if (this.recording) this.calls.push({ name: "nextMonth", args: [0, 0, 0, 0] });
    return this.invoke("nextMonth", []);
  }

  odds(from: number, to: number, troops: number) {
    const ptr = this.exports.odds(from, to, troops);
    return JSON.parse(this.readString(ptr)) as {
      ok: number;
      link: number;
      attack: string;
      defense: string;
      odds: string;
      label: string;
      max: number;
    };
  }

  adjacent(from: number, to: number): number {
    return this.exports.adj(from, to);
  }

  /** 攻め込める経路：0=不可 1=陸 2=航路（隣り合う町だけ） */
  reachable(from: number, to: number): number {
    return this.exports.reachable(from, to);
  }

  exportSave(): SaveData {
    return {
      version: 1,
      ...(this.scenario === "japan" ? {} : { scenario: this.scenario }),
      setup: this.setup,
      ...(DATA_REV[this.scenario] ? { rev: DATA_REV[this.scenario] } : {}),
      calls: this.calls,
      savedAt: new Date().toISOString(),
    };
  }

  hasSave(): SaveData | null {
    const raw = localStorage.getItem(this.saveKey);
    if (!raw) return null;
    try {
      const data = JSON.parse(raw) as SaveData;
      return data.version === 1 && Array.isArray(data.calls) ? data : null;
    } catch {
      return null;
    }
  }

  saveLocal(): void {
    localStorage.setItem(this.saveKey, JSON.stringify(this.exportSave()));
  }

  replay(data: SaveData): Snapshot {
    this.setup = data.setup;
    this.calls = data.calls.slice();
    this.recording = false;
    // 途中の月の画面データは作らない（作って捨てるのが再生の大半の時間だった）
    this.exports.quiet(1);
    try {
      this.exports.boot(...this.setup);
      for (const call of this.calls) {
        if (call.name === "nextMonth") this.exports.nextMonth();
        else this.exports[call.name](...call.args);
      }
    } finally {
      this.exports.quiet(0);
      this.recording = true;
    }
    return this.easierRules() ?? this.invoke("state", []);
  }
}
