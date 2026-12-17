// セーブの保管（Cloudflare D1）。引き継ぎコードを知っている人だけが読み書きできる。
//   GET  /api/save              → { シナリオ: savedAt }
//   GET  /api/save?scenario=x   → セーブ本体
//   PUT  /api/save?base=<前に見た savedAt>  本文=セーブ。ほかの端末が先に進めていたら 409（上書きしない）
// shortcut: 回数制限なし。荒らされて D1 の無料枠を使い切るようなら Turnstile か回数制限を足す
const MAX_BYTES = 1_500_000; // D1 の1行は 2MB まで
const CALLS = ["cmd", "nextMonth", "event"];

const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const isArgs = (a) => Array.isArray(a) && a.length === 4 && a.every((n) => n === null || Number.isFinite(n)); // NaN は JSON で null になる

function validSave(s) {
  return s?.version === 1 && isArgs(s.setup) && typeof s.savedAt === "string" && s.savedAt.length <= 40
    && (s.scenario === undefined || (typeof s.scenario === "string" && /^[a-z0-9]{1,20}$/.test(s.scenario)))
    && Array.isArray(s.calls) && s.calls.every((c) => CALLS.includes(c?.name) && isArgs(c.args));
}

async function owner(request) {
  const code = /^Bearer ([0-9A-Z]{20})$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!code) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequestGet({ request, env }) {
  const id = await owner(request);
  if (!id) return reply({ error: "code" }, 401);
  const scenario = new URL(request.url).searchParams.get("scenario");
  if (scenario === null) {
    const { results } = await env.DB.prepare("SELECT scenario, saved_at FROM saves WHERE id = ?").bind(id).all();
    return reply(Object.fromEntries(results.map((r) => [r.scenario, r.saved_at])));
  }
  const row = await env.DB.prepare("SELECT data FROM saves WHERE id = ? AND scenario = ?").bind(id, scenario).first();
  return row ? reply(JSON.parse(row.data)) : reply({ error: "none" }, 404);
}

export async function onRequestPut({ request, env }) {
  const id = await owner(request);
  if (!id) return reply({ error: "code" }, 401);
  if (Number(request.headers.get("Content-Length")) > MAX_BYTES) return reply({ error: "size" }, 413);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_BYTES) return reply({ error: "size" }, 413);
  const text = new TextDecoder().decode(bytes);
  let save;
  try {
    save = JSON.parse(text);
  } catch {
    return reply({ error: "json" }, 400);
  }
  if (!validSave(save)) return reply({ error: "save" }, 400);
  const base = new URL(request.url).searchParams.get("base") ?? "";
  // 比べてから書くまでを1文で行う（2台が同時に送っても片方だけが通る）
  const { meta } = await env.DB.prepare(
    `INSERT INTO saves (id, scenario, saved_at, data) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (id, scenario) DO UPDATE SET saved_at = ?3, data = ?4 WHERE saved_at = ?5 OR saved_at = ?3`,
  ).bind(id, save.scenario ?? "japan", save.savedAt, text, base).run();
  return meta.changes ? reply({ ok: true }) : reply({ error: "conflict" }, 409);
}
