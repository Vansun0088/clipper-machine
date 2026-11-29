import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { probeMedia } from "../ffmpeg";
import { prisma } from "../prisma";
import { buildStorageKey, resolveStoragePath } from "../storage";
import { isJobCancelled, registerJobHandler } from "../worker";

async function runProcessWithProgress(
  cmd: string,
  args: string[],
  jobId: string,
  registerProcess: (proc: ReturnType<typeof spawn>) => void,
  onOutput?: (line: string) => void
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true });
    registerProcess(proc);

    let stderr = "";
    const handleChunk = (chunk: Buffer, isErr: boolean) => {
      const text = chunk.toString();
      if (isErr) stderr += text;
      for (const line of text.split(/\r?\n/)) {
        if (line.trim() && onOutput) onOutput(line);
      }
    };

    proc.stdout.on("data", (d: Buffer) => handleChunk(d, false));
    proc.stderr.on("data", (d: Buffer) => handleChunk(d, true));

    proc.on("error", (err) => reject(err));
    proc.on("close", (code) => {
      if (isJobCancelled(jobId)) {
        reject(new Error("Отменено пользователем"));
        return;
      }
      if (code === 0) {
        resolve();
      } else {
        const tail = stderr.trim().split(/\r?\n/).slice(-4).join(" | ");
        reject(new Error(`${cmd} завершился с кодом ${code}: ${tail}`));
      }
    });
  });
}

async function prepareSourceAndProxy(
  jobId: string,
  projectId: string,
  mediaId: string,
  sourcePath: string,
  registerProcess: (proc: ReturnType<typeof spawn>) => void
) {
  await prisma.media.update({
    where: { id: mediaId },
    data: { status: "processing" },
  });

  const stat = fs.statSync(sourcePath);
  const probe = await probeMedia(sourcePath);

  await prisma.media.update({
    where: { id: mediaId },
    data: {
      type: probe.hasVideo ? "video" : "audio",
      duration: probe.duration,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      format: probe.format,
      fileSize: stat.size,
      status: "ready",
    },
  });

  const media = await prisma.media.findUnique({ where: { id: mediaId } });

  // Only create default clip and set sourceMediaId for the main source video
  if (media?.role === "source") {
    const existingClip = await prisma.clip.findFirst({
      where: { projectId },
    });
    if (!existingClip) {
      await prisma.clip.create({
        data: {
          projectId,
          name: "Клип 1",
          startTime: 0,
          endTime: probe.duration || 0,
          aspectRatio: "9:16",
          cropSettings: JSON.stringify({ x: 0, y: 0, scale: 1, anchor: "center" }),
          exportSettings: JSON.stringify({
            resolution: "1080p",
            fps: "source",
            quality: "high",
            includeSubtitles: true,
            includeOverlays: true,
          }),
        },
      });
    }
  }

  // Generate lightweight 720p proxy for smooth browser preview if video > 720p or non-mp4
  const needsProxy =
    probe.hasVideo &&
    ((probe.height ?? 0) > 720 || probe.format !== "mov,mp4,m4a,3gp,3g2,mj2");

  if (needsProxy) {
    await prisma.exportJob.update({
      where: { id: jobId },
      data: { progress: 70 },
    });

    const proxyKey = buildStorageKey("proxies", `${projectId}_${mediaId}_proxy.mp4`);
    const proxyPath = resolveStoragePath(proxyKey);

    await runProcessWithProgress(
      "ffmpeg",
      [
        "-y",
        "-i",
        sourcePath,
        "-vf",
        "scale=-2:'min(720,ih)'",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "26",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        proxyPath,
      ],
      jobId,
      registerProcess
    );

    const proxyStat = fs.statSync(proxyPath);
    const proxyProbe = await probeMedia(proxyPath);

    await prisma.media.create({
      data: {
        projectId,
        role: "proxy",
        type: "video",
        storageKey: proxyKey,
        duration: proxyProbe.duration,
        width: proxyProbe.width,
        height: proxyProbe.height,
        fps: proxyProbe.fps,
        format: proxyProbe.format,
        fileSize: proxyStat.size,
        status: "ready",
      },
    });
  }

  await prisma.project.update({
    where: { id: projectId },
    data: {
      status: "ready",
      ...(media?.role === "source" ? { sourceMediaId: mediaId } : {}),
    },
  });

  await prisma.exportJob.update({
    where: { id: jobId },
    data: { status: "completed", progress: 100, outputMediaId: mediaId },
  });
}

export function registerMediaJobHandlers(): void {
  registerJobHandler("prepare_media", async (jobId, registerProcess) => {
    const job = await prisma.exportJob.findUnique({ where: { id: jobId } });
    if (!job) return;
    const settings = JSON.parse(job.settings) as { mediaId: string };
    const media = await prisma.media.findUnique({
      where: { id: settings.mediaId },
    });
    if (!media) throw new Error("Исходный медиафайл не найден");

    const sourcePath = resolveStoragePath(media.storageKey);
    await prisma.exportJob.update({
      where: { id: jobId },
      data: { progress: 30 },
    });

    await prepareSourceAndProxy(
      jobId,
      job.projectId,
      media.id,
      sourcePath,
      registerProcess
    );
  });

  registerJobHandler("import_url", async (jobId, registerProcess) => {
    const job = await prisma.exportJob.findUnique({ where: { id: jobId } });
    if (!job) return;
    const settings = JSON.parse(job.settings) as {
      mediaId: string;
      url: string;
      quality?: "best" | "1080p" | "720p" | "480p" | "audio";
    };

    const outputTemplate = resolveStoragePath(
      buildStorageKey("uploads", `${job.projectId}_${settings.mediaId}.%(ext)s`)
    );

    const quality = settings.quality || "best";
    const ytArgs: string[] = ["--no-playlist", "--newline"];

    if (quality === "audio") {
      ytArgs.push("-f", "ba[ext=m4a]/ba/b", "-x", "--audio-format", "mp3");
    } else {
      const formatMap: Record<string, string> = {
        best: "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
        "1080p":
          "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/b[height<=1080]/b",
        "720p":
          "bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b[height<=720]/b",
        "480p":
          "bv*[height<=480][ext=mp4]+ba[ext=m4a]/b[height<=480][ext=mp4]/b[height<=480]/b",
      };
      ytArgs.push(
        "-f",
        formatMap[quality] || formatMap.best,
        "--merge-output-format",
        "mp4"
      );
    }

    ytArgs.push("-o", outputTemplate, settings.url);

    let lastProgress = 5;
    await runProcessWithProgress(
      "yt-dlp",
      ytArgs,
      jobId,
      registerProcess,
      (line) => {
        const match = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
        if (match) {
          const pct = Math.min(65, Math.max(5, Math.round(Number(match[1]) * 0.6)));
          if (pct > lastProgress + 3) {
            lastProgress = pct;
            void prisma.exportJob.update({
              where: { id: jobId },
              data: { progress: pct },
            });
          }
        }
      }
    );

    // Locate downloaded file
    const uploadsDir = path.dirname(outputTemplate);
    const prefix = `${job.projectId}_${settings.mediaId}.`;
    const files = fs.readdirSync(uploadsDir).filter((f) => f.startsWith(prefix));
    if (files.length === 0) {
      throw new Error("yt-dlp не сохранил файл. Возможно, источник недоступен.");
    }

    const finalFilename = files[0];
    const storageKey = buildStorageKey("uploads", finalFilename);
    const sourcePath = resolveStoragePath(storageKey);

    await prisma.media.update({
      where: { id: settings.mediaId },
      data: { storageKey },
    });

    await prepareSourceAndProxy(
      jobId,
      job.projectId,
      settings.mediaId,
      sourcePath,
      registerProcess
    );
  });

  registerJobHandler("import_segments", async (jobId, registerProcess) => {
    const job = await prisma.exportJob.findUnique({ where: { id: jobId } });
    if (!job) return;
    const settings = JSON.parse(job.settings) as {
      mediaId: string;
      url: string;
      quality?: "best" | "1080p" | "720p" | "480p" | "audio";
      segments: Array<{
        start: number;
        end: number;
        clips: Array<{ clipId: string; relStart: number; relEnd: number }>;
      }>;
    };

    const tempDir = resolveStoragePath(buildStorageKey("temp", `seg_${jobId}`));
    fs.mkdirSync(tempDir, { recursive: true });

    const quality = settings.quality || "720p";
    const formatMap: Record<string, string> = {
      best: "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
      "1080p":
        "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/b[height<=1080]/b",
      "720p":
        "bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b[height<=720]/b",
      "480p":
        "bv*[height<=480][ext=mp4]+ba[ext=m4a]/b[height<=480][ext=mp4]/b[height<=480]/b",
    };

    try {
      const partFiles: string[] = [];
      let actualReelOffset = 0;
      const totalSegs = Math.max(1, settings.segments.length);

      for (let i = 0; i < settings.segments.length; i++) {
        const seg = settings.segments[i];
        const partOut = path.join(tempDir, `part_${i}.mp4`);
        const basePct = 8 + Math.round((i / totalSegs) * 55);
        await prisma.exportJob.update({
          where: { id: jobId },
          data: { progress: basePct },
        });

        const ytArgs = [
          "--no-playlist",
          "--newline",
          "-f",
          formatMap[quality] || formatMap["720p"],
          "--merge-output-format",
          "mp4",
          "--download-sections",
          `*${seg.start}-${seg.end}`,
          "--force-keyframes-at-cuts",
          "-o",
          partOut,
          settings.url,
        ];

        const segLen = Math.max(1, seg.end - seg.start);
        let lastSegPct = basePct;
        await runProcessWithProgress("yt-dlp", ytArgs, jobId, registerProcess, (line) => {
          // yt-dlp + --force-keyframes-at-cuts streams ffmpeg "time=HH:MM:SS.xx" lines
          const tm = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
          const dl = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
          let frac = -1;
          if (tm) {
            frac = (Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[3])) / segLen;
          } else if (dl) {
            frac = Number(dl[1]) / 100;
          }
          if (frac >= 0) {
            const span = 55 / totalSegs;
            const pct = Math.min(64, Math.round(basePct + Math.min(1, frac) * span));
            if (pct > lastSegPct + 2) {
              lastSegPct = pct;
              void prisma.exportJob.update({
                where: { id: jobId },
                data: { progress: pct },
              });
            }
          }
        });

        // Locate actual saved file in tempDir matching part_${i}
        const matched = fs
          .readdirSync(tempDir)
          .find((f) => f.startsWith(`part_${i}.`));
        if (!matched) {
          throw new Error(`Не удалось скачать сегмент ${i + 1}`);
        }
        const matchedPath = path.join(tempDir, matched);
        partFiles.push(matchedPath);

        const segProbe = await probeMedia(matchedPath);
        const segDur = segProbe.duration || seg.end - seg.start;

        // Re-align clips in this segment to exact probed duration
        for (const c of seg.clips) {
          const newStart = Number((actualReelOffset + Math.min(c.relStart, Math.max(0, segDur - 3))).toFixed(2));
          const newEnd = Number((actualReelOffset + Math.min(segDur, Math.max(c.relStart + 3, c.relEnd))).toFixed(2));
          await prisma.clip.update({
            where: { id: c.clipId },
            data: { startTime: newStart, endTime: newEnd },
          });
        }

        actualReelOffset += segDur;
      }

      const finalKey = buildStorageKey(
        "uploads",
        `${job.projectId}_${settings.mediaId}.mp4`
      );
      const finalPath = resolveStoragePath(finalKey);

      if (partFiles.length === 1) {
        fs.copyFileSync(partFiles[0], finalPath);
      } else {
        await prisma.exportJob.update({
          where: { id: jobId },
          data: { progress: 66 },
        });
        const concatListPath = path.join(tempDir, "concat.txt");
        const concatBody = partFiles
          .map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`)
          .join("\n");
        fs.writeFileSync(concatListPath, concatBody, "utf8");

        await runProcessWithProgress(
          "ffmpeg",
          [
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            concatListPath,
            "-c",
            "copy",
            "-movflags",
            "+faststart",
            finalPath,
          ],
          jobId,
          registerProcess
        );
      }

      await prisma.media.update({
        where: { id: settings.mediaId },
        data: { storageKey: finalKey },
      });

      await prepareSourceAndProxy(
        jobId,
        job.projectId,
        settings.mediaId,
        finalPath,
        registerProcess
      );
    } catch (err) {
      await markProjectMediaFailed(job.projectId, settings.mediaId, err);
      throw err;
    } finally {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // ignore temp cleanup errors
      }
    }
  });

  // Cut a highlight range from an already-local source into its own child project
  registerJobHandler("cut_local_segment", async (jobId, registerProcess) => {
    const job = await prisma.exportJob.findUnique({ where: { id: jobId } });
    if (!job) return;
    const settings = JSON.parse(job.settings) as {
      mediaId: string;
      sourceStorageKey: string;
      start: number;
      end: number;
      clipId?: string;
    };

    try {
      const srcPath = resolveStoragePath(settings.sourceStorageKey);
      if (!fs.existsSync(srcPath)) {
        throw new Error("Исходный файл родительского проекта не найден");
      }
      const finalKey = buildStorageKey(
        "uploads",
        `${job.projectId}_${settings.mediaId}.mp4`
      );
      const finalPath = resolveStoragePath(finalKey);
      const len = Math.max(1, settings.end - settings.start);

      await prisma.exportJob.update({
        where: { id: jobId },
        data: { progress: 10 },
      });

      let lastPct = 10;
      await runProcessWithProgress(
        "ffmpeg",
        [
          "-y",
          "-ss",
          String(settings.start),
          "-i",
          srcPath,
          "-t",
          String(len),
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "18",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-movflags",
          "+faststart",
          finalPath,
        ],
        jobId,
        registerProcess,
        (line) => {
          const tm = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
          if (!tm) return;
          const sec = Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[3]);
          const pct = Math.min(64, Math.round(10 + (sec / len) * 54));
          if (pct > lastPct + 3) {
            lastPct = pct;
            void prisma.exportJob.update({
              where: { id: jobId },
              data: { progress: pct },
            });
          }
        }
      );

      await prisma.media.update({
        where: { id: settings.mediaId },
        data: { storageKey: finalKey },
      });

      if (settings.clipId) {
        const probe = await probeMedia(finalPath);
        await prisma.clip.update({
          where: { id: settings.clipId },
          data: { startTime: 0, endTime: Number((probe.duration || len).toFixed(2)) },
        });
      }

      await prepareSourceAndProxy(
        jobId,
        job.projectId,
        settings.mediaId,
        finalPath,
        registerProcess
      );
    } catch (err) {
      await markProjectMediaFailed(job.projectId, settings.mediaId, err);
      throw err;
    }
  });
}

async function markProjectMediaFailed(
  projectId: string,
  mediaId: string,
  err: unknown
): Promise<void> {
  const message = err instanceof Error ? err.message : String(err);
  try {
    await prisma.media.update({
      where: { id: mediaId },
      data: { status: "error", error: message.slice(0, 500) },
    });
    await prisma.project.update({
      where: { id: projectId },
      data: { status: "error" },
    });
  } catch {
    // project may have been deleted meanwhile
  }
}
