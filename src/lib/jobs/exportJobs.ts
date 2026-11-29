import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { probeMedia } from "../ffmpeg";

const execFileAsync = promisify(execFile);
import {
  buildFfmpegBlurBgFilterComplex,
  buildFfmpegCropFilter,
  getTargetDimensions,
  parseCropSettings,
} from "../framing";
import { prisma } from "../prisma";
import { buildStorageKey, resolveStoragePath } from "../storage";
import {
  buildCombinedAss,
  parseSubtitleStyle,
  TextOverlayAssInput,
} from "../subtitles";
import { isJobCancelled, registerJobHandler } from "../worker";

function getPythonBin(): string {
  const winVenv = path.resolve(
    /*turbopackIgnore: true*/ process.cwd(),
    ".venv-asr",
    "Scripts",
    "python.exe"
  );
  if (fs.existsSync(/*turbopackIgnore: true*/ winVenv)) return winVenv;
  const unixVenv = path.resolve(
    /*turbopackIgnore: true*/ process.cwd(),
    ".venv-asr",
    "bin",
    "python"
  );
  if (fs.existsSync(/*turbopackIgnore: true*/ unixVenv)) return unixVenv;
  return "python";
}

function escapeFfmpegPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

function parseFfmpegTimeSeconds(line: string): number | null {
  const match = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function ensureWindowsFontConfig(): string | undefined {
  if (process.platform !== "win32") return undefined;
  const confPath = resolveStoragePath(buildStorageKey("temp", "fonts.conf"));
  if (!fs.existsSync(/*turbopackIgnore: true*/ confPath)) {
    const winFonts = path
      .join(/*turbopackIgnore: true*/ process.env.WINDIR || "C:\\Windows", "Fonts")
      .replace(/\\/g, "/");
    const xml = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>${winFonts}</dir>
  <cachedir>${path.dirname(confPath).replace(/\\/g, "/")}</cachedir>
</fontconfig>
`;
    fs.writeFileSync(confPath, xml, "utf8");
  }
  return confPath;
}

async function runFfmpegExport(
  args: string[],
  expectedDuration: number,
  jobId: string,
  registerProcess: (proc: ReturnType<typeof spawn>) => void
): Promise<void> {
  const fontConf = ensureWindowsFontConfig();
  const env = fontConf
    ? {
        ...process.env,
        FONTCONFIG_FILE: fontConf,
        FONTCONFIG_PATH: path.dirname(fontConf),
      }
    : process.env;

  await new Promise<void>((resolve, reject) => {
    const proc = spawn("ffmpeg", args, { windowsHide: true, env });
    registerProcess(proc);

    let stderr = "";
    let lastProgress = 5;

    proc.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      for (const line of text.split(/\r?\n/)) {
        const sec = parseFfmpegTimeSeconds(line);
        if (sec !== null && expectedDuration > 0) {
          const pct = Math.min(
            95,
            Math.max(5, Math.round((sec / expectedDuration) * 90) + 5)
          );
          if (pct > lastProgress + 2) {
            lastProgress = pct;
            void prisma.exportJob.update({
              where: { id: jobId },
              data: { progress: pct },
            });
          }
        }
      }
    });

    proc.on("error", (err) => reject(err));
    proc.on("close", (code) => {
      if (isJobCancelled(jobId)) {
        reject(new Error("Отменено пользователем"));
        return;
      }
      if (code === 0) {
        resolve();
      } else {
        const tail = stderr.trim().split(/\r?\n/).slice(-5).join(" | ");
        reject(new Error(`FFmpeg завершился с кодом ${code}: ${tail}`));
      }
    });
  });
}

export function registerExportJobHandlers(): void {
  registerJobHandler("audio", async (jobId, registerProcess) => {
    const job = await prisma.exportJob.findUnique({ where: { id: jobId } });
    if (!job) return;

    const settings = JSON.parse(job.settings) as {
      format?: "mp3" | "wav" | "m4a";
      bitrate?: string;
      mode?: "full" | "clip";
      startTime?: number;
      endTime?: number;
    };

    const project = await prisma.project.findUnique({
      where: { id: job.projectId },
      include: { media: true },
    });
    if (!project) throw new Error("Проект не найден");

    const sourceMedia =
      project.media.find((m) => m.id === project.sourceMediaId) ||
      project.media.find((m) => m.role === "source");
    if (!sourceMedia || !sourceMedia.storageKey) {
      throw new Error("Исходный медиафайл не найден");
    }

    const sourcePath = resolveStoragePath(sourceMedia.storageKey);
    const fmt = settings.format || "mp3";
    const bitrate = settings.bitrate || "192k";
    const outKey = buildStorageKey(
      "exports",
      `${project.id}_${job.id}_audio.${fmt}`
    );
    const outPath = resolveStoragePath(outKey);

    const args: string[] = ["-y"];
    let expectedDuration = sourceMedia.duration || 0;

    if (
      settings.mode === "clip" &&
      typeof settings.startTime === "number" &&
      typeof settings.endTime === "number" &&
      settings.endTime > settings.startTime
    ) {
      args.push("-ss", String(settings.startTime), "-to", String(settings.endTime));
      expectedDuration = settings.endTime - settings.startTime;
    }

    args.push("-i", sourcePath, "-vn");
    if (fmt === "mp3") {
      args.push("-c:a", "libmp3lame", "-b:a", bitrate);
    } else if (fmt === "wav") {
      args.push("-c:a", "pcm_s16le");
    } else {
      args.push("-c:a", "aac", "-b:a", bitrate);
    }
    args.push(outPath);

    await runFfmpegExport(args, expectedDuration, jobId, registerProcess);

    const stat = fs.statSync(outPath);
    const probe = await probeMedia(outPath);
    const outMedia = await prisma.media.create({
      data: {
        projectId: project.id,
        role: "export_audio",
        type: "audio",
        storageKey: outKey,
        duration: probe.duration,
        format: fmt,
        fileSize: stat.size,
        status: "ready",
      },
    });

    await prisma.exportJob.update({
      where: { id: jobId },
      data: { status: "completed", progress: 100, outputMediaId: outMedia.id },
    });
  });

  registerJobHandler("video", async (jobId, registerProcess) => {
    const job = await prisma.exportJob.findUnique({ where: { id: jobId } });
    if (!job) return;

    const settings = JSON.parse(job.settings) as {
      mode?: "full" | "clip";
      resolution?: "720p" | "1080p" | "source";
      fps?: "source" | "30" | "60";
      quality?: "high" | "medium" | "low";
      includeSubtitles?: boolean;
      includeOverlays?: boolean;
      renderedOverlays?: Record<string, string>;
    };

    const project = await prisma.project.findUnique({
      where: { id: job.projectId },
      include: {
        media: true,
        clips: true,
        subtitles: { orderBy: { startTime: "asc" } },
        overlays: true,
      },
    });
    if (!project) throw new Error("Проект не найден");

    const sourceMedia =
      project.media.find((m) => m.id === project.sourceMediaId) ||
      project.media.find((m) => m.role === "source");
    if (!sourceMedia || !sourceMedia.storageKey) {
      throw new Error("Исходный медиафайл не найден");
    }

    const clip = job.clipId
      ? project.clips.find((c) => c.id === job.clipId)
      : project.clips[0];

    const sourcePath = resolveStoragePath(sourceMedia.storageKey);
    const outKey = buildStorageKey("exports", `${project.id}_${job.id}.mp4`);
    const outPath = resolveStoragePath(outKey);

    const resolution = settings.resolution || "1080p";
    const qualityCrf =
      settings.quality === "high" ? "18" : settings.quality === "low" ? "27" : "22";

    const args: string[] = ["-y"];
    let expectedDuration = sourceMedia.duration || 0;
    let clipStart = 0;

    if (
      settings.mode !== "full" &&
      clip &&
      clip.endTime > clip.startTime
    ) {
      clipStart = clip.startTime;
      args.push("-ss", String(clip.startTime), "-to", String(clip.endTime));
      expectedDuration = clip.endTime - clip.startTime;
    }

    const projSettings = JSON.parse(project.settings || "{}") as {
      sourceVolume?: number;
      sourceMuted?: boolean;
      customAudioMediaId?: string | null;
      customAudioVolume?: number;
      facecam?: {
        enabled?: boolean;
        sourceMode?: "footage" | "upload";
        mediaId?: string | null;
        layout?: "top" | "bottom";
        heightPct?: number;
        crop?: { x?: number; y?: number; scale?: number };
        footageBox?: { left: number; top: number; width: number; height: number };
        syncOffsetSec?: number;
        dividerHeight?: number;
        dividerColor?: string;
      };
    };
    const sourceVol = projSettings.sourceMuted
      ? 0
      : typeof projSettings.sourceVolume === "number"
      ? Math.max(0, Math.min(2, projSettings.sourceVolume))
      : 1;
    const customAudioMedia = projSettings.customAudioMediaId
      ? project.media.find((m) => m.id === projSettings.customAudioMediaId)
      : undefined;
    const customAudioVol =
      typeof projSettings.customAudioVolume === "number"
        ? Math.max(0, Math.min(2, projSettings.customAudioVolume))
        : 1;

    const fc = projSettings.facecam;
    const isFootageFacecam = Boolean(fc?.enabled && fc?.sourceMode !== "upload");
    const facecamMedia =
      fc?.enabled && fc?.sourceMode === "upload" && fc.mediaId
        ? project.media.find((m) => m.id === fc.mediaId)
        : undefined;

    args.push("-i", sourcePath);
    if (customAudioMedia?.storageKey) {
      args.push("-stream_loop", "-1", "-i", resolveStoragePath(customAudioMedia.storageKey));
    }
    if (facecamMedia?.storageKey) {
      const camStart = Math.max(0, clipStart + (fc?.syncOffsetSec ?? 0));
      if (camStart > 0) {
        args.push("-ss", String(camStart));
      }
      if (expectedDuration > 0) {
        args.push("-t", String(expectedDuration));
      }
      args.push("-i", resolveStoragePath(facecamMedia.storageKey));
    }

    const filters: string[] = [];
    let targetW = sourceMedia.width || 1080;
    let targetH = sourceMedia.height || 1920;

    if (
      settings.mode !== "full" &&
      clip &&
      sourceMedia.width &&
      sourceMedia.height
    ) {
      const crop = parseCropSettings(clip.cropSettings);
      const target = getTargetDimensions(
        clip.aspectRatio,
        resolution,
        sourceMedia.width,
        sourceMedia.height,
        crop
      );
      targetW = target.width;
      targetH = target.height;
      filters.push(
        buildFfmpegCropFilter(
          sourceMedia.width,
          sourceMedia.height,
          target.width,
          target.height,
          crop
        )
      );
    } else if (resolution !== "source") {
      const th = resolution === "720p" ? 720 : 1080;
      targetH = th;
      filters.push(`scale=-2:'min(${th},ih)'`);
    }

    const useSubtitles =
      settings.includeSubtitles !== false && project.subtitles.length > 0;
    const textOverlayInputs: Array<
      TextOverlayAssInput & { id: string; cachedPngDataUrl?: string }
    > = [];

    if (settings.includeOverlays !== false) {
      for (const ov of project.overlays) {
        if (ov.type !== "text" || !ov.content.trim()) continue;
        const pos = JSON.parse(ov.position || "{}") as {
          x?: number;
          y?: number;
          scale?: number;
          rotation?: number;
        };
        const st = JSON.parse(ov.style || "{}") as {
          fontFamily?: string;
          fontSize?: number;
          color?: string;
          bgColor?: string;
          bgOpacity?: number;
          bold?: boolean;
          italic?: boolean;
          uppercase?: boolean;
          boxWidthPct?: number;
          textAlign?: "left" | "center" | "right";
          cachedPngDataUrl?: string;
        };
        textOverlayInputs.push({
          id: ov.id,
          content: ov.content,
          startTime: ov.startTime,
          endTime: ov.endTime,
          xPct: pos.x ?? 50,
          yPct: pos.y ?? 20,
          scale: pos.scale ?? 1,
          rotation: pos.rotation ?? 0,
          fontFamily: st.fontFamily || "Arial",
          fontSize: st.fontSize ?? 38,
          color: st.color || "#FFFFFF",
          bgColor: st.bgColor || "#000000",
          bgOpacity: st.bgOpacity ?? 0.65,
          bold: st.bold ?? true,
          italic: st.italic ?? false,
          uppercase: st.uppercase ?? false,
          boxWidthPct: st.boxWidthPct ?? 80,
          textAlign: st.textAlign || "center",
          cachedPngDataUrl:
            settings.renderedOverlays?.[ov.id] || st.cachedPngDataUrl,
        });
      }
    }

    const tempFilesToClean: string[] = [];
    let tempAssPath: string | null = null;

    if (useSubtitles) {
      const subStyle = parseSubtitleStyle(project.subtitles[0].style);
      const assContent = buildCombinedAss(
        project.subtitles,
        subStyle,
        [],
        targetW,
        targetH,
        clipStart
      );
      tempAssPath = resolveStoragePath(
        buildStorageKey("temp", `${job.id}_subs.ass`)
      );
      fs.writeFileSync(tempAssPath, assContent, "utf8");
      tempFilesToClean.push(tempAssPath);
      filters.push(`ass='${escapeFfmpegPath(tempAssPath)}'`);
    }

    // Render each text overlay to a transparent PNG (supports exact rounded pill, font, rotation)
    const renderedPngs: Array<{
      pngPath: string;
      xPct: number;
      yPct: number;
      relStart: number;
      relEnd: number;
    }> = [];

    if (textOverlayInputs.length > 0) {
      const pythonBin = getPythonBin();
      const scriptPath = path.resolve(
        /*turbopackIgnore: true*/ process.cwd(),
        "scripts",
        "render_overlay.py"
      );

      for (let i = 0; i < textOverlayInputs.length; i++) {
        const ov = textOverlayInputs[i];
        const relStart = Math.max(0, ov.startTime - clipStart);
        const relEnd = Math.max(0, ov.endTime - clipStart);
        if (relEnd <= relStart) continue;

        const pngPath = resolveStoragePath(
          buildStorageKey("temp", `${job.id}_ov_${i}.png`)
        );
        tempFilesToClean.push(pngPath);

        if (ov.cachedPngDataUrl && ov.cachedPngDataUrl.startsWith("data:image/png;base64,")) {
          const b64 = ov.cachedPngDataUrl.slice("data:image/png;base64,".length);
          fs.writeFileSync(pngPath, Buffer.from(b64, "base64"));
        } else {
          const specPath = resolveStoragePath(
            buildStorageKey("temp", `${job.id}_ov_${i}.json`)
          );
          fs.writeFileSync(
            specPath,
            JSON.stringify({
              targetW: 1080,
              content: ov.content,
              fontFamily: ov.fontFamily,
              fontSize: ov.fontSize,
              color: ov.color,
              bgColor: ov.bgColor,
              bgOpacity: ov.bgOpacity,
              bold: ov.bold,
              italic: ov.italic,
              uppercase: ov.uppercase,
              boxWidthPct: ov.boxWidthPct,
              textAlign: ov.textAlign,
              scale: ov.scale,
              rotation: ov.rotation,
              borderRadius: 8,
            }),
            "utf8"
          );
          tempFilesToClean.push(specPath);
          await execFileAsync(pythonBin, [scriptPath, specPath, pngPath], {
            timeout: 15000,
          });
        }

        renderedPngs.push({
          pngPath,
          xPct: ov.xPct / 100,
          yPct: ov.yPct / 100,
          relStart,
          relEnd,
        });
      }
    }

    let nextInputIdx = 1 + (customAudioMedia?.storageKey ? 1 : 0);
    const facecamInputIdx = facecamMedia?.storageKey ? nextInputIdx++ : -1;
    const pngInputIndices: number[] = [];
    for (const p of renderedPngs) {
      args.push("-i", p.pngPath);
      pngInputIndices.push(nextInputIdx++);
    }

    const parsedClipCrop = clip ? parseCropSettings(clip.cropSettings) : null;
    const isBlurBg = Boolean(
      settings.mode !== "full" &&
        clip &&
        sourceMedia.width &&
        sourceMedia.height &&
        parsedClipCrop?.fitMode === "blur_bg" &&
        !isFootageFacecam &&
        !(facecamInputIdx !== -1 && facecamMedia)
    );

    if (
      customAudioMedia?.storageKey ||
      renderedPngs.length > 0 ||
      facecamInputIdx !== -1 ||
      isFootageFacecam ||
      isBlurBg
    ) {
      const fcParts: string[] = [];
      let curVideoLabel = "[0:v]";

      if (isFootageFacecam || (facecamInputIdx !== -1 && facecamMedia)) {
        const camPct = Math.max(20, Math.min(60, fc?.heightPct ?? 35));
        const divH = Math.max(0, Math.min(24, Math.round((fc?.dividerHeight ?? 4) / 2) * 2));
        const camH = Math.round(((targetH - divH) * (camPct / 100)) / 2) * 2;
        const mainH = Math.max(64, targetH - divH - camH);

        const srcW = sourceMedia.width || targetW;
        const srcH = sourceMedia.height || targetH;
        const mainCrop = clip ? parseCropSettings(clip.cropSettings) : { x: 0, y: 0, scale: 1 };
        const mainFilter = buildFfmpegCropFilter(
          srcW,
          srcH,
          targetW,
          mainH,
          mainCrop
        );

        if (isFootageFacecam) {
          const box = fc?.footageBox ?? {
            left: 0.7,
            top: 0.05,
            width: 0.26,
            height: 0.3,
          };
          const boxW = Math.max(16, Math.round((box.width * srcW) / 2) * 2);
          const boxH = Math.max(16, Math.round((box.height * srcH) / 2) * 2);
          const boxX = Math.max(0, Math.min(srcW - boxW, Math.round(box.left * srcW)));
          const boxY = Math.max(0, Math.min(srcH - boxH, Math.round(box.top * srcH)));
          const camFill = buildFfmpegCropFilter(boxW, boxH, targetW, camH, {
            x: 0,
            y: 0,
            scale: 1,
          });
          fcParts.push(`[0:v]split=2[vsrc0][vsrc1]`);
          fcParts.push(`[vsrc0]${mainFilter}[vmain]`);
          fcParts.push(`[vsrc1]crop=${boxW}:${boxH}:${boxX}:${boxY},${camFill}[vcam]`);
        } else if (facecamMedia) {
          const camCrop = {
            x: fc?.crop?.x ?? 0,
            y: fc?.crop?.y ?? 0,
            scale: fc?.crop?.scale ?? 1,
          };
          const camFilter = buildFfmpegCropFilter(
            facecamMedia.width || targetW,
            facecamMedia.height || camH,
            targetW,
            camH,
            camCrop
          );
          fcParts.push(`[0:v]${mainFilter}[vmain]`);
          fcParts.push(`[${facecamInputIdx}:v]${camFilter}[vcam]`);
        }

        const topLabel = fc?.layout === "bottom" ? "[vmain]" : "[vcam]";
        const botLabel = fc?.layout === "bottom" ? "[vcam]" : "[vmain]";

        if (divH > 0) {
          const divColor = (fc?.dividerColor || "#FACC15").replace("#", "0x");
          fcParts.push(
            `color=c=${divColor}:s=${targetW}x${divH}:d=${Math.max(1, expectedDuration)}[vdiv]`
          );
          fcParts.push(`${topLabel}[vdiv]${botLabel}vstack=inputs=3:shortest=1[vsplit]`);
        } else {
          fcParts.push(`${topLabel}${botLabel}vstack=inputs=2:shortest=1[vsplit]`);
        }

        if (tempAssPath) {
          fcParts.push(`[vsplit]ass='${escapeFfmpegPath(tempAssPath)}'[vbase]`);
          curVideoLabel = "[vbase]";
        } else {
          curVideoLabel = "[vsplit]";
        }
      } else if (isBlurBg && parsedClipCrop && sourceMedia.width && sourceMedia.height) {
        fcParts.push(
          ...buildFfmpegBlurBgFilterComplex(
            "[0:v]",
            "[vblur]",
            sourceMedia.width,
            sourceMedia.height,
            targetW,
            targetH,
            parsedClipCrop
          )
        );
        if (tempAssPath) {
          fcParts.push(`[vblur]ass='${escapeFfmpegPath(tempAssPath)}'[vbase]`);
          curVideoLabel = "[vbase]";
        } else {
          curVideoLabel = "[vblur]";
        }
      } else if (filters.length > 0) {
        fcParts.push(`[0:v]${filters.join(",")}[vbase]`);
        curVideoLabel = "[vbase]";
      }

      renderedPngs.forEach((p, idx) => {
        const inIdx = pngInputIndices[idx];
        const outLabel = idx === renderedPngs.length - 1 ? "[vout]" : `[vov${idx}]`;
        let ovLabel = `[${inIdx}:v]`;
        if (targetW !== 1080) {
          const scaledLabel = `[ovsc${idx}]`;
          fcParts.push(
            `[${inIdx}:v]scale=iw*${targetW}/1080:-1${scaledLabel}`
          );
          ovLabel = scaledLabel;
        }
        fcParts.push(
          `${curVideoLabel}${ovLabel}overlay=x=(W*${p.xPct}-w/2):y=(H*${p.yPct}-h/2):enable='between(t,${p.relStart},${p.relEnd})'${outLabel}`
        );
        curVideoLabel = outLabel;
      });

      if (curVideoLabel !== "[vout]") {
        fcParts.push(`${curVideoLabel}null[vout]`);
      }

      if (customAudioMedia?.storageKey) {
        const aPart =
          sourceVol <= 0.01
            ? `[1:a]volume=${customAudioVol}[aout]`
            : `[0:a]volume=${sourceVol}[a0];[1:a]volume=${customAudioVol}[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=0[aout]`;
        fcParts.push(aPart);
        args.push(
          "-filter_complex",
          fcParts.join(";"),
          "-map",
          "[vout]",
          "-map",
          "[aout]"
        );
      } else {
        args.push("-filter_complex", fcParts.join(";"), "-map", "[vout]");
        if (sourceVol <= 0.01) {
          args.push("-an");
        } else {
          args.push("-map", "0:a?");
          if (Math.abs(sourceVol - 1) > 0.01) {
            args.push("-af", `volume=${sourceVol}`);
          }
        }
      }
    } else {
      if (filters.length > 0) {
        args.push("-vf", filters.join(","));
      }
      if (sourceVol <= 0.01) {
        args.push("-an");
      } else if (Math.abs(sourceVol - 1) > 0.01) {
        args.push("-af", `volume=${sourceVol}`);
      }
    }

    if (settings.fps && settings.fps !== "source") {
      args.push("-r", settings.fps);
    }

    args.push(
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-crf",
      qualityCrf,
      "-pix_fmt",
      "yuv420p"
    );
    if (sourceVol > 0.01 || customAudioMedia?.storageKey) {
      args.push("-c:a", "aac", "-b:a", "192k");
    }
    args.push("-movflags", "+faststart", outPath);

    try {
      await runFfmpegExport(args, expectedDuration, jobId, registerProcess);
    } finally {
      for (const f of tempFilesToClean) {
        if (fs.existsSync(/*turbopackIgnore: true*/ f)) {
          fs.unlinkSync(f);
        }
      }
    }

    const stat = fs.statSync(outPath);
    const probe = await probeMedia(outPath);
    const outMedia = await prisma.media.create({
      data: {
        projectId: project.id,
        role: "export_video",
        type: "video",
        storageKey: outKey,
        duration: probe.duration,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        format: "mp4",
        fileSize: stat.size,
        status: "ready",
      },
    });

    await prisma.exportJob.update({
      where: { id: jobId },
      data: { status: "completed", progress: 100, outputMediaId: outMedia.id },
    });
  });
}
