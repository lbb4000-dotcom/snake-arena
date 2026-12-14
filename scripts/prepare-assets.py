#!/usr/bin/env python3
"""Подготовка ассетов эмблемы Snake Arena.

Идемпотентно пересобирает из art-source/emblem-source.png:
  * src/assets/emblem-512.webp — 512x512, WebP q=84, method=6, < 120 КБ;
  * public/favicon.png       — 64x64 PNG;
  * public/icon-192.png      — 192x192 PNG.

Оригинал 1254x1254 (~2.4 МБ) остаётся только в art-source и никогда не
импортируется приложением. При превышении лимита WebP скрипт удаляет
временный файл и завершается с понятной ошибкой.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import NoReturn

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "art-source" / "emblem-source.png"
WEBP = ROOT / "src" / "assets" / "emblem-512.webp"
FAVICON = ROOT / "public" / "favicon.png"
ICON_192 = ROOT / "public" / "icon-192.png"

EMBLEM_SIZE = 512
WEBP_QUALITY = 84
WEBP_METHOD = 6
WEBP_MAX_BYTES = 120 * 1024
FAVICON_SIZE = 64
ICON_192_SIZE = 192


def fail(message: str) -> NoReturn:
    print(f"prepare-assets: ОШИБКА: {message}", file=sys.stderr)
    raise SystemExit(1)


def format_size(size: int) -> str:
    return f"{size / 1024:.1f} КБ ({size} байт)"


def load_source() -> Image.Image:
    if not SOURCE.is_file():
        fail(f"не найден исходник {SOURCE}")
    try:
        with Image.open(SOURCE) as opened:
            opened.load()
            image = opened.convert("RGBA")
    except OSError as error:
        fail(f"не удалось прочитать {SOURCE}: {error}")
    if image.width < EMBLEM_SIZE or image.height < EMBLEM_SIZE:
        fail(
            f"исходник {image.width}x{image.height} меньше целевых "
            f"{EMBLEM_SIZE}x{EMBLEM_SIZE}"
        )
    return image


def square(image: Image.Image, size: int) -> Image.Image:
    return ImageOps.fit(
        image,
        (size, size),
        method=Image.LANCZOS,
        centering=(0.5, 0.5),
    )


def save_png(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, format="PNG", optimize=True)


def save_webp(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".tmp")
    try:
        image.save(
            temp,
            format="WEBP",
            quality=WEBP_QUALITY,
            method=WEBP_METHOD,
            lossless=False,
        )
        size = temp.stat().st_size
        if size >= WEBP_MAX_BYTES:
            temp.unlink(missing_ok=True)
            fail(
                f"{path.name} получился {format_size(size)} при лимите "
                f"{format_size(WEBP_MAX_BYTES)}; уменьшите quality или источник"
            )
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def main() -> None:
    source = load_source()
    emblem = square(source, EMBLEM_SIZE)
    favicon = square(source, FAVICON_SIZE)
    icon = square(source, ICON_192_SIZE)

    save_webp(emblem, WEBP)
    save_png(favicon, FAVICON)
    save_png(icon, ICON_192)

    webp_size = WEBP.stat().st_size
    if emblem.size != (EMBLEM_SIZE, EMBLEM_SIZE):
        fail(f"emblem-512.webp имеет размер {emblem.size}, ожидался 512x512")

    print(f"источник: {SOURCE.name} {source.width}x{source.height}")
    print(
        f"src/assets/emblem-512.webp: {emblem.width}x{emblem.height}, "
        f"q={WEBP_QUALITY}, method={WEBP_METHOD}, {format_size(webp_size)}"
    )
    print(f"public/favicon.png: {favicon.width}x{favicon.height}, {format_size(FAVICON.stat().st_size)}")
    print(f"public/icon-192.png: {icon.width}x{icon.height}, {format_size(ICON_192.stat().st_size)}")
    print(f"лимит WebP: {format_size(WEBP_MAX_BYTES)} — соблюдён")


if __name__ == "__main__":
    main()
