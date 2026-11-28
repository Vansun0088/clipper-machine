"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Download,
  Loader2,
  XCircle,
  Film,
  Music,
} from "lucide-react";
import { formatBytes, formatDuration, formatStatusLabel } from "@/lib/format";
import { estimateFileSizeBytes } from "@/lib/framing";
import { useI18n } from "@/lib/i18n";
import { renderTextOverlayBitmap } from "@/lib/textCanvas";
import { parseTextStyle } from "@/lib/textPresets";
import { ProjectData } from "./EditorClient";

export default function ExportClient({
  projectId,
  clipId,
}: {
  projectId: string;
  clipId?: string;
}) {
  const { t, locale } = useI18n();
  const [project, setProject] = useState<ProjectData | null>(null);
  const [loading, setLoading] = useState(true);

  const [kind, setKind] = useState<"video" | "audio">("video");
  const [mode, setMode] = useState<"clip" | "full">("clip");
  const [resolution, setResolution] = useState<"720p" | "1080p" | "source">("1080p");
  const [fps, setFps] = useState<"source" | "30" | "60">("source");
  const [quality, setQuality] = useState<"high" | "medium" | "low">("high");
  const [includeSubtitles, setIncludeSubtitles] = useState(true);
  const [includeOverlays, setIncludeOverlays] = useState(true);

  const [audioFmt, setAudioFmt] = useState<"mp3" | "wav" | "m4a">("mp3");
  const [audioBitrate, setAudioBitrate] = useState("192k");

  const [job, setJob] = useState<{
    id: string;
    status: string;
    progress: number;
    outputMediaId?: string | null;
    error?: string | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/projects/${projectId}`)
      .then((r) => r.json())
      .then((d) => {
        if (active && d.project) setProject(d.project);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  async function handleStartExport() {
    if (!project) return;
    const activeClip =
      project.clips.find((c) => c.id === clipId) || project.clips[0];

    const renderedOverlays: Record<string, string> = {};
    if (kind === "video" && includeOverlays && project.overlays) {
      for (const ov of project.overlays) {
        if (ov.type !== "text" || !ov.content.trim()) continue;
        const st = parseTextStyle(ov.style);
        const pos = JSON.parse(ov.position || "{}") as {
          scale?: number;
          rotation?: number;
        };
        const bmp = renderTextOverlayBitmap(
          ov.content,
          st,
          pos.scale ?? 1,
          pos.rotation ?? 0
        );
        if (bmp) {
          renderedOverlays[ov.id] = bmp.dataUrl;
        }
      }
    }

    const settings =
      kind === "video"
        ? {
            mode,
            resolution,
            fps,
            quality,
            includeSubtitles,
            includeOverlays,
            renderedOverlays,
          }
        : {
            format: audioFmt,
            bitrate: audioBitrate,
            mode,
            startTime: activeClip?.startTime ?? 0,
            endTime: activeClip?.endTime ?? 0,
          };

    const res = await fetch(`/api/projects/${project.id}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind,
        clipId: activeClip?.id,
        settings,
      }),
    });
    const data = await res.json();
    setJob(data.job);

    const poll = setInterval(async () => {
      const r = await fetch(`/api/jobs/${data.job.id}`);
      if (!r.ok) return;
      const d = await r.json();
      setJob(d.job);
      if (
        d.job.status === "completed" ||
        d.job.status === "failed" ||
        d.job.status === "cancelled"
      ) {
        clearInterval(poll);
      }
    }, 800);
  }

  async function handleCancel() {
    if (!job) return;
    await fetch(`/api/jobs/${job.id}/cancel`, { method: "POST" });
  }

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-zinc-400">
        Загрузка настроек экспорта...
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex-1 flex items-center justify-center text-red-400">
        Проект не найден
      </div>
    );
  }

  const activeClip =
    project.clips.find((c) => c.id === clipId) || project.clips[0];
  const sourceMedia =
    project.media.find((m) => m.id === project.sourceMediaId) ||
    project.media.find((m) => m.role === "source");

  const targetDuration =
    mode === "clip" && activeClip && activeClip.endTime > activeClip.startTime
      ? activeClip.endTime - activeClip.startTime
      : sourceMedia?.duration ?? 0;

  const estKbps =
    kind === "audio"
      ? audioFmt === "wav"
        ? 1411
        : Number(audioBitrate.replace("k", ""))
      : quality === "high"
      ? 6000
      : quality === "medium"
      ? 3500
      : 1800;

  const estBytes = estimateFileSizeBytes(
    targetDuration,
    estKbps,
    kind === "video" ? 192 : 0
  );

  const isRunning = job?.status === "queued" || job?.status === "running";

  return (
    <div className="max-w-2xl mx-auto w-full px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <Link
          href={`/projects/${project.id}`}
          className="flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-100"
        >
          <ArrowLeft className="w-4 h-4" />
          {t("backToEditor")}
        </Link>
        <span className="text-xs text-zinc-500">{project.name}</span>
      </div>

      <h1 className="text-2xl font-bold">{t("exportTitle")}</h1>

      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-6 space-y-5">
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setKind("video")}
            className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-sm font-medium cursor-pointer ${
              kind === "video"
                ? "bg-violet-600/20 border-violet-500 text-violet-300"
                : "bg-zinc-950 border-zinc-800 text-zinc-300"
            }`}
          >
            <Film className="w-4 h-4" />
            {t("videoMp4")}
          </button>
          <button
            type="button"
            onClick={() => setKind("audio")}
            className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-sm font-medium cursor-pointer ${
              kind === "audio"
                ? "bg-violet-600/20 border-violet-500 text-violet-300"
                : "bg-zinc-950 border-zinc-800 text-zinc-300"
            }`}
          >
            <Music className="w-4 h-4" />
            {t("audioOnly")}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setMode("clip")}
            className={`py-2 rounded-lg border text-xs font-medium cursor-pointer ${
              mode === "clip"
                ? "bg-zinc-800 border-zinc-600 text-white"
                : "bg-zinc-950 border-zinc-800 text-zinc-400"
            }`}
          >
            {t("selectedClip")} ({activeClip?.aspectRatio || "9:16"})
          </button>
          <button
            type="button"
            onClick={() => setMode("full")}
            className={`py-2 rounded-lg border text-xs font-medium cursor-pointer ${
              mode === "full"
                ? "bg-zinc-800 border-zinc-600 text-white"
                : "bg-zinc-950 border-zinc-800 text-zinc-400"
            }`}
          >
            {t("fullSource")}
          </button>
        </div>

        {kind === "video" ? (
          <div className="space-y-3">
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="text-xs space-y-1">
                <span className="text-zinc-400">{t("resolution")}</span>
                <select
                  value={resolution}
                  onChange={(e) =>
                    setResolution(e.target.value as "720p" | "1080p" | "source")
                  }
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm"
                >
                  <option value="1080p">1080p</option>
                  <option value="720p">720p</option>
                  <option value="source">{t("resSource")}</option>
                </select>
              </label>
              <label className="text-xs space-y-1">
                <span className="text-zinc-400">{t("fps")}</span>
                <select
                  value={fps}
                  onChange={(e) =>
                    setFps(e.target.value as "source" | "30" | "60")
                  }
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm"
                >
                  <option value="source">{t("fpsSource")}</option>
                  <option value="30">30 FPS</option>
                  <option value="60">60 FPS</option>
                </select>
              </label>
              <label className="text-xs space-y-1">
                <span className="text-zinc-400">{t("quality")}</span>
                <select
                  value={quality}
                  onChange={(e) =>
                    setQuality(e.target.value as "high" | "medium" | "low")
                  }
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm"
                >
                  <option value="high">{t("qHigh")}</option>
                  <option value="medium">{t("qMedium")}</option>
                  <option value="low">{t("qLow")}</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-4 pt-1 text-xs text-zinc-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSubtitles}
                  onChange={(e) => setIncludeSubtitles(e.target.checked)}
                  className="accent-violet-500"
                />
                <span>{t("burnSubs")}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeOverlays}
                  onChange={(e) => setIncludeOverlays(e.target.checked)}
                  className="accent-violet-500"
                />
                <span>{t("burnText")}</span>
              </label>
            </div>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-xs space-y-1">
              <span className="text-zinc-400">Формат аудио</span>
              <select
                value={audioFmt}
                onChange={(e) =>
                  setAudioFmt(e.target.value as "mp3" | "wav" | "m4a")
                }
                className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm"
              >
                <option value="mp3">MP3</option>
                <option value="wav">WAV</option>
                <option value="m4a">M4A / AAC</option>
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="text-zinc-400">Битрейт</span>
              <select
                value={audioBitrate}
                disabled={audioFmt === "wav"}
                onChange={(e) => setAudioBitrate(e.target.value)}
                className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm disabled:opacity-50"
              >
                <option value="128k">128 kbps</option>
                <option value="192k">192 kbps</option>
                <option value="320k">320 kbps</option>
              </select>
            </label>
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-zinc-400 border-t border-zinc-800 pt-4">
          <span>Длительность: {formatDuration(targetDuration)}</span>
          <span>Примерный размер: ~{formatBytes(estBytes, locale)}</span>
        </div>

        <button
          type="button"
          disabled={isRunning}
          onClick={() => void handleStartExport()}
          className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 font-medium text-sm cursor-pointer"
        >
          {isRunning ? t("rendering") : t("startExport")}
        </button>
      </div>

      {job && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 font-medium">
              {isRunning && <Loader2 className="w-4 h-4 animate-spin text-violet-400" />}
              {formatStatusLabel(job.status, locale)}
            </span>
            <span className="text-zinc-400">{job.progress}%</span>
          </div>

          <div className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-violet-500 transition-all duration-300"
              style={{ width: `${job.progress}%` }}
            />
          </div>

          {isRunning && (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <XCircle className="w-4 h-4" /> Отменить экспорт
            </button>
          )}

          {job.status === "completed" && job.outputMediaId && (
            <a
              href={`/api/media/${job.outputMediaId}/stream?download=1`}
              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
            >
              <Download className="w-4 h-4" />
              {t("downloadReady")}
            </a>
          )}

          {job.error && <p className="text-xs text-red-400">{job.error}</p>}
        </div>
      )}
    </div>
  );
}
