import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// 欧州・世界シナリオも日本と同じルールのエンジン（データだけ差し替え）で動く
async function engine(scenario) {
  const { instance } = await WebAssembly.instantiate(await readFile(new URL(`../public/engine-${scenario}.wasm`, import.meta.url)), {
    env: { abort: () => { throw new Error("wasm abort"); } },
  });
  const ex = instance.exports;
  const call = (name, ...args) => {
    const ptr = ex[name](...args);
    const len = new DataView(ex.memory.buffer).getUint32(ptr - 4, true);
    return JSON.parse(new TextDecoder("utf-16le").decode(new Uint8Array(ex.memory.buffer, ptr, len)));
  };
  return { ex, call };
}
const data = async (file) => JSON.parse(await readFile(new URL(`../public/data/${file}.json`, import.meta.url), "utf8"));
const fid = (d, id) => d.countries.findIndex((c) => c.id === id) + 1;

test("世界1939：開始は1939年9月、植民地は宗主国の領土、ドイツは日本版と同じ命令が使える", async () => {
  const d = await data("world-1939");
  const { call } = await engine("world1939");
  const ger = fid(d, "GER");
  const s = call("boot", 3, ger, 1, 3);
  assert.equal(s.year, 1939);
  assert.equal(s.month, 9);
  assert.equal(s.towns.length, d.provinces.length);
  const india = d.provinces.findIndex((p) => d.countries.find((c) => c.id === p.country)?.owner === "GBR" && p.country !== "GBR");
  assert.equal(s.towns[india].o, fid(d, "GBR"), "植民地はイギリス領で始まる");
  assert.ok(!s.factions[fid(d, "G3") - 1].alive, "領土の無い国は最初から表に出ない");
  const own = s.towns.find((t) => t.o === ger);
  const after = call("cmd", 0, own.id, 1, 0); // 商業
  assert.equal(after.ap, s.ap - 1);
  assert.ok(call("cmd", 18, 0, 0, 0).self.tech[0] === 1, "研究できる");
});

test("史実イベント：侵攻は国境の地域からだけ、離れた国には起きない", async () => {
  const d = await data("world-1939");
  const { call } = await engine("world1939");
  const s = call("boot", 3, fid(d, "USA") || 1, 1, 3);
  const invaded = call("event", 1, fid(d, "GER"), fid(d, "POL"), 75);
  assert.ok(invaded.orders.length > 0, "独→ポーランドは国境があるので出陣する");
  assert.ok(invaded.orders.every((o) => o.owner === fid(d, "GER") && s.towns[o.to].o === fid(d, "POL")));
  const far = call("event", 1, fid(d, "GER"), fid(d, "G740"), 50);
  assert.equal(far.orders.length, invaded.orders.length, "ドイツから日本へはいきなり攻め込まない");
});

for (const [scenario, file, player] of [["1939", "europe-1939", "FRA"], ["modern", "europe-modern", "DEU"], ["worldmodern", "world-modern", "JPN"]]) {
  test(`${scenario}：2年回しても止まらない`, async () => {
    const d = await data(file);
    const { call } = await engine(scenario);
    let s = call("boot", 11, fid(d, player), 1, 3);
    for (let i = 0; i < 24 && s.result === 0; i++) s = call("nextMonth");
    assert.ok(s.turn > 0);
    assert.ok(s.factions.filter((f) => f.alive).length > 3);
  });
}
