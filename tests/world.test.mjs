import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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

test("続きから：画面データを作らない再生でも、普通に遊んだときと同じ状態になる", async () => {
  const live = await engine("worldmodern");
  const quiet = await engine("worldmodern");
  const s = live.call("boot", 5, 3, 1, 3);
  const own = s.towns.find((t) => t.o === s.player);
  live.call("cmd", 6, own.id, 2, 0);
  for (let m = 0; m < 24; m++) live.call("nextMonth");
  quiet.ex.quiet(1);
  quiet.ex.boot(5, 3, 1, 3);
  quiet.ex.cmd(6, own.id, 2, 0);
  for (let m = 0; m < 24; m++) quiet.ex.nextMonth();
  quiet.ex.quiet(0);
  assert.deepEqual(quiet.call("state"), live.call("state"));
});

test("源平合戦・戦国時代：当時の勢力で始まり、史実の同盟が結ばれ、2年進めても壊れない", async () => {
  for (const [scen, player, ally, enemy] of [["genpei", "yoritomo", "hojo", "oba"], ["sengoku", "takeda", "hojo", "nagao"]]) {
    const d = await data(`japan-${scen}`);
    const { call } = await engine(scen);
    const me = fid(d, player);
    let s = call("boot", 2, me, 1, 3);
    assert.equal(s.towns.length, 1741, "町は市区町村");
    const cap = d.countries[me - 1].capProvince;
    assert.equal(s.towns[cap].o, me, "本拠は自領");
    const n = s.factions.length + 1;
    assert.ok(s.treaty[me * n + fid(d, ally)] & 1, `${player} と ${ally} は同盟`);
    assert.ok(s.rel[me * n + fid(d, enemy)] < 0, `${player} と ${enemy} は敵対`);
    for (const c of d.countries) assert.ok(existsSync(new URL(`../public/${c.flag}`, import.meta.url)), `家紋 ${c.flag}`);
    // 家紋は全家ぶん実物（丸に一字の村上水軍と、家紋を持たない蝦夷の文様だけは描いたもの）
    for (const c of d.countries) assert.ok(!c.flag.includes("/gen-") || ["ezo", "murakami"].includes(c.id), `架空の旗印のまま: ${c.nameJa}`);
    for (let m = 0; m < 24; m++) s = call("nextMonth");
    assert.equal(s.result, 0);
  }
  // 史実イベントの「約束の破棄」（kind 5）は同盟を解く
  const d = await data("japan-sengoku");
  const { call } = await engine("sengoku");
  const takeda = fid(d, "takeda"), imagawa = fid(d, "imagawa");
  let s = call("boot", 2, takeda, 1, 3);
  const n = s.factions.length + 1;
  assert.ok(s.treaty[takeda * n + imagawa] & 1);
  s = call("event", 5, takeda, imagawa, 0);
  assert.equal(s.treaty[takeda * n + imagawa] & 1, 0);
});

test("源平：眠っていた家が町を得て挙兵し（kind 7）、陣営に加わる（kind 9）", async () => {
  const d = await data("japan-genpei");
  const { call } = await engine("genpei");
  const yoritomo = fid(d, "yoritomo"), yoshitsune = fid(d, "yoshitsune"), hojo = fid(d, "hojo"), kazusa = fid(d, "kazusa");
  let s = call("boot", 2, yoritomo, 1, 3);
  const n = s.factions.length + 1;
  assert.equal(s.factions[yoshitsune - 1].alive, 0, "義経は最初はいない");
  const kyoto = d.provinces.findIndex((p) => p.nameJa === "山城・京都市");
  s = call("event", 7, yoshitsune, 0, kyoto);
  assert.equal(s.towns[kyoto].o, yoshitsune);
  assert.equal(s.factions[yoshitsune - 1].alive, 1, "挙兵で生き返る");
  s = call("event", 9, kazusa, yoritomo, 0);
  assert.ok(s.treaty[kazusa * n + yoritomo] & 1, "鎌倉殿と同盟");
  assert.ok(s.treaty[kazusa * n + hojo] & 1, "鎌倉殿の味方とも同盟");
});

test("占領しやすいルール：「ほぼ確実」は表示どおりに勝て、前からのセーブの過去は変わらない", async () => {
  const { call } = await engine("world1939");
  let n = 0, wins = 0;
  const big = call("boot", 1, 1, 1, 3).factions.filter((f) => f.alive).sort((a, b) => b.towns - a.towns).slice(0, 12).map((f) => f.id);
  for (const [seed, pref] of big.entries()) {
    call("boot", seed + 1, pref, 1, 3);
    const s = call("cmd", 99, 1, 0, 0), me = s.player, used = new Set(), to = new Set();
    for (const t of s.towns) if (t.o === me && to.size < 8) for (const u of s.towns) {
      if (u.o === me || to.has(u.id) || used.has(t.id) || Math.abs(u.lat - t.lat) > 12 || Math.abs(u.lon - t.lon) > 20) continue;
      const o = call("odds", t.id, u.id, t.tr);
      if (!o.ok || o.label !== "ほぼ確実") continue;
      used.add(t.id);
      if (call("cmd", 8, t.id, u.id, t.tr).orders.some((x) => x.to === u.id && !x.eta)) to.add(u.id);
    }
    const after = call("nextMonth");
    for (const id of to) { n++; if (after.towns[id].o === me) wins++; }
  }
  assert.ok(n >= 20, `試行 ${n}`);
  assert.ok(wins / n >= 0.9, `${n}回中${wins}回`);
  // 5か月目に切り替えても、4か月目までは同じ
  const months = (switchAt) => {
    let s = call("boot", 7, 1, 1, 3);
    for (let m = 0; m < 4; m++) { if (m === switchAt) call("cmd", 99, 1, 0, 0); s = call("nextMonth"); }
    const before = JSON.stringify(s.towns);
    return [before, JSON.stringify(call("cmd", 99, 1, 0, 0).towns)];
  };
  const [before, switched] = months(-1);
  assert.equal(switched, before);
});

test("観察モード：視点の国も AI が動かし、人の命令は通らず、再生しても同じ歴史になる", async () => {
  for (const id of ["1939", "world1939", "sengoku", "genpei", "m1530"]) {
    const { call } = await engine(id);
    const run = () => {
      const first = call("boot", 3, 1, 1, 1);
      const pref = first.factions.filter((f) => f.alive && !/蝦夷|琉球/.test(f.name)).sort((a, b) => b.towns - a.towns)[0].id;
      call("boot", 3, pref, 1, 1);
      call("cmd", 99, 1, 0, 0);
      const s = call("cmd", 98, 1, 0, 0);
      assert.equal(s.observe, 1);
      const cap = s.prefs[pref - 1].cap;
      const refused = call("cmd", 6, cap, 1, 0);
      assert.equal(refused.ok, 0, `${id}: 観察中の命令は通らない`);
      const before = s.towns.filter((t) => t.o === pref).reduce((n, t) => n + t.tr, 0);
      let now = s, attacked = 0;
      for (let m = 0; m < 24 && now.result === 0; m++) { now = call("nextMonth"); attacked += now.orders.filter((o) => o.owner === pref).length; }
      return { towns: JSON.stringify(now.towns.map((t) => [t.o, t.tr])), attacked, before, after: now.towns.filter((t) => t.o === pref).reduce((n, t) => n + t.tr, 0), changed: now.towns.some((t, i) => (t.o === pref) !== (s.towns[i].o === pref)) };
    };
    const a = run(), b = run();
    assert.equal(a.towns, b.towns, `${id}: 同じ手順なら同じ歴史`);
    if (id === "genpei" || id === "sengoku") {
      call("boot", 3, 1, 1, 1);
      assert.ok(call("state").treaty.some((t) => t !== 0), `${id}は史実の同盟で始まる`);
      const blank = call("cmd", 98, 1, 1, 0);
      assert.ok(blank.treaty.every((t) => t === 0) && blank.rel.every((r) => r > -30), "観察の白紙：同盟も因縁も消える");
    }
    assert.ok(a.changed || a.attacked > 0 || a.after !== a.before, `${id}: 視点の国も動く ${JSON.stringify({ ...a, towns: 0 })}`);
  }
});
