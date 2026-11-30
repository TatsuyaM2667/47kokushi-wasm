// 四十七国志のオフライン対応。読み込んだファイルを端末に保存し、通信できないときはそこから出す。
const MANIFEST = "precache.json";

async function manifest() {
  const res = await fetch(MANIFEST, { cache: "no-store" });
  return res.json();
}

const PREFIX = "kokushi47-v-";
const cacheName = (version) => `${PREFIX}${version}`;
/** 有効な版のキャッシュ（activate で1つだけにしている）。まだ無ければ null */
async function currentCache() {
  const name = (await caches.keys()).find((k) => k.startsWith(PREFIX));
  return name ? caches.open(name) : null;
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const m = await manifest();
    const cache = await caches.open(cacheName(m.version));
    await cache.addAll(["./", ...m.core]);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const m = await manifest().catch(() => null);
    if (m) for (const key of await caches.keys()) if (key.startsWith("kokushi47-") && key !== cacheName(m.version)) await caches.delete(key);
    await self.clients.claim();
  })());
});

// 同じサイトのGETは「保存済みを先に返し、裏で取り直す」。通信できなければ保存済みだけで動く
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    // ignoreVary: 保存時と読み込み時で Origin ヘッダーが違っても（モジュールJSなど）同じファイルとして返す
    const hit = await caches.match(req, { ignoreSearch: true, ignoreVary: true });
    const network = fetch(req).then(async (res) => {
      const cache = await currentCache();
      if (cache && res.ok && !req.url.endsWith(MANIFEST)) await cache.put(req, res.clone());
      return res;
    }).catch(() => undefined);
    if (hit) return hit;
    const res = await network;
    return res ?? (req.mode === "navigate" ? (await caches.match("./", { ignoreVary: true })) ?? Response.error() : Response.error());
  })());
});

// メニューの「オフライン用にすべて保存」：旗とテンプレートも含めて保存し、進み具合を返す
self.addEventListener("message", (event) => {
  if (event.data?.type !== "cache-all") return;
  const port = event.ports[0];
  event.waitUntil((async () => {
    const m = await manifest();
    const cache = await caches.open(cacheName(m.version));
    let done = 0;
    for (let i = 0; i < m.all.length; i += 20) {
      const batch = m.all.slice(i, i + 20);
      await Promise.all(batch.map(async (f) => {
        if (!(await cache.match(f, { ignoreVary: true }))) await cache.add(f).catch(() => undefined);
      }));
      done += batch.length;
      port?.postMessage({ done, total: m.all.length });
    }
    port?.postMessage({ done: m.all.length, total: m.all.length, finished: true });
  })());
});
