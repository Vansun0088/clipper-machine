"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Link2,
  Upload,
  FolderOpen,
  Loader2,
  XCircle,
  Film,
  ArrowRight,
  AlertCircle,
  Sparkles,
} from "lucide-react";
import { formatDuration, formatStatusLabel } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

interface ProjectItem {
  id: string;
  name: string;
  status: string;
  updatedAt: string;
  _count?: { children: number };
  media: Array<{ duration: number | null; width: number | null; height: number | null }>;
}

export default function HomePage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const [urlInput, setUrlInput] = useState("");
  const [urlQuality, setUrlQuality] = useState<
    "best" | "1080p" | "720p" | "480p" | "audio"
  >("1080p");
  const [highlightSensitivity, setHighlightSensitivity] = useState<
    "low" | "medium" | "high"
  >("medium");
  const [urlModalMode, setUrlModalMode] = useState<
    "highlights" | "import" | null
  >(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recentProjects, setRecentProjects] = useState<ProjectItem[]>([]);

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.projects)) {
          setRecentProjects(d.projects.slice(0, 6));
        }
      })
      .catch(() => {});
  }, []);

  function formatStageLabel(stage?: string | null): string | null {
    switch (stage) {
      case "metadata":
        return t("highlightsStageMetadata");
      case "chat":
        return t("highlightsStageChat");
      case "heatmap_subs":
        return t("highlightsStageHeatmapSubs");
      case "audio_fallback":
        return t("highlightsStageAudioFallback");
      case "audio_peaks":
        return t("highlightsStageAudioPeaks");
      case "scoring":
        return t("highlightsStageScoring");
      case "done":
        return t("highlightsStageDone");
      default:
        return null;
    }
  }

  async function pollJobUntilDone(
    jobId: string,
    projectId: string,
    redirectQuery = ""
  ) {
    setActiveJobId(jobId);
    while (true) {
      await new Promise((r) => setTimeout(r, 1000));
      const res = await fetch(`/api/jobs/${jobId}`);
      if (!res.ok) break;
      const { job } = (await res.json()) as {
        job: { status: string; progress: number; stage?: string | null; error?: string };
      };
      setProgress(job.progress ?? 0);
      const stageText = formatStageLabel(job.stage);
      setStatusText(
        stageText
          ? `${stageText}${job.progress ? ` (${job.progress}%)` : ""}`
          : `${formatStatusLabel(job.status)}${job.progress ? ` (${job.progress}%)` : ""}...`
      );
      if (job.status === "completed") {
        setBusy(false);
        setActiveJobId(null);
        router.push(`/projects/${projectId}${redirectQuery}`);
        return;
      }
      if (job.status === "failed" || job.status === "cancelled") {
        setBusy(false);
        setActiveJobId(null);
        setError(job.error || "Обработка остановлена");
        return;
      }
    }
  }

  async function handleFileUpload(file: File) {
    setError(null);
    setBusy(true);
    setProgress(10);
    setStatusText(`Загрузка файла «${file.name}»...`);

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/media/upload", {
        method: "POST",
        body: form,
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Ошибка загрузки");
      }
      setStatusText("Анализ видео и подготовка превью...");
      await pollJobUntilDone(data.job.id, data.projectId);
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        setError("Загрузка отменена");
      } else {
        setError(err instanceof Error ? err.message : "Ошибка загрузки");
      }
      setBusy(false);
    } finally {
      uploadAbortRef.current = null;
    }
  }

  async function handleUrlImport() {
    if (!urlInput.trim()) return;
    setUrlModalMode(null);
    setError(null);
    setBusy(true);
    setProgress(5);
    setStatusText("Получение видео по ссылке...");

    try {
      const res = await fetch("/api/media/import-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: urlInput.trim(), quality: urlQuality }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Ошибка импорта по ссылке");
      }
      await pollJobUntilDone(data.job.id, data.projectId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка импорта");
      setBusy(false);
    }
  }

  async function handleAnalyzeHighlights() {
    if (!urlInput.trim()) return;
    setUrlModalMode(null);
    setError(null);
    setBusy(true);
    setProgress(5);
    setStatusText(t("highlightsStageMetadata"));

    try {
      const res = await fetch("/api/highlights/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: urlInput.trim(),
          sensitivity: highlightSensitivity,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Highlight analysis failed");
      }
      await pollJobUntilDone(data.job.id, data.projectId, "?tab=highlights");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Highlight analysis failed");
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
    }
    if (activeJobId) {
      await fetch(`/api/jobs/${activeJobId}/cancel`, { method: "POST" });
    }
  }

  return (
    <div className="max-w-5xl mx-auto w-full px-4 py-10 space-y-10">
      <section className="space-y-3 text-center">
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
          {t("heroTitle")}
        </h1>
        <p className="text-zinc-400 max-w-2xl mx-auto text-sm sm:text-base">
          {t("heroSub")}
        </p>
      </section>

      <section className="grid md:grid-cols-2 gap-6">
        {/* Upload box */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file && !busy) void handleFileUpload(file);
          }}
          className={`rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center gap-4 transition-colors ${
            dragging
              ? "border-violet-500 bg-violet-500/10"
              : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
          }`}
        >
          <div className="w-12 h-12 rounded-full bg-violet-500/15 flex items-center justify-center text-violet-400">
            <Upload className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-semibold">{t("uploadTitle")}</h2>
            <p className="text-xs text-zinc-400">{t("uploadSub")}</p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,audio/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFileUpload(file);
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-sm font-medium transition-colors cursor-pointer"
          >
            {t("chooseFile")}
          </button>
        </div>

        {/* URL Import box */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (urlInput.trim() && !busy) setUrlModalMode("import");
          }}
          className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 flex flex-col justify-between gap-4"
        >
          <div className="space-y-2">
            <div className="flex items-center gap-2 font-semibold">
              <Link2 className="w-5 h-5 text-violet-400" />
              <h2>{t("urlTitle")}</h2>
            </div>
            <p className="text-xs text-zinc-400">{t("urlSub")}</p>
          </div>
          <div className="space-y-3">
            <input
              type="url"
              required
              disabled={busy}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2.5 text-sm focus:outline-none focus:border-violet-500"
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={busy || !urlInput.trim()}
                onClick={() => setUrlModalMode("highlights")}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50 text-xs sm:text-sm font-medium transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>{t("highlightsFindNoDownload")}</span>
              </button>
              <button
                type="submit"
                disabled={busy || !urlInput.trim()}
                className="px-4 py-2.5 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-50 text-xs sm:text-sm font-medium transition-colors cursor-pointer"
              >
                {t("createFromUrl")}
              </button>
            </div>
          </div>
        </form>

        {urlModalMode && (
          <div
            onClick={() => setUrlModalMode(null)}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 shadow-2xl"
            >
              <div className="space-y-1">
                <h3 className="text-base font-semibold flex items-center gap-2">
                  {urlModalMode === "highlights" ? (
                    <>
                      <Sparkles className="w-4 h-4 text-violet-400" />
                      <span>{t("highlightsTitle")}</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="w-4 h-4 text-violet-400" />
                      <span>{t("createFromUrl")}</span>
                    </>
                  )}
                </h3>
                <p className="text-xs text-zinc-400">
                  {urlModalMode === "highlights"
                    ? t("highlightsModalDesc")
                    : t("urlImportModalDesc")}
                </p>
              </div>

              {urlModalMode === "highlights" ? (
                <label className="block space-y-1.5 text-xs">
                  <span className="text-zinc-300 font-medium">
                    {t("highlightsSensitivity")}
                  </span>
                  <select
                    value={highlightSensitivity}
                    onChange={(e) =>
                      setHighlightSensitivity(
                        e.target.value as "low" | "medium" | "high"
                      )
                    }
                    className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                  >
                    <option value="low">{t("highlightsSensLow")}</option>
                    <option value="medium">{t("highlightsSensMedium")}</option>
                    <option value="high">{t("highlightsSensHigh")}</option>
                  </select>
                </label>
              ) : (
                <label className="block space-y-1.5 text-xs">
                  <span className="text-zinc-300 font-medium">
                    {t("sourceQuality")}
                  </span>
                  <select
                    value={urlQuality}
                    onChange={(e) =>
                      setUrlQuality(
                        e.target.value as
                          | "best"
                          | "1080p"
                          | "720p"
                          | "480p"
                          | "audio"
                      )
                    }
                    className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                  >
                    <option value="1080p">{t("q1080")}</option>
                    <option value="best">{t("qBest")}</option>
                    <option value="720p">{t("q720")}</option>
                    <option value="480p">{t("q480")}</option>
                    <option value="audio">{t("qAudio")}</option>
                  </select>
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUrlModalMode(null)}
                  className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer"
                >
                  {t("cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (urlModalMode === "highlights") {
                      void handleAnalyzeHighlights();
                    } else {
                      void handleUrlImport();
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white cursor-pointer"
                >
                  {urlModalMode === "highlights"
                    ? t("highlightsFindBtn")
                    : t("createFromUrl")}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {busy && (
        <div className="rounded-xl border border-violet-500/30 bg-violet-950/20 p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1">
            <Loader2 className="w-5 h-5 text-violet-400 animate-spin shrink-0" />
            <div className="flex-1 space-y-1.5">
              <div className="text-sm font-medium">{statusText}</div>
              <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-violet-500 transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer"
          >
            <XCircle className="w-4 h-4" />
            Отменить
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-950/30 p-4 flex items-center gap-3 text-sm text-red-200">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Recent projects */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-zinc-400" />
            {t("recentProjects")}
          </h2>
          <Link
            href="/projects"
            className="text-sm text-violet-400 hover:text-violet-300 flex items-center gap-1"
          >
            {t("allProjects")} <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {recentProjects.length === 0 ? (
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-8 text-center text-sm text-zinc-500">
            {t("noProjects")}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {recentProjects.map((p) => {
              const media = p.media?.[0];
              return (
                <Link
                  key={p.id}
                  href={`/projects/${p.id}`}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/40 hover:border-zinc-700 p-4 space-y-2 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 font-medium text-sm truncate">
                      <Film className="w-4 h-4 text-violet-400 shrink-0" />
                      <span className="truncate">{p.name}</span>
                    </div>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 shrink-0">
                      {formatStatusLabel(p.status, locale)}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-400 flex items-center justify-between">
                    <span>
                      {p._count && p._count.children > 0
                        ? `${p._count.children} ${t("clipsBadge")}`
                        : formatDuration(media?.duration)}
                    </span>
                    <span>
                      {media?.width && media?.height
                        ? `${media.width}×${media.height}`
                        : "—"}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
