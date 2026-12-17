// 紋を好きな2色に塗り直す。白地に黒・黒地に白・透明な地のどれでも「紋の部分」を見つけて使う。

/** 画素（RGBA）から紋の濃さ（0〜255）を出す。地の色からどれだけ離れているかで決める */
export function crestMask(rgba: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const corners = [0, w - 1, (h - 1) * w, h * w - 1].map((i) => i * 4).filter((i) => rgba[i + 3] > 200);
  let ground = [255, 255, 255];
  if (corners.length >= 3) ground = [0, 1, 2].map((c) => corners.reduce((s, i) => s + rgba[i + c], 0) / corners.length);
  else {
    // 透明な地：白一色の紋だけは黒い地に置いたとみなす
    let dark = 0, all = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] < 128) continue;
      all++;
      if (0.3 * rgba[i] + 0.59 * rgba[i + 1] + 0.11 * rgba[i + 2] < 170) dark++;
    }
    if (all && dark / all < 0.08) ground = [0, 0, 0];
  }
  const dist = new Float32Array(w * h);
  const histogram = new Uint32Array(256);
  let count = 0;
  for (let p = 0; p < dist.length; p++) {
    const i = p * 4, a = rgba[i + 3] / 255;
    dist[p] = Math.max(...[0, 1, 2].map((c) => Math.abs(rgba[i + c] - ground[c]))) * a;
    if (dist[p] > 24) {
      histogram[Math.round(dist[p])]++;
      count++;
    }
  }
  // いちばん濃い所（上位1割）を紋の色とみなす
  let peak = 255;
  for (let seen = 0; peak > 24; peak--) if ((seen += histogram[peak]) > count * 0.1) break;
  const mask = new Uint8ClampedArray(w * h);
  for (let p = 0; p < mask.length; p++) mask[p] = ((dist[p] / peak - 0.12) / 0.76) * 255;
  return mask;
}

export const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

const W = 300, H = 200;
let last: { src: string; mask: HTMLCanvasElement } | null = null;

/** 旗の画像を、地 bg・紋 ink の 3:2 の旗にして data URL で返す */
export async function tintFlag(src: string, ink: string, bg: string): Promise<string> {
  if (last?.src !== src) {
    const img = new Image();
    img.src = new URL(src, document.baseURI).href;
    await img.decode();
    const iw = img.naturalWidth || W, ih = img.naturalHeight || H, aspect = iw / ih;
    // 旗の形の絵は全面に、紋は余白をとって中央に
    const k = aspect > 1.3 && aspect < 1.8 ? Math.max(W / iw, H / ih) : Math.min(280 / iw, 168 / ih);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(iw * k));
    canvas.height = Math.max(1, Math.round(ih * k));
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    crestMask(pixels.data, canvas.width, canvas.height).forEach((m, p) => { pixels.data[p * 4 + 3] = m; });
    ctx.putImageData(pixels, 0, 0);
    last = { src, mask: canvas };
  }
  const mask = last.mask;
  const crest = document.createElement("canvas");
  crest.width = mask.width;
  crest.height = mask.height;
  const c = crest.getContext("2d") as CanvasRenderingContext2D;
  c.drawImage(mask, 0, 0);
  c.globalCompositeOperation = "source-in";
  c.fillStyle = ink;
  c.fillRect(0, 0, crest.width, crest.height);
  const flag = document.createElement("canvas");
  flag.width = W;
  flag.height = H;
  const f = flag.getContext("2d") as CanvasRenderingContext2D;
  f.fillStyle = bg;
  f.fillRect(0, 0, W, H);
  f.drawImage(crest, Math.round((W - crest.width) / 2), Math.round((H - crest.height) / 2));
  return flag.toDataURL("image/png");
}
