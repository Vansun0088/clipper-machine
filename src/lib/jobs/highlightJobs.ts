import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../prisma";
import { buildStorageKey, resolveStoragePath } from "../storage";
import { isJobCancelled, killProcessTree, registerJobHandler } from "../worker";

interface HighlightItem {
  startTime: number;
  endTime: number;
  score: number;
  category: string;
  title: string;
  reason: string;
  sourceSignal: string;
}

interface HighlightScriptOutput {
  duration: number;
  sensitivity: string;
  highlights: HighlightItem[];
}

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

export function registerHighlightJobHandlers(): void {
  registerJobHandler("find_highlights", async (jobId, registerProcess) => {
    const job = await prisma.exportJob.findUnique({ where: { id: jobId } });
    if (!job) return;

    const settings = JSON.parse(job.settings) as {
      url?: string;
      sensitivity?: "low" | "medium" | "high";
    };

    const project = await prisma.project.findUnique({
      where: { id: job.projectId },
      include: { media: true },
    });
    if (!project) throw new Error("Проект не найден");

    const sourceMedia =
      project.media.find((m) => m.id === project.sourceMediaId) ||
      project.media.find((m) => m.role === "source");

    const workdir = resolveStoragePath(buildStorageKey("temp", `hl_${jobId}`));
    fs.mkdirSync(workdir, { recursive: true });

    const scriptPath = path.resolve(
      /*turbopackIgnore: true*/ process.cwd(),
      "scripts",
      "find_highlights.py"
    );
    const pythonBin = getPythonBin();

    const args = [
      scriptPath,
      "--sensitivity",
      settings.sensitivity || "medium",
      "--workdir",
      workdir,
    ];

    const targetUrl = settings.url || sourceMedia?.sourceUrl;
    if (sourceMedia?.storageKey) {
      const localPath = resolveStoragePath(sourceMedia.storageKey);
      if (fs.existsSync(/*turbopackIgnore: true*/ localPath)) {
        args.push("--file", localPath);
      } else if (targetUrl) {
        args.push("--url", targetUrl);
      }
    } else if (targetUrl) {
      args.push("--url", targetUrl);
    } else {
      throw new Error("Не указан URL или исходный файл для анализа");
    }

    await prisma.exportJob.update({
      where: { id: jobId },
      data: { progress: 5, stage: "metadata" },
    });

    try {
      const stdout = await new Promise<string>((resolve, reject) => {
        const proc = spawn(/*turbopackIgnore: true*/ pythonBin, args, {
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
          env: {
            ...process.env,
            PYTHONIOENCODING: "utf-8",
            PYTHONUNBUFFERED: "1",
          },
        });
        registerProcess(proc);

        let settled = false;
        const safetyTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          killProcessTree(proc);
          reject(
            new Error(
              "Превышено время ожидания анализа (120 сек). Попробуйте другую ссылку."
            )
          );
        }, 120_000);

        let out = "";
        let err = "";
        let stderrBuf = "";
        proc.stdout.on("data", (d: Buffer) => {
          out += d.toString("utf8");
        });
        proc.stderr.on("data", (d: Buffer) => {
          const text = d.toString("utf8");
          err += text;
          stderrBuf += text;
          const parts = stderrBuf.split(/\r?\n/);
          stderrBuf = parts.pop() ?? "";
          for (const rawLine of parts) {
            const line = rawLine.trim();
            const match = line.match(/^PROGRESS:(\d+):([a-zA-Z0-9_]+)$/);
            if (match) {
              const pct = Math.min(98, Math.max(5, Number(match[1])));
              const stage = match[2];
              void prisma.exportJob.update({
                where: { id: jobId },
                data: { progress: pct, stage },
              });
            }
          }
        });
        proc.on("error", (e) => {
          if (settled) return;
          settled = true;
          clearTimeout(safetyTimer);
          reject(e);
        });
        proc.on("close", (code) => {
          if (settled) return;
          settled = true;
          clearTimeout(safetyTimer);
          if (isJobCancelled(jobId)) {
            reject(new Error("Отменено пользователем"));
            return;
          }
          if (code === 0) {
            resolve(out);
          } else {
            const cleanErr = err
              .split(/\r?\n/)
              .filter((l) => l.trim() && !l.trim().startsWith("PROGRESS:"))
              .join(" ")
              .trim();
            reject(
              new Error(
                `Ошибка анализа (${code}): ${cleanErr.slice(-400) || "Неизвестная ошибка"}`
              )
            );
          }
        });
      });

      const parsed = JSON.parse(stdout) as HighlightScriptOutput;

      await prisma.highlight.deleteMany({ where: { projectId: project.id } });
      for (const h of parsed.highlights) {
        await prisma.highlight.create({
          data: {
            projectId: project.id,
            startTime: h.startTime,
            endTime: h.endTime,
            score: h.score,
            category: h.category || "peak",
            title: h.title || "Highlight",
            reason: h.reason || "",
            sourceSignal: h.sourceSignal || "chat",
          },
        });
      }

      if (project.status === "processing" && !sourceMedia?.storageKey) {
        await prisma.project.update({
          where: { id: project.id },
          data: { status: "draft" },
        });
      }

      await prisma.exportJob.update({
        where: { id: jobId },
        data: { status: "completed", progress: 100, stage: "done" },
      });
    } finally {
      if (fs.existsSync(/*turbopackIgnore: true*/ workdir)) {
        fs.rmSync(workdir, { recursive: true, force: true });
      }
    }
  });
}
