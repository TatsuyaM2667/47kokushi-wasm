import { defineConfig } from "vite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

// ビルド後に dist/precache.json を書き、sw.js に版を書き込む（中身が変わらないとブラウザが更新に気づかない）。Service Worker がこれを見てオフライン用に保存する。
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
      const all = files.filter((f) => !["precache.json", "sw.js", "_headers"].includes(f) && !f.endsWith(".map")).sort();
      // 国旗とBGMは重いので「すべて保存」のときだけ。家紋（源平・戦国、約3MB）と神紋は最初から保存して、通信なしでも全家の紋が出るように
      const core = all.filter((f) => (!f.startsWith("flags/") || /^flags\/(kamon|shin)\//.test(f)) && !f.startsWith("bgm/"));
      // ファイルごとのハッシュ：更新のとき、変わっていないものは取り直さず前の版から写す
      const hashes = Object.fromEntries(all.map((f) => [f, createHash("sha1").update(readFileSync(join(dist, f))).digest("hex").slice(0, 10)]));
      const version = createHash("sha1").update(JSON.stringify(hashes)).digest("hex").slice(0, 12);
      writeFileSync(join(dist, "precache.json"), JSON.stringify({ version, core, hashes }));
      const sw = readFileSync(join(dist, "sw.js"), "utf8");
      if (!sw.includes("__VERSION__")) throw new Error("sw.js に __VERSION__ が無い");
      writeFileSync(join(dist, "sw.js"), sw.replace("__VERSION__", version));
    },
  };
}

export default defineConfig({ plugins: [precacheManifest()] });
