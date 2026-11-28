import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../prisma";
import { resolveStoragePath } from "../storage";
import { isJobCancelled, registerJobHandler } from "../worker";

interface TranscribeSegment {
  start: number;
  end: number;
  text: string;
  words?: Array<{ word: string; start: number; end: number }>;
}

interface TranscribeOutput {
  language: string;
  duration: number;
  segments: TranscribeSegment[];
}

function getPythonBin(): string {
  const winVenv = path.resolve(
    /*turbopackIgnore: true*/ process.cwd(),
    ".venv-asr",
    "Scripts",
    "python.exe"
  );
  if (fs.existsSync(winVenv)) return winVenv;
  const unixVenv = path.resolve(
    /*turbopackIgnore: true*/ process.cwd(),
    ".venv-asr",
    "bin",
    "python"
  );
  if (fs.existsSync(unixVenv)) return unixVenv;
  return "python";
}

export function registerAsrJobHandlers(): void {
  registerJobHandler("asr", async (jobId, registerProcess) => {
    const job = await prisma.exportJob.findUnique({ where: { id: jobId } });
    if (!job) return;

    const settings = JSON.parse(job.settings) as {
      language?: string;
      model?: string;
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
    const scriptPath = path.resolve(
      /*turbopackIgnore: true*/ process.cwd(),
      "scripts",
      "transcribe.py"
    );
    const pythonBin = getPythonBin();

    const args = [
      scriptPath,
      sourcePath,
      "--model",
      settings.model || "base",
    ];
    if (settings.language) {
      args.push("--language", settings.language);
    }
    if (typeof settings.startTime === "number" && settings.startTime > 0) {
      args.push("--start", String(settings.startTime));
    }
    if (typeof settings.endTime === "number" && settings.endTime > 0) {
      args.push("--end", String(settings.endTime));
    }

    await prisma.exportJob.update({
      where: { id: jobId },
      data: { progress: 25 },
    });

    const stdout = await new Promise<string>((resolve, reject) => {
      const proc = spawn(/*turbopackIgnore: true*/ pythonBin, args, { windowsHide: true });
      registerProcess(proc);

      let out = "";
      let err = "";
      proc.stdout.on("data", (d: Buffer) => {
        out += d.toString();
      });
      proc.stderr.on("data", (d: Buffer) => {
        err += d.toString();
      });
      proc.on("error", (e) => reject(e));
      proc.on("close", (code) => {
        if (isJobCancelled(jobId)) {
          reject(new Error("Отменено пользователем"));
          return;
        }
        if (code === 0) {
          resolve(out);
        } else {
          reject(new Error(`Whisper ошибка (${code}): ${err.trim().slice(-400)}`));
        }
      });
    });

    const result = JSON.parse(stdout) as TranscribeOutput;

    await prisma.subtitle.deleteMany({ where: { projectId: project.id } });
    for (const seg of result.segments) {
      await prisma.subtitle.create({
        data: {
          projectId: project.id,
          startTime: seg.start,
          endTime: seg.end,
          text: seg.text,
          words: JSON.stringify(seg.words ?? []),
        },
      });
    }

    await prisma.exportJob.update({
      where: { id: jobId },
      data: { status: "completed", progress: 100 },
    });
  });
}
