// 3D戦域マップ：日本列島・勢力色・国境・3D部隊・攻撃矢印・砲撃/爆発演出を1つのWebGLシーンで描く。
import * as THREE from "three";
import { MapControls } from "three/addons/controls/MapControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { fitLabel, landmasses, STEEP } from "./country-label";
import { colorOf, setPlayer, type TileMode } from "./map";
import { eraSiteState, type EraSite, type EraSiteKind } from "./era-sites";

// ---------- 座標 ----------
// shortcut: 投影はモジュール共通（War3D は常に1つだけ）。複数の地図を同時に出すならインスタンスへ移す
let LON0 = 137.5;
let LAT0 = 36.5;
let S = 4;
let KX = Math.cos((LAT0 * Math.PI) / 180);
const LAND_H = 0.05;
// 旗アトラス：勢力IDごとに 128x80 のセル
const ATLAS_GRID = 16;
const CELL_W = 128;
const CELL_H = 80;
// 全都市の旗（世界1939の州数より多めに）
const FLAG_CAP = 3200;
const px = (lon: number): number => (lon - LON0) * S * KX;
const pz = (lat: number): number => -(lat - LAT0) * S;
const toLon = (x: number): number => x / (S * KX) + LON0;
const toLat = (z: number): number => -z / S + LAT0;

// 標高：戦域ごとに読み込む（無い戦域は平ら）。高さはジオラマらしく強調する
let DEM: {
  bbox: number[];
  w: number;
  h: number;
  mps: number;
  data: Uint8Array;
} | null = null;
let EXAG = 5;
/** 陸地メッシュの三角形をこの長さ（ワールド単位）まで細かくして起伏を出す（戦域の縮尺に合わせる） */
let MAX_EDGE = 0.09;

/** ワールド座標 (x, z) の地面の高さ */
function groundY(x: number, z: number): number {
  if (!DEM) return LAND_H;
  const { bbox, w, h, mps, data } = DEM;
  const fx = ((toLon(x) - bbox[0]) / (bbox[2] - bbox[0])) * w - 0.5;
  const fy = ((bbox[3] - toLat(z)) / (bbox[3] - bbox[1])) * h - 0.5;
  if (fx < 0 || fy < 0 || fx >= w - 1 || fy >= h - 1) return LAND_H;
  const i = Math.floor(fx),
    j = Math.floor(fy),
    u = fx - i,
    v = fy - j;
  const k = j * w + i;
  const m =
    (data[k] * (1 - u) + data[k + 1] * u) * (1 - v) +
    (data[k + w] * (1 - u) + data[k + w + 1] * u) * v;
  return LAND_H + ((m * mps * S) / 111000) * EXAG;
}

/** 文字の縁取りのための余白（文字の高さに対する割合） */
const LABEL_PAD = 0.1;
/** 縦書きでも寝かせたままにする字 */
const UPRIGHT_EXEMPT = /[ー－―〜～\-=＝()（）「」]/;
interface LabelPart {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  size: number;
  n: number;
  dirX: number;
  dirZ: number;
  flipped: boolean;
}

type Ring = number[][];
type Poly = Ring[];
interface Geo {
  type: string;
  coordinates: unknown;
}
interface Feat<P> {
  properties: P;
  geometry: Geo | null;
}
interface TownProps {
  id: number;
  name: string;
  pref: number;
}
interface RouteData {
  kind: "highway" | "shinkansen" | "rail" | "private";
  points: [number, number][];
}
interface MapCallbacks {
  onTown(id: number): void;
}

/** 地図が必要とするスナップショットの最小形（日本の Snapshot と欧州アダプタの両方が満たす） */
export interface MapSnapshot {
  seed: number;
  turn: number;
  player: number;
  towns: {
    id: number;
    p: number;
    n: string;
    o: number;
    lat: number;
    lon: number;
    tr: number;
    hb?: number;
    pop?: number;
  }[];
  prefs: { id: number; cap: number; owner: number }[];
  factions: { id: number; name: string }[];
  orders: {
    id: number;
    owner: number;
    from: number;
    to: number;
    troops: number;
    sea: number;
  }[];
  self: { air: number };
  year?: number;
  month?: number;
}

/** 戦域（日本・欧州1939・欧州現代） */
export interface Theater {
  id: string;
  topology: string | Topology<{ raw: GeometryCollection }>;
  routes?: string;
  center: [number, number];
  scale: number;
  home: [number, number, number];
  maxDistance: number;
  unitBase: number;
  /** 標高グリッドのメタ情報（.json）。同じ名前の .bin に Uint8 の標高が入っている */
  dem?: string;
  /** 起伏の強調倍率（既定 5） */
  demExag?: number;
  /** 都市（[経度, 緯度, 人口(万), 名前]）。あれば街並みは州ではなく実際の都市の位置に建てる */
  cities?: string;
  /** 中世・近世：飛行機・戦車・旅客機を出さない */
  medieval?: boolean;
  /** 中世・近世の町並み（machiya=日本の町家、europe=漆喰と赤瓦の家）。無ければ近代のビル */
  townStyle?: "machiya" | "europe";
}

function polysOf(geometry: Geo | null): Poly[] {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates as Poly];
  if (geometry.type === "MultiPolygon") return geometry.coordinates as Poly[];
  return [];
}

function linesOf(geometry: Geo): Ring[] {
  if (geometry.type === "LineString") return [geometry.coordinates as Ring];
  if (geometry.type === "MultiLineString")
    return geometry.coordinates as Ring[];
  return [];
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(new URL(url, document.baseURI));
  if (!response.ok)
    throw new Error(`地図データの読み込みに失敗しました (${response.status})`);
  return (await response.json()) as T;
}

/** 線分の列。y は平らな地面からの持ち上げ量を含む高さで、起伏がある戦域では地形に沿わせる */
function segmentsOf(lines: Ring[], y: number): number[] {
  const out: number[] = [];
  const lift = y - LAND_H;
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      const ax = px(line[i][0]),
        az = pz(line[i][1]),
        bx = px(line[i + 1][0]),
        bz = pz(line[i + 1][1]);
      const n = DEM
        ? Math.max(
            1,
            Math.ceil(Math.hypot(bx - ax, bz - az) / (MAX_EDGE * 0.8)),
          )
        : 1;
      for (let k = 0; k < n; k++) {
        const x0 = ax + ((bx - ax) * k) / n,
          z0 = az + ((bz - az) * k) / n;
        const x1 = ax + ((bx - ax) * (k + 1)) / n,
          z1 = az + ((bz - az) * (k + 1)) / n;
        out.push(
          x0,
          groundY(x0, z0) + lift,
          z0,
          x1,
          groundY(x1, z1) + lift,
          z1,
        );
      }
    }
  }
  return out;
}

function fatLines(
  positions: number[],
  color: number,
  width: number,
  opacity: number,
): LineSegments2 {
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(positions.length ? positions : [0, 0, 0, 0, 0, 0]);
  const material = new LineMaterial({
    color,
    linewidth: width,
    transparent: opacity < 1,
    opacity,
    depthWrite: false,
  });
  const line = new LineSegments2(geometry, material);
  line.renderOrder = 3;
  return line;
}

const esc = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// ---------- 3Dモデル（頂点色＋勢力色を乗せる部位フラグ） ----------
function part(
  geometry: THREE.BufferGeometry,
  pos: [number, number, number],
  color: number,
  tint: number,
  limb = 0,
  rot: [number, number, number] = [0, 0, 0],
): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.applyMatrix4(
    new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
      new THREE.Vector3(1, 1, 1),
    ),
  );
  const n = g.attributes.position.count;
  const c = new THREE.Color(color);
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.setAttribute(
    "aTint",
    new THREE.BufferAttribute(new Float32Array(n).fill(tint), 1),
  );
  g.setAttribute(
    "aPart",
    new THREE.BufferAttribute(new Float32Array(n).fill(limb), 1),
  );
  g.deleteAttribute("uv");
  return g;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts);
  if (!g) throw new Error("3Dモデルの結合に失敗しました");
  return g;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

const cyl = (rt: number, rb: number, h: number, seg = 10) =>
  new THREE.CylinderGeometry(rt, rb, h, seg);
const X = Math.PI / 2;

// 高さ1の兵士。脚(aPart=±1)は腰(0.42)を軸にシェーダーで振る。勢力色は軍服(aTint=1)に乗る
function soldierGeometry(): THREE.BufferGeometry {
  const helmet = new THREE.SphereGeometry(
    0.135,
    10,
    6,
    0,
    Math.PI * 2,
    0,
    Math.PI / 2,
  );
  return merged([
    part(box(0.12, 0.3, 0.14), [-0.085, 0.27, 0], 0xb5b5a8, 1, 1),
    part(box(0.12, 0.3, 0.14), [0.085, 0.27, 0], 0xb5b5a8, 1, -1),
    part(box(0.13, 0.13, 0.19), [-0.085, 0.065, 0.02], 0x2a2018, 0, 1),
    part(box(0.13, 0.13, 0.19), [0.085, 0.065, 0.02], 0x2a2018, 0, -1),
    part(box(0.34, 0.36, 0.21), [0, 0.6, 0], 0xffffff, 1),
    part(box(0.35, 0.05, 0.22), [0, 0.44, 0], 0x3b2a1a, 0),
    part(box(0.09, 0.32, 0.12), [-0.22, 0.6, 0.03], 0xeeeeee, 1),
    part(box(0.09, 0.32, 0.12), [0.22, 0.6, 0.03], 0xeeeeee, 1),
    part(box(0.08, 0.06, 0.08), [0, 0.8, 0], 0xc99a74, 0),
    part(box(0.16, 0.16, 0.16), [0, 0.885, 0], 0xd9ab83, 0),
    part(helmet, [0, 0.93, 0], 0x8f8f80, 1),
    part(cyl(0.15, 0.15, 0.02, 12), [0, 0.93, 0], 0x7d7d70, 1),
    part(box(0.26, 0.28, 0.12), [0, 0.63, -0.16], 0x4f4c3a, 0),
    part(box(0.22, 0.08, 0.1), [0, 0.8, -0.15], 0x6b6552, 0),
    part(
      box(0.04, 0.04, 0.58),
      [0.24, 0.67, 0.13],
      0x2b2b2b,
      0,
      0,
      [0.5, 0, 0],
    ),
    part(
      box(0.05, 0.07, 0.2),
      [0.24, 0.55, -0.08],
      0x5a3b22,
      0,
      0,
      [0.5, 0, 0],
    ),
  ]);
}

function tankGeometry(): THREE.BufferGeometry {
  const parts = [
    part(box(0.6, 0.18, 0.86), [0, 0.22, -0.04], 0xffffff, 1),
    part(box(0.6, 0.14, 0.3), [0, 0.26, 0.5], 0xe6e6e6, 1, 0, [-0.55, 0, 0]),
    part(box(0.2, 0.17, 1.1), [-0.37, 0.12, 0], 0x22221e, 0),
    part(box(0.2, 0.17, 1.1), [0.37, 0.12, 0], 0x22221e, 0),
    part(box(0.22, 0.04, 1.06), [-0.37, 0.22, 0], 0xd0d0d0, 1),
    part(box(0.22, 0.04, 1.06), [0.37, 0.22, 0], 0xd0d0d0, 1),
    part(cyl(0.21, 0.24, 0.17, 12), [0, 0.39, -0.06], 0xdedede, 1),
    part(cyl(0.07, 0.07, 0.05, 8), [0.08, 0.5, -0.12], 0xbdbdbd, 1),
    part(cyl(0.04, 0.045, 0.62, 8), [0, 0.4, 0.42], 0x2c2c28, 0, 0, [X, 0, 0]),
    part(cyl(0.06, 0.06, 0.08, 8), [0, 0.4, 0.74], 0x2c2c28, 0, 0, [X, 0, 0]),
  ];
  for (const side of [-1, 1])
    for (let i = 0; i < 5; i++) {
      parts.push(
        part(
          cyl(0.075, 0.075, 0.05, 10),
          [side * 0.48, 0.1, -0.4 + i * 0.2],
          0x3a3a34,
          0,
          0,
          [0, 0, X],
        ),
      );
    }
  return merged(parts);
}

/** 兵員輸送船 */
function shipGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(0.5, 0.22, 1.9), [0, 0.11, 0], 0x5b6168, 0),
    part(
      new THREE.ConeGeometry(0.25, 0.5, 4),
      [0, 0.11, 1.18],
      0x5b6168,
      0,
      0,
      [X, Math.PI / 4, 0],
    ),
    part(box(0.36, 0.3, 0.6), [0, 0.37, -0.1], 0xffffff, 1),
    part(box(0.12, 0.34, 0.12), [0, 0.6, -0.25], 0x30302c, 0),
    part(box(0.2, 0.12, 0.3), [0, 0.3, 0.55], 0xdddddd, 1),
  ]);
}

/** 戦艦：三連装砲塔、艦橋、煙突 */
function battleshipGeometry(): THREE.BufferGeometry {
  const gray = 0x6c737b;
  const parts = [
    part(box(0.56, 0.2, 2.4), [0, 0.1, 0], gray, 0),
    part(new THREE.ConeGeometry(0.28, 0.7, 4), [0, 0.1, 1.55], gray, 0, 0, [
      X,
      Math.PI / 4,
      0,
    ]),
    part(box(0.5, 0.02, 2.3), [0, 0.21, 0], 0x8a7a62, 0),
    part(box(0.26, 0.42, 0.34), [0, 0.42, 0.1], 0xd6d6d6, 1),
    part(box(0.16, 0.26, 0.18), [0, 0.74, 0.12], 0xbebebe, 1),
    part(cyl(0.01, 0.01, 0.4, 4), [0, 1.0, 0.12], 0x222222, 0),
    part(cyl(0.08, 0.09, 0.34, 10), [0, 0.42, -0.32], 0x30302c, 0),
  ];
  for (const z of [0.72, 0.42, -0.78]) {
    parts.push(part(cyl(0.14, 0.15, 0.1, 10), [0, 0.27, z], 0xcfcfcf, 1));
    for (const dx of [-0.05, 0, 0.05])
      parts.push(
        part(
          cyl(0.015, 0.015, 0.36, 6),
          [dx, 0.29, z + (z > 0 ? 0.2 : -0.2)],
          0x2c2c28,
          0,
          0,
          [X, 0, 0],
        ),
      );
  }
  return merged(parts);
}

/** 戦闘機：先細りの胴体、風防、プロペラ */
function planeGeometry(): THREE.BufferGeometry {
  return merged([
    part(cyl(0.07, 0.035, 0.9, 10), [0, 0, -0.05], 0xffffff, 1, 0, [X, 0, 0]),
    part(cyl(0.075, 0.07, 0.12, 10), [0, 0, 0.44], 0x3a3a36, 0, 0, [X, 0, 0]),
    part(cyl(0.22, 0.22, 0.01, 16), [0, 0, 0.51], 0x999999, 0, 0, [X, 0, 0]),
    part(new THREE.SphereGeometry(0.055, 8, 6), [0, 0.06, 0.1], 0x9cc6e0, 0),
    part(box(1.05, 0.025, 0.2), [0, -0.01, 0.1], 0xe8e8e8, 1),
    part(box(0.36, 0.02, 0.11), [0, 0.01, -0.44], 0xe8e8e8, 1),
    part(box(0.02, 0.15, 0.12), [0, 0.08, -0.44], 0xe8e8e8, 1),
    part(
      new THREE.SphereGeometry(0.06, 8, 6),
      [0.32, -0.01, 0.12],
      0xb71c1c,
      0,
    ),
    part(
      new THREE.SphereGeometry(0.06, 8, 6),
      [-0.32, -0.01, 0.12],
      0xb71c1c,
      0,
    ),
  ]);
}

/** 爆撃機：双発・双尾翼 */
function bomberGeometry(): THREE.BufferGeometry {
  const body = 0x6d7062;
  return merged([
    part(cyl(0.11, 0.06, 1.3, 10), [0, 0, 0], body, 0, 0, [X, 0, 0]),
    part(new THREE.SphereGeometry(0.11, 8, 6), [0, 0, 0.65], 0x9cc6e0, 0),
    part(box(1.7, 0.035, 0.3), [0, 0, 0.12], body, 0),
    part(cyl(0.06, 0.06, 0.3, 8), [0.42, -0.02, 0.24], 0x3a3a36, 0, 0, [
      X,
      0,
      0,
    ]),
    part(cyl(0.06, 0.06, 0.3, 8), [-0.42, -0.02, 0.24], 0x3a3a36, 0, 0, [
      X,
      0,
      0,
    ]),
    part(box(0.6, 0.025, 0.14), [0, 0.02, -0.6], body, 0),
    part(box(0.02, 0.2, 0.14), [0.29, 0.1, -0.6], body, 0),
    part(box(0.02, 0.2, 0.14), [-0.29, 0.1, -0.6], body, 0),
    part(box(0.5, 0.01, 0.08), [0, 0.04, 0.12], 0xffffff, 1),
  ]);
}

/** 列車1両（機関車は勢力色、客車は灰） */
function trainCarGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(0.3, 0.28, 1.0), [0, 0.2, 0], 0xffffff, 1),
    part(box(0.32, 0.05, 1.02), [0, 0.36, 0], 0x4a4a4a, 0),
    part(box(0.31, 0.06, 0.9), [0, 0.26, 0], 0x203040, 0),
    part(box(0.26, 0.06, 0.96), [0, 0.03, 0], 0x1c1c1c, 0),
  ]);
}

function carGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(0.36, 0.14, 0.72), [0, 0.11, 0], 0xffffff, 1),
    part(box(0.32, 0.12, 0.38), [0, 0.24, -0.04], 0x9cc6e0, 0),
    part(box(0.4, 0.07, 0.7), [0, 0.04, 0], 0x161616, 0),
  ]);
}

// ---------- 名所（実際の位置に置く手続き生成の模型。高さ1前後） ----------
const ROOF = 0x2f3a3a;
const roof = (w: number, h: number) =>
  new THREE.ConeGeometry(w, h, 4, 1).rotateY(Math.PI / 4);

function castleGeometry(
  tiers: number,
  wall = 0xf2efe6,
  roofColor = ROOF,
): THREE.BufferGeometry {
  const parts = [
    part(
      new THREE.CylinderGeometry(0.62, 0.78, 0.32, 4, 1).rotateY(Math.PI / 4),
      [0, 0.16, 0],
      0x8b8577,
      0,
    ),
  ];
  let y = 0.32;
  for (let i = 0; i < tiers; i++) {
    const w = 0.5 - i * 0.08;
    parts.push(part(box(w * 1.2, 0.16, w), [0, y + 0.08, 0], wall, 0));
    parts.push(part(roof(w * 0.95, 0.12), [0, y + 0.2, 0], roofColor, 0));
    y += 0.2;
  }
  parts.push(
    part(box(0.05, 0.05, 0.05), [0.08, y + 0.04, 0], 0xd4a017, 0),
    part(box(0.05, 0.05, 0.05), [-0.08, y + 0.04, 0], 0xd4a017, 0),
  );
  return merged(parts);
}

function pagodaGeometry(): THREE.BufferGeometry {
  const parts = [part(box(0.4, 0.06, 0.4), [0, 0.03, 0], 0x9a9488, 0)];
  let y = 0.06;
  for (let i = 0; i < 5; i++) {
    const w = 0.22 - i * 0.025;
    parts.push(
      part(box(w, 0.12, w), [0, y + 0.06, 0], 0x7a3b22, 0),
      part(roof(w * 1.35, 0.07), [0, y + 0.15, 0], ROOF, 0),
    );
    y += 0.17;
  }
  parts.push(part(cyl(0.012, 0.012, 0.3, 6), [0, y + 0.15, 0], 0xb08d57, 0));
  return merged(parts);
}

function latticeTowerGeometry(
  levels: number,
  a: number,
  b: number,
  height: number,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const step = height / levels;
  for (let i = 0; i < levels; i++) {
    const r0 = 0.32 * (1 - i / levels) + 0.03,
      r1 = 0.32 * (1 - (i + 1) / levels) + 0.03;
    parts.push(
      part(
        new THREE.CylinderGeometry(r1, r0, step, 4, 1, true).rotateY(
          Math.PI / 4,
        ),
        [0, step * (i + 0.5), 0],
        i % 2 ? a : b,
        0,
      ),
    );
  }
  parts.push(part(box(0.3, 0.06, 0.3), [0, height * 0.42, 0], 0xdedede, 0));
  parts.push(
    part(
      cyl(0.008, 0.012, height * 0.25, 6),
      [0, height * 1.12, 0],
      0xdedede,
      0,
    ),
  );
  return merged(parts);
}

function skytreeGeometry(): THREE.BufferGeometry {
  return merged([
    part(cyl(0.06, 0.2, 2.6, 12), [0, 1.3, 0], 0xe8eef4, 0),
    part(cyl(0.16, 0.16, 0.12, 16), [0, 1.75, 0], 0xb9c9d6, 0),
    part(cyl(0.11, 0.11, 0.08, 16), [0, 2.3, 0], 0xb9c9d6, 0),
    part(cyl(0.01, 0.03, 0.6, 6), [0, 2.9, 0], 0xdedede, 0),
  ]);
}

function toriiGeometry(): THREE.BufferGeometry {
  const red = 0xc8341f;
  return merged([
    part(cyl(0.035, 0.04, 0.7, 10), [-0.22, 0.35, 0], red, 0),
    part(cyl(0.035, 0.04, 0.7, 10), [0.22, 0.35, 0], red, 0),
    part(box(0.62, 0.05, 0.08), [0, 0.6, 0], red, 0),
    part(box(0.74, 0.05, 0.1), [0, 0.72, 0], 0x1c1c1c, 0),
  ]);
}

function hallGeometry(gold = false): THREE.BufferGeometry {
  const wall = gold ? 0xd8b23a : 0x6b4a2e;
  const parts = [
    part(box(1.1, 0.06, 0.8), [0, 0.03, 0], 0x9a9488, 0),
    part(box(0.9, 0.3, 0.6), [0, 0.21, 0], wall, 0),
    part(roof(0.78, 0.26), [0, 0.48, 0], gold ? 0x3a3326 : ROOF, 0),
  ];
  if (gold)
    parts.push(
      part(box(0.6, 0.2, 0.42), [0, 0.6, 0], wall, 0),
      part(roof(0.5, 0.18), [0, 0.79, 0], 0x3a3326, 0),
    );
  return merged(parts);
}

function clocktowerGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(0.6, 0.3, 0.4), [0, 0.15, 0], 0xf2efe6, 0),
    part(roof(0.48, 0.14), [0, 0.37, 0], 0x8a3a2a, 0),
    part(box(0.16, 0.26, 0.16), [0.1, 0.5, 0], 0xf2efe6, 0),
    part(roof(0.14, 0.14), [0.1, 0.7, 0], 0x8a3a2a, 0),
  ]);
}

function gardenGeometry(): THREE.BufferGeometry {
  const parts = [part(box(0.7, 0.02, 0.7), [0, 0.01, 0], 0x5f7f3a, 0)];
  for (let i = 0; i < 5; i++) {
    const a = i * 1.3,
      r = 0.18 + (i % 2) * 0.1;
    parts.push(
      part(
        cyl(0.015, 0.02, 0.12, 5),
        [Math.cos(a) * r, 0.06, Math.sin(a) * r],
        0x5a3d22,
        0,
      ),
    );
    parts.push(
      part(
        new THREE.ConeGeometry(0.09, 0.22, 7),
        [Math.cos(a) * r, 0.22, Math.sin(a) * r],
        0x2f6b34,
        0,
      ),
    );
  }
  return merged(parts);
}

function lighthouseGeometry(): THREE.BufferGeometry {
  return merged([
    part(cyl(0.06, 0.1, 0.7, 10), [0, 0.35, 0], 0xf4f4f0, 0),
    part(cyl(0.075, 0.075, 0.08, 10), [0, 0.74, 0], 0xffe8a0, 0),
    part(new THREE.ConeGeometry(0.08, 0.1, 10), [0, 0.83, 0], 0xb3271c, 0),
  ]);
}

function bridgeGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(1.0, 0.05, 0.14), [0, 0.18, 0], 0xb3271c, 0),
    part(box(0.05, 0.18, 0.05), [-0.4, 0.09, 0], 0x6b6b6b, 0),
    part(box(0.05, 0.18, 0.05), [0.4, 0.09, 0], 0x6b6b6b, 0),
    part(box(0.05, 0.18, 0.05), [0, 0.09, 0], 0x6b6b6b, 0),
  ]);
}

function museumGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(0.6, 0.22, 0.4), [0, 0.11, 0], 0xe6e2d8, 0),
    part(box(0.62, 0.03, 0.42), [0, 0.235, 0], 0x7a8a96, 0),
    part(box(0.2, 0.12, 0.02), [0, 0.06, 0.21], 0x5b7a8c, 0),
  ]);
}

function monumentGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(0.16, 0.04, 0.16), [0, 0.02, 0], 0x8a8478, 0),
    part(box(0.08, 0.26, 0.08), [0, 0.17, 0], 0xa79f90, 0),
  ]);
}

/** 観光資源の種類（landmarks.json の types と同じ順）→ 模型 */
const LANDMARK_SHAPES: (() => THREE.BufferGeometry)[] = [
  () => castleGeometry(3),
  toriiGeometry,
  () => hallGeometry(false),
  () => latticeTowerGeometry(4, 0xd8431f, 0xf2f2f2, 1.1),
  museumGeometry,
  gardenGeometry,
  () => hallGeometry(false),
  lighthouseGeometry,
  bridgeGeometry,
  monumentGeometry,
];

// [名前, 経度, 緯度, 形, 大きさ]
const LANDMARKS: [
  string,
  number,
  number,
  () => THREE.BufferGeometry,
  number,
][] = [
  [
    "東京タワー",
    139.7454,
    35.6586,
    () => latticeTowerGeometry(6, 0xd8431f, 0xf2f2f2, 1.6),
    1,
  ],
  ["東京スカイツリー", 139.8107, 35.7101, skytreeGeometry, 1],
  [
    "通天閣",
    135.5063,
    34.6525,
    () => latticeTowerGeometry(4, 0x9a9a9a, 0xbababa, 1.0),
    1,
  ],
  [
    "大阪城",
    135.5259,
    34.6873,
    () => castleGeometry(5, 0xf2efe6, 0x3f7a6a),
    1.3,
  ],
  ["姫路城", 134.6939, 34.8394, () => castleGeometry(5), 1.3],
  [
    "名古屋城",
    136.8994,
    35.1856,
    () => castleGeometry(5, 0xf2efe6, 0x3f7a6a),
    1.2,
  ],
  ["熊本城", 130.7058, 32.8061, () => castleGeometry(4, 0x2a2a2a), 1.1],
  ["松本城", 137.9689, 36.2386, () => castleGeometry(5, 0x2a2a2a), 1],
  ["首里城", 127.7195, 26.217, () => hallGeometry(false), 1],
  ["東寺五重塔", 135.7477, 34.9805, pagodaGeometry, 1],
  ["法隆寺", 135.7344, 34.6143, pagodaGeometry, 0.9],
  ["厳島神社 大鳥居", 132.3196, 34.2959, toriiGeometry, 1],
  ["金閣寺", 135.7292, 35.0394, () => hallGeometry(true), 0.8],
  ["東大寺大仏殿", 135.8398, 34.689, () => hallGeometry(false), 1.4],
  ["札幌時計台", 141.3536, 43.0626, clocktowerGeometry, 0.8],
];


// ---------- 源平・戦国の社寺・城・館・町家（src/era-sites.ts の種類と同じ名前） ----------
const VERMILION = 0xc8341f;
const BARK = 0x5b3f2c; // 檜皮葺
const WOOD = 0x6b4a2e;
const PLASTER = 0xf2efe6;
const EARTH = 0x8a7454;
const STONE = 0x8b8577;
const WATER = 0x3f5f6f;

/** 切妻屋根（棟が x 方向）。2枚の板を傾けて作る */
function gable(len: number, depth: number, rise: number, y: number, color: number, z = 0): THREE.BufferGeometry[] {
  const half = depth / 2;
  const slope = Math.hypot(half, rise);
  const ang = Math.atan2(rise, half);
  return [
    part(box(len, 0.025, slope + 0.04), [0, y + rise / 2, z + half / 2], color, 0, 0, [ang, 0, 0]),
    part(box(len, 0.025, slope + 0.04), [0, y + rise / 2, z - half / 2], color, 0, 0, [-ang, 0, 0]),
  ];
}

function shrineGeometry(): THREE.BufferGeometry {
  return merged([
    toriiGeometry().translate(0, 0, 0.62),
    part(box(0.7, 0.05, 0.6), [0, 0.025, -0.05], STONE, 0),
    part(box(0.44, 0.22, 0.34), [0, 0.16, -0.08], PLASTER, 0),
    ...[-0.2, 0.2].map((x) => part(cyl(0.02, 0.02, 0.22, 6), [x, 0.16, 0.1], VERMILION, 0)),
    ...gable(0.6, 0.48, 0.16, 0.27, BARK, -0.08),
    part(box(0.03, 0.08, 0.03), [0.2, 0.47, -0.08], 0xd4a017, 0, 0, [0, 0, 0.5]),
    part(box(0.03, 0.08, 0.03), [-0.2, 0.47, -0.08], 0xd4a017, 0, 0, [0, 0, -0.5]),
  ]);
}

/** 出雲大社：高い九本柱の上の本殿と、長い引橋（階段） */
function taishaGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-0.16, 0, 0.16]) for (const z of [-0.16, 0, 0.16]) parts.push(part(cyl(0.03, 0.035, 1.2, 8), [x, 0.6, z], WOOD, 0));
  parts.push(
    part(box(0.46, 0.04, 0.46), [0, 1.2, 0], WOOD, 0),
    part(box(0.36, 0.24, 0.36), [0, 1.34, 0], PLASTER, 0),
    ...gable(0.5, 0.5, 0.22, 1.46, BARK),
    part(box(0.12, 0.02, 1.5), [0, 0.6, 0.85], WOOD, 0, 0, [-0.68, 0, 0]),
  );
  return merged(parts);
}

/** 厳島：海に立つ朱の大鳥居と、回廊でつながる社殿 */
function itsukushimaGeometry(): THREE.BufferGeometry {
  return merged([
    toriiGeometry().scale(1.4, 1.4, 1.4).translate(0, 0, 1.0),
    part(box(1.2, 0.04, 0.14), [0, 0.06, 0.1], VERMILION, 0),
    part(box(0.14, 0.04, 0.7), [-0.55, 0.06, -0.2], VERMILION, 0),
    part(box(0.14, 0.04, 0.7), [0.55, 0.06, -0.2], VERMILION, 0),
    part(box(0.5, 0.2, 0.3), [0, 0.18, -0.35], PLASTER, 0),
    ...gable(0.7, 0.44, 0.16, 0.28, BARK, -0.35),
  ]);
}

function templeGeometry(): THREE.BufferGeometry {
  return merged([
    hallGeometry(false),
    part(box(0.34, 0.16, 0.14), [0, 0.08, 0.62], WOOD, 0),
    part(roof(0.3, 0.12), [0, 0.22, 0.62], ROOF, 0),
  ]);
}

function daibutsudenGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(1.3, 0.08, 1.0), [0, 0.04, 0], STONE, 0),
    part(box(1.1, 0.42, 0.8), [0, 0.29, 0], WOOD, 0),
    part(roof(0.95, 0.2), [0, 0.6, 0], ROOF, 0),
    part(box(0.78, 0.22, 0.56), [0, 0.76, 0], WOOD, 0),
    part(roof(0.72, 0.32), [0, 1.03, 0], ROOF, 0),
    part(box(0.05, 0.08, 0.05), [0.12, 1.2, 0], 0xd4a017, 0),
    part(box(0.05, 0.08, 0.05), [-0.12, 1.2, 0], 0xd4a017, 0),
  ]);
}

/** 露座の大仏（青銅） */
function daibutsuGeometry(): THREE.BufferGeometry {
  const bronze = 0x5f7a66;
  return merged([
    part(cyl(0.34, 0.38, 0.12, 12), [0, 0.06, 0], STONE, 0),
    part(cyl(0.2, 0.32, 0.4, 12), [0, 0.32, 0], bronze, 0),
    part(new THREE.SphereGeometry(0.13, 12, 8), [0, 0.62, 0], bronze, 0),
    part(new THREE.SphereGeometry(0.06, 8, 6), [0, 0.74, 0], bronze, 0),
    part(box(0.5, 0.1, 0.24), [0, 0.18, 0.08], bronze, 0),
  ]);
}

/** 鳳凰堂：中堂と左右の翼廊、前の池 */
function hoodoGeometry(): THREE.BufferGeometry {
  const red = 0xb8442a;
  return merged([
    part(box(1.6, 0.01, 1.0), [0, 0.005, 0.2], WATER, 0),
    part(box(0.38, 0.24, 0.3), [0, 0.14, 0], red, 0),
    part(roof(0.38, 0.2), [0, 0.36, 0], ROOF, 0),
    ...[-1, 1].flatMap((sx) => [
      part(box(0.42, 0.12, 0.1), [sx * 0.38, 0.1, 0], red, 0),
      part(box(0.46, 0.02, 0.14), [sx * 0.38, 0.17, 0], ROOF, 0),
      part(box(0.12, 0.22, 0.12), [sx * 0.62, 0.13, 0], red, 0),
      part(roof(0.12, 0.1), [sx * 0.62, 0.29, 0], ROOF, 0),
    ]),
    part(box(0.04, 0.06, 0.02), [0.09, 0.47, 0], 0xd4a017, 0),
    part(box(0.04, 0.06, 0.02), [-0.09, 0.47, 0], 0xd4a017, 0),
  ]);
}

function sanjusangendoGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(1.9, 0.05, 0.45), [0, 0.025, 0], STONE, 0),
    part(box(1.8, 0.2, 0.32), [0, 0.15, 0], 0x9a3b2a, 0),
    ...gable(1.9, 0.46, 0.14, 0.25, ROOF),
  ]);
}

/** 武家の館：堀と土塁で囲み、主屋・門・櫓 */
function yakataGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, z, w, d] of [[0, 0.62, 1.34, 0.1], [0, -0.62, 1.34, 0.1], [0.62, 0, 0.1, 1.34], [-0.62, 0, 0.1, 1.34]] as const) {
    parts.push(part(box(w + 0.16, 0.01, d + 0.16), [x * 1.12, 0.005, z * 1.12], WATER, 0));
    parts.push(part(box(w, 0.1, d), [x, 0.05, z], EARTH, 0));
  }
  parts.push(
    part(box(0.56, 0.18, 0.36), [0, 0.09, -0.12], 0x7a5a3a, 0),
    ...gable(0.66, 0.5, 0.16, 0.18, BARK, -0.12),
    part(box(0.26, 0.12, 0.2), [0.3, 0.06, 0.25], 0x7a5a3a, 0),
    ...gable(0.32, 0.28, 0.1, 0.12, BARK, 0.25).map((g) => g.translate(0.3, 0, 0)),
    part(box(0.22, 0.14, 0.12), [0, 0.07, 0.62], WOOD, 0),
    part(roof(0.2, 0.1), [0, 0.19, 0.62], BARK, 0),
  );
  for (const [x, z] of [[-0.55, -0.55]]) {
    for (const dx of [-0.05, 0.05]) for (const dz of [-0.05, 0.05]) parts.push(part(box(0.015, 0.3, 0.015), [x + dx, 0.15, z + dz], WOOD, 0));
    parts.push(part(box(0.15, 0.04, 0.15), [x, 0.3, z], WOOD, 0), part(roof(0.13, 0.1), [x, 0.37, z], BARK, 0));
  }
  return merged(parts);
}

/** 寝殿造：白砂の庭、寝殿と対屋、渡殿、池 */
function goshoGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(1.4, 0.01, 1.1), [0, 0.005, 0], 0xd9d3c4, 0),
    part(box(0.9, 0.012, 0.36), [0, 0.008, 0.36], WATER, 0),
    part(box(0.62, 0.16, 0.34), [0, 0.09, -0.22], 0x8a5a3a, 0),
    ...gable(0.72, 0.48, 0.16, 0.17, BARK, -0.22),
    ...[-1, 1].flatMap((sx) => [
      part(box(0.3, 0.13, 0.24), [sx * 0.56, 0.075, -0.12], 0x8a5a3a, 0),
      ...gable(0.36, 0.34, 0.11, 0.14, BARK, -0.12).map((g) => g.translate(sx * 0.56, 0, 0)),
      part(box(0.18, 0.04, 0.06), [sx * 0.37, 0.06, -0.16], WOOD, 0),
    ]),
  ]);
}

/** 山城：削った山に柵と櫓 */
function yamajiroGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    part(new THREE.ConeGeometry(0.85, 0.5, 9), [0, 0.25, 0], 0x5d6b3a, 0),
    part(cyl(0.34, 0.4, 0.06, 9), [0, 0.47, 0], EARTH, 0),
    part(box(0.26, 0.16, 0.22), [0, 0.58, 0], WOOD, 0),
    part(roof(0.24, 0.12), [0, 0.72, 0], BARK, 0),
    part(box(0.14, 0.1, 0.14), [0.22, 0.55, 0.16], WOOD, 0),
    part(roof(0.13, 0.08), [0.22, 0.64, 0.16], BARK, 0),
  ];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    parts.push(part(box(0.02, 0.08, 0.02), [Math.cos(a) * 0.36, 0.53, Math.sin(a) * 0.36], WOOD, 0));
  }
  return merged(parts);
}

/** 南蛮寺：三階建ての和風の会堂に十字架 */
function nanbanjiGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(0.44, 0.18, 0.36), [0, 0.09, 0], PLASTER, 0),
    part(roof(0.4, 0.1), [0, 0.23, 0], ROOF, 0),
    part(box(0.32, 0.14, 0.26), [0, 0.33, 0], PLASTER, 0),
    part(roof(0.3, 0.09), [0, 0.45, 0], ROOF, 0),
    part(box(0.2, 0.11, 0.16), [0, 0.53, 0], PLASTER, 0),
    part(roof(0.19, 0.08), [0, 0.63, 0], ROOF, 0),
    part(box(0.015, 0.16, 0.015), [0, 0.74, 0], 0xd4a017, 0),
    part(box(0.08, 0.015, 0.015), [0, 0.77, 0], 0xd4a017, 0),
  ]);
}

function shuriGeometry(): THREE.BufferGeometry {
  return merged([
    part(box(1.3, 0.12, 1.0), [0, 0.06, 0], 0xb8a88a, 0),
    part(box(0.8, 0.28, 0.44), [0, 0.26, -0.1], VERMILION, 0),
    part(roof(0.7, 0.24), [0, 0.52, -0.1], 0xa8442a, 0),
    part(box(0.24, 0.14, 0.12), [0, 0.19, 0.42], VERMILION, 0),
    part(roof(0.22, 0.1), [0, 0.31, 0.42], 0xa8442a, 0),
  ]);
}

const ERA_SHAPES: Record<EraSiteKind, () => THREE.BufferGeometry> = {
  jinja: shrineGeometry,
  taisha: taishaGeometry,
  itsukushima: itsukushimaGeometry,
  tera: templeGeometry,
  pagoda: pagodaGeometry,
  daibutsuden: daibutsudenGeometry,
  daibutsu: daibutsuGeometry,
  konjikido: () => hallGeometry(true),
  hoodo: hoodoGeometry,
  sanjusangendo: sanjusangendoGeometry,
  yakata: yakataGeometry,
  gosho: goshoGeometry,
  yamajiro: yamajiroGeometry,
  tenshu: () => castleGeometry(5),
  nanbanji: nanbanjiGeometry,
  shuri: shuriGeometry,
};

/** 町家（高さ1）。日本は板葺・土壁、欧州は漆喰と赤瓦。色の濃淡は兵と同じく instanceColor で付ける */
function houseGeometry(style: "machiya" | "europe"): THREE.BufferGeometry {
  const wall = style === "machiya" ? 0xb9a27c : 0xe8dcc0;
  const roofColor = style === "machiya" ? 0x4a4038 : 0xa0472a;
  return merged([
    part(box(1, 0.55, 0.7), [0, 0.275, 0], wall, 0),
    ...gable(1.08, 0.82, style === "machiya" ? 0.3 : 0.45, 0.55, roofColor),
    ...(style === "machiya" ? [part(box(1.02, 0.08, 0.04), [0, 0.3, 0.37], 0x3a3028, 0)] : []),
  ]);
}

/** ビルの外壁（窓の格子）と、夜に灯る窓の明かり */
function windowTextures(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const make = (lit: boolean): THREE.CanvasTexture => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 128;
    const g = c.getContext("2d");
    if (g) {
      g.fillStyle = lit ? "#000" : "#cfcac0";
      g.fillRect(0, 0, 64, 128);
      for (let y = 6; y < 124; y += 10) {
        for (let x = 5; x < 60; x += 9) {
          const on = hash(x * 31 + y) > 0.45;
          g.fillStyle = lit ? (on ? "#ffd58a" : "#000") : "#4a5560";
          g.fillRect(x, y, 6, 6);
        }
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return [make(false), make(true)];
}

function buildingGeometry(): THREE.BufferGeometry {
  return merged([part(box(1, 1, 1), [0, 0.5, 0], 0xffffff, 0)]);
}

function unitMaterial(time: { value: number }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.05,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float aTint;\nattribute float aPart;\nattribute float aWalk;\nuniform float uTime;",
      )
      .replace(
        "#include <color_vertex>",
        `vColor = vec4(1.0);
         vColor.rgb *= color.rgb;
         #ifdef USE_INSTANCING_COLOR
         vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aTint);
         #endif`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = vec3(position);
         float ph = instanceMatrix[3].x * 37.0 + instanceMatrix[3].z * 53.0;
         float sw = sin(uTime * 10.0 + ph);
         if (abs(aPart) > 0.5) {
           float ang = sw * 0.6 * aPart * aWalk;
           float yy = transformed.y - 0.42;
           float zz = transformed.z;
           transformed.y = 0.42 + yy * cos(ang) - zz * sin(ang);
           transformed.z = yy * sin(ang) + zz * cos(ang);
         }
         transformed.y += aWalk * abs(sw) * 0.05 + (1.0 - aWalk) * sin(uTime * 1.7 + ph) * 0.01;`,
      );
  };
  return material;
}

class Units {
  readonly mesh: THREE.InstancedMesh;
  readonly walk: THREE.InstancedBufferAttribute;
  /** 各インスタンスの持ち主（兵の旗指物の家紋を選ぶのに使う） */
  readonly owners: Int32Array;
  count = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    capacity: number,
  ) {
    this.walk = new THREE.InstancedBufferAttribute(
      new Float32Array(capacity),
      1,
    );
    this.owners = new Int32Array(capacity);
    geometry.setAttribute("aWalk", this.walk);
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  begin(): void {
    this.count = 0;
  }

  set(
    i: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number,
    pitch = 0,
    roll = 0,
  ): void {
    this.e.set(pitch, yaw, roll, "YXZ");
    this.q.setFromEuler(this.e);
    this.m.compose(
      this.v.set(x, y, z),
      this.q,
      this.s.set(scale, scale, scale),
    );
    this.mesh.setMatrixAt(i, this.m);
  }

  push(
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number,
    color: string,
    walking: number,
    owner = 0,
  ): number {
    if (this.count >= this.mesh.instanceMatrix.count) return -1;
    const i = this.count++;
    this.owners[i] = owner;
    this.set(i, x, y, z, yaw, scale);
    this.mesh.setColorAt(i, this.c.set(color));
    this.walk.setX(i, walking);
    return i;
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.walk.needsUpdate = true;
  }
}

// ---------- パーティクル（炎・火花・煙） ----------
class Particles {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly max: Float32Array;
  private readonly grow: Float32Array;
  private readonly base: Float32Array;
  private readonly fade: Float32Array;
  private readonly gravity: number;
  private readonly drag: number;
  private next = 0;
  private dirty = false;
  active = 0;

  constructor(
    capacity: number,
    additive: boolean,
    gravity: number,
    drag: number,
  ) {
    this.gravity = gravity;
    this.drag = drag;
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.max = new Float32Array(capacity);
    this.grow = new Float32Array(capacity);
    this.base = new Float32Array(capacity);
    this.fade = new Float32Array(capacity * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute(
      "color",
      new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute(
      "size",
      new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute(
      "alpha",
      new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage),
    );
    const material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color;
        varying float vA; varying vec3 vC; uniform float uScale;
        void main(){
          vA = alpha; vC = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vA; varying vec3 vC;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, ${additive ? "0.0" : "0.15"}, d) * vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vC, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
  }

  setScale(value: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value =
      value;
  }

  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
    grow: number,
    r: number,
    g: number,
    b: number,
    r2 = r,
    g2 = g,
    b2 = b,
  ): void {
    const cap = this.life.length;
    const i = this.next;
    this.next = (this.next + 1) % cap;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set([r, g, b], i * 3);
    this.fade.set([r2, g2, b2], i * 3);
    this.base[i] = size;
    this.size[i] = size;
    this.grow[i] = grow;
    this.life[i] = life;
    this.max[i] = life;
    this.alpha[i] = 1;
    this.dirty = true;
  }

  update(dt: number): void {
    if (this.active === 0 && !this.dirty) return;
    this.dirty = false;
    let active = 0;
    const damp = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.life.length; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      active++;
      const k = i * 3;
      this.vel[k] *= damp;
      this.vel[k + 2] *= damp;
      this.vel[k + 1] = this.vel[k + 1] * damp - this.gravity * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(
        LAND_H,
        this.pos[k + 1] + this.vel[k + 1] * dt,
      );
      this.pos[k + 2] += this.vel[k + 2] * dt;
      const t = 1 - this.life[i] / this.max[i];
      this.size[i] = this.base[i] * (1 + this.grow[i] * t);
      this.alpha[i] = t < 0.1 ? t * 10 : 1 - (t - 0.1) / 0.9;
      const mix = Math.min(1, t * 1.6);
      // 色は開始色→終了色へ（炎は黄→赤）
      this.col[k] += (this.fade[k] - this.col[k]) * mix * dt * 6;
      this.col[k + 1] += (this.fade[k + 1] - this.col[k + 1]) * mix * dt * 6;
      this.col[k + 2] += (this.fade[k + 2] - this.col[k + 2]) * mix * dt * 6;
    }
    this.active = active;
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = true;
    a.color.needsUpdate = true;
    a.size.needsUpdate = true;
    a.alpha.needsUpdate = true;
  }
}

interface Shell {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  t: number;
  dur: number;
  h: number;
  big: boolean;
}
interface Stack {
  x: number;
  z: number;
  owner: number;
  troops: number;
  town: number;
}
interface March {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  cx: number;
  cz: number;
  len: number;
  n: number;
  sea: boolean;
  color: string;
  owner: number;
}

/** 地上戦：攻め手が前進しながら撃ち、守り手が応射し、倒れた兵はその場に伏せる */
const SKIRMISH_SECONDS = 3.4;
interface Skirmish {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  start: number;
  dur: number;
  won: boolean;
  atk: string;
  def: string;
  atkOwner: number;
  defOwner: number;
  nA: number;
  nD: number;
  tanks: number;
  /** 各兵が倒れた時刻（倒れていなければ Infinity）と、戦車の最後の発砲時刻 */
  downA: number[];
  downD: number[];
  shotT: number[];
}

const SEA_COLOR = new THREE.Color(0x0b1f2c);
const FOG_COLOR = new THREE.Color(0x0a1218);

export class War3D {
  private readonly el: HTMLElement;
  private readonly callbacks: MapCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 900);
  private readonly controls: MapControls;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly clock = new THREE.Clock();
  private readonly time = { value: 0 };
  private readonly sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
  private readonly flash = new THREE.PointLight(0xffa040, 0, 0, 1.6);
  private readonly sky = new THREE.HemisphereLight(0xb8cce0, 0x2a2014, 1.1);
  /** 月送りの夜→朝の演出が始まった時刻（-1 なら昼のまま） */
  private cycleStart = -1;
  private readonly tip = document.createElement("div");
  private readonly countersEl = document.createElement("div");
  private readonly lineMaterials: LineMaterial[] = [];

  // 地形
  private land!: THREE.Mesh;
  private landColors!: THREE.BufferAttribute;
  private landSel!: THREE.BufferAttribute;
  private townStart: number[] = [];
  private townCount: number[] = [];
  private townRings: number[][][] = [];
  private townBox: number[][] = [];
  private grid = new Map<number, number[]>();
  private townTopo!: Topology<{ raw: GeometryCollection }>;
  private townLines!: THREE.LineSegments;
  private ownerBorders: LineSegments2 | null = null;
  private frontBorders: LineSegments2 | null = null;
  private routeLines: LineSegments2[] = [];
  /** 国名：勢力の番号 → 置いた文字。key は名前と領土（変わったら置き直す） */
  private labels = new Map<number, { key: string; parts: LabelPart[] }>();
  /** 町の海岸・境界が通るマス（地続きの判定用） */
  private townNear: number[][] = [];
  private labelText: string[] = [];
  private readonly world = new THREE.Group();
  private theater: Theater | null = null;
  private unitBase = 0.045;
  private clouds: THREE.Sprite[] = [];
  private ocean!: THREE.Mesh;

  // 部隊
  private readonly soldiers: Units;
  private readonly tanks: Units;
  private readonly ships: Units;
  private readonly planes: Units;
  private readonly warships: Units;
  private readonly bombers: Units;
  private readonly trains: Units;
  private readonly cars: Units;
  private readonly airliners: Units;
  private medieval = false;
  /** 交通：鉄道・高速道路の折れ線（ワールド座標、累積距離つき） */
  private routePaths: {
    kind: string;
    pts: [number, number][];
    cum: number[];
  }[] = [];
  /** 爆撃隊の出撃 */
  private sorties: {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
    start: number;
    dur: number;
    dropped: boolean;
  }[] = [];
  /** 艦砲射撃中の艦隊 */
  private fleets: {
    x: number;
    z: number;
    tx: number;
    tz: number;
    yaw: number;
    until: number;
    nextShot: number;
  }[] = [];
  /** 燃えている町 → 鎮火する時刻 */
  private burning = new Map<number, number>();
  private readonly escorts: [number, number, number][] = [];
  /** 欧州・世界の都市（街並みの位置と人口） */
  private cities: [number, number, number, string][] = [];
  /** 全国の名所（種類ごとのインスタンス描画） */
  private sites: { mesh: THREE.InstancedMesh; items: [number, number][] }[] =
    [];
  /** 名所の模型（日本の戦域だけ） */
  private landmarks: {
    mesh: THREE.Mesh;
    x: number;
    z: number;
    scale: number;
  }[] = [];
  private readonly buildings: Units;
  private readonly flags: THREE.InstancedMesh;
  /** 町家（中世・近世の町並み） */
  private readonly houses: Record<"machiya" | "europe", Units>;
  private townStyle: "machiya" | "europe" | null = null;
  /** 源平・戦国の社寺・城（日付で ある・焼け跡・ない が変わる） */
  private eraSites: { mesh: THREE.InstancedMesh; items: EraSite[] }[] = [];
  /** 兵ひとりひとりの旗指物（竿と旗）。兵の行列に重ねて描く */
  private readonly bannerPoles: THREE.InstancedMesh;
  private readonly bannerFlags: THREE.InstancedMesh;
  private readonly bannerCells = new THREE.InstancedBufferAttribute(new Float32Array(2400 * 2), 2);
  /** 勢力ごとの旗指物：0=自分の家紋 1=源氏の白旗 2=平家の赤旗 */
  private bannerSide: number[] = [];
  private readonly bm = new THREE.Matrix4();
  private readonly poles: Units;
  private readonly bigFlag: THREE.Mesh;
  private readonly bigFlagCanvas = document.createElement("canvas");
  private readonly bigFlagTexture: THREE.CanvasTexture;
  private stacks: Stack[] = [];
  private marches: March[] = [];
  private skirmishes: Skirmish[] = [];
  private garrisonCount = 0;
  private tankCount = 0;
  private arrows = new THREE.Group();
  private counters: { el: HTMLElement; stack: Stack }[] = [];
  private unitsVisible = true;
  private unitScale = 1;
  private layoutScale = 0;

  // 演出
  private readonly fire = new Particles(2600, true, 0, 1.6);
  private readonly sparks = new Particles(1600, true, 3.2, 0.6);
  private readonly smoke = new Particles(1800, false, -0.02, 0.9);
  private readonly rings: THREE.Mesh[] = [];
  private shells: Shell[] = [];
  private queue: { at: number; run: () => void }[] = [];
  private shake = 0;
  private flashLevel = 0;
  private townAnim = new Map<
    number,
    { from: THREE.Color; to: THREE.Color; start: number }
  >();

  // 状態
  private snap: MapSnapshot | null = null;
  private owners = new Int32Array(0);
  private selectedTown = -1;
  private hoverTown = -1;
  private tileMode: TileMode = "std";
  private troopKey = "";
  private orderKey = "";
  private fly: { target: THREE.Vector3; dist: number; t: number } | null = null;
  private bounds = new THREE.Box3();
  private frameMs = 16;
  private frameDt = 0.016;
  private slowFrames = 0;
  private lowQuality = false;
  private camKey = "";
  private lastHover = 0;
  private flagLabel = "";
  private readonly atlasCanvas = document.createElement("canvas");
  private readonly atlasTexture = new THREE.CanvasTexture(this.atlasCanvas);
  private readonly flagCells = new THREE.InstancedBufferAttribute(
    new Float32Array(FLAG_CAP * 2),
    2,
  );
  private flagUrls: (string | null)[] = [];
  private readonly flagDrawn = new Set<number>();
  private atlasVersion = 0;

  constructor(elementId: string, callbacks: MapCallbacks) {
    const el = document.getElementById(elementId);
    if (!el) throw new Error(`#${elementId} が見つかりません`);
    this.el = el;
    this.callbacks = callbacks;
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = "war3d-canvas";
    el.append(this.renderer.domElement);
    this.tip.className = "war3d-tip hidden";
    this.countersEl.className = "war3d-counters";
    el.append(this.countersEl, this.tip);

    this.scene.background = FOG_COLOR;
    this.scene.fog = new THREE.Fog(FOG_COLOR, 60, 200);
    this.scene.add(this.sky);
    this.sun.position.set(-20, 40, 18);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.002;
    this.scene.add(this.sun, this.sun.target, this.flash);

    this.camera.position.set(0, 60, 40);
    this.controls = new MapControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 0.7;
    this.controls.maxDistance = 150;
    this.controls.maxPolarAngle = 1.18;
    this.controls.zoomToCursor = true;
    this.controls.zoomSpeed = 1.4;
    this.controls.addEventListener("start", () => {
      this.fly = null;
    });

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(256, 256),
      0.75,
      0.55,
      0.78,
    );
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.soldiers = new Units(soldierGeometry(), unitMaterial(this.time), 2400);
    this.tanks = new Units(tankGeometry(), unitMaterial(this.time), 260);
    this.ships = new Units(shipGeometry(), unitMaterial(this.time), 80);
    this.planes = new Units(planeGeometry(), unitMaterial(this.time), 40);
    this.warships = new Units(
      battleshipGeometry(),
      unitMaterial(this.time),
      60,
    );
    this.bombers = new Units(bomberGeometry(), unitMaterial(this.time), 90);
    this.trains = new Units(trainCarGeometry(), unitMaterial(this.time), 900);
    this.cars = new Units(carGeometry(), unitMaterial(this.time), 400);
    this.airliners = new Units(planeGeometry(), unitMaterial(this.time), 40);
    const [facade, lights] = windowTextures();
    const buildingMaterial = new THREE.MeshStandardMaterial({
      map: facade,
      roughness: 0.75,
      emissive: 0xffd08a,
      emissiveMap: lights,
      emissiveIntensity: 0,
    });
    this.buildings = new Units(
      new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      buildingMaterial,
      9000,
    );
    const houseMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    this.houses = {
      machiya: new Units(houseGeometry("machiya"), houseMaterial, 9000),
      europe: new Units(houseGeometry("europe"), houseMaterial, 9000),
    };
    this.poles = new Units(
      buildingGeometry(),
      new THREE.MeshStandardMaterial({ color: 0x2c2a26 }),
      FLAG_CAP,
    );
    this.atlasCanvas.width = CELL_W * ATLAS_GRID;
    this.atlasCanvas.height = CELL_H * ATLAS_GRID;
    this.atlasTexture.colorSpace = THREE.SRGBColorSpace;
    this.atlasTexture.anisotropy = 4;
    this.flags = this.makeFlags();
    [this.bannerPoles, this.bannerFlags] = this.makeBanners();
    this.bigFlagCanvas.width = 256;
    this.bigFlagCanvas.height = 160;
    this.bigFlagTexture = new THREE.CanvasTexture(this.bigFlagCanvas);
    this.bigFlagTexture.colorSpace = THREE.SRGBColorSpace;
    this.bigFlag = this.makeBigFlag();
    this.scene.add(
      this.soldiers.mesh,
      this.tanks.mesh,
      this.ships.mesh,
      this.planes.mesh,
      this.warships.mesh,
      this.bombers.mesh,
      this.trains.mesh,
      this.cars.mesh,
      this.airliners.mesh,
      this.buildings.mesh,
      this.houses.machiya.mesh,
      this.houses.europe.mesh,
      this.poles.mesh,
      this.flags,
      this.bannerPoles,
      this.bannerFlags,
      this.bigFlag,
      this.arrows,
      this.fire.points,
      this.sparks.points,
      this.smoke.points,
    );
    for (let i = 0; i < 14; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: 0xffc070,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ring.visible = false;
      ring.renderOrder = 6;
      this.rings.push(ring);
      this.scene.add(ring);
    }
    this.makeOcean();
    this.buildClouds();
    this.scene.add(this.world);
    this.bindPointer();
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------- 構築 ----------
  private makeOcean(): void {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.time,
        uDeep: { value: SEA_COLOR.clone() },
        uShallow: { value: new THREE.Color(0x1d4a5e) },
        uFog: { value: FOG_COLOR.clone() },
        uFar: { value: 200 },
      },
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        varying vec3 vW; uniform float uTime; uniform vec3 uDeep, uShallow, uFog; uniform float uFar;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec2 p = vW.xz;
          float w = n(p*0.35 + uTime*0.04)*0.5 + n(p*1.3 - uTime*0.07)*0.3 + n(p*3.7 + vec2(uTime*0.11, 0.0))*0.2;
          vec3 col = mix(uDeep, uShallow, w*0.55);
          vec2 g = abs(fract(p/4.0) - 0.5);
          col += smoothstep(0.485, 0.5, max(g.x, g.y)) * 0.035;
          float sp = pow(n(p*6.0 + uTime*0.35) * n(p*3.5 - uTime*0.25), 14.0) * 1.2;
          col += vec3(0.6, 0.8, 1.0) * sp;
          float d = length(vW - cameraPosition);
          col = mix(col, uFog, smoothstep(uFar*0.35, uFar, d));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2),
      material,
    );
    this.ocean.position.y = -0.01;
    this.ocean.receiveShadow = false;
    this.scene.add(this.ocean);
  }

  private makeFlags(): THREE.InstancedMesh {
    const geometry = new THREE.PlaneGeometry(1.4, 0.9, 10, 4).translate(
      0.7,
      0,
      0,
    );
    geometry.setAttribute("aCell", this.flagCells);
    const material = new THREE.MeshStandardMaterial({
      map: this.atlasTexture,
      side: THREE.DoubleSide,
      roughness: 0.9,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>\nuniform float uTime;\nattribute vec2 aCell;`,
        )
        .replace(
          "#include <uv_vertex>",
          `#include <uv_vertex>\nvMapUv = uv / ${ATLAS_GRID}.0 + aCell;`,
        )
        .replace(
          "#include <begin_vertex>",
          `vec3 transformed = vec3(position);
           float ph = instanceMatrix[3].x * 11.0;
           transformed.z += sin(position.x * 5.0 - uTime * 6.0 + ph) * 0.12 * position.x;
           transformed.y -= position.x * 0.06;`,
        );
    };
    const flags = new THREE.InstancedMesh(geometry, material, FLAG_CAP);
    flags.count = 0;
    flags.frustumCulled = false;
    flags.castShadow = true;
    return flags;
  }

  /** 旗指物：背中の竿と横木、家紋の旗。形は兵の大きさ（高さ1）に合わせて作り、兵の行列をそのまま使う */
  private makeBanners(): [THREE.InstancedMesh, THREE.InstancedMesh] {
    const pole = merged([
      part(box(0.022, 0.95, 0.022), [0, 1.02, -0.16], 0x3a2a1a, 0),
      part(box(0.36, 0.018, 0.018), [0.17, 1.48, -0.16], 0x3a2a1a, 0),
    ]);
    const poles = new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), 2400);
    const cloth = new THREE.PlaneGeometry(0.34, 0.42, 6, 5).translate(0.181, 1.26, -0.16);
    cloth.setAttribute("aCell", this.bannerCells);
    const material = new THREE.MeshStandardMaterial({ map: this.atlasTexture, side: THREE.DoubleSide, roughness: 0.9 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nattribute vec2 aCell;")
        // 3:2 の旗の真ん中（家紋のところ）を縦長の旗に貼る
        .replace("#include <uv_vertex>", `#include <uv_vertex>\nvMapUv = vec2(0.19 + uv.x * 0.62, uv.y) / ${ATLAS_GRID}.0 + aCell;`)
        .replace(
          "#include <begin_vertex>",
          `vec3 transformed = vec3(position);
           float d = position.x - 0.011;
           float ph = instanceMatrix[3].x * 23.0 + instanceMatrix[3].z * 17.0;
           transformed.z += sin(d * 14.0 - uTime * 7.0 + ph) * 0.05 * d / 0.34;`,
        );
    };
    const flags = new THREE.InstancedMesh(cloth, material, 2400);
    for (const m of [poles, flags]) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    return [poles, flags];
  }

  /** 兵の行列を旗指物に写す（中世・近世だけ） */
  private syncBanners(): void {
    const n = this.medieval && this.soldiers.mesh.visible ? this.soldiers.count : 0;
    for (let i = 0; i < n; i++) {
      this.soldiers.mesh.getMatrixAt(i, this.bm);
      this.bannerPoles.setMatrixAt(i, this.bm);
      this.bannerFlags.setMatrixAt(i, this.bm);
      const o = this.soldiers.owners[i];
      const side = this.bannerSide[o] ?? 0;
      const cell = side === 1 ? 254 : side === 2 ? 255 : o % (ATLAS_GRID * ATLAS_GRID);
      this.bannerCells.setXY(i, (cell % ATLAS_GRID) / ATLAS_GRID, 1 - (Math.floor(cell / ATLAS_GRID) + 1) / ATLAS_GRID);
    }
    this.bannerPoles.count = this.bannerFlags.count = n;
    if (!n) return;
    this.bannerPoles.instanceMatrix.needsUpdate = true;
    this.bannerFlags.instanceMatrix.needsUpdate = true;
    this.bannerCells.needsUpdate = true;
  }

  /** 旗指物の色分け（源平の白旗・赤旗）。sides[勢力] = 0 自家の家紋 / 1 白旗 / 2 赤旗 */
  setBannerSides(sides: number[]): void {
    this.bannerSide = sides.slice();
  }

  private makeBigFlag(): THREE.Mesh {
    const geometry = new THREE.PlaneGeometry(1.6, 1, 16, 6).translate(
      0.8,
      0,
      0,
    );
    const material = new THREE.MeshStandardMaterial({
      map: this.bigFlagTexture,
      side: THREE.DoubleSide,
      roughness: 0.85,
      emissive: 0xffffff,
      emissiveMap: this.bigFlagTexture,
      emissiveIntensity: 0.25,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `vec3 transformed = vec3(position);
           transformed.z += sin(position.x * 4.0 - uTime * 5.0) * 0.14 * position.x;`,
        );
    };
    const flag = new THREE.Mesh(geometry, material);
    flag.castShadow = true;
    flag.visible = false;
    return flag;
  }

  /** 戦域を切り替える（地形・境界・ラベルを作り直し、部隊と演出は空にする） */
  async setTheater(theater: Theater): Promise<void> {
    const [towns, routes] = await Promise.all([
      typeof theater.topology === "string"
        ? fetchJson<Topology<{ raw: GeometryCollection }>>(theater.topology)
        : theater.topology,
      theater.routes
        ? fetchJson<{ routes: RouteData[] }>(theater.routes)
        : Promise.resolve({ routes: [] as RouteData[] }),
    ]);
    DEM = null;
    this.medieval = !!theater.medieval;
    this.townStyle = theater.townStyle ?? null;
    EXAG = theater.demExag ?? 5;
    MAX_EDGE = theater.unitBase * 2;
    this.cities = theater.cities
      ? (
          await fetchJson<{ cities: [number, number, number, string][] }>(
            theater.cities,
          )
        ).cities
      : [];
    if (theater.dem) {
      const [meta, bin] = await Promise.all([
        fetchJson<{
          bbox: number[];
          w: number;
          h: number;
          metersPerStep: number;
        }>(theater.dem),
        fetch(
          new URL(theater.dem.replace(/\.json$/, ".bin"), document.baseURI),
        ).then((r) => r.arrayBuffer()),
      ]);
      DEM = {
        bbox: meta.bbox,
        w: meta.w,
        h: meta.h,
        mps: meta.metersPerStep,
        data: new Uint8Array(bin),
      };
    }
    this.clearWorld();
    this.theater = theater;
    [LON0, LAT0] = theater.center;
    S = theater.scale;
    KX = Math.cos((LAT0 * Math.PI) / 180);
    this.unitBase = theater.unitBase;
    this.controls.maxDistance = theater.maxDistance;
    this.controls.minDistance = theater.unitBase * 16;

    this.townTopo = towns;
    const features = (
      feature(towns, towns.objects.raw) as unknown as {
        features: Feat<TownProps>[];
      }
    ).features;
    this.buildLand(features);

    const townBorder = mesh(
      towns,
      towns.objects.raw,
      (a, b) => a !== b,
    ) as unknown as Geo;
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        segmentsOf(linesOf(townBorder), LAND_H + 0.002),
        3,
      ),
    );
    this.townLines = new THREE.LineSegments(
      lineGeometry,
      new THREE.LineBasicMaterial({
        color: 0x0c0f0d,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    this.townLines.renderOrder = 2;
    this.world.add(this.townLines);

    const coast = mesh(
      towns,
      towns.objects.raw,
      (a, b) => a === b,
    ) as unknown as Geo;
    this.buildCliffs(linesOf(coast));
    this.addLine(
      fatLines(segmentsOf(linesOf(coast), LAND_H + 0.003), 0x9ed8ec, 1.6, 0.55),
    );
    const prefOf = (g: unknown): number =>
      (g as { properties: TownProps }).properties.pref;
    const prefBorder = mesh(
      towns,
      towns.objects.raw,
      (a, b) => a !== b && prefOf(a) !== prefOf(b),
    ) as unknown as Geo;
    this.addLine(
      fatLines(
        segmentsOf(linesOf(prefBorder), LAND_H + 0.004),
        0xefe2c0,
        1.3,
        0.5,
      ),
    );

    const kinds: Record<RouteData["kind"], [number, number]> = {
      highway: [0xd39845, 2.2],
      shinkansen: [0xf0d98a, 1.8],
      rail: [0x8fb3a0, 1.4],
      private: [0xc98a6b, 1.2],
    };
    this.routePaths = routes.routes
      .map((r) => {
        const pts = r.points.map(
          ([lon, lat]) => [px(lon), pz(lat)] as [number, number],
        );
        const cum = [0];
        for (let i = 1; i < pts.length; i++)
          cum.push(
            cum[i - 1] +
              Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]),
          );
        return { kind: r.kind, pts, cum };
      })
      .sort((a, b) => b.cum[b.cum.length - 1] - a.cum[a.cum.length - 1]); // 車両に上限があるので長い路線から走らせる
    for (const kind of Object.keys(kinds) as RouteData["kind"][]) {
      const lines = routes.routes
        .filter((r) => r.kind === kind)
        .map((r) => r.points as number[][]);
      if (!lines.length) continue;
      const line = fatLines(
        segmentsOf(lines, LAND_H + 0.006),
        kinds[kind][0],
        kinds[kind][1],
        0.85,
      );
      this.routeLines.push(line);
      this.addLine(line);
    }

    this.placeClouds();
    this.landmarks = [];
    if (theater.id === "japan") {
      const material = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.7,
      });
      for (const [name, lon, lat, make, scale] of LANDMARKS) {
        const mesh = new THREE.Mesh(make(), material);
        mesh.name = name;
        mesh.castShadow = true;
        this.world.add(mesh);
        this.landmarks.push({ mesh, x: px(lon), z: pz(lat), scale });
      }
    }
    this.resize();
    this.resetView(true);
  }

  private clearWorld(): void {
    this.world.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of [m.material].flat()) {
        if (!mat) continue;
        (mat as THREE.MeshBasicMaterial).map?.dispose();
        mat.dispose();
      }
    });
    this.world.clear();
    this.lineMaterials.length = 0;
    this.routeLines = [];
    this.labels.clear();
    this.townNear = [];
    this.ownerBorders = null;
    this.frontBorders = null;
    this.supplyLines = null;
    this.sites = [];
    this.townStart = [];
    this.townCount = [];
    this.townRings = [];
    this.townBox = [];
    this.grid = new Map();
    this.owners = new Int32Array(0);
    this.snap = null;
    this.selectedTown = -1;
    this.hoverTown = -1;
    this.troopKey = "";
    this.orderKey = "";
    this.stacks = [];
    this.marches = [];
    this.counters = [];
    this.countersEl.replaceChildren();
    for (const child of [...this.arrows.children]) {
      const m = child as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      this.arrows.remove(m);
    }
    this.queue = [];
    this.shells = [];
    this.sorties = [];
    this.fleets = [];
    this.burning.clear();
    this.townAnim.clear();
    this.layoutScale = 0;
  }

  private addLine(line: LineSegments2): void {
    this.lineMaterials.push(line.material);
    this.world.add(line);
  }

  private buildLand(features: Feat<TownProps>[]): void {
    const positions: number[] = [];
    const indices: number[] = [];
    let vertex = 0;
    const min = new THREE.Vector3(Infinity, 0, Infinity);
    const max = new THREE.Vector3(-Infinity, 0, -Infinity);
    for (const f of features) {
      const id = f.properties.id;
      this.townStart[id] = vertex;
      const rings: number[][] = [];
      const bbox = [Infinity, Infinity, -Infinity, -Infinity];
      // 町の中では同じ位置の頂点を共有する（細分化でできた頂点も含め、法線がなめらかになる）
      const local = new Map<string, number>();
      const vid = (x: number, z: number): number => {
        const key = `${Math.round(x * 2e4)},${Math.round(z * 2e4)}`;
        let i = local.get(key);
        if (i === undefined) {
          i = vertex++;
          local.set(key, i);
          positions.push(x, groundY(x, z), z);
          min.x = Math.min(min.x, x);
          min.z = Math.min(min.z, z);
          max.x = Math.max(max.x, x);
          max.z = Math.max(max.z, z);
        }
        return i;
      };
      // 起伏がある戦域では、いちばん長い辺の中点で割り続けて MAX_EDGE 以下にする（隣の三角形と同じ点で割れるので隙間ができない）
      const emit = (
        ax: number,
        az: number,
        bx: number,
        bz: number,
        cx: number,
        cz: number,
        depth: number,
      ): void => {
        const ab = Math.hypot(bx - ax, bz - az),
          bc = Math.hypot(cx - bx, cz - bz),
          ca = Math.hypot(ax - cx, az - cz);
        const longest = Math.max(ab, bc, ca);
        if (DEM && longest > MAX_EDGE && depth < 14) {
          if (longest === ab) {
            const mx = (ax + bx) / 2,
              mz = (az + bz) / 2;
            emit(ax, az, mx, mz, cx, cz, depth + 1);
            emit(mx, mz, bx, bz, cx, cz, depth + 1);
          } else if (longest === bc) {
            const mx = (bx + cx) / 2,
              mz = (bz + cz) / 2;
            emit(ax, az, bx, bz, mx, mz, depth + 1);
            emit(ax, az, mx, mz, cx, cz, depth + 1);
          } else {
            const mx = (cx + ax) / 2,
              mz = (cz + az) / 2;
            emit(ax, az, bx, bz, mx, mz, depth + 1);
            emit(mx, mz, bx, bz, cx, cz, depth + 1);
          }
          return;
        }
        // 上向き法線になるよう巻き順を揃える
        const a = vid(ax, az),
          b = vid(bx, bz),
          c = vid(cx, cz);
        if ((bx - ax) * (cz - az) - (bz - az) * (cx - ax) < 0)
          indices.push(a, b, c);
        else indices.push(a, c, b);
      };
      for (const poly of polysOf(f.geometry)) {
        const contours = poly.map((ring) => {
          const pts = ring.slice(
            0,
            ring.length > 1 &&
              ring[0][0] === ring[ring.length - 1][0] &&
              ring[0][1] === ring[ring.length - 1][1]
              ? -1
              : undefined,
          );
          const flat: number[] = [];
          for (const [lon, lat] of ring) {
            flat.push(lon, lat);
            bbox[0] = Math.min(bbox[0], lon);
            bbox[1] = Math.min(bbox[1], lat);
            bbox[2] = Math.max(bbox[2], lon);
            bbox[3] = Math.max(bbox[3], lat);
          }
          rings.push(flat);
          return pts.map(([lon, lat]) => new THREE.Vector2(px(lon), pz(lat)));
        });
        const outer = contours[0];
        if (!outer || outer.length < 3) continue;
        const holes = contours.slice(1).filter((h) => h.length >= 3);
        const tris = THREE.ShapeUtils.triangulateShape(outer, holes);
        const all = [outer, ...holes].flat();
        for (const [a, b, c] of tris)
          emit(all[a].x, all[a].y, all[b].x, all[b].y, all[c].x, all[c].y, 0);
      }
      this.townCount[id] = vertex - this.townStart[id];
      this.townRings[id] = rings;
      this.townBox[id] = bbox;
      for (
        let gx = Math.floor(bbox[0] / 0.2);
        gx <= Math.floor(bbox[2] / 0.2);
        gx++
      ) {
        for (
          let gy = Math.floor(bbox[1] / 0.2);
          gy <= Math.floor(bbox[3] / 0.2);
          gy++
        ) {
          const key = gx * 1000 + gy;
          const list = this.grid.get(key);
          if (list) list.push(id);
          else this.grid.set(key, [id]);
        }
      }
    }
    this.bounds.set(min, max);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    const normals = new Float32Array(vertex * 3);
    for (let i = 0; i < vertex; i++) normals[i * 3 + 1] = 1;
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    this.landColors = new THREE.BufferAttribute(
      new Float32Array(vertex * 3).fill(0.3),
      3,
    );
    this.landSel = new THREE.BufferAttribute(new Float32Array(vertex), 1);
    geometry.setAttribute("color", this.landColors);
    geometry.setAttribute("aSel", this.landSel);
    geometry.setIndex(indices);
    if (DEM) geometry.computeVertexNormals(); // 起伏の陰影
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute float aSel;\nvarying float vSel;\nvarying vec3 vWp;",
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvSel = aSel;\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
           varying float vSel; varying vec3 vWp; uniform float uTime;
           float lh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
           float ln(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
             return mix(mix(lh(i),lh(i+vec2(1,0)),f.x), mix(lh(i+vec2(0,1)),lh(i+vec2(1,1)),f.x), f.y); }`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
           float tex = ln(vWp.xz * 3.0) * 0.5 + ln(vWp.xz * 11.0) * 0.3 + ln(vWp.xz * 40.0) * 0.2;
           diffuseColor.rgb *= 0.82 + tex * 0.32;
           float pulse = 0.55 + 0.45 * sin(uTime * 4.0);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.85, 0.5), step(0.75, vSel) * (0.18 + 0.14 * pulse) + step(0.25, vSel) * step(vSel, 0.75) * 0.12);`,
        );
    };
    this.land = new THREE.Mesh(geometry, material);
    this.land.receiveShadow = true;
    this.world.add(this.land);
  }

  private buildCliffs(lines: Ring[]): void {
    const positions: number[] = [];
    const depth = 0.25;
    for (const line of lines) {
      for (let i = 0; i + 1 < line.length; i++) {
        const ax = px(line[i][0]),
          az = pz(line[i][1]);
        const bx = px(line[i + 1][0]),
          bz = pz(line[i + 1][1]);
        positions.push(
          ax,
          LAND_H,
          az,
          bx,
          LAND_H,
          bz,
          bx,
          -depth,
          bz,
          ax,
          LAND_H,
          az,
          bx,
          -depth,
          bz,
          ax,
          -depth,
          az,
        );
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.computeVertexNormals();
    const cliffs = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: 0x3b3527,
        roughness: 1,
        side: THREE.DoubleSide,
      }),
    );
    this.world.add(cliffs);
  }

  /** 国名の文字を1字ずつ並べた絵。strip[i] は i 番目の字の左右の端（0〜1） */
  private labelTexture(chars: string[]): { texture: THREE.CanvasTexture; advances: number[]; strip: [number, number][] } {
    const em = 72, pad = LABEL_PAD * em;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const font = `700 ${em * 0.92}px 'Noto Serif JP', 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif CJK JP', serif`;
    ctx.font = font;
    const widths = chars.map((c) => Math.max(ctx.measureText(c).width, em * 0.3));
    canvas.width = Math.ceil(widths.reduce((a, w) => a + w + pad * 2, 0));
    canvas.height = Math.ceil(em + pad * 2);
    ctx.font = font; // 大きさを変えると書式が消える
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = em * 0.13;
    ctx.strokeStyle = "rgba(6,8,8,0.85)";
    ctx.fillStyle = "#f2e6c8";
    let x = 0;
    const strip = chars.map((c, i): [number, number] => {
      const w = widths[i] + pad * 2;
      ctx.strokeText(c, x + w / 2, canvas.height / 2);
      ctx.fillText(c, x + w / 2, canvas.height / 2);
      x += w;
      return [(x - w) / canvas.width, x / canvas.width];
    });
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return { texture, advances: widths.map((w) => w / em), strip };
  }

  private removeLabel(owner: number): void {
    for (const { mesh } of this.labels.get(owner)?.parts ?? []) {
      this.world.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
    this.labels.delete(owner);
  }

  /** いまの領土に合わせて国名を置き直す。領土が変わった国だけ計算し、領土の無い国の名前は消す */
  private layoutLabels(): void {
    const lands = new Map<number, number[]>();
    this.owners.forEach((owner, id) => {
      if (owner <= 0 || !this.townRings[id]?.length) return;
      const list = lands.get(owner);
      if (list) list.push(id);
      else lands.set(owner, [id]);
    });
    for (const owner of [...this.labels.keys()]) if (!lands.has(owner)) this.removeLabel(owner);
    const step = 0.4 / S; // この幅（度）より狭い海峡は地続きとみなす
    const near = (id: number): number[] =>
      (this.townNear[id] ??= [...new Set(this.townRings[id].flatMap((r) => {
        const keys: number[] = [];
        for (let i = 0; i < r.length; i += 2) keys.push(Math.floor(r[i] / step) * 100000 + Math.floor(r[i + 1] / step));
        return keys;
      }))]);
    for (const [owner, ids] of lands) {
      const text = this.labelText[owner - 1] ?? "";
      const key = `${text}|${ids.join(",")}`;
      if (this.labels.get(owner)?.key === key) continue;
      this.removeLabel(owner);
      const chars = [...new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(text)].map((s) => s.segment);
      const parts: LabelPart[] = [];
      this.labels.set(owner, { key, parts });
      if (!chars.length) continue;
      // いちばん広い領土、その4分の1以上ある飛び地、首都のある土地に名前を出す
      const capital = this.snap?.prefs[owner - 1]?.cap ?? -1;
      const masses = landmasses(ids, near)
        .map((list) => {
          const rings = list.flatMap((id) => this.townRings[id].map((r) => r.map((v, i) => (i % 2 ? pz(v) : px(v)))));
          let area = 0; // 穴は回り方が逆なので引かれる
          for (const r of rings)
            for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) area += r[j] * r[i + 1] - r[i] * r[j + 1];
          return { rings, area: Math.abs(area), home: list.includes(capital) };
        })
        .sort((a, b) => b.area - a.area);
      for (const { rings } of masses.filter((m, i) => m.home || (i < 4 && m.area >= masses[0].area * 0.25))) {
        const { texture, advances, strip } = this.labelTexture(chars);
        const { size, glyphs } = fitLabel(rings, advances);
        const n = glyphs.length;
        // 縦長の国は縦書き：字を起こす（長音や括弧は寝かせたまま。幅の狭い英字が混じる名前は回したまま）
        const tate = glyphs[n >> 1].angle >= STEEP && advances.every((w, i) => w > 0.8 || UPRIGHT_EXEMPT.test(chars[i]));
        const turn = (i: number, angle: number): number => (tate && !UPRIGHT_EXEMPT.test(chars[i]) ? angle - Math.PI / 2 : angle);
        const pos: number[] = [], uv: number[] = [], index: number[] = [];
        // 前半は普段の向き、後半は地図を逆さに回したとき用（字の並びも逆にたどる）
        for (const flip of [0, 1])
          for (let i = 0; i < n; i++) {
            const q = glyphs[flip ? n - 1 - i : i];
            const angle = turn(i, q.angle) + flip * Math.PI, cos = Math.cos(angle), sin = Math.sin(angle);
            const base = pos.length / 3;
            for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
              const u = (a - 0.5) * size * (advances[i] + LABEL_PAD * 2), v = (b - 0.5) * size * (1 + LABEL_PAD * 2);
              pos.push(q.x + u * cos - v * sin, 0, q.z + u * sin + v * cos);
              uv.push(strip[i][a], 1 - b);
            }
            index.push(base, base + 2, base + 1, base, base + 3, base + 2);
          }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
        geometry.setIndex(index);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
        mesh.position.y = glyphs.reduce((y, q) => y + groundY(q.x, q.z), 0) / n + 0.01;
        mesh.renderOrder = 10;
        geometry.setDrawRange(0, n * 6);
        this.world.add(mesh);
        const mid = glyphs[n >> 1].angle - (tate ? Math.PI / 2 : 0);
        parts.push({ mesh, size, n, dirX: Math.cos(mid), dirZ: Math.sin(mid), flipped: false });
      }
    }
  }

  private buildClouds(): void {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      for (let i = 0; i < 9; i++) {
        const x = 30 + hash(i) * 68;
        const y = 40 + hash(i + 9) * 48;
        const r = 18 + hash(i + 3) * 24;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "rgba(220,228,235,0.55)");
        g.addColorStop(1, "rgba(220,228,235,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    for (let i = 0; i < 46; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          opacity: 0,
        }),
      );
      sprite.renderOrder = 9;
      sprite.visible = false;
      this.clouds.push(sprite);
      this.scene.add(sprite);
    }
  }

  /** 雲を戦域の広さに合わせて散らす */
  private placeClouds(): void {
    const size = this.bounds.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.z);
    for (const [i, sprite] of this.clouds.entries()) {
      const w = span * (0.12 + hash(i * 7) * 0.18);
      sprite.scale.set(w, w * 0.6, 1);
      sprite.position.set(
        this.bounds.min.x + hash(i * 3) * size.x,
        span * (0.08 + hash(i * 5) * 0.08),
        this.bounds.min.z + hash(i * 11) * size.z,
      );
    }
  }

  // ---------- 入力 ----------
  private bindPointer(): void {
    const canvas = this.renderer.domElement;
    let down: { x: number; y: number } | null = null;
    canvas.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener("pointerup", (e) => {
      if (!down || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 6) return;
      const id = this.pick(e.clientX, e.clientY);
      if (id < 0) return;
      this.callbacks.onTown(id);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (e.buttons || e.pointerType !== "mouse") return;
      const now = performance.now();
      if (now - this.lastHover < 50) return;
      this.lastHover = now;
      this.setHover(this.pick(e.clientX, e.clientY), e.clientX, e.clientY);
    });
    canvas.addEventListener("pointerleave", () => this.setHover(-1, 0, 0));
  }

  private readonly ray = new THREE.Raycaster();
  private readonly ground = new THREE.Plane(
    new THREE.Vector3(0, 1, 0),
    -LAND_H,
  );

  private pick(clientX: number, clientY: number): number {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    // 起伏のある地形では地形メッシュとの交点、平らな戦域では平面との交点
    const onLand = DEM
      ? this.ray.intersectObject(this.land, false)[0]?.point
      : undefined;
    if (onLand) hit.copy(onLand);
    else if (!this.ray.ray.intersectPlane(this.ground, hit)) return -1;
    const lon = toLon(hit.x);
    const lat = toLat(hit.z);
    const list = this.grid.get(
      Math.floor(lon / 0.2) * 1000 + Math.floor(lat / 0.2),
    );
    if (!list) return -1;
    for (const id of list) {
      const b = this.townBox[id];
      if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
      let inside = false;
      for (const ring of this.townRings[id]) {
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const xi = ring[i],
            yi = ring[i + 1],
            xj = ring[j],
            yj = ring[j + 1];
          if (
            yi > lat !== yj > lat &&
            lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
          )
            inside = !inside;
        }
      }
      if (inside) return id;
    }
    return -1;
  }

  private setHover(id: number, x: number, y: number): void {
    if (id !== this.hoverTown) {
      const prev = this.hoverTown;
      this.hoverTown = id;
      this.markSel(prev);
      this.markSel(id);
    }
    const town = id >= 0 ? this.snap?.towns[id] : undefined;
    if (!town || !this.snap) {
      this.tip.classList.add("hidden");
      return;
    }
    const owner = this.snap.factions.find((f) => f.id === town.o);
    const rect = this.el.getBoundingClientRect();
    this.tip.innerHTML = `<b>${esc(town.n)}</b><span>${esc(this.labelText[town.p - 1] ?? "")}</span>
      <em style="--c:${colorOf(town.o)}">${this.flagUrls[town.o] ? `<img src="${esc(this.flagUrls[town.o] ?? "")}" alt="">` : ""}${esc(owner?.name ?? "中立")}</em><small>${Math.round(town.tr).toLocaleString("ja-JP")}兵</small>`;
    this.tip.style.transform = `translate(${x - rect.left + 14}px, ${y - rect.top + 14}px)`;
    this.tip.classList.remove("hidden");
  }

  private markSel(id: number): void {
    if (id < 0 || this.townStart[id] === undefined) return;
    const value =
      id === this.selectedTown ? 1 : id === this.hoverTown ? 0.5 : 0;
    const start = this.townStart[id];
    const arr = this.landSel.array as Float32Array;
    arr.fill(value, start, start + this.townCount[id]);
    this.landSel.addUpdateRange(start, this.townCount[id]);
    this.landSel.needsUpdate = true;
  }

  // ---------- 色 ----------
  /** 陣営の表示：勢力ごとの塗り色（無ければ勢力色） */
  private ownerColors: string[] | null = null;

  setOwnerColors(colors: string[] | null): void {
    const key = (c: string[] | null) => (c ? c.join(",") : "");
    if (key(colors) === key(this.ownerColors)) return;
    this.ownerColors = colors ? colors.slice() : null;
    this.repaintAll();
  }

  private baseColor(id: number, owner: number, out: THREE.Color): THREE.Color {
    out.set(this.ownerColors?.[owner] ?? colorOf(owner));
    if (this.tileMode === "terrain") {
      const town = this.snap?.towns[id];
      const lat = town?.lat ?? 36;
      const n = hash(id);
      const ground = new THREE.Color().setHSL(
        0.22 - (lat - 30) * 0.004 + n * 0.03,
        0.32,
        0.26 + n * 0.08,
      );
      out.lerp(ground, 0.72);
    } else if (this.tileMode === "photo") {
      out.multiplyScalar(0.35);
    }
    return out;
  }

  private paintTown(id: number, color: THREE.Color): void {
    const start = this.townStart[id];
    const count = this.townCount[id];
    if (start === undefined || !count) return;
    const arr = this.landColors.array as Float32Array;
    for (let i = start; i < start + count; i++) {
      arr[i * 3] = color.r;
      arr[i * 3 + 1] = color.g;
      arr[i * 3 + 2] = color.b;
    }
    this.landColors.addUpdateRange(start * 3, count * 3);
    this.landColors.needsUpdate = true;
  }

  private repaintAll(): void {
    if (!this.snap) return;
    const c = new THREE.Color();
    this.landColors.clearUpdateRanges();
    const arr = this.landColors.array as Float32Array;
    for (const town of this.snap.towns) {
      this.baseColor(town.id, town.o, c);
      const start = this.townStart[town.id];
      if (start === undefined) continue;
      for (let i = start; i < start + this.townCount[town.id]; i++) {
        arr[i * 3] = c.r;
        arr[i * 3 + 1] = c.g;
        arr[i * 3 + 2] = c.b;
      }
    }
    this.landColors.clearUpdateRanges();
    this.landColors.needsUpdate = true;
  }

  private rebuildBorders(): void {
    if (!this.snap) return;
    const owners = this.owners;
    const player = this.snap.player;
    const ownerOf = (g: unknown): number =>
      owners[(g as { properties: TownProps }).properties.id] ?? 0;
    const frontier = mesh(
      this.townTopo,
      this.townTopo.objects.raw,
      (a, b) => a !== b && ownerOf(a) !== ownerOf(b),
    ) as unknown as Geo;
    const front = mesh(
      this.townTopo,
      this.townTopo.objects.raw,
      (a, b) => (ownerOf(a) === player) !== (ownerOf(b) === player),
    ) as unknown as Geo;
    for (const old of [this.ownerBorders, this.frontBorders]) {
      if (!old) continue;
      this.world.remove(old);
      old.geometry.dispose();
      this.lineMaterials.splice(this.lineMaterials.indexOf(old.material), 1);
      old.material.dispose();
    }
    this.ownerBorders = fatLines(
      segmentsOf(linesOf(frontier), LAND_H + 0.005),
      0x050606,
      2.8,
      0.92,
    );
    const glow = new THREE.Color(colorOf(player)).multiplyScalar(2.2);
    this.frontBorders = fatLines(
      segmentsOf(linesOf(front), LAND_H + 0.007),
      glow.getHex(),
      2.2,
      0.95,
    );
    this.frontBorders.material.color.copy(glow);
    this.frontBorders.computeLineDistances();
    this.frontBorders.material.dashed = true;
    this.frontBorders.material.dashSize = this.unitBase * 5;
    this.frontBorders.material.gapSize = this.unitBase * 2.5;
    this.addLine(this.ownerBorders);
    this.addLine(this.frontBorders);
    this.resize();
  }

  // ---------- 公開API ----------
  setTileMode(mode: TileMode): void {
    this.tileMode = mode;
    this.applyLight(mode === "photo" ? 1 : 0);
    this.repaintAll();
  }

  setUnitsVisible(visible: boolean): void {
    this.unitsVisible = visible;
    for (const m of [
      this.soldiers.mesh,
      this.tanks.mesh,
      this.ships.mesh,
      this.planes.mesh,
      this.warships.mesh,
      this.bombers.mesh,
    ])
      m.visible = visible;
    this.countersEl.hidden = !visible;
  }

  setPrefLabels(labels: string[]): void {
    if (labels.join("|") === this.labelText.join("|")) return;
    this.labelText = labels.slice();
    this.layoutLabels();
  }

  /** 選択中の町に立てる大旗。独自の旗（文字）が設定されていればそれを、無ければ所有勢力の実際の旗を描く */
  setFlagLabel(label: string, color: string, owner = 0): void {
    const key = `${label}|${color}|${owner}|${this.atlasVersion}`;
    if (key === this.flagLabel) return;
    this.flagLabel = key;
    const ctx = this.bigFlagCanvas.getContext("2d");
    if (!ctx) return;
    const { width: w, height: h } = this.bigFlagCanvas;
    if (!label && this.flagDrawn.has(owner)) {
      const [sx, sy] = this.cellOrigin(owner);
      ctx.drawImage(this.atlasCanvas, sx, sy, CELL_W, CELL_H, 0, 0, w, h);
      this.bigFlagTexture.needsUpdate = true;
      return;
    }
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(0, h - 18, w, 18);
    ctx.strokeStyle = "rgba(255,240,200,0.8)";
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = "#fff4dc";
    ctx.font = "700 68px 'Noto Sans JP', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label || "◆", w / 2, h / 2, w - 30);
    this.bigFlagTexture.needsUpdate = true;
  }

  private cellOrigin(id: number): [number, number] {
    const cell = id % (ATLAS_GRID * ATLAS_GRID);
    return [
      (cell % ATLAS_GRID) * CELL_W,
      Math.floor(cell / ATLAS_GRID) * CELL_H,
    ];
  }

  /** 勢力IDごとの旗画像（同一オリジンのSVG/PNG）をアトラスに描く。旗の無い勢力は勢力色で塗る */
  async setFlags(urls: (string | null)[]): Promise<void> {
    this.flagUrls = urls.slice();
    this.flagDrawn.clear();
    const ctx = this.atlasCanvas.getContext("2d");
    if (!ctx) return;
    const version = ++this.atlasVersion;
    for (let id = 0; id < urls.length; id++) {
      const [x, y] = this.cellOrigin(id);
      ctx.fillStyle = colorOf(id);
      ctx.fillRect(x, y, CELL_W, CELL_H);
    }
    // 源氏の白旗・平家の赤旗（無地。旗指物で陣営を見分ける）
    for (const [cell, color] of [[254, "#f3f0e6"], [255, "#b3202a"]] as const) {
      const [x, y] = this.cellOrigin(cell);
      ctx.fillStyle = color;
      ctx.fillRect(x, y, CELL_W, CELL_H);
    }
    this.atlasTexture.needsUpdate = true;
    await Promise.all(
      urls.map(async (url, id) => {
        if (!url) return;
        const img = new Image();
        img.src = new URL(url, document.baseURI).href;
        try {
          await img.decode();
        } catch {
          return; // 読めない旗は勢力色のまま
        }
        if (version !== this.atlasVersion) return;
        const [x, y] = this.cellOrigin(id);
        ctx.drawImage(img, x, y, CELL_W, CELL_H);
        this.flagDrawn.add(id);
        this.atlasTexture.needsUpdate = true;
      }),
    );
    this.flagLabel = "";
    this.atlasVersion = version;
  }

  flagUrl(id: number): string | null {
    return this.flagUrls[id] ?? null;
  }

  resize(): void {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio();
    for (const m of this.lineMaterials) m.resolution.set(w * pr, h * pr);
    const scale = (h * pr) / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    for (const p of [this.fire, this.sparks, this.smoke]) p.setScale(scale);
    this.camKey = "";
  }

  invalidate(): void {
    window.setTimeout(() => this.resize(), 60);
  }

  /** 月送りの演出が終わるまでの目安(ms)。戦果モーダルをその後に出す。 */
  pendingFxMs(): number {
    const now = this.time.value;
    const last = this.queue.reduce((m, q) => Math.max(m, q.at), now);
    // 最後の砲弾の飛行(~1.2s)と着弾の爆発(~1s)まで待つ
    return this.queue.length ? (last - now) * 1000 + 2200 : 0;
  }

  update(snap: MapSnapshot, selectedTown: number): void {
    const prev = this.snap;
    this.snap = snap;
    setPlayer(snap.player);
    const towns = snap.towns;
    const firstLoad = this.owners.length !== towns.length;
    const changed: number[] = [];
    if (firstLoad) {
      this.owners = new Int32Array(towns.length);
      for (const t of towns) this.owners[t.id] = t.o;
      this.repaintAll();
    } else {
      for (const t of towns) {
        if (this.owners[t.id] !== t.o) {
          changed.push(t.id);
          this.owners[t.id] = t.o;
        }
      }
    }
    const newGame =
      prev &&
      (snap.seed !== prev.seed ||
        snap.turn < prev.turn ||
        snap.player !== prev.player);
    if (newGame) this.repaintAll();
    if (firstLoad || changed.length || newGame) {
      this.rebuildBorders();
      this.layoutLabels();
    }

    const advanced = !!prev && !newGame && snap.turn > prev.turn;
    // 月送りの合戦も、欧州の即時攻撃のような月中の占領も演出する
    if (prev && !newGame && (advanced || changed.length))
      this.stageBattles(prev, snap, changed);
    else {
      const c = new THREE.Color();
      for (const id of changed)
        this.paintTown(id, this.baseColor(id, this.owners[id], c));
    }

    if (selectedTown !== this.selectedTown) {
      const old = this.selectedTown;
      this.selectedTown = selectedTown;
      this.markSel(old);
      this.markSel(selectedTown);
    }

    let troopHash = 0;
    for (const t of towns)
      troopHash =
        (troopHash * 31 + Math.round(t.tr / 50) * 7 + t.o + (t.hb ?? 0) * 13) |
        0;
    const troopKey = `${troopHash}|${snap.player}|${selectedTown}`;
    if (troopKey !== this.troopKey) {
      this.troopKey = troopKey;
      this.planStacks();
      this.planSupply();
    }
    const orderKey = snap.orders
      .map((o) => `${o.id}:${o.from}-${o.to}:${Math.round(o.troops)}`)
      .join(",");
    if (orderKey !== this.orderKey) {
      this.orderKey = orderKey;
      this.planMarches();
    }
    this.layoutScale = 0;
  }

  focusTown(id: number): void {
    const town = this.snap?.towns[id];
    if (!town) return;
    const k = this.unitBase / 0.045;
    const dist = Math.min(
      this.camera.position.distanceTo(this.controls.target),
      7 * k,
    );
    this.flyTo(
      new THREE.Vector3(px(town.lon), 0, pz(town.lat)),
      Math.max(dist, 2.2 * k),
    );
  }

  focusPref(pref: number): void {
    const cap = this.snap?.prefs[pref - 1]?.cap;
    if (cap !== undefined) this.focusTown(cap);
  }

  resetView(instant = false): void {
    const [lon, lat, dist] = this.theater?.home ?? [136.2, 36.4, 66];
    const target = new THREE.Vector3(px(lon), 0, pz(lat));
    if (instant) {
      this.controls.target.copy(target);
      this.camera.position.set(target.x, dist * 0.86, target.z + dist * 0.5);
      this.controls.update();
    } else this.flyTo(target, dist);
  }

  private flyTo(target: THREE.Vector3, dist: number): void {
    this.fly = { target, dist, t: 0 };
  }

  // ---------- 部隊配置 ----------
  private planStacks(): void {
    const snap = this.snap;
    if (!snap) return;
    const list = snap.towns
      .filter((t) => t.tr >= 250 && t.o > 0)
      .map((t) => ({
        t,
        score:
          t.tr * (t.o === snap.player ? 4 : 1) +
          (t.id === this.selectedTown ? 1e9 : 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 190);
    this.stacks = list.map(({ t }) => ({
      x: px(t.lon),
      z: pz(t.lat),
      owner: t.o,
      troops: t.tr,
      town: t.id,
    }));
    this.countersEl.replaceChildren();
    this.counters = this.stacks.slice(0, 70).map((stack) => {
      const el = document.createElement("div");
      el.className = `unit-counter${stack.owner === snap.player ? " mine" : ""}`;
      el.style.setProperty("--c", colorOf(stack.owner));
      const k =
        stack.troops >= 10000
          ? `${(stack.troops / 1000).toFixed(0)}k`
          : stack.troops >= 1000
            ? `${(stack.troops / 1000).toFixed(1)}k`
            : String(Math.round(stack.troops));
      const flag = this.flagUrls[stack.owner];
      el.innerHTML = `${flag ? `<img src="${esc(flag)}" alt="">` : "<i></i>"}<b>${k}</b>`;
      this.countersEl.append(el);
      return { el, stack };
    });
    this.camKey = "";
  }

  /** 兵站ルート：自軍の首都から各補給拠点への流れる金色の線 */
  private supplyLines: LineSegments2 | null = null;

  private planSupply(): void {
    const snap = this.snap;
    if (this.supplyLines) {
      this.world.remove(this.supplyLines);
      this.supplyLines.geometry.dispose();
      this.lineMaterials.splice(
        this.lineMaterials.indexOf(this.supplyLines.material),
        1,
      );
      this.supplyLines.material.dispose();
      this.supplyLines = null;
    }
    if (!snap) return;
    const cap = snap.towns[snap.prefs[snap.player - 1]?.cap ?? -1];
    const hubs = snap.towns.filter(
      (t) => t.hb && t.o === snap.player && t.id !== cap?.id,
    );
    if (!cap || !hubs.length) return;
    const pos: number[] = [];
    for (const h of hubs)
      pos.push(
        ...segmentsOf(
          [
            [
              [cap.lon, cap.lat],
              [h.lon, h.lat],
            ],
          ],
          LAND_H + 0.02,
        ),
      );
    this.supplyLines = fatLines(pos, 0xf3d68d, 2.4, 0.9);
    this.supplyLines.computeLineDistances();
    this.supplyLines.material.dashed = true;
    this.supplyLines.material.dashSize = this.unitBase * 3;
    this.supplyLines.material.gapSize = this.unitBase * 2;
    this.addLine(this.supplyLines);
    this.resize();
  }

  private planMarches(): void {
    const snap = this.snap;
    if (!snap) return;
    for (const child of [...this.arrows.children]) {
      const m = child as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      this.arrows.remove(m);
    }
    const orders = snap.orders
      .slice()
      .sort(
        (a, b) =>
          Number(b.owner === snap.player) - Number(a.owner === snap.player),
      )
      .slice(0, 24);
    this.marches = [];
    for (const o of orders) {
      const a = snap.towns[o.from];
      const b = snap.towns[o.to];
      if (!a || !b) continue;
      const ax = px(a.lon),
        az = pz(a.lat),
        bx = px(b.lon),
        bz = pz(b.lat);
      const len = Math.hypot(bx - ax, bz - az) || 0.01;
      const bend = len * 0.18 * (o.id % 2 ? 1 : -1);
      const cx = (ax + bx) / 2 + (-(bz - az) / len) * bend;
      const cz = (az + bz) / 2 + ((bx - ax) / len) * bend;
      const mine = o.owner === snap.player;
      const color = mine ? "#ff5a36" : colorOf(o.owner);
      this.marches.push({
        ax,
        az,
        bx,
        bz,
        cx,
        cz,
        len,
        sea: !!o.sea,
        color,
        owner: o.owner,
        n: o.sea
          ? Math.min(4, 1 + Math.round(o.troops / 2500))
          : Math.max(3, Math.min(12, Math.round(o.troops / 500))),
      });
      this.arrows.add(
        this.arrowMesh(ax, az, cx, cz, bx, bz, len, color, mine, !!o.sea),
      );
    }
  }

  private arrowMesh(
    ax: number,
    az: number,
    cx: number,
    cz: number,
    bx: number,
    bz: number,
    len: number,
    color: string,
    mine: boolean,
    sea: boolean,
  ): THREE.Mesh {
    const w = THREE.MathUtils.clamp(len * 0.09, 0.03, 0.55);
    const steps = 32;
    const positions: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * 0.84;
      const u = 1 - t;
      pts.push(
        new THREE.Vector2(
          u * u * ax + 2 * u * t * cx + t * t * bx,
          u * u * az + 2 * u * t * cz + t * t * bz,
        ),
      );
    }
    let dist = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[Math.min(i + 1, pts.length - 1)];
      const r = pts[Math.max(i - 1, 0)];
      const dx = q.x - r.x,
        dz = q.y - r.y;
      const l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l,
        nz = dx / l;
      if (i > 0) dist += p.distanceTo(pts[i - 1]);
      const width = w * (0.55 + 0.45 * (i / steps));
      positions.push(
        p.x + nx * width,
        groundY(p.x + nx * width, p.y + nz * width) + 0.012,
        p.y + nz * width,
        p.x - nx * width,
        groundY(p.x - nx * width, p.y - nz * width) + 0.012,
        p.y - nz * width,
      );
      uvs.push(dist / w, 0, dist / w, 1);
      if (i > 0) {
        const k = i * 2;
        index.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
    // 矢じり
    const end = pts[pts.length - 1];
    const dir = new THREE.Vector2(bx - end.x, bz - end.y);
    const dl = dir.length() || 1;
    dir.divideScalar(dl);
    const tipLen = Math.max(dl, w * 2.4);
    const base = positions.length / 3;
    const nx = -dir.y,
      nz = dir.x;
    positions.push(
      end.x + nx * w * 2.1,
      groundY(end.x, end.y) + 0.012,
      end.y + nz * w * 2.1,
      end.x - nx * w * 2.1,
      groundY(end.x, end.y) + 0.012,
      end.y - nz * w * 2.1,
      end.x + dir.x * tipLen,
      groundY(end.x, end.y) + 0.012,
      end.y + dir.y * tipLen,
    );
    uvs.push(dist / w, 0, dist / w, 1, (dist + tipLen) / w, 0.5);
    index.push(base, base + 1, base + 2);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(index);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.time,
        uBorn: { value: this.time.value },
        uLen: { value: (dist + tipLen) / w },
        uColor: {
          value: new THREE.Color(color).multiplyScalar(mine ? 1.9 : 1.3),
        },
        uSea: { value: sea ? 1 : 0 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec2 vUv; uniform float uTime, uBorn, uLen, uSea; uniform vec3 uColor;
        void main(){
          float grow = clamp((uTime - uBorn) * 1.6, 0.0, 1.0);
          if (vUv.x > grow * uLen + 0.01) discard;
          float edge = abs(vUv.y - 0.5) * 2.0;
          float chev = fract(vUv.x * 0.45 - abs(vUv.y - 0.5) * 0.6 - uTime * 1.3);
          float stripe = smoothstep(0.0, 0.08, chev) * smoothstep(0.55, 0.45, chev);
          float dash = uSea > 0.5 ? step(0.45, fract(vUv.x * 0.3)) : 1.0;
          vec3 col = mix(uColor * 0.55, uColor * 1.25, stripe);
          col = mix(col, vec3(0.02), smoothstep(0.78, 1.0, edge));
          gl_FragColor = vec4(col, 0.88 * dash);
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const meshArrow = new THREE.Mesh(geometry, material);
    meshArrow.renderOrder = 4;
    return meshArrow;
  }

  /** ズームに合わせて部隊を再配置（遠景では大きめに表示） */
  private layoutUnits(): void {
    const snap = this.snap;
    if (!snap) return;
    const s = this.unitScale;
    const size = this.unitBase * s;
    this.soldiers.begin();
    this.tanks.begin();
    this.buildings.begin();
    this.houses.machiya.begin();
    this.houses.europe.begin();
    this.poles.begin();
    for (const stack of this.stacks) {
      const n = Math.max(
        1,
        Math.min(9, Math.round(Math.sqrt(stack.troops) / 14)),
      );
      const yaw = hash(stack.town) * Math.PI * 2;
      const cos = Math.cos(yaw),
        sin = Math.sin(yaw);
      const color = colorOf(stack.owner);
      const gap = size * 0.85;
      for (let i = 0; i < n; i++) {
        const col = (i % 3) - 1;
        const row = Math.floor(i / 3) - 1;
        const lx = col * gap + (hash(stack.town + i) - 0.5) * gap * 0.25;
        const lz = row * gap;
        const sx = stack.x + lx * cos + lz * sin,
          sz = stack.z - lx * sin + lz * cos;
        this.soldiers.push(sx, groundY(sx, sz), sz, yaw, size, color, 0, stack.owner);
      }
      const tanks = this.medieval ? 0 : stack.troops >= 12000 ? 2 : stack.troops >= 5000 ? 1 : 0;
      for (let i = 0; i < tanks; i++) {
        const lx = (i - (tanks - 1) / 2) * size * 1.6;
        const lz = gap * 2.4;
        const tx = stack.x + lx * cos + lz * sin,
          tz = stack.z - lx * sin + lz * cos;
        this.tanks.push(tx, groundY(tx, tz), tz, yaw, size * 0.9, color, 0);
      }
    }
    this.garrisonCount = this.soldiers.count;
    this.tankCount = this.tanks.count;
    // 街並み：人口に応じた数と高さのビル。県庁（首都）は多く高く、大都市には高層ビル。燃えている町は崩れて黒くなる
    const capitals = new Set(snap.prefs.map((p) => p.cap));
    // 欧州・世界は実際の都市の位置に建てる（州の中心ではなく）
    const sites = this.cities.length
      ? this.cities.map(([lon, lat, pop], i) => ({
          id: 100000 + i,
          lon,
          lat,
          pop,
        }))
      : snap.towns;
    // ビル・名所はジオラマの一部なので、ズームしても実寸のまま（引くと小さく見える）
    const bsize = this.unitBase;
    const houses = this.townStyle ? this.houses[this.townStyle] : null;
    for (const town of sites) {
      const pop = town.pop ?? 5;
      const cap = capitals.has(town.id);
      if (houses) {
        // 中世・近世：低い町家が寄り集まる。本拠は多く。焼けた町は黒く崩れる
        const n = Math.min(cap ? 14 : 8, Math.max(2, Math.round(pop / 4) + (cap ? 5 : 0)));
        const x0 = px(town.lon),
          z0 = pz(town.lat);
        const ruined = this.burning.has(town.id);
        const street = hash(town.id * 7) * Math.PI;
        for (let i = 0; i < n; i++) {
          // 通りに沿って二列に並べる
          const along = (Math.floor(i / 2) - n / 4) * bsize * 0.42;
          const side = (i % 2 ? 1 : -1) * bsize * 0.32;
          const bx = x0 - bsize * 1.2 + Math.cos(street) * along - Math.sin(street) * side,
            bz = z0 + Math.sin(street) * along + Math.cos(street) * side;
          const shade = ruined ? "#3a3632" : ["#ffffff", "#e9e1d2", "#d8cfbf", "#f4ede2"][(town.id + i) % 4];
          const k = houses.push(bx, groundY(bx, bz), bz, -street, 1, shade, 0);
          if (k < 0) break;
          const w = bsize * (0.3 + hash(i + town.id * 13) * 0.12);
          houses.mesh.setMatrixAt(
            k,
            new THREE.Matrix4().compose(
              new THREE.Vector3(bx, groundY(bx, bz), bz),
              new THREE.Quaternion().setFromEuler(new THREE.Euler(ruined ? (hash(i + 3) - 0.5) * 0.4 : 0, -street + (i % 2 ? Math.PI : 0), 0)),
              new THREE.Vector3(w, bsize * (0.32 + (cap ? 0.08 : 0)) * (ruined ? 0.35 : 1), w * 0.9),
            ),
          );
        }
        continue;
      }
      const n = Math.min(
        cap ? 8 : 5,
        Math.max(1, Math.round(pop / 8) + (cap ? 3 : 0)),
      );
      const x0 = px(town.lon),
        z0 = pz(town.lat);
      const ruined = this.burning.has(town.id);
      for (let i = 0; i < n; i++) {
        const a = hash(town.id * 17 + i) * Math.PI * 2;
        const r = (0.5 + hash(town.id * 5 + i) * (0.6 + n * 0.12)) * bsize;
        const tall =
          pop > 40 && hash(town.id + i * 3) > 0.6
            ? 2.5 + hash(i * 7 + town.id) * 3
            : 0;
        const h =
          (0.35 + hash(town.id * 3 + i) * Math.min(1.6, pop / 12) + tall) *
          bsize *
          (cap ? 1.3 : 1) *
          (ruined ? 0.3 : 1);
        const bx = x0 + Math.cos(a) * r - bsize * 1.2,
          bz = z0 + Math.sin(a) * r;
        const shade = ruined
          ? "#3a3632"
          : ["#ffffff", "#e8e2d6", "#d6dde4", "#f2ebe0"][(town.id + i) % 4];
        const i2 = this.buildings.push(bx, groundY(bx, bz), bz, a, 1, shade, 0);
        if (i2 < 0) break;
        const wide =
          bsize * (0.25 + hash(i + town.id * 11) * 0.25) * (tall ? 1.1 : 1);
        this.buildings.mesh.setMatrixAt(
          i2,
          new THREE.Matrix4().compose(
            new THREE.Vector3(bx, groundY(bx, bz), bz),
            new THREE.Quaternion().setFromEuler(
              new THREE.Euler(ruined ? (hash(i + 7) - 0.5) * 0.5 : 0, a, 0),
            ),
            new THREE.Vector3(wide, h, wide),
          ),
        );
      }
    }
    for (const l of this.landmarks) {
      l.mesh.position.set(l.x, groundY(l.x, l.z), l.z);
      l.mesh.scale.setScalar(bsize * 2.6 * l.scale);
    }
    const m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      v = new THREE.Vector3(),
      sc = new THREE.Vector3();
    for (const s of this.sites) {
      s.items.forEach(([x, z], i) => {
        q.setFromEuler(new THREE.Euler(0, hash(i * 3 + x) * Math.PI * 2, 0));
        s.mesh.setMatrixAt(
          i,
          m4.compose(v.set(x, groundY(x, z), z), q, sc.setScalar(bsize * 1.2)),
        );
      });
      s.mesh.instanceMatrix.needsUpdate = true;
    }
    // 全都市に旗。首都はひときわ大きく。引いても大きくなりすぎないよう上限を付ける
    const fsize = this.unitBase * Math.min(this.unitScale, 1.8);
    let flags = 0;
    for (const town of snap.towns) {
      if (flags >= FLAG_CAP) break;
      const big = capitals.has(town.id);
      const fs = big ? 1.05 : 0.42;
      const x = px(town.lon) + fsize * (big ? -2 : 0.9),
        z = pz(town.lat);
      const gz = groundY(x, z);
      const pole = this.poles.push(x, gz, z, 0, 1, "#ffffff", 0);
      if (pole >= 0) {
        this.poles.mesh.setMatrixAt(
          pole,
          new THREE.Matrix4().compose(
            new THREE.Vector3(x, gz, z),
            new THREE.Quaternion(),
            new THREE.Vector3(
              fsize * 0.05 * fs * 1.4,
              fsize * 3.4 * fs,
              fsize * 0.05 * fs * 1.4,
            ),
          ),
        );
      }
      this.flags.setMatrixAt(
        flags,
        new THREE.Matrix4().compose(
          new THREE.Vector3(x, gz + fsize * 2.95 * fs, z),
          new THREE.Quaternion(),
          new THREE.Vector3(fsize * fs, fsize * fs, fsize * fs),
        ),
      );
      const cell = town.o % (ATLAS_GRID * ATLAS_GRID);
      this.flagCells.setXY(
        flags,
        (cell % ATLAS_GRID) / ATLAS_GRID,
        1 - (Math.floor(cell / ATLAS_GRID) + 1) / ATLAS_GRID,
      );
      flags++;
    }
    this.flags.count = flags;
    this.flags.instanceMatrix.needsUpdate = true;
    this.flagCells.needsUpdate = true;
    this.buildings.end();
    this.houses.machiya.end();
    this.houses.europe.end();
    this.poles.end();
    this.layoutEraSites(bsize);
    const sel = snap.towns[this.selectedTown];
    this.bigFlag.visible = !!sel;
    if (sel) {
      this.bigFlag.position.set(
        px(sel.lon) + fsize * 1.2,
        groundY(px(sel.lon), pz(sel.lat)) + fsize * 3.2,
        pz(sel.lat),
      );
      this.bigFlag.scale.setScalar(fsize * 1.3);
    }
  }

  // ---------- 戦闘演出 ----------
  private stageBattles(
    prev: MapSnapshot,
    snap: MapSnapshot,
    changed: number[],
  ): void {
    const live = new Set(snap.orders.map((o) => o.id));
    const resolved = prev.orders.filter((o) => !live.has(o.id));
    const changedSet = new Set(changed);
    const now = this.time.value;
    const player = snap.player;
    const involved = (o: { owner: number; to: number }): boolean =>
      o.owner === player || prev.towns[o.to]?.o === player;
    resolved.sort((a, b) => Number(involved(b)) - Number(involved(a)));
    const c = new THREE.Color();
    let slot = 0;
    const handled = new Set<number>();
    let focus: THREE.Vector3 | null = null;
    for (const o of resolved.slice(0, 12)) {
      const a = snap.towns[o.from];
      const b = snap.towns[o.to];
      if (!a || !b) continue;
      const delay = slot++ * 0.35;
      const x0 = px(a.lon),
        z0 = pz(a.lat),
        x1 = px(b.lon),
        z1 = pz(b.lat);
      const captured = changedSet.has(o.to);
      if (!focus && involved(o)) focus = new THREE.Vector3(x1, 0, z1);
      const fight = !o.sea && slot <= 5; // 地上戦は同時に5か所まで（重くならないように）
      if (fight) {
        const atk = o.owner === player ? "#ff5a36" : colorOf(o.owner);
        const d = prev.towns[o.to]?.o ?? 0;
        const def = d === player ? "#ff5a36" : colorOf(d);
        this.queue.push({
          at: now + delay,
          run: () => this.startSkirmish(x0, z0, x1, z1, captured, atk, def, o.troops, o.owner, d),
        });
      }
      // 後方の砲兵の支援射撃（地上戦があるときは控えめに）
      const shells = fight ? 3 : 6;
      for (let k = 0; k < shells; k++) {
        this.queue.push({
          at: now + delay + k * (fight ? 0.7 : 0.18),
          run: () => this.fireShell(x0, z0, x1, z1, k === shells - 1 && captured),
        });
      }
      this.queue.push({
        at: now + delay,
        run: () => this.launchSortie(x0, z0, x1, z1),
      });
      if (o.sea)
        this.queue.push({
          at: now + delay,
          run: () => this.launchFleet(x0, z0, x1, z1),
        });
      if (captured) {
        handled.add(o.to);
        const from = new THREE.Color().copy(
          this.baseColor(o.to, prev.towns[o.to]?.o ?? 0, c),
        );
        this.queue.push({
          at: now + delay + (fight ? SKIRMISH_SECONDS - 0.4 : 1.6),
          run: () => {
            this.townAnim.set(o.to, {
              from,
              to: this.baseColor(o.to, this.owners[o.to], new THREE.Color()),
              start: this.time.value,
            });
            this.ignite(o.to);
            this.onSound("capture");
            this.shockwave(x1, z1, this.unitBase * 0.67 * this.unitScale * 6);
          },
        });
      }
    }
    // 出陣命令なしで落ちた町：新しい所有者の最寄りの町から砲撃してから染める
    const rest = changed.filter((id) => !handled.has(id));
    const changedAll = new Set(changed);
    for (const [i, id] of rest.entries()) {
      const t = snap.towns[id];
      if (!t) continue;
      const x1 = px(t.lon),
        z1 = pz(t.lat);
      const from = new THREE.Color().copy(
        this.baseColor(id, prev.towns[id]?.o ?? 0, c),
      );
      const delay = Math.min(slot++, 16) * 0.25;
      let src: { lon: number; lat: number } | null = null;
      if (i < 8) {
        let bd = Infinity;
        for (const o of snap.towns) {
          if (o.o !== t.o || changedAll.has(o.id)) continue;
          const d = (o.lon - t.lon) ** 2 + (o.lat - t.lat) ** 2;
          if (d < bd) {
            bd = d;
            src = o;
          }
        }
      }
      if (!focus && (t.o === player || prev.towns[id]?.o === player))
        focus = new THREE.Vector3(x1, 0, z1);
      if (src) {
        const x0 = px(src.lon),
          z0 = pz(src.lat);
        for (let k = 0; k < 4; k++)
          this.queue.push({
            at: now + delay + k * 0.2,
            run: () => this.fireShell(x0, z0, x1, z1, k === 3),
          });
        if (i < 4)
          this.queue.push({
            at: now + delay,
            run: () => this.launchSortie(x0, z0, x1, z1),
          });
      }
      this.queue.push({
        at: now + delay + (src ? 1.7 : 0),
        run: () => {
          if (!src) this.explode(x1, z1, 0.8);
          this.townAnim.set(id, {
            from,
            to: this.baseColor(id, this.owners[id], new THREE.Color()),
            start: this.time.value,
          });
          if (i < 12) this.ignite(id);
        },
      });
    }
    const k = this.unitBase / 0.045;
    const dist = this.camera.position.distanceTo(this.controls.target);
    // 地上戦が見える距離まで寄る（すでに近ければそのまま）
    if (focus) this.flyTo(focus, dist > 7 * k ? 6 * k : dist);
  }

  /** 効果音を鳴らす先（main が audio.play を渡す） */
  onSound: (kind: "cannon" | "boom" | "plane" | "naval" | "capture") => void =
    () => undefined;

  private startSkirmish(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    won: boolean,
    atk: string,
    def: string,
    troops: number,
    atkOwner = 0,
    defOwner = 0,
  ): void {
    if (this.skirmishes.length >= 6) this.skirmishes.shift();
    const nA = Math.max(6, Math.min(14, Math.round(troops / 700)));
    const nD = Math.max(5, Math.min(10, Math.round(nA * 0.75)));
    // 勝った側は倒れる兵が少ない。倒れる時刻をあらかじめ決めておく
    const fall = (n: number, share: number) =>
      Array.from({ length: n }, () =>
        Math.random() < share ? 0.5 + Math.random() * (SKIRMISH_SECONDS - 1) : Infinity,
      );
    this.skirmishes.push({
      ax,
      az,
      bx,
      bz,
      start: this.time.value,
      dur: SKIRMISH_SECONDS,
      won,
      atk,
      def,
      atkOwner,
      defOwner,
      nA,
      nD,
      tanks: this.medieval ? 0 : Math.min(3, 1 + Math.floor(troops / 6000)),
      downA: fall(nA, won ? 0.2 : 0.55),
      downD: fall(nD, won ? 0.75 : 0.25),
      shotT: [0, 0, 0],
    });
  }

  /** 兵・戦車を並べ、射撃（曳光弾・発砲炎・矢）を出す。animateMarches の中で呼ぶ */
  private animateSkirmishes(t: number, dt: number): void {
    const size = this.unitBase * this.unitScale;
    for (let si = this.skirmishes.length - 1; si >= 0; si--) {
      const sk = this.skirmishes[si];
      const age = t - sk.start;
      if (age > sk.dur + 1.2) {
        this.skirmishes.splice(si, 1);
        continue;
      }
      const dx = sk.bx - sk.ax,
        dz = sk.bz - sk.az;
      const len = Math.hypot(dx, dz) || 0.01;
      const ux = dx / len,
        uz = dz / len; // 攻め手→守り手
      const yaw = Math.atan2(ux, uz);
      const p = Math.min(1, age / sk.dur);
      // 戦場は町と町の間。勝てば攻め手は町へなだれ込み、負ければ引き下がる
      const gap = Math.min(len * 0.4, size * 14);
      const mid = 0.62;
      const cx = sk.ax + dx * mid,
        cz = sk.az + dz * mid;
      const advance =
        age > sk.dur
          ? sk.won
            ? gap * (1.1 + (age - sk.dur) * 1.5)
            : -gap * (age - sk.dur) * 0.8
          : gap * 0.9 * Math.min(1, p * 1.4);
      const line = (n: number, i: number) => (i - (n - 1) / 2) * size * 1.25;
      const pos = (side: number, n: number, i: number, back: number): [number, number] => {
        const w = line(n, i) + (hash(i * 7 + side) - 0.5) * size * 0.6;
        const along = back + (hash(i * 13 + side * 3) - 0.5) * size * 1.2;
        return [cx - uz * w + ux * along, cz + ux * w + uz * along];
      };
      const fireAt = (fx: number, fz: number, fy: number, tx: number, tz: number, arrows: boolean) => {
        const d = Math.hypot(tx - fx, tz - fz) || 0.01;
        if (arrows) {
          // 矢：放物線（sparks の重力 3.2 を前提に初速を決める）
          const T = 0.7 + Math.min(0.5, d * 0.6);
          const vy = (3.2 * T) / 2;
          this.sparks.emit(fx, fy, fz, ((tx - fx) / T) * 1.25, vy, ((tz - fz) / T) * 1.25, size * 0.35, T, 0, 0.95, 0.85, 0.6, 0.6, 0.45, 0.3);
          return;
        }
        const life = 0.16;
        for (let k = 0; k < 6; k++) {
          const back = -k * 0.018; // 弾の後ろに尾を引く
          this.fire.emit(
            fx + (tx - fx) * back, fy, fz + (tz - fz) * back,
            ((tx - fx) / life) * 1.2, 0, ((tz - fz) / life) * 1.2,
            size * (0.3 - k * 0.04), life, -0.3, 1, 0.92, 0.55, 1, 0.5, 0.1,
          );
        }
        this.sparks.emit(fx, fy, fz, 0, size * 4, 0, size * 0.55, 0.06, 0, 1, 0.85, 0.4); // 発砲炎
        if (Math.random() < 0.5)
          this.smoke.emit(tx, groundY(tx, tz) + size * 0.2, tz, 0, size * 3, 0, size * 0.9, 0.7, 1.6, 0.45, 0.4, 0.32); // 着弾の土煙
      };
      const sides: [string, number, number[], number, number, number][] = [
        [sk.atk, sk.nA, sk.downA, -gap + advance, 1, sk.atkOwner],
        [sk.def, sk.nD, sk.downD, size * 2, -1, sk.defOwner],
      ];
      for (const [color, n, down, back, dir, owner] of sides) {
        const face = dir > 0 ? yaw : yaw + Math.PI;
        const enemy = dir > 0 ? sides[1] : sides[0];
        for (let i = 0; i < n; i++) {
          // 守り手は勝敗が決まったら消える（町を取られた／撃退した）
          if (dir < 0 && age > sk.dur && sk.won) continue;
          const [x, z] = pos(dir, n, i, back);
          const y = groundY(x, z);
          const fell = age - down[i];
          const moving = dir > 0 && fell < 0 && (age < sk.dur * 0.7 || age > sk.dur) ? 1 : 0;
          const idx = this.soldiers.push(x, y, z, face, size, color, moving, owner);
          if (idx < 0) continue;
          if (fell > 0) {
            this.soldiers.set(idx, x, y, z, face, size, -Math.min(1, fell / 0.35) * Math.PI * 0.5);
            continue;
          }
          if (age > sk.dur) continue;
          // 1秒に約1.5発。狙いは敵の列のどこか
          if (Math.random() < dt * 1.5) {
            const j = Math.floor(Math.random() * enemy[1]);
            const [tx, tz] = pos(enemy[4], enemy[1], j, enemy[3]);
            const c = Math.cos(face),
              s2 = Math.sin(face);
            const mx = x + (0.24 * c + 0.42 * s2) * size,
              mz = z + (-0.24 * s2 + 0.42 * c) * size;
            fireAt(mx, mz, y + size * 0.65, tx, tz, this.medieval);
          }
        }
      }
      // 戦車：歩兵の後ろから前進し、主砲を撃つたびに反動で下がる
      for (let k = 0; k < sk.tanks; k++) {
        const w = (k - (sk.tanks - 1) / 2) * size * 4;
        const since = t - sk.shotT[k];
        const recoil = since < 0.25 ? (1 - since / 0.25) * size * 0.35 : 0;
        const along = -gap + advance - size * 3 - recoil;
        const x = cx - uz * w + ux * along,
          z = cz + ux * w + uz * along;
        const y = groundY(x, z);
        this.tanks.push(x, y, z, yaw, size * 0.85, sk.atk, 0);
        if (age < sk.dur * 0.7 && Math.random() < dt * 0.25)
          this.smoke.emit(x - ux * size * 0.5, y + size * 0.1, z - uz * size * 0.5, 0, size, 0, size * 0.8, 1.2, 1.5, 0.35, 0.32, 0.28); // 履帯の土埃
        if (age < sk.dur && since > 0.9 + hash(k + si) * 0.6) {
          sk.shotT[k] = t;
          const mx = x + ux * size * 0.7,
            mz = z + uz * size * 0.7,
            my = y + size * 0.35;
          for (let q = 0; q < 6; q++)
            this.fire.emit(mx, my, mz, ux * size * (6 + q * 3), size * Math.random() * 2, uz * size * (6 + q * 3), size * (0.9 - q * 0.1), 0.12, 1, 1, 0.85, 0.5, 1, 0.35, 0.05);
          for (let q = 0; q < 4; q++)
            this.smoke.emit(mx, my, mz, ux * size * 3 + (Math.random() - 0.5) * size * 2, size * 1.5, uz * size * 3 + (Math.random() - 0.5) * size * 2, size * 1.2, 1.4, 2, 0.5, 0.48, 0.45);
          const j = Math.floor(Math.random() * sk.nD);
          const [tx, tz] = pos(-1, sk.nD, j, size * 2);
          fireAt(mx, mz, my, tx, tz, false);
          this.queue.push({ at: t + 0.18, run: () => this.explode(tx, tz, 0.35) });
          this.onSound("cannon");
        }
      }
    }
  }

  private fireShell(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    big: boolean,
  ): void {
    this.onSound("cannon");
    const len = Math.hypot(x1 - x0, z1 - z0);
    const j = this.unitBase * 2.7 * this.unitScale;
    this.shells.push({
      x0: x0 + (Math.random() - 0.5) * j,
      z0: z0 + (Math.random() - 0.5) * j,
      x1: x1 + (Math.random() - 0.5) * j * 2,
      z1: z1 + (Math.random() - 0.5) * j * 2,
      t: 0,
      dur: 0.7 + len * 0.08,
      h: 0.25 + len * 0.25,
      big,
    });
  }

  private explode(x: number, z: number, power: number): void {
    this.onSound("boom");
    const s = this.unitBase * 0.67 * this.unitScale * power;
    const y = groundY(x, z) + s * 0.3;
    this.fire.emit(
      x,
      y + s,
      z,
      0,
      0,
      0,
      s * 5,
      0.18,
      0.5,
      0.9,
      0.7,
      0.45,
      0.6,
      0.25,
      0.05,
    );
    for (let i = 0; i < 16 * power; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.4 + Math.random()) * s * 9;
      this.fire.emit(
        x,
        y,
        z,
        Math.cos(a) * v,
        Math.random() * v * 1.3,
        Math.sin(a) * v,
        s * (1.4 + Math.random() * 1.6),
        0.45 + Math.random() * 0.45,
        1.2,
        0.75,
        0.42,
        0.12,
        0.45,
        0.08,
        0.02,
      );
    }
    for (let i = 0; i < 26 * power; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.6 + Math.random() * 1.4) * s * 16;
      this.sparks.emit(
        x,
        y,
        z,
        Math.cos(a) * v,
        (0.6 + Math.random()) * v,
        Math.sin(a) * v,
        s * 0.6,
        0.6 + Math.random() * 0.7,
        -0.5,
        1,
        0.9,
        0.5,
        1,
        0.35,
        0.05,
      );
    }
    for (let i = 0; i < 14 * power; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = Math.random() * s * 3;
      const g = 0.12 + Math.random() * 0.1;
      this.smoke.emit(
        x + Math.cos(a) * s,
        y + s,
        z + Math.sin(a) * s,
        Math.cos(a) * v,
        s * (2 + Math.random() * 3),
        Math.sin(a) * v,
        s * (1.8 + Math.random() * 1.8),
        2 + Math.random() * 1.8,
        1.6,
        g,
        g * 0.95,
        g * 0.9,
        g * 0.6,
        g * 0.6,
        g * 0.6,
      );
    }
    this.flash.position.set(x, y + s * 4, z);
    this.flash.distance = s * 22;
    this.flashLevel = Math.max(this.flashLevel, 1.4 * power);
    this.shockwave(x, z, s * 3);
    const d = this.camera.position.distanceTo(new THREE.Vector3(x, 0, z));
    const viewDist = this.camera.position.distanceTo(this.controls.target);
    if (d < viewDist * 2) this.shake = Math.min(1, this.shake + 0.35 * power);
  }

  private shockwave(x: number, z: number, power: number): void {
    const ring = this.rings.find((r) => !r.visible);
    if (!ring) return;
    ring.visible = true;
    ring.position.set(x, groundY(x, z) + 0.01, z);
    ring.userData = { born: this.time.value, size: power };
  }

  // ---------- 交通（鉄道・高速道路・空路） ----------
  /** 折れ線の距離 d の位置と向き（d は 0〜全長で往復させる） */
  private along(
    path: { pts: [number, number][]; cum: number[] },
    d: number,
  ): [number, number, number] {
    const total = path.cum[path.cum.length - 1];
    let u = ((d % (2 * total)) + 2 * total) % (2 * total);
    const back = u > total;
    if (back) u = 2 * total - u;
    let i = 1;
    while (i < path.cum.length - 1 && path.cum[i] < u) i++;
    const [ax, az] = path.pts[i - 1],
      [bx, bz] = path.pts[i];
    const seg = path.cum[i] - path.cum[i - 1] || 1;
    const f = (u - path.cum[i - 1]) / seg;
    const yaw = Math.atan2(bx - ax, bz - az) + (back ? Math.PI : 0);
    return [ax + (bx - ax) * f, az + (bz - az) * f, yaw];
  }

  private animateTraffic(t: number, dist: number): void {
    const k = this.unitBase / 0.045;
    const show = this.unitsVisible && dist < 30 * k;
    this.trains.begin();
    this.cars.begin();
    this.airliners.begin();
    if (show && this.snap && !this.medieval) {
      // 列車と車は部隊より小さく（遠景でも太い棒に見えないように）
      const size = this.unitBase * Math.min(this.unitScale, 2.5) * 0.55;
      const gauge = size * 0.08;
      for (const [r, path] of this.routePaths.entries()) {
        const total = path.cum[path.cum.length - 1];
        if (path.kind === "highway") {
          // 上下線に数台ずつ
          for (let c = 0; c < 8; c++) {
            const d = t * size * 4 + (c / 8) * 2 * total;
            const [x, z, yaw] = this.along(path, d);
            const side = (Math.floor(d / total) % 2 ? 1 : -1) * size * 0.25;
            this.cars.push(
              x + Math.cos(yaw) * side,
              groundY(x, z) + gauge,
              z - Math.sin(yaw) * side,
              yaw,
              size * 0.55,
              ["#c8c8c8", "#8b1f1a", "#1f3b6b", "#e0e0d6"][(c + r) % 4],
              0,
            );
          }
        } else {
          const fast = path.kind === "shinkansen";
          const cars = fast ? 8 : 5;
          for (let n = 0; n < (fast ? 2 : 1); n++) {
            const head = t * size * (fast ? 9 : 5) + n * total;
            for (let c = 0; c < cars; c++) {
              const [x, z, yaw] = this.along(path, head - c * size * 1.05);
              this.trains.push(
                x,
                groundY(x, z) + gauge,
                z,
                yaw,
                size,
                c === 0
                  ? fast
                    ? "#f2f2f2"
                    : "#3d5c3a"
                  : fast
                    ? "#e8eef2"
                    : "#7c6f5a",
                0,
              );
            }
          }
        }
      }
      // 空路：県庁（首都）どうしを旅客機が行き交う
      const caps = this.snap.prefs
        .map((p) => this.snap?.towns[p.cap])
        .filter((x): x is NonNullable<typeof x> => !!x);
      for (let i = 0; i < Math.min(10, caps.length); i++) {
        const a = caps[(i * 7) % caps.length],
          b = caps[(i * 13 + 5) % caps.length];
        if (a === b) continue;
        const ax = px(a.lon),
          az = pz(a.lat),
          bx = px(b.lon),
          bz = pz(b.lat);
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const p = ((t * size * 6) / len + i * 0.17) % 1;
        const y =
          groundY(ax + (bx - ax) * p, az + (bz - az) * p) +
          Math.sin(p * Math.PI) * Math.min(len * 0.15, size * 14) +
          size;
        const idx = this.airliners.push(
          ax + (bx - ax) * p,
          y,
          az + (bz - az) * p,
          0,
          size * 1.4,
          "#f4f4f4",
          0,
        );
        if (idx >= 0)
          this.airliners.set(
            idx,
            ax + (bx - ax) * p,
            y,
            az + (bz - az) * p,
            Math.atan2(bx - ax, bz - az),
            size * 1.4,
          );
      }
    }
    this.trains.end();
    this.cars.end();
    this.airliners.end();
  }

  // ---------- 爆撃・艦砲射撃・炎上 ----------
  /** 攻撃元から目標へ爆撃機3機の編隊を飛ばす（戦闘機の有無に関係なく出す演出） */
  private launchSortie(x0: number, z0: number, x1: number, z1: number): void {
    if (this.medieval) return; // 中世に爆撃機はいない
    this.onSound("plane");
    const len = Math.hypot(x1 - x0, z1 - z0);
    this.sorties.push({
      x0,
      z0,
      x1,
      z1,
      start: this.time.value,
      dur: 2.2 + len * 0.05,
      dropped: false,
    });
  }

  /** 沖合に戦艦2隻を置き、目標へ艦砲射撃させる */
  private launchFleet(x0: number, z0: number, x1: number, z1: number): void {
    const len = Math.hypot(x0 - x1, z0 - z1) || 1;
    const off = Math.min(len * 0.35, this.unitBase * this.unitScale * 22);
    const dx = (x0 - x1) / len,
      dz = (z0 - z1) / len;
    for (const side of [-1, 1]) {
      const x = x1 + dx * off - dz * side * off * 0.25,
        z = z1 + dz * off + dx * side * off * 0.25;
      this.fleets.push({
        x,
        z,
        tx: x1,
        tz: z1,
        yaw: Math.atan2(x1 - x, z1 - z),
        until: this.time.value + 4.5,
        nextShot: this.time.value + 0.3 * (side + 1),
      });
    }
  }

  private animateSorties(t: number): void {
    this.bombers.begin();
    const size = this.unitBase * this.unitScale;
    this.sorties = this.sorties.filter((s) => t - s.start < s.dur);
    for (const s of this.sorties) {
      // 攻撃元の手前から目標の先まで飛び抜ける。目標の真上（p≈0.6）で投弾
      const p = (t - s.start) / s.dur;
      const sx = s.x0 - (s.x1 - s.x0) * 0.3,
        sz = s.z0 - (s.z1 - s.z0) * 0.3;
      const ex = s.x1 + (s.x1 - s.x0) * 0.4,
        ez = s.z1 + (s.z1 - s.z0) * 0.4;
      const yaw = Math.atan2(ex - sx, ez - sz);
      for (let i = 0; i < 3; i++) {
        const lx = (i - 1) * size * 1.6,
          lz = -Math.abs(i - 1) * size * 1.4;
        const x = sx + (ex - sx) * p + Math.cos(yaw) * lx + Math.sin(yaw) * lz;
        const z = sz + (ez - sz) * p - Math.sin(yaw) * lx + Math.cos(yaw) * lz;
        const by = groundY(x, z) + size * 9;
        const idx = this.bombers.push(x, by, z, yaw, size * 1.5, "#ffffff", 0);
        if (idx >= 0) this.bombers.set(idx, x, by, z, yaw, size * 1.5);
        if (!s.dropped && p > 0.56) {
          for (let b = 0; b < 4; b++)
            this.sparks.emit(
              x,
              by - size * 0.5,
              z,
              0,
              -size * 2,
              0,
              size * 0.5,
              0.75,
              0,
              0.2,
              0.2,
              0.2,
            );
        }
      }
      if (!s.dropped && p > 0.56) {
        s.dropped = true;
        for (let b = 0; b < 5; b++) {
          const jx = (hash(b + s.start) - 0.5) * size * 5,
            jz = (hash(b * 3 + s.start) - 0.5) * size * 5;
          this.queue.push({
            at: t + 0.7 + b * 0.12,
            run: () => this.explode(s.x1 + jx, s.z1 + jz, 0.7),
          });
        }
      }
    }
    this.bombers.end();
  }

  private animateFleets(t: number): void {
    this.warships.begin();
    const size = this.unitBase * this.unitScale;
    this.fleets = this.fleets.filter((f) => t < f.until);
    for (const [x, z, yaw] of this.escorts)
      this.warships.push(x, -0.005, z, yaw, size * 2.2, "#ffffff", 0);
    for (const f of this.fleets) {
      const bob = Math.sin(t * 2 + f.x) * size * 0.05;
      const idx = this.warships.push(
        f.x,
        -0.005 + bob,
        f.z,
        f.yaw,
        size * 2.2,
        "#ffffff",
        0,
      );
      if (idx >= 0)
        this.warships.set(
          idx,
          f.x,
          -0.005 + bob,
          f.z,
          f.yaw,
          size * 2.2,
          0,
          Math.sin(t * 1.3 + f.z) * 0.03,
        );
      if (t >= f.nextShot) {
        f.nextShot = t + 0.55;
        this.onSound("naval");
        // 砲口の閃光と砲煙、そして目標への砲弾
        this.fire.emit(
          f.x + Math.sin(f.yaw) * size * 1.5,
          size * 0.9,
          f.z + Math.cos(f.yaw) * size * 1.5,
          0,
          0,
          0,
          size * 3,
          0.15,
          0.4,
          1,
          0.85,
          0.5,
          1,
          0.4,
          0.1,
        );
        this.smoke.emit(
          f.x,
          size * 0.9,
          f.z,
          0,
          size * 0.6,
          0,
          size * 1.6,
          1.6,
          1.5,
          0.5,
          0.5,
          0.48,
        );
        this.fireShell(f.x, f.z, f.tx, f.tz, false);
      }
    }
    this.warships.end();
  }

  /** 燃えている町から炎と黒煙を上げ続ける */
  private animateBurning(): void {
    if (!this.burning.size || !this.snap) return;
    const t = this.time.value;
    const size = this.unitBase * Math.min(this.unitScale, 1.5);
    let n = 0;
    for (const [id, until] of this.burning) {
      if (t > until) {
        this.burning.delete(id);
        this.layoutScale = 0; // 崩れた首都の建物を元に戻す
        continue;
      }
      if (n++ > 12 || Math.random() > 0.25) continue;
      const town = this.snap.towns[id];
      if (!town) continue;
      const x = px(town.lon) + (Math.random() - 0.5) * size * 2,
        z = pz(town.lat) + (Math.random() - 0.5) * size * 2;
      this.fire.emit(
        x,
        groundY(x, z) + size * 0.2,
        z,
        0,
        size * 0.8,
        0,
        size * (0.4 + Math.random() * 0.4),
        0.5,
        0.6,
        1,
        0.6,
        0.2,
        0.6,
        0.1,
        0.02,
      );
      // 煙は細く短く、薄い灰色にして地図を隠さない
      const g = 0.3 + Math.random() * 0.1;
      this.smoke.emit(
        x,
        groundY(x, z) + size * 0.6,
        z,
        size * 0.15,
        size * 1.2,
        0,
        size * 0.7,
        1.6,
        1.4,
        g,
        g,
        g,
        g * 1.5,
        g * 1.5,
        g * 1.5,
      );
    }
  }

  private ignite(townId: number, seconds = 15): void {
    this.burning.set(townId, this.time.value + seconds);
    this.layoutScale = 0;
  }

  /** 源平・戦国の社寺・城を置く（空で消す） */
  setEraSites(items: EraSite[]): void {
    for (const s of this.eraSites) {
      this.world.remove(s.mesh);
      s.mesh.geometry.dispose();
    }
    this.eraSites = [];
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
    for (const kind of Object.keys(ERA_SHAPES) as EraSiteKind[]) {
      const mine = items.filter((it) => it.kind === kind);
      if (!mine.length) continue;
      const mesh = new THREE.InstancedMesh(ERA_SHAPES[kind](), material, mine.length);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.setColorAt(0, new THREE.Color());
      this.world.add(mesh);
      this.eraSites.push({ mesh, items: mine });
    }
    this.layoutScale = 0;
  }

  /** その月の姿にする：無いものは大きさ0、焼け跡は低く黒く */
  private layoutEraSites(bsize: number): void {
    const snap = this.snap;
    if (!snap || !this.eraSites.length) return;
    const m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      v = new THREE.Vector3(),
      sc = new THREE.Vector3(),
      c = new THREE.Color();
    for (const s of this.eraSites) {
      s.items.forEach((it, i) => {
        const state = eraSiteState(it, snap.year ?? 0, snap.month ?? 1);
        const x = px(it.lon),
          z = pz(it.lat);
        const k = bsize * 1.5 * (it.scale ?? 1) * (state === 0 ? 0 : 1);
        q.setFromEuler(new THREE.Euler(0, hash(i * 7 + it.lon) * 0.6 - 0.3, 0));
        s.mesh.setMatrixAt(i, m4.compose(v.set(x, groundY(x, z), z), q, sc.set(k, state === 2 ? k * 0.22 : k, k)));
        s.mesh.setColorAt(i, state === 2 ? c.set(0x2e2a26) : c.set(0xffffff));
      });
      s.mesh.instanceMatrix.needsUpdate = true;
      if (s.mesh.instanceColor) s.mesh.instanceColor.needsUpdate = true;
    }
  }

  /** 名所を置く：items は [経度, 緯度, 種類, 名称, 町ID] */
  setSites(items: [number, number, number, string, number][]): void {
    for (const s of this.sites) {
      this.world.remove(s.mesh);
      s.mesh.geometry.dispose();
    }
    this.sites = [];
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.75,
    });
    LANDMARK_SHAPES.forEach((make, type) => {
      const mine = items
        .filter((it) => it[2] === type)
        .map((it) => [px(it[0]), pz(it[1])] as [number, number]);
      if (!mine.length) return;
      const mesh = new THREE.InstancedMesh(make(), material, mine.length);
      mesh.frustumCulled = false;
      this.world.add(mesh);
      this.sites.push({ mesh, items: mine });
    });
    this.layoutScale = 0;
  }

  /** 月送り：約3秒で日が沈み、夜が明ける */
  nightAndDay(): void {
    this.cycleStart = this.time.value;
  }

  /** night: 0=昼 1=夜。太陽・空・霧・街明かりをまとめて変える */
  private applyLight(night: number): void {
    const dusk = Math.sin(Math.min(night, 1) * Math.PI); // 夕焼け・朝焼けの色は中間で強く
    this.sun.intensity = 2.4 * (1 - 0.82 * night);
    this.sun.color
      .setRGB(1, 0.94 - 0.25 * dusk, 0.85 - 0.45 * dusk)
      .lerp(new THREE.Color(0x8fa8ff), night * 0.7);
    this.sky.intensity = 1.1 * (1 - 0.7 * night);
    (this.scene.fog as THREE.Fog).color
      .copy(FOG_COLOR)
      .multiplyScalar(1 - 0.6 * night);
    (
      this.buildings.mesh.material as THREE.MeshStandardMaterial
    ).emissiveIntensity = night * 1.8;
  }

  // ---------- フレーム ----------
  private frame(): void {
    if (!this.el.clientWidth || document.hidden) return;
    const start = performance.now();
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = (this.time.value += dt);
    this.frameDt = dt;

    if (this.fly) {
      const k = 1 - Math.exp(-dt * 3.2);
      const target = this.controls.target;
      const offset = this.camera.position.clone().sub(target);
      const dist = offset.length();
      const nextDist = dist + (this.fly.dist - dist) * k;
      target.lerp(this.fly.target, k);
      this.camera.position.copy(target).add(offset.setLength(nextDist));
      this.fly.t += dt;
      if (
        this.fly.t > 2.5 ||
        (target.distanceTo(this.fly.target) < 0.01 &&
          Math.abs(nextDist - this.fly.dist) < 0.02)
      )
        this.fly = null;
    }
    this.controls.update();
    const dist = this.camera.position.distanceTo(this.controls.target);

    // 演出キュー
    if (this.queue.length) {
      this.queue.sort((a, b) => a.at - b.at);
      while (this.queue.length && this.queue[0].at <= t)
        this.queue.shift()?.run();
    }
    this.updateShells(dt);
    this.fire.update(dt);
    this.sparks.update(dt);
    this.smoke.update(dt);
    for (const ring of this.rings) {
      if (!ring.visible) continue;
      const age = t - ring.userData.born;
      const life = 0.9;
      if (age > life) {
        ring.visible = false;
        continue;
      }
      ring.scale.setScalar(ring.userData.size * (0.3 + age * 3));
      (ring.material as THREE.MeshBasicMaterial).opacity =
        (1 - age / life) * 0.55;
    }
    if (this.cycleStart >= 0) {
      const p = (t - this.cycleStart) / 3.2;
      if (p >= 1) {
        this.cycleStart = -1;
        this.applyLight(this.tileMode === "photo" ? 1 : 0);
      } else
        this.applyLight(
          Math.max(
            this.tileMode === "photo" ? 1 : 0,
            Math.pow(Math.sin(p * Math.PI), 0.7),
          ),
        );
    }
    this.flashLevel *= Math.exp(-dt * 9);
    this.flash.intensity = this.flashLevel;
    if (this.townAnim.size) {
      const c = new THREE.Color();
      const white = new THREE.Color(1.6, 1.3, 0.8);
      for (const [id, anim] of this.townAnim) {
        const p = Math.min(1, (t - anim.start) / 1.4);
        if (p < 0.25) c.copy(anim.from).lerp(white, p / 0.25);
        else c.copy(white).lerp(anim.to, (p - 0.25) / 0.75);
        this.paintTown(id, c);
        if (p >= 1) this.townAnim.delete(id);
      }
    }

    // ズームに応じた部隊スケール
    const k = this.unitBase / 0.045; // 戦域の縮尺（日本=1）
    const scale = THREE.MathUtils.clamp(dist / (2.6 * k), 1, 7);
    if (
      Math.abs(scale - this.layoutScale) / Math.max(this.layoutScale, 0.001) >
      0.12
    ) {
      this.unitScale = scale;
      this.layoutScale = scale;
      this.layoutUnits();
    }
    this.animateMarches(t);
    this.animatePlanes(t);
    this.animateTraffic(t, dist);
    this.animateSorties(t);
    this.animateFleets(t);
    this.animateBurning();
    if (this.supplyLines)
      this.supplyLines.material.dashOffset -= dt * this.unitBase * 6;
    if (this.frontBorders) {
      // HOI4風：前線は流れる破線で脈打つ
      const m = this.frontBorders.material;
      m.dashOffset -= dt * this.unitBase * 8;
      m.opacity = 0.7 + 0.3 * Math.sin(t * 3);
    }

    // 遠近に応じた表示
    const near = THREE.MathUtils.clamp((26 * k - dist) / (14 * k), 0, 1);
    (this.townLines.material as THREE.LineBasicMaterial).opacity = 0.38 * near;
    this.townLines.visible = near > 0.01;
    for (const line of this.routeLines) line.visible = dist < 30 * k;
    for (const s of this.sites) s.mesh.visible = dist < 14 * k; // 名所は寄ったときだけ
    // 国名は領土に貼りついた大きさのまま。画面を覆うほど寄ったら薄くして消す（小さな国の名前は寄ると読める）
    const view = 2 * dist * Math.tan((this.camera.fov * Math.PI) / 360);
    const right = this.camera.matrixWorld.elements;
    for (const { parts } of this.labels.values())
      for (const p of parts) {
        const opacity = THREE.MathUtils.clamp((0.24 - p.size / view) / 0.1, 0, 0.95);
        p.mesh.visible = opacity > 0.01;
        p.mesh.material.opacity = opacity;
        const along = p.dirX * right[0] + p.dirZ * right[2];
        if (p.flipped ? along > 0.1 : along < -0.1) {
          p.flipped = !p.flipped;
          p.mesh.geometry.setDrawRange(p.flipped ? p.n * 6 : 0, p.n * 6);
        }
      }
    const cloud = THREE.MathUtils.clamp((dist - 40 * k) / (60 * k), 0, 0.22);
    for (const [i, c] of this.clouds.entries()) {
      c.visible = cloud > 0.01;
      c.material.opacity = cloud;
      c.position.x += dt * 0.12 * k * (0.5 + hash(i));
      if (c.position.x > this.bounds.max.x + 10 * k)
        c.position.x = this.bounds.min.x - 10 * k;
    }
    const fog = this.scene.fog as THREE.Fog;
    fog.near = dist * 1.6;
    fog.far = dist * 4 + 40;
    (this.ocean.material as THREE.ShaderMaterial).uniforms.uFar.value =
      dist * 4 + 40;

    // 影は近景のみ（太陽と影カメラを注視点に追従）
    const shadows = dist < 22 * k && !this.lowQuality;
    this.sun.castShadow = shadows;
    if (shadows) {
      const target = this.controls.target;
      this.sun.target.position.copy(target);
      this.sun.position
        .copy(target)
        .add(new THREE.Vector3(-0.5, 1, 0.4).multiplyScalar(dist * 1.5 + 4));
      const cam = this.sun.shadow.camera;
      const r = dist * 1.1 + 1;
      if (Math.abs(cam.right - r) > r * 0.1) {
        cam.left = -r;
        cam.right = r;
        cam.top = r;
        cam.bottom = -r;
        cam.near = 0.1;
        cam.far = dist * 5 + 20;
        cam.updateProjectionMatrix();
      }
    }

    // カメラ揺れ
    let shakeOffset: THREE.Vector3 | null = null;
    if (this.shake > 0.001) {
      const amp = this.shake * dist * 0.012;
      shakeOffset = new THREE.Vector3(
        (Math.random() - 0.5) * amp,
        (Math.random() - 0.5) * amp,
        (Math.random() - 0.5) * amp,
      );
      this.camera.position.add(shakeOffset);
      this.shake *= Math.exp(-dt * 4);
    }
    this.camera.updateMatrixWorld();
    this.updateCounters(dist);

    if (this.lowQuality) this.renderer.render(this.scene, this.camera);
    else this.composer.render(dt);
    if (shakeOffset) this.camera.position.sub(shakeOffset);

    // 重い端末では自動で画質を下げる
    this.frameMs = this.frameMs * 0.95 + (performance.now() - start) * 0.05;
    if (!this.lowQuality && this.frameMs > 24) {
      if (++this.slowFrames > 120) {
        this.lowQuality = true;
        this.renderer.setPixelRatio(1);
        this.resize();
      }
    } else this.slowFrames = 0;
  }

  private updateShells(dt: number): void {
    const s = this.unitBase * 1.1 * this.unitScale;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.t += dt / sh.dur;
      const p = Math.min(1, sh.t);
      const x = sh.x0 + (sh.x1 - sh.x0) * p;
      const z = sh.z0 + (sh.z1 - sh.z0) * p;
      const y =
        groundY(sh.x0, sh.z0) * (1 - p) +
        groundY(sh.x1, sh.z1) * p +
        Math.sin(p * Math.PI) * sh.h;
      this.fire.emit(
        x,
        y,
        z,
        0,
        0,
        0,
        s * 0.7,
        0.12,
        -0.5,
        1,
        0.8,
        0.5,
        0.9,
        0.3,
        0.05,
      );
      this.smoke.emit(x, y, z, 0, 0, 0, s * 0.45, 0.8, 1.4, 0.3, 0.29, 0.27);
      if (p >= 1) {
        this.explode(sh.x1, sh.z1, sh.big ? 1.8 : 0.75);
        this.shells.splice(i, 1);
      }
    }
  }

  private animateMarches(t: number): void {
    const size = this.unitBase * this.unitScale;
    this.soldiers.count = this.garrisonCount;
    this.tanks.count = this.tankCount;
    this.ships.begin();
    this.escorts.length = 0;
    for (const m of this.marches) {
      const speed = (this.unitBase * 4 * this.unitScale) / m.len;
      const span = Math.min(0.5, (m.n * size * 1.3) / m.len);
      for (let i = 0; i < m.n; i++) {
        const p = ((t * speed + (i / m.n) * span) % 0.86) + 0.02;
        const u = 1 - p;
        const x = u * u * m.ax + 2 * u * p * m.cx + p * p * m.bx;
        const z = u * u * m.az + 2 * u * p * m.cz + p * p * m.bz;
        const dx = 2 * u * (m.cx - m.ax) + 2 * p * (m.bx - m.cx);
        const dz = 2 * u * (m.cz - m.az) + 2 * p * (m.bz - m.cz);
        const yaw = Math.atan2(dx, dz);
        const side = ((i % 2) - 0.5) * size * 0.9;
        const ox = Math.cos(yaw) * side,
          oz = -Math.sin(yaw) * side;
        if (m.sea && i === 0)
          this.escorts.push([
            x + Math.cos(yaw) * size * 2.5,
            z - Math.sin(yaw) * size * 2.5,
            yaw,
          ]); // 船団の護衛の戦艦
        if (m.sea) this.ships.push(x, -0.005, z, yaw, size * 1.2, m.color, 0);
        else if (i % 5 === 4 && !this.medieval)
          this.tanks.push(
            x + ox,
            groundY(x + ox, z + oz),
            z + oz,
            yaw,
            size * 0.85,
            m.color,
            0,
          );
        else
          this.soldiers.push(
            x + ox,
            groundY(x + ox, z + oz),
            z + oz,
            yaw,
            size,
            m.color,
            1,
            m.owner,
          );
      }
    }
    this.animateSkirmishes(t, this.frameDt);
    this.soldiers.end();
    this.syncBanners();
    this.tanks.end();
    this.ships.end();
  }

  private animatePlanes(t: number): void {
    const snap = this.snap;
    this.planes.begin();
    if (snap && this.unitsVisible && !this.medieval) {
      const self = snap.self;
      const count = Math.min(9, Math.floor(self.air / 12));
      const march = this.marches.find((m) => m.owner === snap.player);
      const capital = snap.towns[snap.prefs[snap.player - 1]?.cap ?? -1];
      const cx = march ? march.bx : capital ? px(capital.lon) : 0;
      const cz = march ? march.bz : capital ? pz(capital.lat) : 0;
      const size = this.unitBase * 1.33 * this.unitScale;
      const r = size * 9;
      const color = colorOf(snap.player);
      for (let i = 0; i < count; i++) {
        const wing = Math.floor(i / 3);
        const a = t * 0.6 + wing * 2.1;
        const slot = (i % 3) - 1;
        const rr = r + Math.abs(slot) * size * 1.4;
        const lag = slot === 0 ? 0 : (size * 1.2) / rr;
        const ang = a - lag;
        const x = cx + Math.cos(ang) * rr + slot * size * 0.2;
        const z = cz + Math.sin(ang) * rr;
        const y = groundY(x, z) + size * (7 + wing * 1.5);
        const idx = this.planes.push(x, y, z, 0, size, color, 0);
        if (idx >= 0) this.planes.set(idx, x, y, z, -ang, size, 0, -0.45);
      }
    }
    this.planes.end();
  }

  private readonly proj = new THREE.Vector3();

  private updateCounters(dist: number): void {
    const key =
      this.camera.matrixWorld.elements.map((v) => v.toFixed(4)).join(",") +
      this.counters.length +
      this.unitsVisible;
    if (key === this.camKey) return;
    this.camKey = key;
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    const lift = this.unitBase * this.unitScale * 1.6;
    const show = dist > 1.6 * (this.unitBase / 0.045);
    const placed: number[] = [];
    for (const { el, stack } of this.counters) {
      this.proj
        .set(stack.x, groundY(stack.x, stack.z) + lift, stack.z)
        .project(this.camera);
      const visible =
        show &&
        this.proj.z < 1 &&
        Math.abs(this.proj.x) < 1.05 &&
        Math.abs(this.proj.y) < 1.05;
      if (!visible) {
        if (el.style.display !== "none") el.style.display = "none";
        continue;
      }
      const sx = ((this.proj.x + 1) / 2) * w;
      const sy = ((1 - this.proj.y) / 2) * h;
      // counters は兵力順なので、先に置いたものと重なる小部隊は隠す
      let overlap = false;
      for (let i = 0; i < placed.length && !overlap; i += 2)
        overlap =
          Math.abs(placed[i] - sx) < 34 && Math.abs(placed[i + 1] - sy) < 15;
      if (overlap) {
        if (el.style.display !== "none") el.style.display = "none";
        continue;
      }
      placed.push(sx, sy);
      el.style.display = "";
      el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -100%)`;
    }
  }
}
