export type AspectRatioPreset = "9:16" | "1:1" | "16:9" | "custom";

export interface CropSettings {
  x: number; // -1 (left) to 1 (right), 0 = center
  y: number; // -1 (top) to 1 (bottom), 0 = center
  scale: number; // >= 1.0 (1.0 = cover target frame)
  anchor?: "center" | "top" | "bottom" | "custom";
  customWidth?: number;
  customHeight?: number;
  fitMode?: "cover" | "blur_bg";
  blurAmount?: number; // 8..45, default 24
}

export function parseCropSettings(raw?: string | null): CropSettings {
  if (!raw) return { x: 0, y: 0, scale: 1, anchor: "center", fitMode: "cover", blurAmount: 24 };
  try {
    const parsed = JSON.parse(raw) as Partial<CropSettings>;
    return {
      x: typeof parsed.x === "number" ? Math.max(-1, Math.min(1, parsed.x)) : 0,
      y: typeof parsed.y === "number" ? Math.max(-1, Math.min(1, parsed.y)) : 0,
      scale:
        typeof parsed.scale === "number"
          ? Math.max(1, Math.min(4, parsed.scale))
          : 1,
      anchor: parsed.anchor ?? "center",
      customWidth: parsed.customWidth,
      customHeight: parsed.customHeight,
      fitMode: parsed.fitMode === "blur_bg" ? "blur_bg" : "cover",
      blurAmount:
        typeof parsed.blurAmount === "number"
          ? Math.max(8, Math.min(45, Math.round(parsed.blurAmount)))
          : 24,
    };
  } catch {
    return { x: 0, y: 0, scale: 1, anchor: "center", fitMode: "cover", blurAmount: 24 };
  }
}

export function getTargetDimensions(
  aspectRatio: string,
  resolution: "720p" | "1080p" | "source",
  sourceWidth?: number | null,
  sourceHeight?: number | null,
  crop?: CropSettings
): { width: number; height: number } {
  const baseShort = resolution === "720p" ? 720 : 1080;

  if (aspectRatio === "custom" && crop?.customWidth && crop?.customHeight) {
    const w = Math.max(64, Math.round(crop.customWidth / 2) * 2);
    const h = Math.max(64, Math.round(crop.customHeight / 2) * 2);
    return { width: w, height: h };
  }

  if (aspectRatio === "1:1") {
    return { width: baseShort, height: baseShort };
  }

  if (aspectRatio === "16:9") {
    const h = resolution === "source" && sourceHeight ? sourceHeight : baseShort;
    const w = Math.round((h * 16) / 9 / 2) * 2;
    return { width: w, height: Math.round(h / 2) * 2 };
  }

  // Default 9:16
  if (resolution === "source" && sourceWidth && sourceHeight) {
    const w = Math.round(sourceWidth / 2) * 2;
    const h = Math.round(((w * 16) / 9) / 2) * 2;
    return { width: w, height: h };
  }

  return { width: baseShort, height: Math.round(((baseShort * 16) / 9) / 2) * 2 };
}

/**
 * Compute FFmpeg scale+crop filter string so that `scale=1` covers targetW x targetH
 * and `x, y` in [-1..1] pans within the overflow.
 */
export function buildFfmpegCropFilter(
  sourceW: number,
  sourceH: number,
  targetW: number,
  targetH: number,
  crop: CropSettings
): string {
  const coverScale = Math.max(targetW / sourceW, targetH / sourceH);
  const totalScale = coverScale * Math.max(1, crop.scale);

  const scaledW = Math.max(targetW, Math.round((sourceW * totalScale) / 2) * 2);
  const scaledH = Math.max(targetH, Math.round((sourceH * totalScale) / 2) * 2);

  const maxOffsetX = Math.max(0, scaledW - targetW);
  const maxOffsetY = Math.max(0, scaledH - targetH);

  const cropX = Math.round(((crop.x + 1) / 2) * maxOffsetX);
  const cropY = Math.round(((crop.y + 1) / 2) * maxOffsetY);

  return `scale=${scaledW}:${scaledH},crop=${targetW}:${targetH}:${cropX}:${cropY},setsar=1`;
}

/**
 * Build FFmpeg filter_complex parts that fit the entire source video inside
 * targetW x targetH over a blurred, darkened copy of the same video.
 */
export function buildFfmpegBlurBgFilterComplex(
  inputLabel: string,
  outputLabel: string,
  sourceW: number,
  sourceH: number,
  targetW: number,
  targetH: number,
  crop: CropSettings
): string[] {
  const sigma = Math.max(8, Math.min(45, Math.round(crop.blurAmount ?? 24)));
  const bgCover = buildFfmpegCropFilter(sourceW, sourceH, targetW, targetH, {
    x: 0,
    y: 0,
    scale: 1,
  });

  const fitScale = Math.min(targetW / Math.max(1, sourceW), targetH / Math.max(1, sourceH));
  const fgW = Math.max(2, Math.min(targetW, Math.round((sourceW * fitScale) / 2) * 2));
  const fgH = Math.max(2, Math.min(targetH, Math.round((sourceH * fitScale) / 2) * 2));

  return [
    `${inputLabel}split=2[vbg_in][vfg_in]`,
    `[vbg_in]${bgCover},gblur=sigma=${sigma},eq=brightness=-0.08[vbg]`,
    `[vfg_in]scale=${fgW}:${fgH},setsar=1[vfg]`,
    `[vbg][vfg]overlay=(W-w)/2:(H-h)/2:shortest=1${outputLabel}`,
  ];
}

export function estimateFileSizeBytes(
  durationSec: number,
  videoBitrateKbps: number,
  audioBitrateKbps = 128
): number {
  if (durationSec <= 0) return 0;
  return Math.round(((videoBitrateKbps + audioBitrateKbps) * 1000 * durationSec) / 8);
}

/**
 * Compute normalized [0..1] crop box rectangle over the full source video
 * matching buildFfmpegCropFilter 1-to-1.
 */
export function computeCropBoxRect(
  sourceW: number,
  sourceH: number,
  targetW: number,
  targetH: number,
  crop: CropSettings
): { left: number; top: number; width: number; height: number } {
  const safeSrcW = Math.max(1, sourceW);
  const safeSrcH = Math.max(1, sourceH);
  const coverScale = Math.max(targetW / safeSrcW, targetH / safeSrcH);
  const totalScale = coverScale * Math.max(1, crop.scale);

  const boxW = Math.min(1, targetW / totalScale / safeSrcW);
  const boxH = Math.min(1, targetH / totalScale / safeSrcH);

  const left = ((crop.x + 1) / 2) * (1 - boxW);
  const top = ((crop.y + 1) / 2) * (1 - boxH);

  return { left, top, width: boxW, height: boxH };
}
