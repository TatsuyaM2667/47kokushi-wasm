import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { build } from "esbuild";

// europe.ts をそのまま読み込む（ブラウザ用の fetch と localStorage は差し替える）
const out = await build({ entryPoints: ["src/europe.ts"], bundle: true, format: "esm", write: false, platform: "neutral" });
const { EuropeGame } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
globalThis.document = { baseURI: "http://local/" };
globalThis.fetch = async (url) => ({ ok: true, json: async () => JSON.parse(await readFile(new URL(url).pathname.replace(/^\//, "public/"), "utf8")) });

async function game(player) {
  const g = new EuropeGame();
  await g.load("1939");
  return { g, s: g.boot(7, g.indexOf(player), 1, 3) };
}

test("1939年9月：ポーランド侵攻と英仏宣戦が起き、月は10月に進む", async () => {
  const { g, s } = await game("FRA");
  assert.ok(s.events.includes("1939-poland"));
  assert.ok(s.events.includes("1939-allies"));
  assert.equal(s.pending, null);
  const next = g.nextMonth();
  assert.equal(next.month, 10);
  assert.ok(next.fired.includes("1939-soviet-poland"));
});

test("プレイヤーが当事国なら決断待ちになり、見送れば何も起きない", async () => {
  const { g, s } = await game("GER");
  assert.equal(s.pending, "1939-poland");
  const pol = s.nations.find((n) => n.id === "POL");
  const after = g.cmd(5, 0, 0, 0);
  assert.equal(after.pending, null);
  assert.equal(after.nations.find((n) => n.id === "POL").troops, pol.troops);
});

test("侵攻は行動力を使わない", async () => {
  const { g, s } = await game("GER");
  g.cmd(5, 0, 0, 0);
  const after = g.cmd(3, g.indexOf("GER"), g.indexOf("POL"), 3000);
  assert.equal(after.ap, s.ap);
});
