// セーブを Cloudflare（functions/api/save.js・D1）にも置く。端末のセーブが元で、通信できなければ端末だけで動く。
// base＝この端末が最後に Cloudflare と揃えた時の savedAt。両方が base から進んでいたら「食い違い」として本人に選んでもらう。
import { GameEngine } from "./engine";
import type { SaveData } from "./types";

const KEY = "47kokushi.cloud";
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // I・L・O・U は見間違えるので使わない
/** Webページのときだけ（デスクトップ版には /api が無い） */
export const cloudEnabled = location.protocol.startsWith("http");

interface CloudState {
  code: string;
  base: Record<string, string>;
}

/** 食い違っているシナリオ → Cloudflare 側の savedAt */
export const conflicts = new Map<string, string>();

function load(): CloudState | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as CloudState | null;
    return s && typeof s.code === "string" && s.base ? s : null;
  } catch {
    return null;
  }
}

function setBase(scenario: string, savedAt: string): void {
  const s = load();
  if (s) localStorage.setItem(KEY, JSON.stringify({ ...s, base: { ...s.base, [scenario]: savedAt } }));
}

const localRaw = (scenario: string): string | null => localStorage.getItem(GameEngine.saveKeyFor(scenario));
function localTime(scenario: string): string | undefined {
  try {
    return (JSON.parse(localRaw(scenario) ?? "null") as SaveData | null)?.savedAt;
  } catch {
    return undefined;
  }
}

export const cloudCode = (): string => load()?.code.replace(/(.{4})(?=.)/g, "$1-") ?? "";

/** 別の端末のコードに切り替える。セーブの無いコードなら切り替えず false（打ち間違いで自分のコードを失わないように） */
export async function useCloudCode(input: string): Promise<boolean> {
  const code = input.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (code.length !== 20) return false;
  const res = await api("", {}, code);
  if (!res.ok) throw new Error(`セーブの一覧を取れなかった (${res.status})`);
  if (!Object.keys((await res.json()) as object).length) return false;
  await sending;
  if (code !== load()?.code) localStorage.setItem(KEY, JSON.stringify({ code, base: {} }));
  return true;
}

function api(query = "", init: RequestInit = {}, code = load()?.code): Promise<Response> {
  return fetch(new URL(`api/save${query}`, document.baseURI), {
    signal: AbortSignal.timeout(8000),
    ...init,
    headers: { Authorization: `Bearer ${code}` },
  });
}

/** 送信は1つずつ（順番が入れ替わると、自分の前の送信を食い違いと見てしまう） */
let sending: Promise<void> = Promise.resolve();

/** この端末のセーブを送る。食い違っていれば conflicts に入れて false */
export function pushSave(scenario: string, leaving = false): Promise<boolean> {
  const result = sending.then(async () => {
    const raw = localRaw(scenario), savedAt = localTime(scenario);
    if (!cloudEnabled || !raw || !savedAt || conflicts.has(scenario)) return !conflicts.has(scenario);
    if (!load()) {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => ALPHABET[b & 31]).join("");
      localStorage.setItem(KEY, JSON.stringify({ code, base: {} }));
    }
    const base = load()?.base[scenario] ?? "";
    if (savedAt === base) return true;
    // keepalive（ページを閉じても送り切る）は 64KB までしか使えない
    const res = await api(`?base=${encodeURIComponent(base)}`, { method: "PUT", body: raw, keepalive: leaving && raw.length < 60_000 });
    if (res.status === 409) {
      const remote = (await (await api()).json()) as Record<string, string>;
      conflicts.set(scenario, remote[scenario] ?? "");
      return false;
    }
    if (!res.ok) throw new Error(`セーブを送れなかった (${res.status})`);
    setBase(scenario, savedAt);
    return true;
  });
  sending = result.then(() => undefined, () => undefined);
  return result;
}

/** Cloudflare のセーブをこの端末に入れる（端末のセーブは置き換わる） */
export async function pullSave(scenario: string): Promise<void> {
  const before = localTime(scenario);
  const res = await api(`?scenario=${encodeURIComponent(scenario)}`);
  if (!res.ok) throw new Error(`セーブを受け取れなかった (${res.status})`);
  const save = (await res.json()) as SaveData;
  if (localTime(scenario) !== before) return; // 受け取る間に遊び進めた。上書きせず、次の送信で食い違いとして扱う
  localStorage.setItem(GameEngine.saveKeyFor(scenario), JSON.stringify(save));
  setBase(scenario, save.savedAt);
  conflicts.delete(scenario);
}

/** 食い違いで「この端末」を選んだ */
export function keepLocal(scenario: string): Promise<boolean> {
  setBase(scenario, conflicts.get(scenario) ?? "");
  conflicts.delete(scenario);
  return pushSave(scenario);
}

/** 両方を見比べ、片方だけ進んでいれば揃える */
export async function syncSaves(scenarios: string[]): Promise<void> {
  if (!cloudEnabled) return;
  await sending;
  let remote: Record<string, string> = {};
  if (load()) {
    const res = await api();
    if (!res.ok) throw new Error(`セーブの一覧を取れなかった (${res.status})`);
    remote = (await res.json()) as Record<string, string>;
  }
  for (const s of scenarios) {
    conflicts.delete(s);
    const local = localTime(s), base = load()?.base[s], there = remote[s];
    if (!there || there === base || there === local) {
      if (there && there === local) setBase(s, there);
      else if (local) void pushSave(s).catch(() => undefined);
    } else if (!local || local === base) await pullSave(s);
    else conflicts.set(s, there);
  }
}
