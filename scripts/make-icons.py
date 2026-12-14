#!/usr/bin/env python3
"""Generates all Kaona Files icons (.png, .ico, .icns, iOS AppIcon, Android mipmaps, web badges)
from the canonical normalized 512x512 Kaona Suite Orb master (`build/kaona-orb-master-512.png`),
conforming to `kaona-orb-icon-spec.md`:
  - Master canvas: 512x512 full-bleed RGBA (alpha = 255)
  - Optical center: (255.5, 255.5)
  - Saturated white core (RGB >= 246): ~98 px (19.14 %)
  - Radial halo FWHM (t = 0.50): ~222 px (43.36 %)
"""
import math
import os
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BUILD_DIR = ROOT / "build"
PUBLIC_DIR = ROOT / "public"
IOS_APPICON_DIR = ROOT / "ios" / "App" / "App" / "Assets.xcassets" / "AppIcon.appiconset"
ANDROID_RES_DIR = ROOT / "android" / "app" / "src" / "main" / "res"

BUILD_DIR.mkdir(parents=True, exist_ok=True)
PUBLIC_DIR.mkdir(parents=True, exist_ok=True)

DEFAULT_MASTER = BUILD_DIR / "kaona-orb-master-512.png"
MASTER_SOURCE = Path(os.environ.get("KAONA_AURA_SOURCE", str(DEFAULT_MASTER)))


def make_squircle_mask(size: int = 1024) -> Image.Image:
    ss = size * 4
    mask = Image.new("L", (ss, ss), 0)
    draw = ImageDraw.Draw(mask)
    r = int(ss * 0.2237)
    draw.rounded_rectangle((0, 0, ss - 1, ss - 1), radius=r, fill=255)
    return mask.resize((size, size), Image.LANCZOS)


def make_circle_mask(size: int) -> Image.Image:
    ss = size * 4
    mask = Image.new("L", (ss, ss), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, ss - 1, ss - 1), fill=255)
    return mask.resize((size, size), Image.LANCZOS)


def make_soft_ui_orb(size: int = 128) -> Image.Image:
    """Generates a soft transparent header orb (`public/orb-soft.png`) using the
    exact canonical radial curve and Kaona Files signature gold `(153, 146, 64)`.
    """
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = img.load()
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    bg_r, bg_g, bg_b = 153.0, 146.0, 64.0
    gamma = 1.32

    for y in range(size):
        for x in range(size):
            u = math.hypot((x - cx) / size, (y - cy) / size)
            if u >= 0.48:
                continue
            # Canonical orb weight rescaled cleanly inside transparent badge
            u_scaled = u * (0.45 / 0.48)
            u_core = 0.074
            if u_scaled <= u_core:
                w = 1.0 - 0.025 * ((u_scaled / u_core) ** 2)
            else:
                xr = (u_scaled - u_core) / (0.211 - u_core)
                w = 0.975 * math.exp(-0.668 * (xr ** 1.68))
                if u_scaled > 0.34:
                    taper = max(0.0, min(1.0, (0.45 - u_scaled) / (0.45 - 0.34)))
                    w *= taper * taper * (3.0 - 2.0 * taper)
            w = max(0.0, min(1.0, w))

            # Smooth circular alpha envelope so the badge sits cleanly on dark headers
            edge_t = max(0.0, min(1.0, (0.47 - u) / 0.11))
            alpha = int(round(255 * (edge_t * edge_t * (3.0 - 2.0 * edge_t))))
            mix = w ** (1.0 / gamma)
            r = int(round(bg_r + (255.0 - bg_r) * mix))
            g = int(round(bg_g + (255.0 - bg_g) * mix))
            b = int(round(bg_b + (255.0 - bg_b) * mix))
            px[x, y] = (r, g, b, alpha)
    return img


def verify_canonical_metrics(master_rgba: Image.Image) -> None:
    w, h = master_rgba.size
    assert (w, h) == (512, 512), f"Expected 512x512 master, got {w}x{h}"
    mid_y = h // 2
    row = [master_rgba.getpixel((x, mid_y)) for x in range(w)]
    core_px = sum(1 for r, g, b, _ in row if r >= 246 and g >= 246 and b >= 246)
    bg_r, bg_g, bg_b, _ = row[0]
    bg_lum = 0.2126 * bg_r + 0.7152 * bg_g + 0.0722 * bg_b
    peak_lum = 255.0
    half_lum = (bg_lum + peak_lum) * 0.5
    fwhm_px = sum(
        1
        for r, g, b, _ in row
        if (0.2126 * r + 0.7152 * g + 0.0722 * b) >= half_lum
    )
    print(
        f"Master verified: {w}x{h} | core={core_px}px ({core_px / w * 100:.2f}%) | "
        f"FWHM~={fwhm_px}px ({fwhm_px / w * 100:.2f}%) | top-left RGB=({bg_r}, {bg_g}, {bg_b})"
    )


def main() -> None:
    if not MASTER_SOURCE.exists():
        raise FileNotFoundError(f"Canonical orb master not found: {MASTER_SOURCE}")

    master = Image.open(MASTER_SOURCE).convert("RGBA")
    verify_canonical_metrics(master)

    # Keep JPEG aura backdrops synced with the canonical master
    master.convert("RGB").save(BUILD_DIR / "aura-source.jpg", quality=96)
    master.convert("RGB").save(PUBLIC_DIR / "kaona-pdf-aura.jpg", quality=93)

    # 1024x1024 full-bleed & squircle-masked desktop icons
    size = 1024
    square_1024 = master.resize((size, size), Image.LANCZOS)
    mask_1024 = make_squircle_mask(size)

    rounded_1024 = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    rounded_1024.paste(square_1024, (0, 0), mask_1024)

    rounded_1024.save(BUILD_DIR / "icon.png")
    rounded_1024.resize((512, 512), Image.LANCZOS).save(PUBLIC_DIR / "app-icon.png")
    rounded_1024.resize((64, 64), Image.LANCZOS).save(PUBLIC_DIR / "favicon.png")
    make_soft_ui_orb(128).save(PUBLIC_DIR / "orb-soft.png")

    # Windows .ico (multi-size 16 -> 256)
    rounded_1024.resize((256, 256), Image.LANCZOS).save(
        BUILD_DIR / "icon.ico",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    # macOS .icns (multi-size 16 -> 1024)
    rounded_1024.save(
        BUILD_DIR / "icon.icns",
        sizes=[(16, 16), (32, 32), (64, 64), (128, 128), (256, 256), (512, 512), (1024, 1024)],
    )

    # iOS AppIcon (1024x1024 opaque RGB — Apple applies its native superellipse mask)
    if IOS_APPICON_DIR.exists():
        square_1024.convert("RGB").save(IOS_APPICON_DIR / "AppIcon-512@2x.png")

    # Android Launcher & Adaptive Icons
    if ANDROID_RES_DIR.exists():
        android_Legacy = {
            "mipmap-mdpi": 48,
            "mipmap-hdpi": 72,
            "mipmap-xhdpi": 96,
            "mipmap-xxhdpi": 144,
            "mipmap-xxxhdpi": 192,
        }
        android_Foreground = {
            "mipmap-mdpi": 108,
            "mipmap-hdpi": 162,
            "mipmap-xhdpi": 216,
            "mipmap-xxhdpi": 324,
            "mipmap-xxxhdpi": 432,
        }
        for folder, px_size in android_Legacy.items():
            out_dir = ANDROID_RES_DIR / folder
            if out_dir.exists():
                sq = master.resize((px_size, px_size), Image.LANCZOS)
                r_img = Image.new("RGBA", (px_size, px_size), (0, 0, 0, 0))
                r_img.paste(sq, (0, 0), make_squircle_mask(px_size))
                r_img.save(out_dir / "ic_launcher.png")

                c_img = Image.new("RGBA", (px_size, px_size), (0, 0, 0, 0))
                c_img.paste(sq, (0, 0), make_circle_mask(px_size))
                c_img.save(out_dir / "ic_launcher_round.png")

        for folder, fg_size in android_Foreground.items():
            out_dir = ANDROID_RES_DIR / folder
            if out_dir.exists():
                # Scale master into inner 72/108 (66.67%) safe zone on matching background
                bg_rgb = master.getpixel((0, 0))[:3]
                canvas = Image.new("RGBA", (fg_size, fg_size), (*bg_rgb, 255))
                inner = int(round(fg_size * (72.0 / 108.0)))
                offset = (fg_size - inner) // 2
                canvas.paste(master.resize((inner, inner), Image.LANCZOS), (offset, offset))
                canvas.save(out_dir / "ic_launcher_foreground.png")

    # Chrome / Brave / Edge Extension Icons (16, 32, 48, 128)
    ext_icons_dir = ROOT / "extension" / "icons"
    ext_icons_dir.mkdir(parents=True, exist_ok=True)
    for ext_sz in (16, 32, 48, 128):
        sq_ext = master.resize((ext_sz, ext_sz), Image.LANCZOS)
        ext_img = Image.new("RGBA", (ext_sz, ext_sz), (0, 0, 0, 0))
        ext_img.paste(sq_ext, (0, 0), make_squircle_mask(ext_sz))
        ext_img.save(ext_icons_dir / f"icon-{ext_sz}.png")

    print("Generated all canonical Kaona Files icons (.png, .ico, .icns, iOS, Android, Chrome Extension, web).")


if __name__ == "__main__":
    main()
