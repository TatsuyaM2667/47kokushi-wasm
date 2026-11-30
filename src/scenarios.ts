// 欧州・世界シナリオの地図データ（国・州・境界）。ゲームの計算は日本版と同じ Wasm エンジンで、
// scripts/build-engines.mjs がこのデータから public/engine-<id>.wasm を作る（国＝勢力、州＝町）。

export type WorldScenario = "1939" | "modern" | "world1939" | "worldmodern";

export const SCENARIO_FILES: Record<WorldScenario, string> = {
  "1939": "data/europe-1939.json",
  modern: "data/europe-modern.json",
  world1939: "data/world-1939.json",
  worldmodern: "data/world-modern.json",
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
