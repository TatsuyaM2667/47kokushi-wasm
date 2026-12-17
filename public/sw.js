// 四十七国志のオフライン対応。読み込んだファイルを端末に保存し、通信できないときはそこから出す。
const MANIFEST = "precache.json";
const PREFIX = "kokushi47-v-";
const VERSION = "__VERSION__"; // vite.config.ts がビルドのたびに書き込む
const CACHE = PREFIX + VERSION;

/** 20個ずつ順に行う（一度に数百個を取りに行くと、遊んでいる人の通信を塞ぐ） */
async function inBatches(list, work) {
  for (let i = 0; i < list.length; i += 20)
    await Promise.all(list.slice(i, i + 20).map(work));
}

async function store(cache, path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${path} (${res.status})`);
  await cache.put(path, res);
}

/** 前の版から、中身の変わっていないファイルを写す */
async function copyUnchanged(cache, hashes) {
  const name = (await caches.keys()).find(
    (k) => k.startsWith(PREFIX) && k !== CACHE,
  );
  if (!name) return;
  const old = await caches.open(name);
  const before = (await (await old.match(MANIFEST))?.json())?.hashes ?? {};
  const same = Object.keys(hashes).filter((f) => hashes[f] === before[f]);
  await inBatches(same, async (f) => {
    const hit = await old.match(f, { ignoreVary: true });
    if (hit) await cache.put(f, hit);
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const m = await (await fetch(MANIFEST, { cache: "no-store" })).json();
      if (m.version !== VERSION) throw new Error("配信の途中。次の機会に更新する");
      const cache = await caches.open(CACHE);
      await copyUnchanged(cache, m.hashes);
      await store(cache, "./");
      await inBatches(m.core, async (f) => {
        if (!(await cache.match(f, { ignoreVary: true }))) await store(cache, f);
      });
      await cache.put(MANIFEST, Response.json(m));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("kokushi47-") && key !== CACHE)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

/**
 * 保存済みを探す。?以降は自分で外す（ignoreSearch は全件を調べるので、すべて保存した端末では1個に約0.1秒かかる）。
 * ignoreVary: 保存時と読み込み時で Origin ヘッダーが違っても（モジュールJSなど）同じファイルとして返す
 */
function lookup(cache, url) {
  const { origin, pathname } = new URL(url);
  return cache.match(origin + pathname, { ignoreVary: true });
}

/** 音声の部分取得（Range）：保存済みならその範囲を 206 で切り出し、無ければ Range を付けてそのまま取りに行く */
async function rangeResponse(req) {
  const range = req.headers.get("range");
  const hit = await lookup(await caches.open(CACHE), req.url);
  if (!hit) return fetch(req.url, { headers: { range } });
  const body = await hit.arrayBuffer();
  const [, from, to] = /bytes=(\d*)-(\d*)/.exec(range) ?? [];
  const start = Number(from || 0),
    end = Math.min(to ? Number(to) : body.byteLength - 1, body.byteLength - 1);
  return new Response(body.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": hit.headers.get("Content-Type") ?? "audio/mpeg",
      "Content-Range": `bytes ${start}-${end}/${body.byteLength}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
    },
  });
}

// 同じサイトのGETは保存済みを返し、無ければ取ってきて保存する。新しい版は install が入れ替える
self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // セーブは保存済みを返してはいけない
  if (req.headers.has("range")) {
    event.respondWith(rangeResponse(req));
    return;
  }
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await lookup(cache, req.url);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        // 音声の部分取得(206)は保存できない
        if (res.status === 200 && !res.redirected)
          event.waitUntil(cache.put(url.origin + url.pathname, res.clone()).catch(() => undefined));
        return res;
      } catch {
        return (
          (req.mode === "navigate" && (await lookup(cache, new URL("./", self.location).href))) ||
          Response.error()
        );
      }
    })(),
  );
});

// メニューの「オフライン用にすべて保存」：旗とテンプレートも含めて保存し、進み具合を返す
self.addEventListener("message", (event) => {
  if (event.data?.type !== "cache-all") return;
  const port = event.ports[0];
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const all = Object.keys((await (await cache.match(MANIFEST)).json()).hashes);
      let done = 0;
      await inBatches(all, async (f) => {
        if (!(await cache.match(f, { ignoreVary: true })))
          await store(cache, f).catch(() => undefined);
        if (++done % 20 === 0) port?.postMessage({ done, total: all.length });
      });
      port?.postMessage({ done: all.length, total: all.length, finished: true });
    })(),
  );
});
