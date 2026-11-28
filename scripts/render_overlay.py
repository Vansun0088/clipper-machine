import argparse
import json
import os
import sys
from PIL import Image, ImageDraw, ImageFont


def resolve_font_path(font_family: str, bold: bool, italic: bool) -> str | None:
    win_fonts = os.path.join(os.environ.get("WINDIR", "C:\\Windows"), "Fonts")
    candidates = []
    if font_family == "Impact":
        candidates.append("impact.ttf")
    elif font_family == "Verdana":
        if bold:
            candidates.append("verdanab.ttf")
        candidates.append("verdana.ttf")
    elif font_family == "Georgia":
        if bold and italic:
            candidates.append("georgiaz.ttf")
        elif bold:
            candidates.append("georgiab.ttf")
        elif italic:
            candidates.append("georgiai.ttf")
        candidates.append("georgia.ttf")
    elif font_family == "Courier New":
        if bold:
            candidates.append("courbd.ttf")
        candidates.append("cour.ttf")
    else:
        if bold and italic:
            candidates.append("arialbi.ttf")
        elif bold:
            candidates.append("arialbd.ttf")
        elif italic:
            candidates.append("ariali.ttf")
        candidates.append("arial.ttf")

    for name in candidates:
        p = os.path.join(win_fonts, name)
        if os.path.exists(p):
            return p
    return None


def hex_to_rgba(hex_color: str, opacity: float) -> tuple[int, int, int, int]:
    clean = hex_color.lstrip("#").ljust(6, "0")
    r = int(clean[0:2], 16)
    g = int(clean[2:4], 16)
    b = int(clean[4:6], 16)
    a = max(0, min(255, round(opacity * 255)))
    return (r, g, b, a)


def wrap_by_width(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_w: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for w in words:
        candidate = f"{current} {w}".strip() if current else w
        bbox = draw.textbbox((0, 0), candidate, font=font)
        if bbox[2] - bbox[0] <= max_w or not current:
            current = candidate
        else:
            lines.append(current)
            current = w
    if current:
        lines.append(current)
    return lines or [""]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("spec_json")
    parser.add_argument("out_png")
    args = parser.parse_args()

    with open(args.spec_json, "r", encoding="utf-8-sig") as f:
        spec = json.load(f)

    target_w = int(spec["targetW"])
    content = str(spec["content"])
    if spec.get("uppercase"):
        content = content.upper()

    font_size = max(14, round(float(spec.get("fontSize", 38)) * (target_w / 720) * float(spec.get("scale", 1))))
    font_path = resolve_font_path(
        str(spec.get("fontFamily", "Arial")),
        bool(spec.get("bold", True)),
        bool(spec.get("italic", False)),
    )
    font = (
        ImageFont.truetype(font_path, font_size)
        if font_path
        else ImageFont.load_default()
    )

    box_width_pct = float(spec.get("boxWidthPct", 80))
    target_box_w = max(80, round((box_width_pct / 100.0) * target_w))
    pad_x = max(10, round(target_w * 0.022))
    pad_y = max(6, round(target_w * 0.014))
    max_text_w = max(60, target_box_w - pad_x * 2)

    dummy = Image.new("RGBA", (10, 10), (0, 0, 0, 0))
    d_draw = ImageDraw.Draw(dummy)
    lines = wrap_by_width(d_draw, content, font, max_text_w)
    joined = "\n".join(lines)
    align = str(spec.get("textAlign", "center"))
    if align not in ("left", "center", "right"):
        align = "center"

    spacing = max(4, round(font_size * 0.22))
    bbox = d_draw.multiline_textbbox((0, 0), joined, font=font, align=align, spacing=spacing)
    text_w = int(round(bbox[2] - bbox[0]))
    text_h = int(round(bbox[3] - bbox[1]))

    bg_opacity = float(spec.get("bgOpacity", 0.65))
    img_w = int(max(target_box_w if bg_opacity > 0.05 else 0, text_w + pad_x * 2))
    img_h = int(text_h + pad_y * 2)
    img = Image.new("RGBA", (img_w, img_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    if bg_opacity > 0.05:
        radius = max(0, round(float(spec.get("borderRadius", 8)) * (target_w / 720)))
        bg_rgba = hex_to_rgba(str(spec.get("bgColor", "#000000")), bg_opacity)
        draw.rounded_rectangle([(0, 0), (img_w - 1, img_h - 1)], radius=radius, fill=bg_rgba)

    text_rgba = hex_to_rgba(str(spec.get("color", "#FFFFFF")), 1.0)
    stroke_w = round(float(spec.get("strokeWidth", 0)) * (target_w / 720))
    stroke_rgba = hex_to_rgba(str(spec.get("strokeColor", "#000000")), 1.0)

    if align == "left":
        text_x = pad_x - bbox[0]
    elif align == "right":
        text_x = img_w - pad_x - text_w - bbox[0]
    else:
        text_x = (img_w - text_w) / 2 - bbox[0]

    draw.multiline_text(
        (text_x, pad_y - bbox[1]),
        joined,
        font=font,
        fill=text_rgba,
        align=align,
        spacing=spacing,
        stroke_width=stroke_w,
        stroke_fill=stroke_rgba if stroke_w > 0 else None,
    )

    rotation = float(spec.get("rotation", 0))
    if abs(rotation) > 0.1:
        img = img.rotate(-rotation, resample=Image.Resampling.BICUBIC, expand=True)

    img.save(args.out_png, "PNG")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
