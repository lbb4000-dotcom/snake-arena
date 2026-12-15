#!/usr/bin/env python3
"""Генерация Android-иконок Snake Arena из art-source/emblem-source.png.

Идемпотентно пересобирает:
  * mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png
    (48/72/96/144/192 px, квадратная из исходника);
  * mipmap-*/ic_launcher_round.png (круглая маска поверх эмблемы);
  * mipmap-*/ic_launcher_foreground.png (адаптивная: 108dp = 108/162/216/324/432 px,
    эмблема по центру занимает 64% ширины, внешний отступ тёмного фона
    #050816 — 18% с каждой стороны, что >= 16% и не даёт маскам
    Samsung/Xiaomi/Honor срезать неоновую рамку);
  * mipmap-anydpi-v26/ic_launcher.xml, ic_launcher_round.xml;
  * values/ic_launcher_background.xml (#050816).

Скрипт проверяет по пикселям фактический отступ и диаметр эмблемы на
каждом foreground-слое и падает, если условия нарушены. При каждом запуске
печатает размеры и отступы.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import NoReturn

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "art-source" / "emblem-source.png"
RES = ROOT / "android" / "app" / "src" / "main" / "res"

BACKGROUND_RGB = (5, 8, 22)  # #050816
BACKGROUND_HEX = "#050816"
# Доля ширины foreground-канвы 108dp, которую занимает эмблема.
FOREGROUND_SCALE = 0.64
# Безопасный внешний отступ тёмного фона с каждой стороны (ТЗ: >= 16%).
MIN_SAFE_PADDING = 0.16
# Максимальный диаметр эмблемы относительно канвы (ТЗ: <= 66%).
MAX_EMBLEM_SPAN = 0.66

DENSITIES: tuple[tuple[str, float, int], ...] = (
    ("mdpi", 1.0, 48),
    ("hdpi", 1.5, 72),
    ("xhdpi", 2.0, 96),
    ("xxhdpi", 3.0, 144),
    ("xxxhdpi", 4.0, 192),
)
ADAPTIVE_DP = 108

ADAPTIVE_ICON_XML = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
"""

BACKGROUND_XML = f"""<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">{BACKGROUND_HEX}</color>
</resources>
"""


def fail(message: str) -> NoReturn:
    print(f"prepare-android-icons: ОШИБКА: {message}", file=sys.stderr)
    raise SystemExit(1)


def load_source() -> Image.Image:
    if not SOURCE.is_file():
        fail(f"не найден исходник {SOURCE}")
    try:
        with Image.open(SOURCE) as opened:
            opened.load()
            image = opened.convert("RGBA")
    except OSError as error:
        fail(f"не удалось прочитать {SOURCE}: {error}")
    if image.width != image.height or image.width < 512:
        fail(f"исходник должен быть квадратным и не меньше 512 px, получено {image.size}")
    return image


def circular_mask(size: int) -> Image.Image:
    """Антиалиасинговая круглая маска (суперсэмплинг 4x)."""
    ss = 4
    big = Image.new("L", (size * ss, size * ss), 0)
    draw = ImageDraw.Draw(big)
    draw.ellipse((0, 0, size * ss - 1, size * ss - 1), fill=255)
    return big.resize((size, size), Image.LANCZOS)


def save_png(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, format="PNG", optimize=True)


def make_legacy_square(source: Image.Image, size: int) -> Image.Image:
    return source.resize((size, size), Image.LANCZOS).convert("RGB")


def make_round(source: Image.Image, size: int) -> Image.Image:
    emblem = source.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(emblem, (0, 0), circular_mask(size))
    return out


def make_foreground(source: Image.Image, size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), BACKGROUND_RGB + (255,))
    emblem_size = round(size * FOREGROUND_SCALE)
    emblem = source.resize((emblem_size, emblem_size), Image.LANCZOS)
    offset = (size - emblem_size) // 2
    canvas.paste(emblem, (offset, offset), circular_mask(emblem_size))
    return canvas


def measure_foreground(image: Image.Image) -> tuple[int, int, int, int]:
    """Bounding box пикселей, отличных от фона #050816 (порог по сумме каналов)."""
    rgb = image.convert("RGB")
    width, height = rgb.size
    pixels = rgb.load()
    min_x, min_y = width, height
    max_x, max_y = -1, -1
    bg_r, bg_g, bg_b = BACKGROUND_RGB
    for y in range(height):
        for x in range(width):
            r, g, b = pixels[x, y]
            if abs(r - bg_r) + abs(g - bg_g) + abs(b - bg_b) > 18:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y
    if max_x < 0:
        fail("foreground пуст: эмблема не найдена на канве")
    return min_x, min_y, max_x, max_y


def verify_foreground(image: Image.Image, size: int) -> tuple[float, float, float, float, float]:
    min_x, min_y, max_x, max_y = measure_foreground(image)
    right = size - 1 - max_x
    bottom = size - 1 - max_y
    pad_left = min_x / size
    pad_top = min_y / size
    pad_right = right / size
    pad_bottom = bottom / size
    span_x = (max_x - min_x + 1) / size
    span_y = (max_y - min_y + 1) / size
    for name, pad in (
        ("слева", pad_left),
        ("сверху", pad_top),
        ("справа", pad_right),
        ("снизу", pad_bottom),
    ):
        if pad < MIN_SAFE_PADDING:
            fail(
                f"foreground {size}px: отступ {name} {pad * 100:.2f}% < "
                f"{MIN_SAFE_PADDING * 100:.0f}% — маска срежет эмблему"
            )
    if max(span_x, span_y) > MAX_EMBLEM_SPAN:
        fail(
            f"foreground {size}px: диаметр эмблемы {max(span_x, span_y) * 100:.2f}% > "
            f"{MAX_EMBLEM_SPAN * 100:.0f}% канвы"
        )
    return pad_left, pad_top, pad_right, pad_bottom, max(span_x, span_y)


def write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def main() -> None:
    source = load_source()
    print(f"источник: {SOURCE.name} {source.width}x{source.height}")

    for density, scale, legacy_size in DENSITIES:
        folder = RES / f"mipmap-{density}"

        square = make_legacy_square(source, legacy_size)
        save_png(square, folder / "ic_launcher.png")

        round_icon = make_round(source, legacy_size)
        save_png(round_icon, folder / "ic_launcher_round.png")

        adaptive_size = round(ADAPTIVE_DP * scale)
        foreground = make_foreground(source, adaptive_size)
        pad_l, pad_t, pad_r, pad_b, span = verify_foreground(foreground, adaptive_size)
        save_png(foreground, folder / "ic_launcher_foreground.png")

        print(
            f"mipmap-{density}: ic_launcher {legacy_size}x{legacy_size}, "
            f"ic_launcher_round {legacy_size}x{legacy_size}, "
            f"ic_launcher_foreground {adaptive_size}x{adaptive_size} — "
            f"эмблема {span * 100:.1f}% канвы, отступы "
            f"L{pad_l * 100:.1f}% T{pad_t * 100:.1f}% "
            f"R{pad_r * 100:.1f}% B{pad_b * 100:.1f}% (>= 16%)"
        )

    anydpi = RES / "mipmap-anydpi-v26"
    write_text(anydpi / "ic_launcher.xml", ADAPTIVE_ICON_XML)
    write_text(anydpi / "ic_launcher_round.xml", ADAPTIVE_ICON_XML)
    write_text(RES / "values" / "ic_launcher_background.xml", BACKGROUND_XML)

    print(
        f"адаптивные XML: mipmap-anydpi-v26/ic_launcher.xml, "
        f"ic_launcher_round.xml -> @color/ic_launcher_background {BACKGROUND_HEX}, "
        f"@mipmap/ic_launcher_foreground; "
        f"безопасный отступ >= {MIN_SAFE_PADDING * 100:.0f}% и диаметр <= "
        f"{MAX_EMBLEM_SPAN * 100:.0f}% подтверждены по пикселям"
    )


if __name__ == "__main__":
    main()
