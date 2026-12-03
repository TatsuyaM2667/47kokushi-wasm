// 欧州・世界シナリオの地図データ（国・州・境界）。ゲームの計算は日本版と同じ Wasm エンジンで、
// scripts/build-engines.mjs がこのデータから public/engine-<id>.wasm を作る（国＝勢力、州＝町）。

export type MedievalScenario = "m1000" | "m1200" | "m1400" | "m1530" | "m1650" | "m1815";
/** 日本の歴史（源平合戦・戦国時代）。scripts/build-japan-history.mjs が作る */
export type JapanHistoryScenario = "genpei" | "sengoku";
export type WorldScenario = "1939" | "modern" | "world1939" | "worldmodern" | MedievalScenario | JapanHistoryScenario;

/** 中世・近世ヨーロッパ（scripts/build-medieval.mjs が作る） */
export const isMedieval = (id: string): id is MedievalScenario => /^m\d{4}$/.test(id);
export const isJapanHistory = (id: string): id is JapanHistoryScenario => id === "genpei" || id === "sengoku";
/** 近代以前（飛行機・戦車・鉄道が無い） */
export const isPreModern = (id: string): boolean => isMedieval(id) || isJapanHistory(id);

export const SCENARIO_FILES: Record<WorldScenario, string> = {
  "1939": "data/europe-1939.json",
  modern: "data/europe-modern.json",
  world1939: "data/world-1939.json",
  worldmodern: "data/world-modern.json",
  m1000: "data/medieval-1000.json",
  m1200: "data/medieval-1200.json",
  m1400: "data/medieval-1400.json",
  m1530: "data/medieval-1530.json",
  m1650: "data/medieval-1650.json",
  m1815: "data/medieval-1815.json",
  genpei: "data/japan-genpei.json",
  sengoku: "data/japan-sengoku.json",
};

export interface CountryMeta {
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

export interface Province {
  id: number;
  name: string;
  nameJa: string;
  country: string;
  flag: string | null;
  lon: number;
  lat: number;
}

export interface ScenarioData {
  meta: { title: string; date: string; sources: string[] };
  countries: CountryMeta[];
  provinces: Province[];
  adjacency: Record<string, string[]>;
  topology: unknown;
}

const cache = new Map<WorldScenario, Promise<ScenarioData>>();

export function loadScenario(id: WorldScenario): Promise<ScenarioData> {
  let data = cache.get(id);
  if (!data) {
    data = fetch(new URL(SCENARIO_FILES[id], document.baseURI)).then((res) => {
      if (!res.ok) throw new Error(`地図データの読み込みに失敗しました (${res.status})`);
      return res.json() as Promise<ScenarioData>;
    });
    data.catch(() => cache.delete(id));
    cache.set(id, data);
  }
  return data;
}
