# 取得した旗・紋章のサムネイル（.cache/heraldry/raw/*.png）を、配信用の小さな WebP（幅・高さ最大128px）にする。
#   python3 -I scripts/heraldry-webp.py <raw_dir> <out_dir>
# 変換済みは飛ばす。地図の旗アトラスの1マス（128×80）と選択画面にはこれで足りる。
import sys
from pathlib import Path
from PIL import Image, PngImagePlugin

PngImagePlugin.MAX_TEXT_CHUNK = 16 * 1024 * 1024  # 長い説明文の入った PNG も読む

raw, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
done = 0
for src in sorted(raw.glob("*.png")):
    dest = out / (src.stem + ".webp")
    if dest.exists():
        continue
    try:
        im = Image.open(src)
        im = im.convert("RGBA")
        im.thumbnail((128, 128))
        im.save(dest, "WEBP", quality=82, method=6)
        done += 1
    except Exception as e:  # 壊れた画像は飛ばす（一覧にも載せない）
        print(f"skip {src.name}: {e}", file=sys.stderr)
print(f"webp {done} new")
