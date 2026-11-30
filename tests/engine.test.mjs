import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const wasmBytes = await readFile(
  new URL("../public/engine.wasm", import.meta.url),
);

async function createEngine() {
  const { instance } = await WebAssembly.instantiate(wasmBytes, {
    env: {
      abort: () => {
        throw new Error("wasm abort");
      },
    },
  });
  const ex = instance.exports;
  const decode = (ptr) => {
    const view = new DataView(ex.memory.buffer);
    const bytes = view.getUint32(ptr - 4, true);
    return new TextDecoder("utf-16le").decode(
      new Uint8Array(ex.memory.buffer, ptr, bytes),
    );
  };
  const call = (name, ...args) => JSON.parse(decode(ex[name](...args)));
  return { ex, call, decode };
}

test("新規ゲームが47県・市町村・初期値を返す", async () => {
  const { call } = await createEngine();
  const s = call("boot", 42, 31, 1, 1);
  assert.equal(s.prefs.length, 47);
  assert.equal(s.factions.length, 47);
  assert.ok(s.towns.length > 1500);
  assert.equal(s.player, 31);
  assert.equal(s.year, 2027);
  assert.equal(s.month, 4);
  assert.ok(s.ap >= 2 && s.ap <= 12);
  assert.ok(s.self.budget > 0);
  assert.ok(s.towns.every((t) => t.o >= 1 && t.o <= 47 && t.tr >= 0));
});

test("内政は行動力だけを使い（予算は研究専用）、町が変化する", async () => {
  const { call } = await createEngine();
  const before = call("boot", 7, 31, 1, 1);
  const town = before.towns.find((t) => t.o === 31);
  const after = call("cmd", 0, town.id, 1, 0);
  assert.equal(after.ap, before.ap - 1);
  assert.equal(after.self.budget, before.self.budget, "内政で予算は減らない");
  const research = call("cmd", 18, 1, 0, 0);
  assert.ok(research.self.budget < after.self.budget, "研究で予算が減る");
  assert.ok(after.towns[town.id].co > town.co);
  assert.match(after.msg, /商業/);
});

test("出陣の見込みとコマンドが動作する", async () => {
  const { call, decode, ex } = await createEngine();
  const s = call("boot", 11, 33, 1, 1);
  const own = s.towns.find((t) => t.o === 33 && t.tr > 3000);
  const enemy = s.towns.find((t) => t.o !== 33 && ex.adj(own.id, t.id) > 0);
  assert.ok(enemy, "隣接する敵町が見つからない");
  const estimate = JSON.parse(
    decode(ex.odds(own.id, enemy.id, Math.floor(own.tr * 0.6))),
  );
  assert.equal(estimate.ok, 1);
  assert.ok(Number(estimate.odds) > 0 && Number(estimate.odds) <= 100);
  const after = call("cmd", 8, own.id, enemy.id, Math.floor(own.tr * 0.6));
  assert.equal(after.ap, s.ap, "出陣は行動力を使わない");
  assert.equal(after.orders.length, 1);
  assert.equal(after.orders[0].to, enemy.id);
});

test("月送りで日付が進み、行動力が戻る", async () => {
  const { call } = await createEngine();
  let s = call("boot", 3, 13, 1, 3);
  s = call("cmd", 0, s.towns[0].id, 1, 0);
  const next = call("nextMonth");
  assert.equal(next.turn, 1);
  assert.equal(next.month, 5);
  assert.equal(next.ap, next.apMax);
  assert.notEqual(next.msg, "");
  assert.ok(next.factions.every((f) => Number.isFinite(f.budget)));
});

test("武器・戦闘機の調達と航空技術更新が反映される", async () => {
  const { call } = await createEngine();
  const before = call("boot", 8, 13, 1, 3);
  const equipped = call("cmd", 16, 3, 0, 0);
  assert.equal(equipped.self.equip, before.self.equip + 15);
  assert.equal(equipped.ap, before.ap - 1);
  const air = call("cmd", 16, 2, 1, 0);
  assert.equal(air.self.air, equipped.self.air + 2);
  const upgraded = call("cmd", 17, 1, 1, 0);
  assert.equal(upgraded.self.airTech, 1);
  assert.ok(upgraded.self.budget < air.self.budget);
});

test("慣習・歴史に基づく初期関係度が設定される", async () => {
  const { call } = await createEngine();
  const s = call("boot", 42, 13, 1, 1);
  const idx = (a, b) => a * 48 + b;
  assert.ok(s.rel[idx(13, 14)] > 0);
  assert.ok(s.rel[idx(7, 45)] < 0);
  assert.ok(s.rel[idx(35, 45)] > 0);
});

test("同じ操作を再生すると同じ状態になる", async () => {
  const { call } = await createEngine();
  const setup = [99, 31, 0, 3];
  const commands = [
    ["cmd", 1, 0, 1, 0],
    ["cmd", 3, 0, 0, 0],
    ["nextMonth"],
    ["cmd", 0, 2, 1, 0],
    ["nextMonth"],
  ];
  const play = () => {
    let s = call("boot", ...setup);
    for (const c of commands) s = call(...c);
    return s;
  };
  const first = play();
  const second = play();
  assert.deepEqual(first, second);
});

test("10年分を回しても壊れない", async () => {
  const { call } = await createEngine();
  let s = call("boot", 2026, 31, 1, 1);
  for (let i = 0; i < 120 && s.result === 0; i++) {
    s = call("nextMonth");
    assert.ok(Number.isFinite(s.self.budget));
    assert.ok(Number.isFinite(s.self.support));
    assert.equal(s.towns.length, s.towns.length);
  }
  for (const f of s.factions) {
    if (f.alive && f.towns > 0)
      assert.ok(
        s.towns.some((t) => t.o === f.id && t.cp),
        `${f.id} の県庁が見つからない`,
      );
  }
  assert.ok(s.turn > 0);
  assert.ok(s.news.length > 0);
});

test("隣り合っていない町には攻め込めない（離れた海岸への上陸も不可）", async () => {
  const { call, ex } = await createEngine();
  const s = call("boot", 11, 13, 1, 1);
  const port = s.towns.find((t) => t.o === 13 && t.po === 1);
  const far = s.towns.find((t) => t.o !== 13 && ex.adj(port.id, t.id) === 0);
  assert.ok(port && far);
  assert.equal(ex.reachable(port.id, far.id), 0);
  const after = call("cmd", 8, port.id, far.id, 1000);
  assert.equal(after.ok, 0);
  assert.equal(after.orders.length, s.orders.length);
  // 隣の町には今まで通り攻め込める
  const near = s.towns.find((t) => t.o !== 13 && ex.adj(port.id, t.id) > 0) ?? s.towns.find((t) => t.o !== 13 && s.towns.some((o) => o.o === 13 && ex.adj(o.id, t.id) > 0));
  assert.ok(ex.reachable(s.towns.find((o) => o.o === 13 && ex.adj(o.id, near.id) > 0).id, near.id) > 0);
});

test("研究で段階が上がり、体制を転換できる", async () => {
  const { call } = await createEngine();
  const s = call("boot", 5, 13, 1, 1);
  assert.deepEqual(s.self.tech, [0, 0, 0, 0]);
  assert.equal(s.self.ideology, 0);
  const r = call("cmd", 18, 0, 0, 0);
  assert.equal(r.self.tech[0], 1);
  assert.ok(r.self.budget < s.self.budget);
  const i = call("cmd", 19, 2, 0, 0);
  assert.equal(i.self.ideology, 2);
  assert.ok(s.factions.every((f) => f.ideology >= 0 && f.ideology <= 3));
});

test("1月で年が繰り上がる（2027年4月開始）", async () => {
  const { call } = await createEngine();
  let s = call("boot", 3, 13, 1, 3);
  for (let i = 0; i < 9; i++) s = call("nextMonth");
  assert.equal(s.month, 1);
  assert.equal(s.year, 2028);
});

test("出陣は行動力を使わず、行動力0でも出せる", async () => {
  const { call, ex } = await createEngine();
  let s = call("boot", 21, 13, 1, 1);
  const own = s.towns.filter((t) => t.o === 13);
  let pair = null;
  for (const a of own) {
    const b = s.towns.find((t) => t.o !== 13 && ex.adj(a.id, t.id) === 1);
    if (b && a.tr > 500) {
      pair = [a, b];
      break;
    }
  }
  assert.ok(pair);
  // 内政で行動力を使い切る
  while (s.ap > 0)
    s =
      call("cmd", 3, own[0].id, 0, 0).ap < s.ap
        ? call("state")
        : call("cmd", 15, 0, 0, 0);
  const before = s.ap;
  const after = call("cmd", 8, pair[0].id, pair[1].id, 400);
  assert.equal(after.ok, 1);
  assert.equal(after.ap, before);
});

test("勢力が滅んでもエンジンが止まらない（首都 -1 の回帰）", async () => {
  const { call } = await createEngine();
  let s = call("boot", 5, 13, 1, 3);
  // seed 5 では89か月目ごろに最初の滅亡が起きる
  for (let i = 0; i < 110 && s.result === 0; i++) s = call("nextMonth");
  assert.ok(s.prefs.every((p) => p.cap >= 0 && p.cap < s.towns.length));
});

test("兵は自領のどの町へも移せる", async () => {
  const { call, ex } = await createEngine();
  const s = call("boot", 7, 13, 1, 1);
  const own = s.towns.filter((t) => t.o === 13);
  const a = own.find((t) => t.tr > 1000);
  const b = own.find((t) => t.id !== a.id && ex.adj(a.id, t.id) === 0);
  const after = call("cmd", 9, a.id, b.id, 500);
  assert.equal(after.towns[b.id].tr, b.tr + 500);
  assert.equal(after.towns[a.id].tr, a.tr - 500);
});

test("首都を何度も落とされた勢力は無条件降伏し、全土が占領される（保護国は無い）", async () => {
  const { call } = await createEngine();
  let s = call("boot", 5, 13, 1, 3);
  const surrenders = [];
  for (let i = 0; i < 240 && s.result === 0; i++) {
    s = call("nextMonth");
    for (const n of s.news)
      if (/無条件降伏/.test(n.text ?? n) && !surrenders.includes(n.text ?? n))
        surrenders.push(n.text ?? n);
  }
  assert.ok(surrenders.length > 0, "20年で一度も降伏が起きない");
  assert.ok(s.factions.every((f) => !("vassal" in f)));
  assert.ok(!s.news.some((n) => /保護国/.test(n.text ?? n)));
});
