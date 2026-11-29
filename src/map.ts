// 勢力色（3D戦域マップ・UI共通）

export type TileMode = "std" | "terrain" | "photo";

let activePlayer = 1;

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const s = saturation / 100;
  const l = lightness / 100;
  const k = (n: number): number => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number): number =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const hex = (value: number): string =>
    Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${hex(channel(0))}${hex(channel(8))}${hex(channel(4))}`;
}

export function setPlayer(id: number): void {
  activePlayer = id;
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const MAP_COLORS = {
  boundary: cssVar("--color-map-boundary"),
  highlight: cssVar("--color-map-highlight"),
  march: cssVar("--color-map-march"),
  neutral: cssVar("--color-map-neutral"),
  player: cssVar("--color-map-player"),
};

export function colorOf(id: number): string {
  if (id <= 0) return MAP_COLORS.neutral;
  if (id === activePlayer) return MAP_COLORS.player;
  const hue = Math.round((id * 137.508 + 22) % 360);
  const saturation = 28 + (id % 3) * 7;
  const lightness = 34 + (id % 4) * 4;
  return hslToHex(hue, saturation, lightness);
}

