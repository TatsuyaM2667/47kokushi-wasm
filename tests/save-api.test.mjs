import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { onRequestGet, onRequestPut } from "../functions/api/save.js";

// D1 の代わりに同じ SQLite（node:sqlite）で動かす
async function api() {
  const db = new DatabaseSync(":memory:");
  db.exec(await readFile(new URL("../migrations/0001_saves.sql", import.meta.url), "utf8"));
  const env = { DB: { prepare: (sql) => ({ bind: (...v) => ({
    all: async () => ({ results: db.prepare(sql).all(...v) }),
    first: async () => db.prepare(sql).get(...v) ?? null,
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...v).changes) } }),
  }) }) } };
  return async (method, code, query = "", body) => {
    const request = new Request(`http://x/api/save${query}`, { method, headers: code ? { Authorization: `Bearer ${code}` } : {}, body });
    const res = await (method === "PUT" ? onRequestPut : onRequestGet)({ request, env });
    return { status: res.status, body: await res.json() };
  };
}
const A = "A".repeat(20), B = "B".repeat(20);
const save = (savedAt, extra = {}) => JSON.stringify({ version: 1, scenario: "sengoku", setup: [1, 2, 1, 1], calls: [{ name: "nextMonth", args: [0, 0, 0, 0] }], savedAt, ...extra });

test("セーブAPI：コードごとに分かれ、書いたものが読める", async () => {
  const call = await api();
  assert.equal((await call("PUT", A, "", save("t1"))).status, 200);
  assert.deepEqual((await call("GET", A)).body, { sengoku: "t1" });
  assert.equal((await call("GET", A, "?scenario=sengoku")).body.savedAt, "t1");
  assert.deepEqual((await call("GET", B)).body, {}, "ほかのコードからは見えない");
  assert.equal((await call("GET", B, "?scenario=sengoku")).status, 404);
  assert.equal((await call("GET", null)).status, 401);
  assert.equal((await call("PUT", "short", "", save("t1"))).status, 401);
});

test("セーブAPI：ほかの端末が先に進めていたら上書きしない", async () => {
  const call = await api();
  await call("PUT", A, "", save("t1"));
  assert.equal((await call("PUT", A, "?base=t1", save("t2"))).status, 200);
  assert.equal((await call("PUT", A, "?base=t1", save("t3"))).status, 409, "t1 から進めた別の端末");
  assert.equal((await call("PUT", A, "", save("t3"))).status, 409);
  assert.equal((await call("GET", A, "?scenario=sengoku")).body.savedAt, "t2");
  assert.equal((await call("PUT", A, "?base=t1", save("t2"))).status, 200, "返事が届かず送り直しても食い違いにしない");
});

test("セーブAPI：壊れたもの・大きすぎるものは受け付けない", async () => {
  const call = await api();
  for (const bad of ["{", "null", save("t", { version: 2 }), save("t", { scenario: "../x" }), save("t", { calls: [{ name: "quiet", args: [0, 0, 0, 0] }] }), save("t", { calls: [{ name: "cmd", args: ["x", 0, 0, 0] }] })])
    assert.equal((await call("PUT", A, "", bad)).status, 400, bad);
  assert.equal((await call("PUT", A, "", save("t", { pad: "あ".repeat(600_000) }))).status, 413);
  assert.deepEqual((await call("GET", A)).body, {});
});
