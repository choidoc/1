#!/usr/bin/env python3
"""웹 앱 아이콘(icon-512.png)에서 안드로이드 런처 아이콘(mipmap)을 만든다.

- ic_launcher.png : 밀도별 정사각 아이콘 (48/72/96/144/192)
- ic_launcher_round.png : 둥근 마스크 아이콘
- ic_launcher_foreground.png : 적응형 아이콘 전경 (108dp 기준, 안전영역 안에 축소 배치)
"""
import os
from PIL import Image, ImageDraw

SRC = os.path.join(os.path.dirname(__file__), "..", "..", "icon-512.png")
RES = os.path.join(os.path.dirname(__file__), "..", "app", "src", "main", "res")

DENSITIES = {
    "mdpi": 1.0,
    "hdpi": 1.5,
    "xhdpi": 2.0,
    "xxhdpi": 3.0,
    "xxxhdpi": 4.0,
}


def rounded(img: Image.Image, size: int) -> Image.Image:
    mask = Image.new("L", (size * 4, size * 4), 0)
    d = ImageDraw.Draw(mask)
    d.ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    src = img.resize((size, size), Image.LANCZOS).convert("RGBA")
    out.paste(src, (0, 0), mask)
    return out


def main() -> None:
    src = Image.open(SRC).convert("RGBA")
    for name, scale in DENSITIES.items():
        folder = os.path.join(RES, f"mipmap-{name}")
        os.makedirs(folder, exist_ok=True)

        size = int(round(48 * scale))
        src.resize((size, size), Image.LANCZOS).save(os.path.join(folder, "ic_launcher.png"))
        rounded(src, size).save(os.path.join(folder, "ic_launcher_round.png"))

        fg_size = int(round(108 * scale))
        inset = int(round(fg_size * 0.16))
        inner = fg_size - inset * 2
        fg = Image.new("RGBA", (fg_size, fg_size), (0, 0, 0, 0))
        fg.paste(src.resize((inner, inner), Image.LANCZOS), (inset, inset))
        fg.save(os.path.join(folder, "ic_launcher_foreground.png"))
        print(f"{name}: {size}px icon, {fg_size}px adaptive foreground")


if __name__ == "__main__":
    main()
