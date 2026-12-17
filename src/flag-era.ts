/** 旗の名前に書かれた年から、その旗が使われていた時代を出す（旗の選択画面の「時代」用） */

/** 「(1867–1918)」「1912-1959」「1890–95」「(1914)」→ [始め, 終わり]。年が無ければ null */
export function yearsOf(name: string): [number, number] | null {
  const range = /(?<!\d)(1\d{3}|20[0-2]\d)\s*(?:[-–—~]|to)\s*(1\d{3}|20[0-2]\d|\d{2})(?!\d)/.exec(name);
  if (range) {
    const a = Number(range[1]), b = Number(range[2].length === 2 ? range[1].slice(0, 2) + range[2] : range[2]);
    if (b >= a) return [a, b];
  }
  const one = /(?<!\d)(1\d{3}|20[0-2]\d)(?!\d)/.exec(name);
  return one ? [Number(one[1]), Number(one[1])] : null;
}

/** near：年が1つだけの旗は「その年に定めた旗」が多いので、少し前の年から拾う */
export const FLAG_ERAS = [
  { label: "中世まで", from: 0, to: 1499, near: 0 },
  { label: "近世（1500〜1788）", from: 1500, to: 1788, near: 1500 },
  { label: "革命〜19世紀（1789〜1913）", from: 1789, to: 1913, near: 1789 },
  { label: "第一次世界大戦", from: 1914, to: 1918, near: 1905 },
  { label: "第二次世界大戦", from: 1939, to: 1945, near: 1930 },
  { label: "戦後・現代", from: 1946, to: 9999, near: 1946 },
];

// 名前に年の無い今の国旗のうち、当時も同じ（か、ほぼ同じ）図柄だった国
const SINCE_WW1 = "AR AU BE BG BO CH CL CO CR CU DK DO FR GB JP LR LU MC NL NO NZ PA PE PT RO RU SE SV TH TR UY".split(" ");
const SINCE_WW2 = "EE FI IE IS LT LV PL".split(" ");

export function erasOf(name: string, src = ""): string[] {
  const iso = /iso-([A-Z]{2})\.svg$/.exec(src)?.[1];
  if (iso) {
    const was = SINCE_WW1.includes(iso) ? ["第一次世界大戦"] : [];
    if (iso !== "RU" && (was.length || SINCE_WW2.includes(iso))) was.push("第二次世界大戦");
    return [...was, "戦後・現代"];
  }
  const years = yearsOf(name) ?? (/Ottoman Empire|German Empire|Austria-Hungary/.test(name) ? [1871, 1918] : null);
  if (!years) return [];
  const [a, b] = years;
  return FLAG_ERAS.filter((e) => (a === b ? a >= e.near : b >= e.from) && a <= e.to).map((e) => e.label);
}
