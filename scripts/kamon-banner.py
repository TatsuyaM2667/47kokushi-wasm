# 家紋（透明な背景の PNG）を、生成りの地に紋を置いた 3:2 の旗印にする。元の画像は .cache/kamon/raw に残す。
#   python3 scripts/kamon-banner.py public/flags/kamon
import os, shutil, sys
from PIL import Image

src = sys.argv[1]
raw = ".cache/kamon/raw"
os.makedirs(raw, exist_ok=True)
for name in sorted(os.listdir(src)):
    if not name.endswith(".png"):
        continue
    path = os.path.join(src, name)
    keep = os.path.join(raw, name)
    # 元画像は一度だけ控える。旗印（300x200）になった画像を控えると、作り直すたびに紋が小さくなる
    if not os.path.exists(keep):
        if Image.open(path).size == (300, 200):
            continue  # 元画像の無い旗印はそのまま（作り直せない）
        shutil.copy2(path, keep)
    crest = Image.open(keep).convert("RGBA")
    crest.thumbnail((168, 168), Image.LANCZOS)
    banner = Image.new("RGBA", (300, 200), (243, 239, 226, 255))
    banner.alpha_composite(crest, ((300 - crest.width) // 2, (200 - crest.height) // 2))
    banner.convert("RGB").save(path, "PNG", optimize=True)
