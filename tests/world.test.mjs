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

test("中世・近世：1530年はハプスブルク家（ナポリはスペイン領）、全ての国に同梱の旗がある", async () => {
  const { existsSync } = await import("node:fs");
  const d = await data("medieval-1530");
  const { call } = await engine("m1530");
  const spain = fid(d, "spain");
  const s = call("boot", 5, spain, 1, 3);
  assert.equal(s.year, 1530);
  const naples = d.provinces.findIndex((p) => p.country === "naples");
  assert.equal(s.towns[naples].o, spain, "ナポリ王国はスペインの支配下で始まる");
  assert.ok(s.treaty[spain * (s.factions.length + 1) + fid(d, "archduchy-of-austria")] & 1, "スペインとオーストリアは同盟");
  for (const year of [1000, 1200, 1400, 1530, 1650, 1815]) {
    const m = await data(`medieval-${year}`);
    for (const c of m.countries) assert.ok(c.flag && existsSync(new URL(`../public/${c.flag}`, import.meta.url)), `${year} ${c.name} の旗`);
  }
});

for (const [scenario, file, player] of [["m1000", "medieval-1000", "byzantine-empire"], ["m1815", "medieval-1815", "prussia"]]) {
  test(`${scenario}：2年回しても止まらない`, async () => {
    const d = await data(file);
    const { call } = await engine(scenario);
    let s = call("boot", 9, fid(d, player), 1, 3);
    for (let i = 0; i < 24 && s.result === 0; i++) s = call("nextMonth");
    assert.ok(s.turn > 0 && s.factions.filter((f) => f.alive).length > 3);
  });
}

test("約束：同盟の相手には攻め込めず理由が出る。破棄すれば行動力0でも攻め込める", async () => {
  const d = await data("world-1939");
  const { call } = await engine("world1939");
  const ger = fid(d, "GER"), ita = fid(d, "ITA");
  let s = call("boot", 3, ger, 1, 3);
  // 鋼鉄協約：独伊は同盟
  assert.ok(s.treaty[ger * (s.factions.length + 1) + ita] & 1);
  const it = s.towns.find((x) => x.o === ita);
  const blocked = call("cmd", 8, s.towns.find((x) => x.o === ger).id, it.id, 500);
  assert.equal(blocked.ok, 0);
  while (s.ap > 0) s = call("cmd", 3, s.towns.find((x) => x.o === ger).id, 0, 0);
  const broken = call("cmd", 11, 0, ita, 4);
  assert.equal(broken.ok, 1, "行動力0でも破棄できる");
  assert.equal(broken.treaty[ger * (s.factions.length + 1) + ita], 0);
  assert.ok(broken.self.support < s.self.support, "支持が下がる");
  assert.match(broken.news[0].text, /鋼鉄|同盟/);
});

test("全軍で出陣しても兵が二重に引かれず、表示した勝率どおりに勝てる", async () => {
  const { call } = await engine("1939");
  let shown = 0, wins = 0, n = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const s = call("boot", seed, 1 + (seed % 20), 1, 3);
    const me = s.player;
    let best = null;
    for (const t of s.towns) if (t.o === me) for (const u of s.towns) if (u.o !== me) {
      const o = call("odds", t.id, u.id, t.tr);
      if (o.ok && Number(o.odds) >= 70 && (!best || Number(o.odds) > best[3])) best = [t.id, u.id, t.tr, Number(o.odds)];
    }
    if (!best) continue;
    call("cmd", 8, best[0], best[1], best[2]);
    n++; shown += best[3];
    if (call("nextMonth").towns[best[1]].o === me) wins++;
  }
  assert.ok(n >= 20, `試行 ${n}`);
  assert.ok(Math.abs(wins / n * 100 - shown / n) < 15, `表示 ${(shown / n).toFixed(0)}% 実際 ${(wins / n * 100).toFixed(0)}%`);
});
