import { ChildProcess, spawn } from "node:child_process";
import { prisma } from "./prisma";

type JobHandler = (
  jobId: string,
  registerProcess: (proc: ChildProcess) => void
) => Promise<void>;

interface WorkerGlobalState {
  activeProcesses: Map<string, ChildProcess>;
  cancelledJobs: Set<string>;
  handlers: Map<string, JobHandler>;
  isProcessing: boolean;
  recoveredStale: boolean;
}

const globalForWorker = globalThis as unknown as {
  __clipperWorker?: WorkerGlobalState;
};

const state: WorkerGlobalState =
  globalForWorker.__clipperWorker ??
  (globalForWorker.__clipperWorker = {
    activeProcesses: new Map<string, ChildProcess>(),
    cancelledJobs: new Set<string>(),
    handlers: new Map<string, JobHandler>(),
    isProcessing: false,
    recoveredStale: false,
  });

export function killProcessTree(proc: ChildProcess | undefined): void {
  if (!proc) return;
  if (process.platform === "win32" && proc.pid) {
    try {
      const killer = spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      killer.unref();
      return;
    } catch {
      // fall through to proc.kill
    }
  }
  if (!proc.killed) {
    try {
      proc.kill("SIGKILL");
    } catch {
      // ignore
    }
  }
}

export function registerJobHandler(kind: string, handler: JobHandler): void {
  state.handlers.set(kind, handler);
}

export function isJobCancelled(jobId: string): boolean {
  return state.cancelledJobs.has(jobId);
}

export async function cancelJob(jobId: string): Promise<void> {
  state.cancelledJobs.add(jobId);
  const proc = state.activeProcesses.get(jobId);
  killProcessTree(proc);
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
  if (state.isProcessing) return;
  state.isProcessing = true;

  try {
    if (!state.recoveredStale) {
      state.recoveredStale = true;
      // Mark orphaned "running" jobs from before a server restart as failed so UI never spins forever
      await prisma.exportJob.updateMany({
        where: {
          status: "running",
          id: { notIn: Array.from(state.activeProcesses.keys()) },
        },
        data: {
          status: "failed",
          error: "Задача прервана перезапуском сервера. Запустите снова.",
        },
      });
    }

    while (true) {
      const nextJob = await prisma.exportJob.findFirst({
        where: { status: "queued" },
        orderBy: { createdAt: "asc" },
      });

      if (!nextJob) break;
      if (state.cancelledJobs.has(nextJob.id)) {
        await prisma.exportJob.update({
          where: { id: nextJob.id },
          data: { status: "cancelled" },
        });
        continue;
      }

      const handler = state.handlers.get(nextJob.kind);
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
          state.activeProcesses.set(nextJob.id, proc);
        });
      } catch (err) {
        if (!state.cancelledJobs.has(nextJob.id)) {
          const message = err instanceof Error ? err.message : String(err);
          await prisma.exportJob.update({
            where: { id: nextJob.id },
            data: { status: "failed", error: message },
          });
        }
      } finally {
        state.activeProcesses.delete(nextJob.id);
        state.cancelledJobs.delete(nextJob.id);
      }
    }
  } finally {
    state.isProcessing = false;
  }
}
