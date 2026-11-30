// BGM（public/bgm の mp3 をループ再生）と効果音（Web Audio で合成、音源ファイル不要）。
// 設定はこの端末だけに保存し、既定はどちらもオフ。

export const TRACKS = [
  { file: "bgm/preussens-gloria.mp3", title: "プロイセンの栄光" },
  { file: "bgm/rikugun-bunretsu.mp3", title: "陸軍分列行進曲" },
  { file: "bgm/sacred-war-omsk.mp3", title: "聖なる戦い（オムスク）" },
];

export type Sfx = "click" | "cannon" | "boom" | "plane" | "naval" | "capture" | "month" | "alert" | "victory" | "defeat";

interface AudioSettings {
  bgm: boolean;
  bgmVolume: number;
  sfx: boolean;
  sfxVolume: number;
  /** -1 = 全曲を順番に、0以上 = その曲だけを繰り返す */
  track: number;
}

const KEY = "kokushi47-audio";
export const settings: AudioSettings = { bgm: false, bgmVolume: 0.4, sfx: false, sfxVolume: 0.6, track: -1 };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem(KEY) ?? "{}"));
} catch {
  // 壊れた設定は既定値のまま
}

const music = new Audio();
music.preload = "none";
let current = 0;
music.addEventListener("ended", () => {
  if (settings.track < 0) current = (current + 1) % TRACKS.length;
  playTrack();
});
// 曲が無い（同梱していない環境）ときは次へ。全部無ければ止まる
let failures = 0;
music.addEventListener("error", () => {
  if (++failures >= TRACKS.length || settings.track >= 0) return;
  current = (current + 1) % TRACKS.length;
  playTrack();
});
music.addEventListener("playing", () => (failures = 0));

function playTrack(): void {
  if (!settings.bgm) return;
  const file = TRACKS[settings.track >= 0 ? settings.track : current]?.file;
  if (!file) return;
  const url = new URL(file, document.baseURI).href;
  if (music.src !== url) music.src = url;
  music.loop = settings.track >= 0;
  music.volume = settings.bgmVolume;
  void music.play().catch(() => undefined); // 自動再生が拒否されたら次のクリックで再開
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;

function audio(): AudioContext | null {
  if (!settings.sfx) return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  master!.gain.value = settings.sfxVolume;
  return ctx;
}

/** 雑音を帯域で絞って減衰させる（砲声・爆発・エンジン音の素） */
function burst(c: AudioContext, at: number, dur: number, freq: number, gain: number, attack = 0.005, q = 0.7): void {
  const src = c.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.6 + Math.random() * 0.5;
  const filter = c.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = freq;
  filter.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(filter).connect(g).connect(master!);
  src.start(at, Math.random());
  src.stop(at + dur + 0.05);
}

function tone(c: AudioContext, at: number, dur: number, freq: number, gain: number, type: OscillatorType = "sine", slideTo = freq): void {
  const osc = c.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (slideTo !== freq) osc.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(master!);
  osc.start(at);
  osc.stop(at + dur + 0.05);
}

// 同じ音が一度に重なりすぎないよう、種類ごとに間隔を空ける
const GAP: Record<Sfx, number> = { click: 0.03, cannon: 0.09, boom: 0.12, plane: 1.5, naval: 0.25, capture: 0.8, month: 0.5, alert: 0.4, victory: 2, defeat: 2 };
const last: Partial<Record<Sfx, number>> = {};

export function play(kind: Sfx): void {
  const c = audio();
  if (!c) return;
  const t = c.currentTime;
  if (t - (last[kind] ?? -9) < GAP[kind]) return;
  last[kind] = t;
  switch (kind) {
    case "click":
      tone(c, t, 0.05, 1800, 0.08, "triangle", 900);
      break;
    case "cannon":
      burst(c, t, 0.45, 900, 0.5);
      tone(c, t, 0.3, 110, 0.4, "sine", 40);
      break;
    case "boom":
      burst(c, t, 1.1, 500, 0.7, 0.01);
      tone(c, t, 0.7, 70, 0.6, "sine", 28);
      break;
    case "naval":
      burst(c, t, 0.9, 400, 0.8);
      tone(c, t, 0.6, 60, 0.7, "sine", 25);
      break;
    case "plane":
      burst(c, t, 2.6, 700, 0.18, 1.0, 4);
      tone(c, t, 2.6, 95, 0.06, "sawtooth", 80);
      break;
    case "capture":
      [392, 523, 659, 784].forEach((f, i) => tone(c, t + i * 0.12, i === 3 ? 0.7 : 0.18, f, 0.12, "sawtooth"));
      break;
    case "month":
      tone(c, t, 1.4, 660, 0.18, "sine");
      tone(c, t + 0.02, 1.2, 1320, 0.06, "sine");
      break;
    case "alert":
      tone(c, t, 0.18, 880, 0.15, "square");
      tone(c, t + 0.2, 0.3, 660, 0.15, "square");
      break;
    case "victory":
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(c, t + i * 0.18, i === 5 ? 1.2 : 0.2, f, 0.14, "sawtooth"));
      break;
    case "defeat":
      [392, 349, 311, 262].forEach((f, i) => tone(c, t + i * 0.35, 0.6, f, 0.14, "triangle"));
      break;
  }
}

/** 設定を変えて保存し、すぐ反映する */
export function update(patch: Partial<AudioSettings>): void {
  const trackChanged = patch.track !== undefined && patch.track !== settings.track;
  Object.assign(settings, patch);
  localStorage.setItem(KEY, JSON.stringify(settings));
  music.volume = settings.bgmVolume;
  if (!settings.bgm) music.pause();
  else if (trackChanged || music.paused) {
    playTrack();
  }
  if (master) master.gain.value = settings.sfxVolume;
}

// ブラウザは操作前の再生を許さないので、最初のクリックで BGM を始める
document.addEventListener("pointerdown", () => {
  if (settings.bgm && music.paused) playTrack();
}, { capture: true });

/** メニューに置く音の設定 */
export function renderAudioSettings(): string {
  const pct = (v: number) => Math.round(v * 100);
  return `<div class="panel-section audio-settings"><h3>音</h3>
    <label class="audio-row"><input type="checkbox" id="bgmOn" ${settings.bgm ? "checked" : ""}> BGM
      <input type="range" id="bgmVolume" min="0" max="100" value="${pct(settings.bgmVolume)}" aria-label="BGMの音量"><output>${pct(settings.bgmVolume)}</output></label>
    <label class="audio-row">曲 <select id="bgmTrack">
      <option value="-1" ${settings.track < 0 ? "selected" : ""}>全曲を順に（ループ）</option>
      ${TRACKS.map((t, i) => `<option value="${i}" ${settings.track === i ? "selected" : ""}>${t.title}（1曲ループ）</option>`).join("")}
    </select></label>
    <label class="audio-row"><input type="checkbox" id="sfxOn" ${settings.sfx ? "checked" : ""}> 効果音
      <input type="range" id="sfxVolume" min="0" max="100" value="${pct(settings.sfxVolume)}" aria-label="効果音の音量"><output>${pct(settings.sfxVolume)}</output></label>
  </div>`;
}

/** 設定欄の入力を受け持つ。扱ったら true */
export function handleAudioInput(target: HTMLInputElement | HTMLSelectElement): boolean {
  const out = target.parentElement?.querySelector("output");
  switch (target.id) {
    case "bgmOn":
      update({ bgm: (target as HTMLInputElement).checked });
      return true;
    case "sfxOn":
      update({ sfx: (target as HTMLInputElement).checked });
      if (settings.sfx) play("month");
      return true;
    case "bgmVolume":
      update({ bgmVolume: Number(target.value) / 100 });
      if (out) out.textContent = target.value;
      return true;
    case "sfxVolume":
      update({ sfxVolume: Number(target.value) / 100 });
      if (out) out.textContent = target.value;
      return true;
    case "bgmTrack":
      update({ track: Number(target.value) });
      return true;
  }
  return false;
}
