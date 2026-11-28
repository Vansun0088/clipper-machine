import { ChildProcess } from "node:child_process";
import { prisma } from "./prisma";

type JobHandler = (
  jobId: string,
  registerProcess: (proc: ChildProcess) => void
) => Promise<void>;

const activeProcesses = new Map<string, ChildProcess>();
const cancelledJobs = new Set<string>();
const handlers = new Map<string, JobHandler>();

let isProcessing = false;

export function registerJobHandler(kind: string, handler: JobHandler): void {
  handlers.set(kind, handler);
}

export function isJobCancelled(jobId: string): boolean {
  return cancelledJobs.has(jobId);
}

export async function cancelJob(jobId: string): Promise<void> {
  cancelledJobs.add(jobId);
  const proc = activeProcesses.get(jobId);
  if (proc && !proc.killed) {
    proc.kill("SIGTERM");
  }
  await prisma.exportJob.updateMany({
    where: { id: jobId, status: { in: ["queued", "running"] } },
    data: { status: "cancelled", error: "Отменено пользователем" },
  });
}

export async function enqueueJob(params: {
  projectId: string;
  clipId?: string;
  kind: string;
  settings?: Record<string, unknown>;
}) {
  const job = await prisma.exportJob.create({
    data: {
      projectId: params.projectId,
      clipId: params.clipId,
      kind: params.kind,
      status: "queued",
      progress: 0,
      settings: JSON.stringify(params.settings ?? {}),
    },
  });

  // Trigger background loop without blocking request
  void processNextJobs();
  return job;
}

export async function processNextJobs(): Promise<void> {
  if (isProcessing) return;
  isProcessing = true;

  try {
    while (true) {
      const nextJob = await prisma.exportJob.findFirst({
        where: { status: "queued" },
        orderBy: { createdAt: "asc" },
      });

      if (!nextJob) break;
      if (cancelledJobs.has(nextJob.id)) {
        await prisma.exportJob.update({
          where: { id: nextJob.id },
          data: { status: "cancelled" },
        });
        continue;
      }

      const handler = handlers.get(nextJob.kind);
      if (!handler) {
        await prisma.exportJob.update({
          where: { id: nextJob.id },
          data: {
            status: "failed",
            error: `Неизвестный тип задачи: ${nextJob.kind}`,
          },
        });
        continue;
      }

      await prisma.exportJob.update({
        where: { id: nextJob.id },
        data: { status: "running", progress: 5 },
      });

      try {
        await handler(nextJob.id, (proc) => {
          activeProcesses.set(nextJob.id, proc);
        });
      } catch (err) {
        if (!cancelledJobs.has(nextJob.id)) {
          const message = err instanceof Error ? err.message : String(err);
          await prisma.exportJob.update({
            where: { id: nextJob.id },
            data: { status: "failed", error: message },
          });
        }
      } finally {
        activeProcesses.delete(nextJob.id);
        cancelledJobs.delete(nextJob.id);
      }
    }
  } finally {
    isProcessing = false;
  }
}
