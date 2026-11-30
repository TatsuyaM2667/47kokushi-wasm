import { defineConfig } from "vite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

// ビルド後に dist/precache.json を書く。Service Worker がこれを見てオフライン用に保存する。
//   core: ゲームを始めるのに要るもの（初回に保存）／ all: 旗やテンプレートも含めた全部（メニューから保存）
function precacheManifest() {
  return {
    name: "precache-manifest",
    closeBundle() {
      const dist = "dist";
      const files: string[] = [];
      const walk = (dir: string): void => {
        for (const name of readdirSync(dir)) {
          const path = join(dir, name);
          if (statSync(path).isDirectory()) walk(path);
          else files.push(relative(dist, path).split("\\").join("/"));
        }
      };
      walk(dist);
      const all = files.filter((f) => f !== "precache.json" && f !== "sw.js" && !f.endsWith(".map")).sort();
      const core = all.filter((f) => !f.startsWith("flags/") && !f.startsWith("bgm/")); // BGMは重いので「すべて保存」のときだけ
      const hash = createHash("sha1");
      for (const f of all) hash.update(f).update(readFileSync(join(dist, f)));
      writeFileSync(join(dist, "precache.json"), JSON.stringify({ version: hash.digest("hex").slice(0, 12), core, all }));
    },
  };
}

export default defineConfig({ plugins: [precacheManifest()] });
