import { TextOverlayStyle } from "./textPresets";

export const OVERLAY_REF_WIDTH = 1080;

export interface RenderedOverlayBitmap {
  dataUrl: string;
  width: number;
  height: number;
}

function hexToRgbaCss(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").padStart(6, "0");
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function wrapParagraphs(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [""];
}

/**
 * Renders a text overlay at OVERLAY_REF_WIDTH (1080px) resolution on an offscreen HTML5 Canvas.
 * Used identically for BOTH the live Editor preview and the exported MP4 PNG overlay,
 * guaranteeing 100% pixel-identical fonts, line breaks, rounded corners, and emojis.
 */
export function renderTextOverlayBitmap(
  rawContent: string,
  style: TextOverlayStyle,
  scale = 1,
  rotationDeg = 0
): RenderedOverlayBitmap | null {
  if (typeof document === "undefined") return null;

  const content = style.uppercase ? rawContent.toUpperCase() : rawContent;
  const fontSize = Math.max(
    16,
    Math.round(style.fontSize * (OVERLAY_REF_WIDTH / 720) * scale)
  );
  const fontSpec = `${style.italic ? "italic " : ""}${
    style.bold ? "700 " : "400 "
  }${fontSize}px "${style.fontFamily}", "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.font = fontSpec;

  const targetBoxW = Math.max(
    120,
    Math.round((style.boxWidthPct / 100) * OVERLAY_REF_WIDTH)
  );
  const padX = Math.round(OVERLAY_REF_WIDTH * 0.024);
  const padY = Math.round(OVERLAY_REF_WIDTH * 0.016);
  const maxTextW = Math.max(60, targetBoxW - padX * 2);

  const lines = wrapParagraphs(ctx, content, maxTextW);
  let maxMeasuredW = 0;
  for (const l of lines) {
    const w = ctx.measureText(l).width;
    if (w > maxMeasuredW) maxMeasuredW = w;
  }

  const lineHeight = Math.round(fontSize * 1.26);
  const hasBg = style.bgOpacity > 0.05;
  const boxW = Math.ceil(
    hasBg ? Math.max(targetBoxW, maxMeasuredW + padX * 2) : maxMeasuredW + padX * 2
  );
  const boxH = Math.ceil(lines.length * lineHeight + padY * 2);

  const rad = (rotationDeg * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  const outW = Math.max(2, Math.ceil(boxW * absCos + boxH * absSin + 8));
  const outH = Math.max(2, Math.ceil(boxW * absSin + boxH * absCos + 8));

  canvas.width = outW;
  canvas.height = outH;

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  if (Math.abs(rotationDeg) > 0.1) {
    ctx.rotate(rad);
  }

  if (hasBg) {
    const radius = Math.max(
      0,
      Math.round(style.borderRadius * (OVERLAY_REF_WIDTH / 540))
    );
    ctx.fillStyle = hexToRgbaCss(style.bgColor, style.bgOpacity);
    ctx.beginPath();
    ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, radius);
    ctx.fill();
  }

  ctx.font = fontSpec;
  ctx.textBaseline = "middle";
  ctx.fillStyle = hexToRgbaCss(style.color, 1);

  const align = style.textAlign || "center";
  ctx.textAlign = align;
  const anchorX =
    align === "left"
      ? -boxW / 2 + padX
      : align === "right"
      ? boxW / 2 - padX
      : 0;

  const firstLineY = -boxH / 2 + padY + lineHeight / 2;

  for (let i = 0; i < lines.length; i++) {
    const y = firstLineY + i * lineHeight;
    if (style.strokeWidth > 0) {
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(2, Math.round(style.strokeWidth * (OVERLAY_REF_WIDTH / 480)));
      ctx.strokeStyle = hexToRgbaCss(style.strokeColor || "#000000", 1);
      ctx.strokeText(lines[i], anchorX, y);
    }
    ctx.fillText(lines[i], anchorX, y);
  }

  ctx.restore();

  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: outW,
    height: outH,
  };
}
