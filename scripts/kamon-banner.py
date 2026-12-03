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
    if not os.path.exists(keep) or os.path.getmtime(path) > os.path.getmtime(keep) + 1:
        shutil.copy2(path, keep)  # 新しく取った家紋だけ元画像として控える
    crest = Image.open(keep).convert("RGBA")
    crest.thumbnail((168, 168), Image.LANCZOS)
    banner = Image.new("RGBA", (300, 200), (243, 239, 226, 255))
    banner.alpha_composite(crest, ((300 - crest.width) // 2, (200 - crest.height) // 2))
    banner.convert("RGB").save(path, "PNG", optimize=True)
