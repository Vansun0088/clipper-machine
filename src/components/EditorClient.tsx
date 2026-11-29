"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Scissors,
  Smartphone,
  Square,
  Monitor,
  SlidersHorizontal,
  Video,
  Captions,
  Type,
  Music,
  Save,
  Download,
  Loader2,
  Info,
  RotateCcw,
  Plus,
  Trash2,
  Copy,
  Sparkles,
  Check,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Volume2,
  VolumeX,
  Upload,
  Flame,
  ExternalLink,
  Play,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  X,
} from "lucide-react";
import { formatBytes, formatDuration, formatStatusLabel } from "@/lib/format";
import {
  AspectRatioPreset,
  computeCropBoxRect,
  CropSettings,
  getTargetDimensions,
  parseCropSettings,
} from "@/lib/framing";
import { useI18n } from "@/lib/i18n";
import {
  CAPTION_PRESETS,
  DEFAULT_SUBTITLE_STYLE,
  expandOneWordSubtitles,
  parseSubtitleStyle,
  SubtitleStyle,
  wrapSubtitleText,
} from "@/lib/subtitles";
import {
  DEFAULT_TEXT_STYLE,
  HOOK_PRESETS,
  HookPreset,
  parseTextStyle,
  TextOverlayStyle,
} from "@/lib/textPresets";
import {
  OVERLAY_REF_WIDTH,
  renderTextOverlayBitmap,
} from "@/lib/textCanvas";
import AntSlider from "./AntSlider";
import AntPopconfirm from "./AntPopconfirm";
import TimelinePanel from "./TimelinePanel";
import SourcePreviewPlayer, { PreviewPlayerHandle } from "./SourcePreviewPlayer";

type ToolTab =
  | "highlights"
  | "trim"
  | "format"
  | "facecam"
  | "captions"
  | "text"
  | "audio";

export interface MediaRecord {
  id: string;
  role: string;
  type: string;
  sourceUrl: string | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  format: string | null;
  fileSize: number | null;
  status: string;
  error: string | null;
}

export interface ClipRecord {
  id: string;
  name: string;
  startTime: number;
  endTime: number;
  aspectRatio: string;
  cropSettings: string;
  exportSettings: string;
}

export interface SubtitleRecord {
  id: string;
  startTime: number;
  endTime: number;
  text: string;
  words: string;
  style: string;
}

export interface OverlayRecord {
  id: string;
  type: string;
  startTime: number;
  endTime: number;
  position: string;
  style: string;
  content: string;
  sourceMediaId: string | null;
}

export interface HighlightRecord {
  id: string;
  startTime: number;
  endTime: number;
  score: number;
  category: string;
  title: string;
  reason: string;
  sourceSignal: string;
}

export interface ChildProjectSummary {
  id: string;
  name: string;
  status: string;
  settings: string;
  createdAt: string;
  media: Array<{
    id: string;
    role: string;
    status: string;
    duration: number | null;
    error: string | null;
  }>;
  exportJobs: Array<{
    id: string;
    kind: string;
    status: string;
    progress: number;
    error: string | null;
  }>;
}

export interface ProjectData {
  id: string;
  name: string;
  status: string;
  sourceMediaId: string | null;
  parentProjectId?: string | null;
  settings: string;
  media: MediaRecord[];
  clips: ClipRecord[];
  subtitles: SubtitleRecord[];
  overlays: OverlayRecord[];
  highlights?: HighlightRecord[];
  children?: ChildProjectSummary[];
  parent?: {
    id: string;
    name: string;
    children: Array<{ id: string; name: string; status: string }>;
  } | null;
}

function getAspectNumber(ratio: string, crop: CropSettings): number {
  if (ratio === "1:1") return 1;
  if (ratio === "16:9") return 16 / 9;
  if (ratio === "custom") {
    const w = crop.customWidth && crop.customWidth > 0 ? crop.customWidth : 1080;
    const h = crop.customHeight && crop.customHeight > 0 ? crop.customHeight : 1920;
    return w / h;
  }
  return 9 / 16;
}

export default function EditorClient({ projectId }: { projectId: string }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const videoRef = useRef<HTMLVideoElement>(null);
  const blurBgVideoRef = useRef<HTMLVideoElement>(null);
  const facecamVideoRef = useRef<HTMLVideoElement>(null);
  const customAudioRef = useRef<HTMLAudioElement>(null);
  const audioUploadRef = useRef<HTMLInputElement>(null);
  const facecamUploadRef = useRef<HTMLInputElement>(null);
  const previewBoxRef = useRef<HTMLDivElement>(null);

  const [trimStep, setTrimStep] = useState(0.5);
  const [startInput, setStartInput] = useState("0");
  const [endInput, setEndInput] = useState("0");
  const [customWInput, setCustomWInput] = useState("1080");
  const [customHInput, setCustomHInput] = useState("1920");

  const [snappingEnabled, setSnappingEnabled] = useState(true);
  const [showGuides, setShowGuides] = useState(true);
  const [snapState, setSnapState] = useState<{ x: number | null; y: number | null }>({
    x: null,
    y: null,
  });

  const [project, setProject] = useState<ProjectData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [activeTab, setActiveTab] = useState<ToolTab>(() =>
    searchParams.get("tab") === "highlights" ? "highlights" : "trim"
  );

  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(0);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioPreset>("9:16");
  const [crop, setCrop] = useState<CropSettings>({
    x: 0,
    y: 0,
    scale: 1,
    anchor: "center",
    customWidth: 1080,
    customHeight: 1920,
    fitMode: "cover",
    blurAmount: 24,
  });

  const [subtitles, setSubtitles] = useState<SubtitleRecord[]>([]);
  const [subStyle, setSubStyle] = useState<SubtitleStyle>(DEFAULT_SUBTITLE_STYLE);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [asrLang, setAsrLang] = useState("");
  const [asrModel, setAsrModel] = useState("base");
  const [asrJob, setAsrJob] = useState<{
    id: string;
    status: string;
    progress: number;
    error?: string | null;
  } | null>(null);

  const [overlays, setOverlays] = useState<OverlayRecord[]>([]);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [quickHookInput, setQuickHookInput] = useState("");

  const [playing, setPlaying] = useState(false);
  const [loopClip, setLoopClip] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const [audioFmt, setAudioFmt] = useState<"mp3" | "wav" | "m4a">("mp3");
  const [audioBitrate, setAudioBitrate] = useState("192k");
  const [audioMode, setAudioMode] = useState<"clip" | "full">("clip");
  const [sourceVolume, setSourceVolume] = useState(1);
  const [sourceMuted, setSourceMuted] = useState(false);
  const [customAudioMediaId, setCustomAudioMediaId] = useState<string | null>(null);
  const [customAudioVolume, setCustomAudioVolume] = useState(1);
  const [uploadingAudio, setUploadingAudio] = useState(false);

  const [highlights, setHighlights] = useState<HighlightRecord[]>([]);
  const [selectedHighlightIds, setSelectedHighlightIds] = useState<string[]>([]);
  const [highlightSensitivity, setHighlightSensitivity] = useState<
    "low" | "medium" | "high"
  >("medium");
  const [highlightQuality, setHighlightQuality] = useState<
    "best" | "1080p" | "720p" | "480p"
  >("1080p");
  const [highlightUrlInput, setHighlightUrlInput] = useState("");
  const [highlightJob, setHighlightJob] = useState<{
    id: string;
    status: string;
    progress: number;
    stage?: string | null;
    error?: string | null;
  } | null>(null);
  const [applyingHighlights, setApplyingHighlights] = useState(false);
  const [applyImportJob, setApplyImportJob] = useState<{
    id: string;
    status: string;
    progress: number;
    error?: string | null;
  } | null>(null);
  const previewPlayerRef = useRef<PreviewPlayerHandle>(null);
  const [showHighlightsPicker, setShowHighlightsPicker] = useState(false);
  const [reviewItems, setReviewItems] = useState<Array<{
    highlightId: string;
    title: string;
    score: number;
    startTime: number;
    endTime: number;
  }> | null>(null);
  const [activeReviewId, setActiveReviewId] = useState<string | null>(null);
  const [reviewCurrentTime, setReviewCurrentTime] = useState(0);

  const [facecam, setFacecam] = useState<{
    enabled: boolean;
    sourceMode: "footage" | "upload";
    mediaId: string | null;
    layout: "top" | "bottom";
    heightPct: number;
    crop: { x: number; y: number; scale: number };
    footageBox: { left: number; top: number; width: number; height: number };
    syncOffsetSec: number;
    dividerHeight: number;
    dividerColor: string;
  }>({
    enabled: false,
    sourceMode: "footage",
    mediaId: null,
    layout: "top",
    heightPct: 35,
    crop: { x: 0, y: 0, scale: 1 },
    footageBox: { left: 0.7, top: 0.05, width: 0.26, height: 0.3 },
    syncOffsetSec: 0,
    dividerHeight: 4,
    dividerColor: "#FACC15",
  });
  const [facecamEditRegion, setFacecamEditRegion] = useState(true);
  const [uploadingFacecam, setUploadingFacecam] = useState(false);
  const [audioJob, setAudioJob] = useState<{
    id: string;
    status: string;
    progress: number;
    outputMediaId?: string | null;
    error?: string | null;
  } | null>(null);

  function syncClipState(clip: ClipRecord, mediaDuration: number) {
    setActiveClipId(clip.id);
    const s = clip.startTime;
    const e = clip.endTime > 0 ? clip.endTime : mediaDuration;
    setStartTime(s);
    setEndTime(e);
    setStartInput(String(s));
    setEndInput(String(e));
    setAspectRatio((clip.aspectRatio as AspectRatioPreset) || "9:16");
    const parsed = parseCropSettings(clip.cropSettings);
    const cw = parsed.customWidth ?? 1080;
    const ch = parsed.customHeight ?? 1920;
    setCrop({
      ...parsed,
      customWidth: cw,
      customHeight: ch,
    });
    setCustomWInput(String(cw));
    setCustomHInput(String(ch));
    setDirty(false);
  }

  function applyProjectData(data: ProjectData) {
    setProject(data);
    setNameInput(data.name);
    setSubtitles(data.subtitles || []);
    if (data.subtitles?.length > 0) {
      setSubStyle(parseSubtitleStyle(data.subtitles[0].style));
    }
    setOverlays(data.overlays || []);
    const incomingHighlights = [...(data.highlights || [])].sort(
      (a, b) => b.score - a.score || a.startTime - b.startTime
    );
    setHighlights(incomingHighlights);
    setSelectedHighlightIds((prev) =>
      prev.length > 0
        ? prev.filter((id) => incomingHighlights.some((h) => h.id === id))
        : incomingHighlights.slice(0, 5).map((h) => h.id)
    );
    let pendingUrlStr = "";
    try {
      const ps = JSON.parse(data.settings || "{}") as {
        sourceVolume?: number;
        sourceMuted?: boolean;
        customAudioMediaId?: string | null;
        customAudioVolume?: number;
        pendingUrl?: string;
        facecam?: typeof facecam;
      };
      if (typeof ps.sourceVolume === "number") setSourceVolume(ps.sourceVolume);
      if (typeof ps.sourceMuted === "boolean") setSourceMuted(ps.sourceMuted);
      if (ps.customAudioMediaId !== undefined) {
        setCustomAudioMediaId(ps.customAudioMediaId);
      }
      if (typeof ps.customAudioVolume === "number") {
        setCustomAudioVolume(ps.customAudioVolume);
      }
      if (typeof ps.pendingUrl === "string" && ps.pendingUrl) {
        pendingUrlStr = ps.pendingUrl;
        setHighlightUrlInput((prev) => prev || ps.pendingUrl || "");
      }
      if (ps.facecam) {
        setFacecam((prev) => ({
          ...prev,
          ...ps.facecam,
          crop: { ...prev.crop, ...(ps.facecam?.crop ?? {}) },
          footageBox: { ...prev.footageBox, ...(ps.facecam?.footageBox ?? {}) },
        }));
      }
    } catch {
      // ignore invalid settings JSON
    }
    const source =
      data.media.find((m) => m.id === data.sourceMediaId) ||
      data.media.find((m) => m.role === "source");
    if (!source && (incomingHighlights.length > 0 || pendingUrlStr)) {
      setActiveTab("highlights");
    }
    const dur = source?.duration || 0;
    if (dur) setDuration(dur);
    if (data.clips.length > 0 && !activeClipId) {
      syncClipState(data.clips[0], dur);
    }
  }

  async function fetchProject(forceSyncClip = false) {
    try {
      const res = await fetch(`/api/projects/${projectId}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed to load project");
      }
      const { project: data } = (await res.json()) as { project: ProjectData };
      applyProjectData(data);
      if (forceSyncClip && data.clips.length > 0) {
        const target =
          data.clips.find((c) => c.id === activeClipId) || data.clips[0];
        const src =
          data.media.find((m) => m.id === data.sourceMediaId) ||
          data.media.find((m) => m.role === "source");
        syncClipState(target, src?.duration || 0);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Load error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch(`/api/projects/${projectId}`)
      .then(async (res) => {
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d.error || "Failed to load project");
        }
        return res.json() as Promise<{ project: ProjectData }>;
      })
      .then(({ project: data }) => {
        if (!active) return;
        applyProjectData(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Load error");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    if (!project || project.status !== "processing") return;
    const timer = setInterval(() => {
      void fetchProject();
    }, 1500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.status]);

  async function handleSaveAll() {
    if (!project || saving) return;
    setSaving(true);
    try {
      const styleJson = JSON.stringify(subStyle);
      const res = await fetch(`/api/projects/${project.id}/sync`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: nameInput.trim() || project.name,
          settings: {
            sourceVolume,
            sourceMuted,
            customAudioMediaId,
            customAudioVolume,
            facecam,
          },
          clip: activeClipId
            ? {
                id: activeClipId,
                startTime,
                endTime,
                aspectRatio,
                cropSettings: crop,
              }
            : undefined,
          subtitles: subtitles.map((s) => ({
            startTime: s.startTime,
            endTime: s.endTime,
            text: s.text,
            words: s.words,
            style: styleJson,
          })),
            overlays: overlays.map((o) => {
              let styleStr = o.style;
              if (o.type === "text" && o.content.trim()) {
                const st = parseTextStyle(o.style);
                const pos = JSON.parse(o.position || "{}") as {
                  scale?: number;
                  rotation?: number;
                };
                const bmp = renderTextOverlayBitmap(
                  o.content,
                  st,
                  pos.scale ?? 1,
                  pos.rotation ?? 0
                );
                if (bmp) {
                  styleStr = JSON.stringify({
                    ...st,
                    cachedPngDataUrl: bmp.dataUrl,
                  });
                }
              }
              return {
                type: o.type,
                startTime: o.startTime,
                endTime: o.endTime,
                position: o.position,
                style: styleStr,
                content: o.content,
                sourceMediaId: o.sourceMediaId,
              };
            }),
        }),
      });
      if (res.ok) {
        await fetchProject(true);
      }
      setDirty(false);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 1800);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteProject() {
    if (!project) return;
    const res = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
    if (res.ok) {
      router.push("/projects");
    }
  }

  async function handleAddClip() {
    if (!project) return;
    const res = await fetch(`/api/projects/${project.id}/clips`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startTime: 0, endTime: duration, aspectRatio }),
    });
    if (res.ok) {
      const { clip } = (await res.json()) as { clip: ClipRecord };
      setProject({ ...project, clips: [...project.clips, clip] });
      syncClipState(clip, duration);
    }
  }

  useEffect(() => {
    const v = videoRef.current;
    const fc = facecamVideoRef.current;
    const a = customAudioRef.current;
    return () => {
      v?.pause();
      fc?.pause();
      a?.pause();
    };
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (v) {
      v.muted = sourceMuted;
      v.volume = sourceMuted ? 0 : Math.min(1, sourceVolume);
    }
    const fc = facecamVideoRef.current;
    if (fc && !playing) {
      fc.pause();
    }
    const a = customAudioRef.current;
    if (a) {
      a.volume = Math.min(1, customAudioVolume);
      if (!playing) a.pause();
    }
  }, [sourceVolume, sourceMuted, customAudioVolume, playing]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (e.target as HTMLElement | null)?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      togglePlay();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const shouldPollProcessing = Boolean(
    project?.status === "processing" ||
      project?.children?.some((c) => c.status === "processing")
  );
  useEffect(() => {
    if (!shouldPollProcessing) return;
    const id = window.setInterval(() => {
      void fetchProject(project?.status === "processing");
    }, 2500);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldPollProcessing, project?.status, projectId]);

  function handleVideoTimeUpdate(e: React.SyntheticEvent<HTMLVideoElement>) {
    const tm = e.currentTarget.currentTime;
    setCurrentTime(tm);
    if (loopClip && endTime > startTime && tm >= endTime) {
      e.currentTarget.currentTime = startTime;
      if (blurBgVideoRef.current) {
        blurBgVideoRef.current.currentTime = startTime;
      }
      if (facecamVideoRef.current && facecam.enabled) {
        const offset = facecam.sourceMode === "upload" ? facecam.syncOffsetSec : 0;
        facecamVideoRef.current.currentTime = Math.max(0, startTime + offset);
      }
      if (customAudioRef.current && customAudioMediaId) {
        customAudioRef.current.currentTime = startTime;
      }
    }
  }

  function togglePlay() {
    const v = videoRef.current;
    const bg = blurBgVideoRef.current;
    const fc = facecamVideoRef.current;
    const a = customAudioRef.current;
    if (!v) return;
    if (v.paused) {
      if (loopClip && (v.currentTime < startTime || v.currentTime >= endTime)) {
        v.currentTime = startTime;
      }
      void v.play();
      if (bg) {
        bg.currentTime = v.currentTime;
        void bg.play().catch(() => {});
      }
      if (fc && facecam.enabled) {
        const offset = facecam.sourceMode === "upload" ? facecam.syncOffsetSec : 0;
        fc.currentTime = Math.max(0, v.currentTime + offset);
        void fc.play().catch(() => {});
      }
      if (a && customAudioMediaId) {
        a.currentTime = v.currentTime;
        void a.play().catch(() => {});
      }
    } else {
      v.pause();
      bg?.pause();
      fc?.pause();
      a?.pause();
    }
  }

  function seekTo(sec: number) {
    const v = videoRef.current;
    const bg = blurBgVideoRef.current;
    const fc = facecamVideoRef.current;
    const a = customAudioRef.current;
    if (!v) return;
    const clamped = Math.max(0, Math.min(sec, duration || v.duration || 0));
    v.currentTime = clamped;
    if (bg) {
      bg.currentTime = clamped;
    }
    if (fc && facecam.enabled) {
      const offset = facecam.sourceMode === "upload" ? facecam.syncOffsetSec : 0;
      fc.currentTime = Math.max(0, clamped + offset);
    }
    if (a && customAudioMediaId) {
      a.currentTime = clamped;
    }
    setCurrentTime(clamped);
  }

  async function handleFacecamUpload(file: File) {
    if (!project) return;
    setUploadingFacecam(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("projectId", project.id);
      form.append("role", "facecam");
      const res = await fetch("/api/media/upload", {
        method: "POST",
        body: form,
      });
      if (res.ok) {
        const data = (await res.json()) as { mediaId: string };
        setFacecam((prev) => ({
          ...prev,
          enabled: true,
          sourceMode: "upload",
          mediaId: data.mediaId,
        }));
        setDirty(true);
      }
    } finally {
      setUploadingFacecam(false);
    }
  }

  function startFootageBoxDrag(
    mode: "move" | "nw" | "ne" | "sw" | "se" | "n" | "s" | "w" | "e",
    e: React.MouseEvent
  ) {
    e.preventDefault();
    e.stopPropagation();
    const container = e.currentTarget.closest("[data-preview-box]") as HTMLElement | null;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...facecam.footageBox };

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;

      if (mode === "move") {
        const left = Math.max(0, Math.min(1 - orig.width, orig.left + dx));
        const top = Math.max(0, Math.min(1 - orig.height, orig.top + dy));
        setFacecam((prev) => ({
          ...prev,
          footageBox: { ...orig, left: Number(left.toFixed(3)), top: Number(top.toFixed(3)) },
        }));
        setDirty(true);
        return;
      }

      let left = orig.left;
      let right = orig.left + orig.width;
      let top = orig.top;
      let bottom = orig.top + orig.height;

      if (mode.includes("w")) left = Math.max(0, Math.min(right - 0.08, orig.left + dx));
      if (mode.includes("e")) right = Math.min(1, Math.max(left + 0.08, orig.left + orig.width + dx));
      if (mode.includes("n")) top = Math.max(0, Math.min(bottom - 0.08, orig.top + dy));
      if (mode.includes("s")) bottom = Math.min(1, Math.max(top + 0.08, orig.top + orig.height + dy));

      setFacecam((prev) => ({
        ...prev,
        footageBox: {
          left: Number(left.toFixed(3)),
          top: Number(top.toFixed(3)),
          width: Number((right - left).toFixed(3)),
          height: Number((bottom - top).toFixed(3)),
        },
      }));
      setDirty(true);
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  async function handleCustomAudioUpload(file: File) {
    if (!project) return;
    setUploadingAudio(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("projectId", project.id);
      form.append("role", "custom_audio");
      const res = await fetch("/api/media/upload", {
        method: "POST",
        body: form,
      });
      if (res.ok) {
        const data = (await res.json()) as { mediaId: string };
        setCustomAudioMediaId(data.mediaId);
        setDirty(true);
      }
    } finally {
      setUploadingAudio(false);
    }
  }

  function updateStart(val: number) {
    const prevStart = startTime;
    const safeVal = Number.isFinite(val) ? val : prevStart;
    const nextStart = Number(
      Math.max(0, Math.min(safeVal, Math.max(0, endTime - 0.5))).toFixed(2)
    );
    setStartTime(nextStart);
    setStartInput(String(nextStart));
    setDirty(true);

    // Keep text overlays aligned with clip boundaries
    setOverlays((prev) =>
      prev.map((ov) => {
        if (ov.type !== "text") return ov;
        const wasAtClipStart = Math.abs(ov.startTime - prevStart) < 0.25;
        if (wasAtClipStart || ov.startTime < nextStart) {
          const newOvStart = nextStart;
          const newOvEnd = Math.max(newOvStart + 0.3, ov.endTime);
          return { ...ov, startTime: newOvStart, endTime: newOvEnd };
        }
        return ov;
      })
    );
  }

  function updateEnd(val: number) {
    const prevEnd = endTime;
    const safeVal = Number.isFinite(val) ? val : prevEnd;
    const maxD = duration || 99999;
    const nextEnd = Number(
      Math.min(maxD, Math.max(startTime + 0.5, safeVal)).toFixed(2)
    );
    setEndTime(nextEnd);
    setEndInput(String(nextEnd));
    setDirty(true);

    // Keep text overlays aligned with clip boundaries
    setOverlays((prev) =>
      prev.map((ov) => {
        if (ov.type !== "text") return ov;
        const wasAtClipEnd = Math.abs(ov.endTime - prevEnd) < 0.25;
        if (wasAtClipEnd || ov.endTime > nextEnd) {
          const newOvEnd = nextEnd;
          const newOvStart = Math.min(ov.startTime, Math.max(0, newOvEnd - 0.3));
          return { ...ov, startTime: newOvStart, endTime: newOvEnd };
        }
        return ov;
      })
    );
  }

  function commitCustomSize(which: "w" | "h", raw: string) {
    const num = Math.round(Number(raw));
    const clamped = Number.isFinite(num)
      ? Math.max(100, Math.min(4096, Math.round(num / 2) * 2))
      : which === "w"
      ? 1080
      : 1920;
    if (which === "w") {
      setCustomWInput(String(clamped));
      setCrop((prev) => ({ ...prev, customWidth: clamped }));
    } else {
      setCustomHInput(String(clamped));
      setCrop((prev) => ({ ...prev, customHeight: clamped }));
    }
    setDirty(true);
  }

  function startCropBoxResize(
    handle: "nw" | "ne" | "sw" | "se" | "n" | "s" | "w" | "e",
    e: React.MouseEvent,
    boxRect: { left: number; top: number; width: number; height: number },
    srcW: number,
    srcH: number,
    targetW: number,
    targetH: number
  ) {
    e.preventDefault();
    e.stopPropagation();
    const container = e.currentTarget.closest("[data-preview-box]") as HTMLElement | null;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origRight = boxRect.left + boxRect.width;
    const origBottom = boxRect.top + boxRect.height;

    const coverScale = Math.max(targetW / srcW, targetH / srcH);
    const baseBoxW = Math.min(1, targetW / coverScale / srcW);
    const baseBoxH = Math.min(1, targetH / coverScale / srcH);

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;

      let left = boxRect.left;
      let right = origRight;
      let top = boxRect.top;
      let bottom = origBottom;

      if (handle.includes("w")) left = Math.max(0, Math.min(origRight - 0.08, boxRect.left + dx));
      if (handle.includes("e")) right = Math.min(1, Math.max(boxRect.left + 0.08, origRight + dx));
      if (handle.includes("n")) top = Math.max(0, Math.min(origBottom - 0.08, boxRect.top + dy));
      if (handle.includes("s")) bottom = Math.min(1, Math.max(boxRect.top + 0.08, origBottom + dy));

      if (aspectRatio === "custom") {
        const newW = right - left;
        const newH = bottom - top;
        const pxW = Math.max(100, Math.round((newW * srcW) / 2) * 2);
        const pxH = Math.max(100, Math.round((newH * srcH) / 2) * 2);
        const nextCoverScale = Math.max(pxW / srcW, pxH / srcH);
        const nextScale = Math.max(
          1,
          Math.min(4, Number((1 / nextCoverScale).toFixed(3)))
        );

        const maxLeft = Math.max(0.0001, 1 - newW);
        const maxTop = Math.max(0.0001, 1 - newH);
        const normX = 1 - newW > 0.0001 ? (left / maxLeft) * 2 - 1 : 0;
        const normY = 1 - newH > 0.0001 ? (top / maxTop) * 2 - 1 : 0;

        setCustomWInput(String(pxW));
        setCustomHInput(String(pxH));
        setCrop((prev) => ({
          ...prev,
          customWidth: pxW,
          customHeight: pxH,
          scale: nextScale,
          anchor: "custom",
          x: Math.max(-1, Math.min(1, Number(normX.toFixed(3)))),
          y: Math.max(-1, Math.min(1, Number(normY.toFixed(3)))),
        }));
        setDirty(true);
        return;
      }

      // Fixed aspect ratio: scale proportionally
      const scaleFromW = baseBoxW / Math.max(0.08, right - left);
      const scaleFromH = baseBoxH / Math.max(0.08, bottom - top);
      const chosenScale =
        handle === "n" || handle === "s"
          ? scaleFromH
          : handle === "e" || handle === "w"
          ? scaleFromW
          : Math.max(scaleFromW, scaleFromH);
      const nextScale = Math.max(1, Math.min(4, Number(chosenScale.toFixed(2))));

      const nextW = Math.min(1, baseBoxW / nextScale);
      const nextH = Math.min(1, baseBoxH / nextScale);

      const newLeft = handle.includes("w")
        ? Math.max(0, origRight - nextW)
        : Math.min(1 - nextW, boxRect.left);
      const newTop = handle.includes("n")
        ? Math.max(0, origBottom - nextH)
        : Math.min(1 - nextH, boxRect.top);

      const maxLeft = Math.max(0.0001, 1 - nextW);
      const maxTop = Math.max(0.0001, 1 - nextH);
      const normX = 1 - nextW > 0.0001 ? (newLeft / maxLeft) * 2 - 1 : 0;
      const normY = 1 - nextH > 0.0001 ? (newTop / maxTop) * 2 - 1 : 0;

      setCrop((prev) => ({
        ...prev,
        scale: nextScale,
        anchor: "custom",
        x: Math.max(-1, Math.min(1, Number(normX.toFixed(3)))),
        y: Math.max(-1, Math.min(1, Number(normY.toFixed(3)))),
      }));
      setDirty(true);
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function startCropBoxDrag(
    e: React.MouseEvent,
    boxRect: { left: number; top: number; width: number; height: number }
  ) {
    e.preventDefault();
    e.stopPropagation();
    const container = e.currentTarget.parentElement;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;

    const maxLeft = Math.max(0.0001, 1 - boxRect.width);
    const maxTop = Math.max(0.0001, 1 - boxRect.height);

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;

      let nextLeft = Math.max(0, Math.min(maxLeft, boxRect.left + dx));
      let nextTop = Math.max(0, Math.min(maxTop, boxRect.top + dy));

      let snappedX: number | null = null;
      let snappedY: number | null = null;

      if (snappingEnabled) {
        const threshold = 0.022;
        const centerTargets = [0.5, 1 / 3, 2 / 3];

        const curCenterX = nextLeft + boxRect.width / 2;
        for (const tgt of centerTargets) {
          if (Math.abs(curCenterX - tgt) < threshold) {
            const candidate = tgt - boxRect.width / 2;
            if (candidate >= 0 && candidate <= maxLeft) {
              nextLeft = candidate;
              snappedX = tgt;
              break;
            }
          }
        }

        const curCenterY = nextTop + boxRect.height / 2;
        for (const tgt of centerTargets) {
          if (Math.abs(curCenterY - tgt) < threshold) {
            const candidate = tgt - boxRect.height / 2;
            if (candidate >= 0 && candidate <= maxTop) {
              nextTop = candidate;
              snappedY = tgt;
              break;
            }
          }
        }
      }

      setSnapState({ x: snappedX, y: snappedY });

      const normX =
        1 - boxRect.width > 0.0001 ? (nextLeft / maxLeft) * 2 - 1 : 0;
      const normY =
        1 - boxRect.height > 0.0001 ? (nextTop / maxTop) * 2 - 1 : 0;

      setCrop((prev) => ({
        ...prev,
        anchor: "custom",
        x: Math.max(-1, Math.min(1, Number(normX.toFixed(3)))),
        y: Math.max(-1, Math.min(1, Number(normY.toFixed(3)))),
      }));
      setDirty(true);
    };

    const onUp = () => {
      setSnapState({ x: null, y: null });
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  // --- Subtitles handlers ---
  async function handleGenerateSubtitles() {
    if (!project) return;
    const res = await fetch(`/api/projects/${project.id}/subtitles/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        language: asrLang,
        model: asrModel,
        startTime,
        endTime,
      }),
    });
    const { job } = await res.json();
    setAsrJob(job);

    const poll = setInterval(async () => {
      const r = await fetch(`/api/jobs/${job.id}`);
      if (!r.ok) return;
      const d = await r.json();
      setAsrJob(d.job);
      if (d.job.status === "completed") {
        clearInterval(poll);
        await fetchProject();
      } else if (d.job.status === "failed" || d.job.status === "cancelled") {
        clearInterval(poll);
      }
    }, 1000);
  }

  function updateSubtitleBlock(
    id: string,
    patch: Partial<{ startTime: number; endTime: number; text: string }>
  ) {
    setSubtitles((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch } : s))
    );
    setDirty(true);
  }

  function updateAllSubtitlesStyle(nextStyle: SubtitleStyle) {
    setSubStyle(nextStyle);
    setDirty(true);
  }

  function deleteSubtitleBlock(id: string) {
    setSubtitles((prev) => prev.filter((s) => s.id !== id));
    setDirty(true);
  }

  function splitSubtitleBlock(sub: SubtitleRecord) {
    const words = sub.text.trim().split(/\s+/);
    if (words.length < 2) return;
    const midIdx = Math.ceil(words.length / 2);
    const firstText = words.slice(0, midIdx).join(" ");
    const secondText = words.slice(midIdx).join(" ");
    const midTime = Number(((sub.startTime + sub.endTime) / 2).toFixed(2));

    const newSub: SubtitleRecord = {
      id: `local_${crypto.randomUUID()}`,
      startTime: midTime,
      endTime: sub.endTime,
      text: secondText,
      words: "[]",
      style: JSON.stringify(subStyle),
    };
    setSubtitles((prev) => {
      const idx = prev.findIndex((s) => s.id === sub.id);
      const updated = prev.map((s) =>
        s.id === sub.id ? { ...s, endTime: midTime, text: firstText } : s
      );
      if (idx === -1) return [...updated, newSub];
      return [...updated.slice(0, idx + 1), newSub, ...updated.slice(idx + 1)];
    });
    setDirty(true);
  }

  function handleAddCustomSubtitle() {
    const start = Number(currentTime.toFixed(2));
    const end = Number(Math.min(duration || start + 2, start + 2).toFixed(2));
    const newSub: SubtitleRecord = {
      id: `local_${crypto.randomUUID()}`,
      startTime: start,
      endTime: end > start ? end : start + 2,
      text: "New caption",
      words: "[]",
      style: JSON.stringify(subStyle),
    };
    setSubtitles((prev) =>
      [...prev, newSub].sort((a, b) => a.startTime - b.startTime)
    );
    setDirty(true);
  }

  function handleClearAllSubtitles() {
    setSubtitles([]);
    setDirty(true);
  }

  function startSubtitleDrag(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const box = e.currentTarget.closest("[data-preview-box]") as HTMLElement | null;
    if (!box) return;
    const rect = box.getBoundingClientRect();

    let latestX = subStyle.posX;
    let latestY = subStyle.posY;

    const onMove = (ev: MouseEvent) => {
      latestX = Math.round(
        Math.max(10, Math.min(90, ((ev.clientX - rect.left) / rect.width) * 100))
      );
      latestY = Math.round(
        Math.max(8, Math.min(92, ((ev.clientY - rect.top) / rect.height) * 100))
      );
      setSubStyle((prev) => ({
        ...prev,
        position: "custom",
        posX: latestX,
        posY: latestY,
      }));
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      void updateAllSubtitlesStyle({
        ...subStyle,
        position: "custom",
        posX: latestX,
        posY: latestY,
      });
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  // --- Text Overlays handlers ---
  function updateOverlay(
    id: string,
    patch: Partial<{
      content: string;
      startTime: number;
      endTime: number;
      position: Record<string, unknown>;
      style: TextOverlayStyle | Record<string, unknown>;
    }>
  ) {
    setOverlays((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        return {
          ...o,
          content: patch.content ?? o.content,
          startTime: patch.startTime ?? o.startTime,
          endTime: patch.endTime ?? o.endTime,
          position: patch.position ? JSON.stringify(patch.position) : o.position,
          style: patch.style ? JSON.stringify(patch.style) : o.style,
        };
      })
    );
    setDirty(true);
  }

  function addLocalTextOverlay(content: string, style: TextOverlayStyle) {
    const ov: OverlayRecord = {
      id: `local_${crypto.randomUUID()}`,
      type: "text",
      startTime,
      endTime: endTime > startTime ? endTime : duration || 10,
      position: JSON.stringify({ x: 50, y: 20, scale: 1, rotation: 0 }),
      style: JSON.stringify(style),
      content,
      sourceMediaId: null,
    };
    setOverlays((prev) => [...prev, ov]);
    setSelectedOverlayId(ov.id);
    setDirty(true);
  }

  function duplicateOverlay(ov: OverlayRecord) {
    const pos = JSON.parse(ov.position || "{}") as { x?: number; y?: number };
    const copy: OverlayRecord = {
      ...ov,
      id: `local_${crypto.randomUUID()}`,
      position: JSON.stringify({
        ...pos,
        y: Math.min(90, (pos.y ?? 20) + 10),
      }),
    };
    setOverlays((prev) => [...prev, copy]);
    setSelectedOverlayId(copy.id);
    setDirty(true);
  }

  function deleteOverlay(id: string) {
    setOverlays((prev) => prev.filter((o) => o.id !== id));
    if (selectedOverlayId === id) setSelectedOverlayId(null);
    setDirty(true);
  }

  function startOverlayDrag(ov: OverlayRecord, e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    setSelectedOverlayId(ov.id);
    const box = e.currentTarget.parentElement;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const pos = JSON.parse(ov.position || "{}") as {
      x?: number;
      y?: number;
      scale?: number;
    };

    const onMove = (ev: MouseEvent) => {
      const x = Math.max(5, Math.min(95, ((ev.clientX - rect.left) / rect.width) * 100));
      const y = Math.max(5, Math.min(95, ((ev.clientY - rect.top) / rect.height) * 100));
      const nextPos = { ...pos, x: Math.round(x), y: Math.round(y) };
      setOverlays((prev) =>
        prev.map((o) =>
          o.id === ov.id ? { ...o, position: JSON.stringify(nextPos) } : o
        )
      );
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const x = Math.max(5, Math.min(95, ((ev.clientX - rect.left) / rect.width) * 100));
      const y = Math.max(5, Math.min(95, ((ev.clientY - rect.top) / rect.height) * 100));
      void updateOverlay(ov.id, {
        position: { ...pos, x: Math.round(x), y: Math.round(y) },
      });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  async function handleExtractAudio() {
    if (!project) return;
    const res = await fetch(`/api/projects/${project.id}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "audio",
        clipId: activeClipId,
        settings: {
          format: audioFmt,
          bitrate: audioBitrate,
          mode: audioMode,
          startTime,
          endTime,
        },
      }),
    });
    const { job } = await res.json();
    setAudioJob(job);

    const poll = setInterval(async () => {
      const r = await fetch(`/api/jobs/${job.id}`);
      if (!r.ok) return;
      const d = await r.json();
      setAudioJob(d.job);
      if (
        d.job.status === "completed" ||
        d.job.status === "failed" ||
        d.job.status === "cancelled"
      ) {
        clearInterval(poll);
      }
    }, 800);
  }

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-zinc-400 gap-2">
        <Loader2 className="w-5 h-5 animate-spin" />
        <span>{t("loadingEditor")}</span>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center px-4">
        <p className="text-red-400">{error || t("projectNotFound")}</p>
        <Link
          href="/projects"
          className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-sm"
        >
          {t("backToProjects")}
        </Link>
      </div>
    );
  }

  const sourceMedia =
    project.media.find((m) => m.id === project.sourceMediaId) ||
    project.media.find((m) => m.role === "source");
  const proxyMedia = project.media.find((m) => m.role === "proxy");
  const playbackMedia = proxyMedia || sourceMedia;

  const targetAspect = getAspectNumber(aspectRatio, crop);

  const objPosX = `${((crop.x + 1) / 2) * 100}%`;
  const objPosY = `${((crop.y + 1) / 2) * 100}%`;

  const effectiveSubtitles =
    subStyle.preset === "one_word"
      ? expandOneWordSubtitles(subtitles)
      : subtitles;

  const activeSubtitle = subtitlesEnabled
    ? effectiveSubtitles.find(
        (s) => currentTime >= s.startTime && currentTime <= s.endTime
      )
    : undefined;

  const visibleOverlays = overlays.filter(
    (o) => o.type === "text" && currentTime >= o.startTime && currentTime <= o.endTime
  );

  const selectedOverlay = overlays.find((o) => o.id === selectedOverlayId);

  function formatHighlightStage(stage?: string | null): string {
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
        return formatStatusLabel(highlightJob?.status || "running", locale);
    }
  }

  async function handleRunHighlights() {
    setError(null);
    try {
      const res = await fetch("/api/highlights/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          url: highlightUrlInput.trim() || undefined,
          sensitivity: highlightSensitivity,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Highlight analysis failed");
      }
      setHighlightJob({
        id: data.job.id,
        status: data.job.status,
        progress: data.job.progress ?? 5,
        stage: data.job.stage ?? "metadata",
      });
      while (true) {
        await new Promise((r) => setTimeout(r, 1000));
        const jr = await fetch(`/api/jobs/${data.job.id}`);
        if (!jr.ok) break;
        const { job } = (await jr.json()) as {
          job: {
            id: string;
            status: string;
            progress: number;
            stage?: string | null;
            error?: string | null;
          };
        };
        setHighlightJob(job);
        if (job.status === "completed") {
          setSelectedHighlightIds([]);
          await fetchProject(false);
          break;
        }
        if (job.status === "failed" || job.status === "cancelled") {
          if (job.error) setError(job.error);
          break;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Highlight analysis failed");
    }
  }

  async function handleCancelHighlightJob() {
    if (!highlightJob) return;
    await fetch(`/api/jobs/${highlightJob.id}/cancel`, { method: "POST" });
  }

  function handleOpenTimingReview() {
    const selected = highlights.filter((h) => selectedHighlightIds.includes(h.id));
    if (selected.length === 0) return;
    const items = selected.map((h) => ({
      highlightId: h.id,
      title: h.title,
      score: h.score,
      startTime: Number(Math.max(0, h.startTime).toFixed(1)),
      endTime: Number(Math.max(h.startTime + 5, h.endTime).toFixed(1)),
    }));
    setReviewItems(items);
    setActiveReviewId(items[0]?.highlightId ?? null);
    setReviewCurrentTime(items[0]?.startTime ?? 0);
  }

  async function handleConfirmApplyHighlights() {
    if (!reviewItems || reviewItems.length === 0) return;
    setApplyingHighlights(true);
    setError(null);
    setApplyImportJob(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/highlights/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: reviewItems.map((i) => ({
            highlightId: i.highlightId,
            startTime: i.startTime,
            endTime: i.endTime,
          })),
          quality: highlightQuality,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create clips");
      }
      setReviewItems(null);
      setShowHighlightsPicker(false);
      await fetchProject(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create clips");
    } finally {
      setApplyingHighlights(false);
    }
  }

  function formatHighlightScore(score: number): number {
    return Math.min(100, Math.max(0, Math.round(score <= 1 ? score * 100 : score)));
  }

  function buildTimestampUrl(rawUrl: string, seconds: number): string | null {
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    try {
      const u = new URL(trimmed);
      const host = u.hostname.toLowerCase();
      const sec = Math.max(0, Math.floor(seconds));
      if (host.includes("twitch.tv") && u.pathname.includes("/videos/")) {
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = sec % 60;
        u.searchParams.set("t", `${h}h${m}m${s}s`);
        return u.toString();
      }
      if (host.includes("youtube.com") || host.includes("youtu.be")) {
        u.searchParams.set("t", `${sec}s`);
        return u.toString();
      }
      return null;
    } catch {
      return null;
    }
  }

  function seekAndPlay(seconds: number) {
    seekTo(seconds);
    const v = videoRef.current;
    if (v) {
      v.play().catch(() => {});
    }
  }

  const highlightSourceUrl = sourceMedia?.sourceUrl || highlightUrlInput;

  const tools: Array<{ id: ToolTab; label: string; icon: React.ReactNode }> = [
    { id: "highlights", label: t("highlightsTitle"), icon: <Flame className="w-4 h-4" /> },
    { id: "trim", label: t("toolTrim"), icon: <Scissors className="w-4 h-4" /> },
    { id: "format", label: t("toolFormat"), icon: <Smartphone className="w-4 h-4" /> },
    { id: "facecam", label: t("toolFacecam"), icon: <Video className="w-4 h-4" /> },
    { id: "captions", label: t("toolCaptions"), icon: <Captions className="w-4 h-4" /> },
    { id: "text", label: t("toolText"), icon: <Type className="w-4 h-4" /> },
    { id: "audio", label: t("toolAudio"), icon: <Music className="w-4 h-4" /> },
  ];

  return (
    <div className="flex-1 flex flex-col h-[calc(100vh-3.5rem)] overflow-hidden">
      {/* Top editor bar */}
      <div className="border-b border-zinc-800 bg-zinc-900/60 px-4 py-2.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <input
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              setDirty(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleSaveAll();
            }}
            className="bg-transparent border border-transparent hover:border-zinc-700 focus:border-violet-500 rounded px-2 py-1 text-sm font-semibold focus:outline-none truncate max-w-xs sm:max-w-md"
          />
          <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 shrink-0">
            {formatStatusLabel(project.status, locale)}
          </span>
          {project.parent ? (
            <div className="hidden md:flex items-center gap-1.5 text-xs">
              <Link
                href={`/projects/${project.parent.id}`}
                className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition-colors"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-violet-400" />
                <span>{t("galleryAllClips")}</span>
              </Link>
              {(() => {
                const siblings = project.parent.children;
                const idx = siblings.findIndex((s) => s.id === project.id);
                const prev = idx > 0 ? siblings[idx - 1] : null;
                const next =
                  idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;
                return (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={!prev}
                      onClick={() => prev && router.push(`/projects/${prev.id}`)}
                      className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 text-zinc-200 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1.5 text-zinc-400 font-mono">
                      {idx >= 0 ? `${idx + 1}/${siblings.length}` : ""}
                    </span>
                    <button
                      type="button"
                      disabled={!next}
                      onClick={() => next && router.push(`/projects/${next.id}`)}
                      className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 text-zinc-200 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })()}
            </div>
          ) : project.clips.length > 0 ? (
            <div className="hidden md:flex items-center gap-1.5">
              <select
                value={activeClipId || ""}
                onChange={(e) => {
                  const found = project.clips.find((c) => c.id === e.target.value);
                  if (found) syncClipState(found, duration);
                }}
                className="bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs"
              >
                {project.clips.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({formatDuration(c.startTime)}–
                    {formatDuration(c.endTime)})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleAddClip()}
                className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <AntPopconfirm
            title={t("deleteConfirm")}
            okText={t("deleteProject")}
            cancelText={t("revertBtn")}
            onConfirm={handleDeleteProject}
          >
            <button
              type="button"
              title={t("deleteProject")}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600 text-red-400 hover:text-white border border-red-500/40 text-xs font-medium cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t("deleteProject")}</span>
            </button>
          </AntPopconfirm>

          {(dirty || justSaved) && (
            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving || !dirty}
              className={`min-w-[110px] flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                justSaved && !dirty
                  ? "bg-emerald-600 text-white"
                  : "bg-amber-600 hover:bg-amber-500 text-white"
              }`}
            >
              {justSaved && !dirty ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>{t("saved")}</span>
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? t("saving") : t("save")}</span>
                </>
              )}
            </button>
          )}

          {dirty ? (
            <button
              type="button"
              onClick={() => void fetchProject(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t("revertBtn")}
            </button>
          ) : (
            <Link
              href={`/projects/${project.id}/export${activeClipId ? `?clipId=${activeClipId}` : ""}`}
              onClick={() => {
                videoRef.current?.pause();
                customAudioRef.current?.pause();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              {t("exportBtn")}
            </Link>
          )}
        </div>
      </div>

      {/* Main workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[200px_1fr_360px] min-h-0">
        {/* Left tool rail */}
        <aside className="border-b lg:border-b-0 lg:border-r border-zinc-800 bg-zinc-950 p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {tools.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => setActiveTab(tool.id)}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors shrink-0 cursor-pointer ${
                activeTab === tool.id
                  ? "bg-violet-600/20 text-violet-300 border border-violet-500/40"
                  : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
              }`}
            >
              {tool.icon}
              <span>{tool.label}</span>
            </button>
          ))}

          {sourceMedia && (
            <div className="hidden lg:block mt-auto pt-4 border-t border-zinc-800 text-xs text-zinc-400 space-y-1.5">
              <div className="flex items-center gap-1.5 text-zinc-300 font-medium">
                <Info className="w-3.5 h-3.5" />
                <span>{t("sourceInfo")}</span>
              </div>
              <div>
                {t("infoDuration")}: {formatDuration(sourceMedia.duration)}
              </div>
              <div>
                {t("infoResolution")}:{" "}
                {sourceMedia.width && sourceMedia.height
                  ? `${sourceMedia.width}×${sourceMedia.height}`
                  : "—"}
              </div>
              <div>
                {t("infoFormat")}: {sourceMedia.format || "—"}
              </div>
              <div>
                {t("infoSize")}: {formatBytes(sourceMedia.fileSize, locale)}
              </div>
            </div>
          )}
        </aside>

        {/* Center preview + Timeline */}
        <section className="flex flex-col bg-zinc-950/60 min-h-0">
          <div className="flex-1 flex items-center justify-center p-4 min-h-0 overflow-hidden">
            {project.status === "processing" ? (
              <div className="flex flex-col items-center gap-3 text-zinc-400">
                <Loader2 className="w-8 h-8 animate-spin text-violet-400" />
                <p className="text-sm">{t("preparingPreview")}</p>
              </div>
            ) : playbackMedia ? (
              (() => {
                const srcW = sourceMedia?.width || playbackMedia.width || 1920;
                const srcH = sourceMedia?.height || playbackMedia.height || 1080;
                const targetDims = getTargetDimensions(
                  aspectRatio,
                  "1080p",
                  srcW,
                  srcH,
                  crop
                );
                const boxRect = computeCropBoxRect(
                  srcW,
                  srcH,
                  targetDims.width,
                  targetDims.height,
                  crop
                );
                const isBlurBgMode =
                  crop.fitMode === "blur_bg" && !facecam.enabled;
                const isFormatMode = activeTab === "format" && !isBlurBgMode;
                const isFacecamRegionMode =
                  activeTab === "facecam" &&
                  facecam.enabled &&
                  facecam.sourceMode === "footage" &&
                  facecamEditRegion;
                const isFullSourceView = isFormatMode || isFacecamRegionMode;
                const hasSplitFacecam =
                  !isFullSourceView &&
                  facecam.enabled &&
                  (facecam.sourceMode === "footage" || Boolean(facecam.mediaId));

                const camStreamSrc =
                  facecam.sourceMode === "footage"
                    ? `/api/media/${playbackMedia.id}/stream`
                    : `/api/media/${facecam.mediaId}/stream`;
                const fb = facecam.footageBox;
                const camViewBox =
                  facecam.sourceMode === "footage"
                    ? `inset(${(fb.top * 100).toFixed(2)}% ${(
                        Math.max(0, 1 - fb.left - fb.width) * 100
                      ).toFixed(2)}% ${(
                        Math.max(0, 1 - fb.top - fb.height) * 100
                      ).toFixed(2)}% ${(fb.left * 100).toFixed(2)}%)`
                    : undefined;

                return (
                  <div
                    ref={previewBoxRef}
                    data-preview-box="1"
                    style={{
                      aspectRatio: isFullSourceView
                        ? `${srcW} / ${srcH}`
                        : String(targetAspect),
                    }}
                    className="relative h-full max-h-[54vh] max-w-full bg-black rounded-xl overflow-hidden border border-zinc-700 shadow-2xl"
                  >
                    {hasSplitFacecam ? (
                      <div
                        className={`w-full h-full flex ${
                          facecam.layout === "bottom"
                            ? "flex-col-reverse"
                            : "flex-col"
                        }`}
                      >
                        <div
                          style={{ height: `${facecam.heightPct}%` }}
                          className="w-full relative overflow-hidden bg-black shrink-0"
                        >
                          <video
                            ref={facecamVideoRef}
                            src={camStreamSrc}
                            muted
                            style={
                              facecam.sourceMode === "footage"
                                ? { objectViewBox: camViewBox }
                                : {
                                    objectPosition: `${((facecam.crop.x + 1) / 2) * 100}% ${((facecam.crop.y + 1) / 2) * 100}%`,
                                    transform: `scale(${facecam.crop.scale})`,
                                    transformOrigin: `${((facecam.crop.x + 1) / 2) * 100}% ${((facecam.crop.y + 1) / 2) * 100}%`,
                                  }
                            }
                            className="w-full h-full object-cover select-none"
                          />
                        </div>
                        {facecam.dividerHeight > 0 && (
                          <div
                            style={{
                              height: `${Math.max(1, Math.round(facecam.dividerHeight * 0.5))}px`,
                              backgroundColor: facecam.dividerColor,
                            }}
                            className="w-full shrink-0"
                          />
                        )}
                        <div className="flex-1 w-full relative overflow-hidden bg-black">
                          <video
                            ref={videoRef}
                            src={`/api/media/${playbackMedia.id}/stream`}
                            style={{
                              objectPosition: `${objPosX} ${objPosY}`,
                              transform: `scale(${crop.scale})`,
                              transformOrigin: `${objPosX} ${objPosY}`,
                            }}
                            className="w-full h-full object-cover select-none"
                            onPlay={() => setPlaying(true)}
                            onPause={() => setPlaying(false)}
                            onTimeUpdate={handleVideoTimeUpdate}
                            onLoadedMetadata={(e) => {
                              if (e.currentTarget.duration) {
                                setDuration(e.currentTarget.duration);
                                if (endTime === 0) setEndTime(e.currentTarget.duration);
                              }
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <>
                        {isBlurBgMode && (
                          <video
                            ref={blurBgVideoRef}
                            src={`/api/media/${playbackMedia.id}/stream`}
                            muted
                            playsInline
                            style={{
                              filter: `blur(${crop.blurAmount ?? 24}px) brightness(0.8)`,
                            }}
                            className="absolute inset-0 w-full h-full object-cover scale-110 pointer-events-none select-none"
                          />
                        )}
                        <video
                          ref={videoRef}
                          src={`/api/media/${playbackMedia.id}/stream`}
                          style={
                            isFullSourceView || isBlurBgMode
                              ? undefined
                              : {
                                  objectPosition: `${objPosX} ${objPosY}`,
                                  transform: `scale(${crop.scale})`,
                                  transformOrigin: `${objPosX} ${objPosY}`,
                                }
                          }
                          className={`relative z-[1] w-full h-full select-none ${
                            isFullSourceView || isBlurBgMode
                              ? "object-contain"
                              : "object-cover"
                          }`}
                          onPlay={() => {
                            setPlaying(true);
                            if (blurBgVideoRef.current && videoRef.current) {
                              blurBgVideoRef.current.currentTime =
                                videoRef.current.currentTime;
                              void blurBgVideoRef.current.play().catch(() => {});
                            }
                          }}
                          onPause={() => {
                            setPlaying(false);
                            blurBgVideoRef.current?.pause();
                          }}
                          onTimeUpdate={handleVideoTimeUpdate}
                          onLoadedMetadata={(e) => {
                            if (e.currentTarget.duration) {
                              setDuration(e.currentTarget.duration);
                              if (endTime === 0) setEndTime(e.currentTarget.duration);
                            }
                          }}
                        />
                      </>
                    )}
                    {customAudioMediaId && (
                      <audio
                        ref={customAudioRef}
                        src={`/api/media/${customAudioMediaId}/stream`}
                        loop
                      />
                    )}

                    {/* Interactive Crop Box + Guide Lines in Format mode */}
                    {isFormatMode && (
                      <>
                        {showGuides && (
                          <div className="absolute inset-0 pointer-events-none z-10">
                            {/* Center vertical & horizontal */}
                            <div
                              className={`absolute inset-y-0 left-1/2 w-px border-l border-dashed ${
                                snapState.x === 0.5
                                  ? "border-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]"
                                  : "border-white/30"
                              }`}
                            />
                            <div
                              className={`absolute inset-x-0 top-1/2 h-px border-t border-dashed ${
                                snapState.y === 0.5
                                  ? "border-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]"
                                  : "border-white/30"
                              }`}
                            />
                            {/* Rule of thirds */}
                            <div
                              className={`absolute inset-y-0 left-1/3 w-px border-l border-dotted ${
                                snapState.x !== null &&
                                Math.abs(snapState.x - 1 / 3) < 0.01
                                  ? "border-amber-400"
                                  : "border-white/15"
                              }`}
                            />
                            <div
                              className={`absolute inset-y-0 left-2/3 w-px border-l border-dotted ${
                                snapState.x !== null &&
                                Math.abs(snapState.x - 2 / 3) < 0.01
                                  ? "border-amber-400"
                                  : "border-white/15"
                              }`}
                            />
                            <div
                              className={`absolute inset-x-0 top-1/3 h-px border-t border-dotted ${
                                snapState.y !== null &&
                                Math.abs(snapState.y - 1 / 3) < 0.01
                                  ? "border-amber-400"
                                  : "border-white/15"
                              }`}
                            />
                            <div
                              className={`absolute inset-x-0 top-2/3 h-px border-t border-dotted ${
                                snapState.y !== null &&
                                Math.abs(snapState.y - 2 / 3) < 0.01
                                  ? "border-amber-400"
                                  : "border-white/15"
                              }`}
                            />
                            {/* Center crosshair */}
                            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-white/60 text-xs font-mono">
                              +
                            </div>
                          </div>
                        )}

                        {/* Draggable + Resizable bright crop box with dimmed exterior */}
                        <div
                          onMouseDown={(e) => startCropBoxDrag(e, boxRect)}
                          style={{
                            left: `${boxRect.left * 100}%`,
                            top: `${boxRect.top * 100}%`,
                            width: `${boxRect.width * 100}%`,
                            height: `${boxRect.height * 100}%`,
                            boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.58)",
                          }}
                          className="absolute z-20 border border-white/80 cursor-move"
                        >
                          {/* Corner resize handles */}
                          <span
                            onMouseDown={(e) =>
                              startCropBoxResize("nw", e, boxRect, srcW, srcH, targetDims.width, targetDims.height)
                            }
                            className="absolute -top-1 -left-1 w-3.5 h-3.5 border-t-2 border-l-2 border-white cursor-nwse-resize z-30"
                          />
                          <span
                            onMouseDown={(e) =>
                              startCropBoxResize("ne", e, boxRect, srcW, srcH, targetDims.width, targetDims.height)
                            }
                            className="absolute -top-1 -right-1 w-3.5 h-3.5 border-t-2 border-r-2 border-white cursor-nesw-resize z-30"
                          />
                          <span
                            onMouseDown={(e) =>
                              startCropBoxResize("sw", e, boxRect, srcW, srcH, targetDims.width, targetDims.height)
                            }
                            className="absolute -bottom-1 -left-1 w-3.5 h-3.5 border-b-2 border-l-2 border-white cursor-nesw-resize z-30"
                          />
                          <span
                            onMouseDown={(e) =>
                              startCropBoxResize("se", e, boxRect, srcW, srcH, targetDims.width, targetDims.height)
                            }
                            className="absolute -bottom-1 -right-1 w-3.5 h-3.5 border-b-2 border-r-2 border-white cursor-nwse-resize z-30"
                          />
                          {/* Edge resize handles */}
                          <span
                            onMouseDown={(e) =>
                              startCropBoxResize("n", e, boxRect, srcW, srcH, targetDims.width, targetDims.height)
                            }
                            className="absolute -top-1 inset-x-3 h-2 cursor-ns-resize z-20"
                          />
                          <span
                            onMouseDown={(e) =>
                              startCropBoxResize("s", e, boxRect, srcW, srcH, targetDims.width, targetDims.height)
                            }
                            className="absolute -bottom-1 inset-x-3 h-2 cursor-ns-resize z-20"
                          />
                          <span
                            onMouseDown={(e) =>
                              startCropBoxResize("w", e, boxRect, srcW, srcH, targetDims.width, targetDims.height)
                            }
                            className="absolute inset-y-3 -left-1 w-2 cursor-ew-resize z-20"
                          />
                          <span
                            onMouseDown={(e) =>
                              startCropBoxResize("e", e, boxRect, srcW, srcH, targetDims.width, targetDims.height)
                            }
                            className="absolute inset-y-3 -right-1 w-2 cursor-ew-resize z-20"
                          />
                        </div>
                      </>
                    )}

                    {/* Interactive Face Cam Region Box on Footage */}
                    {isFacecamRegionMode && (
                      <div
                        onMouseDown={(e) => startFootageBoxDrag("move", e)}
                        style={{
                          left: `${fb.left * 100}%`,
                          top: `${fb.top * 100}%`,
                          width: `${fb.width * 100}%`,
                          height: `${fb.height * 100}%`,
                          boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.58)",
                        }}
                        className="absolute z-20 border-2 border-emerald-400 cursor-move"
                      >
                        <span className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-emerald-500 text-[10px] font-bold text-zinc-950 whitespace-nowrap">
                          Face Cam
                        </span>
                        {(["nw", "ne", "sw", "se"] as const).map((h) => (
                          <span
                            key={h}
                            onMouseDown={(e) => startFootageBoxDrag(h, e)}
                            className={`absolute w-3 h-3 bg-emerald-400 border border-zinc-950 z-30 ${
                              h === "nw"
                                ? "-top-1.5 -left-1.5 cursor-nwse-resize"
                                : h === "ne"
                                ? "-top-1.5 -right-1.5 cursor-nesw-resize"
                                : h === "sw"
                                ? "-bottom-1.5 -left-1.5 cursor-nesw-resize"
                                : "-bottom-1.5 -right-1.5 cursor-nwse-resize"
                            }`}
                          />
                        ))}
                        <span
                          onMouseDown={(e) => startFootageBoxDrag("n", e)}
                          className="absolute -top-1 inset-x-3 h-2 cursor-ns-resize"
                        />
                        <span
                          onMouseDown={(e) => startFootageBoxDrag("s", e)}
                          className="absolute -bottom-1 inset-x-3 h-2 cursor-ns-resize"
                        />
                        <span
                          onMouseDown={(e) => startFootageBoxDrag("w", e)}
                          className="absolute inset-y-3 -left-1 w-2 cursor-ew-resize"
                        />
                        <span
                          onMouseDown={(e) => startFootageBoxDrag("e", e)}
                          className="absolute inset-y-3 -right-1 w-2 cursor-ew-resize"
                        />
                      </div>
                    )}

                    {/* Live Text Overlays (100% WYSIWYG Canvas bitmap) */}
                    {!isFullSourceView &&
                      visibleOverlays.map((ov) => {
                        const pos = JSON.parse(ov.position || "{}") as {
                          x?: number;
                          y?: number;
                          scale?: number;
                          rotation?: number;
                        };
                        const st = parseTextStyle(ov.style);
                        const bmp = renderTextOverlayBitmap(
                          ov.content,
                          st,
                          pos.scale ?? 1,
                          pos.rotation ?? 0
                        );
                        if (!bmp) return null;
                        return (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={ov.id}
                            src={bmp.dataUrl}
                            alt=""
                            draggable={false}
                            onMouseDown={(e) => startOverlayDrag(ov, e)}
                            style={{
                              left: `${pos.x ?? 50}%`,
                              top: `${pos.y ?? 20}%`,
                              width: `${((bmp.width / OVERLAY_REF_WIDTH) * 100).toFixed(3)}%`,
                              transform: "translate(-50%, -50%)",
                            }}
                            className={`absolute h-auto select-none cursor-move rounded ${
                              selectedOverlayId === ov.id
                                ? "ring-2 ring-violet-400"
                                : ""
                            }`}
                          />
                        );
                      })}

                    {/* Live Draggable Subtitles */}
                    {!isFullSourceView && activeSubtitle && (() => {
                      const bgHex = subStyle.bgColor.replace("#", "").padStart(6, "0");
                      const r = parseInt(bgHex.slice(0, 2), 16) || 0;
                      const g = parseInt(bgHex.slice(2, 4), 16) || 0;
                      const b = parseInt(bgHex.slice(4, 6), 16) || 0;
                      const raw = subStyle.uppercase
                        ? activeSubtitle.text.toUpperCase()
                        : activeSubtitle.text;
                      return (
                        <div
                          onMouseDown={startSubtitleDrag}
                          style={{
                            left: `${subStyle.posX ?? 50}%`,
                            top: `${subStyle.posY ?? 82}%`,
                            transform: "translate(-50%, -50%)",
                          }}
                          className="absolute max-w-[88%] flex justify-center cursor-move select-none z-20"
                        >
                          <span
                            style={{
                              fontFamily: subStyle.fontFamily || "Arial",
                              color: subStyle.color,
                              fontSize: `${Math.max(11, Math.round(subStyle.fontSize * 0.36))}px`,
                              fontStyle: subStyle.italic ? "italic" : "normal",
                              backgroundColor:
                                subStyle.bgOpacity > 0.05
                                  ? `rgba(${r},${g},${b},${subStyle.bgOpacity})`
                                  : "transparent",
                              textShadow: "0 1px 4px rgba(0,0,0,0.95)",
                            }}
                            className="px-2.5 py-1 rounded font-bold text-center whitespace-pre-line leading-snug"
                          >
                            {wrapSubtitleText(raw, subStyle.maxCharsPerLine)}
                          </span>
                        </div>
                      );
                    })()}

                    <div className="absolute top-2 left-2 z-30 px-2 py-0.5 rounded bg-black/60 text-[11px] text-zinc-300 pointer-events-none">
                      {aspectRatio === "custom"
                        ? `${crop.customWidth ?? 1080}×${crop.customHeight ?? 1920}`
                        : aspectRatio}{" "}
                      • {t("fastPreview")}
                    </div>
                  </div>
                );
              })()
            ) : project.children &&
              project.children.length > 0 &&
              !showHighlightsPicker ? (
              <div className="w-full max-w-3xl max-h-full overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900/80 p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-semibold flex items-center gap-2">
                    <LayoutGrid className="w-5 h-5 text-violet-400" />
                    <span>
                      {t("galleryTitle")} ({project.children.length})
                    </span>
                  </h2>
                  {highlights.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowHighlightsPicker(true)}
                      className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t("galleryMoreHighlights")}</span>
                    </button>
                  )}
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {project.children.map((c) => {
                    const job = c.exportJobs?.[0];
                    const mediaItem = c.media?.find((m) => m.role === "source");
                    let scoreVal: number | null = null;
                    try {
                      const cs = JSON.parse(c.settings || "{}") as {
                        score?: number;
                      };
                      if (typeof cs.score === "number") scoreVal = cs.score;
                    } catch {
                      // ignore
                    }
                    const isProcessing = c.status === "processing";
                    const isReady = c.status === "ready";
                    const pct = job?.progress ?? (isReady ? 100 : 5);
                    return (
                      <div
                        key={c.id}
                        className="rounded-xl border border-zinc-800 bg-zinc-950/90 p-3.5 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-medium text-zinc-100 line-clamp-2">
                              {c.name}
                            </span>
                            {scoreVal !== null && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold shrink-0">
                                {formatHighlightScore(scoreVal)}%
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-zinc-400">
                            <span>{formatStatusLabel(c.status, locale)}</span>
                            <span>
                              {mediaItem?.duration
                                ? formatDuration(mediaItem.duration)
                                : "—"}
                            </span>
                          </div>
                          {isProcessing && (
                            <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-violet-500 transition-all duration-300"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                          {c.status === "error" && (job?.error || mediaItem?.error) && (
                            <p className="text-[11px] text-red-400 line-clamp-2">
                              {job?.error || mediaItem?.error}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/projects/${c.id}`}
                            className={`flex-1 text-center py-1.5 rounded-lg text-xs font-medium transition-colors ${
                              isReady
                                ? "bg-violet-600 hover:bg-violet-500 text-white"
                                : "bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                            }`}
                          >
                            {t("galleryEditClip")}
                          </Link>
                          {isReady && (
                            <Link
                              href={`/projects/${c.id}/export`}
                              className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </Link>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : highlights.length > 0 || activeTab === "highlights" ? (
              <div className="w-full max-w-2xl max-h-full overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900/80 p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold flex items-center gap-2">
                      <Flame className="w-5 h-5 text-violet-400" />
                      <span>
                        {t("highlightsTitle")} ({highlights.length})
                      </span>
                    </h2>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {t("highlightsCenterDesc")}
                    </p>
                  </div>
                  {project.children && project.children.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowHighlightsPicker(false)}
                      className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 shrink-0 cursor-pointer"
                    >
                      {t("galleryAllClips")} ({project.children.length})
                    </button>
                  )}
                </div>

                {highlights.length > 0 ? (
                  <>
                    <div className="grid sm:grid-cols-2 gap-2.5 max-h-[38vh] overflow-y-auto pr-1">
                      {highlights.map((h) => {
                        const checked = selectedHighlightIds.includes(h.id);
                        const tsUrl = buildTimestampUrl(
                          highlightSourceUrl,
                          h.startTime
                        );
                        return (
                          <label
                            key={h.id}
                            className={`p-3 rounded-xl border text-xs space-y-1.5 cursor-pointer transition-colors block ${
                              checked
                                ? "border-violet-500/70 bg-violet-500/10"
                                : "border-zinc-800 bg-zinc-950/80 hover:border-zinc-700"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-2 font-medium text-zinc-100 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    const isChecked = e.target.checked;
                                    setSelectedHighlightIds((prev) =>
                                      isChecked
                                        ? [...prev, h.id]
                                        : prev.filter((id) => id !== h.id)
                                    );
                                  }}
                                  className="accent-violet-500 shrink-0"
                                />
                                <span className="truncate">{h.title}</span>
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-semibold shrink-0">
                                {formatHighlightScore(h.score)}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-violet-300">
                                  {formatDuration(h.startTime)} –{" "}
                                  {formatDuration(h.endTime)}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                                  {h.category}
                                </span>
                              </div>
                              {tsUrl && (
                                <a
                                  href={tsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 transition-colors shrink-0"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>{t("highlightsOpenAtTs")}</span>
                                </a>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 leading-snug">
                              {h.reason}
                            </p>
                          </label>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800">
                      <label className="flex items-center gap-2 text-xs text-zinc-400">
                        <span>{t("highlightsDownloadQuality")}:</span>
                        <select
                          value={highlightQuality}
                          onChange={(e) =>
                            setHighlightQuality(
                              e.target.value as "best" | "1080p" | "720p" | "480p"
                            )
                          }
                          className="rounded bg-zinc-950 border border-zinc-800 px-2 py-1 text-xs text-zinc-200"
                        >
                          <option value="best">{t("qBest")}</option>
                          <option value="1080p">{t("q1080")}</option>
                          <option value="720p">{t("q720")}</option>
                          <option value="480p">{t("q480")}</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        disabled={
                          applyingHighlights || selectedHighlightIds.length === 0
                        }
                        onClick={handleOpenTimingReview}
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-2 cursor-pointer"
                      >
                        {applyingHighlights ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>
                              {t("highlightsApplyingImport")}{" "}
                              {applyImportJob ? `(${applyImportJob.progress}%)` : ""}
                            </span>
                          </>
                        ) : (
                          <span>
                            {t("highlightsCreateClips")} ({selectedHighlightIds.length})
                          </span>
                        )}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-zinc-400">{t("highlightsEmpty")}</div>
                )}
              </div>
            ) : (
              <div className="text-sm text-zinc-500">{t("noMediaYet")}</div>
            )}
          </div>

          <TimelinePanel
            duration={duration}
            currentTime={currentTime}
            startTime={startTime}
            endTime={endTime}
            playing={playing}
            loopClip={loopClip}
            clipName={
              project.clips.find((c) => c.id === activeClipId)?.name ||
              t("clipLabel")
            }
            hasMedia={Boolean(playbackMedia)}
            subtitles={subtitles}
            overlays={overlays}
            selectedOverlayId={selectedOverlayId}
            onTogglePlay={togglePlay}
            onToggleLoop={() => setLoopClip(!loopClip)}
            onSeek={seekTo}
            onUpdateStart={updateStart}
            onUpdateEnd={updateEnd}
            onSelectOverlay={(id) => {
              setSelectedOverlayId(id);
              setActiveTab("text");
            }}
            onChangeOverlayTiming={(id, s, e, commit) => {
              setOverlays((prev) =>
                prev.map((o) =>
                  o.id === id ? { ...o, startTime: s, endTime: e } : o
                )
              );
              if (commit) {
                void updateOverlay(id, { startTime: s, endTime: e });
              }
            }}
            onChangeSubtitleTiming={(id, s, e, commit) => {
              setSubtitles((prev) =>
                prev.map((sub) =>
                  sub.id === id ? { ...sub, startTime: s, endTime: e } : sub
                )
              );
              if (commit) {
                void updateSubtitleBlock(id, { startTime: s, endTime: e });
              }
            }}
            loopLabel={t("loopSegment")}
            clipLabel={t("clipLabel")}
            wholeVideoLabel={t("wholeVideoLabel")}
          />
        </section>

        {/* Right properties panel */}
        <aside className="border-t lg:border-t-0 lg:border-l border-zinc-800 bg-zinc-900/30 p-4 overflow-y-auto space-y-4">
          {activeTab === "trim" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{t("trimTitle")}</h3>
                <label className="flex items-center gap-1.5 text-xs text-zinc-400">
                  <span>{t("trimStepLabel")}</span>
                  <select
                    value={trimStep}
                    onChange={(e) => setTrimStep(Number(e.target.value))}
                    className="rounded bg-zinc-950 border border-zinc-800 px-1.5 py-0.5 text-xs text-zinc-200"
                  >
                    <option value={0.1}>0.1</option>
                    <option value={0.5}>0.5</option>
                    <option value={1}>1</option>
                    <option value={5}>5</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 text-xs">
                  <span className="text-zinc-400">{t("startSec")}</span>
                  <input
                    type="number"
                    step={trimStep}
                    min={0}
                    max={Math.max(0, endTime - 0.5)}
                    value={startInput}
                    onChange={(e) => setStartInput(e.target.value)}
                    onBlur={() => updateStart(Number(startInput))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") updateStart(Number(startInput));
                    }}
                    className="w-full rounded bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 text-sm"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-zinc-400">{t("endSec")}</span>
                  <input
                    type="number"
                    step={trimStep}
                    min={startTime + 0.5}
                    max={duration || 99999}
                    value={endInput}
                    onChange={(e) => setEndInput(e.target.value)}
                    onBlur={() => updateEnd(Number(endInput))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") updateEnd(Number(endInput));
                    }}
                    className="w-full rounded bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 text-sm"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateStart(currentTime)}
                  className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs cursor-pointer"
                >
                  {t("setStartCurrent")}
                </button>
                <button
                  type="button"
                  onClick={() => updateEnd(currentTime)}
                  className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs cursor-pointer"
                >
                  {t("setEndCurrent")}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStartTime(0);
                  setEndTime(duration);
                  setStartInput("0");
                  setEndInput(String(duration));
                  setDirty(true);
                }}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-xs text-zinc-300 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t("resetSelection")}
              </button>
            </div>
          )}

          {activeTab === "format" && (
            <div className="space-y-4">
              <h3 className="text-sm font-semibold">{t("formatTitle")}</h3>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {
                      id: "9:16",
                      label: t("preset916"),
                      icon: <Smartphone className="w-3.5 h-3.5 shrink-0" />,
                    },
                    {
                      id: "1:1",
                      label: t("preset11"),
                      icon: <Square className="w-3.5 h-3.5 shrink-0" />,
                    },
                    {
                      id: "16:9",
                      label: t("preset169"),
                      icon: <Monitor className="w-3.5 h-3.5 shrink-0" />,
                    },
                    {
                      id: "custom",
                      label: t("presetCustom"),
                      icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />,
                    },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setAspectRatio(preset.id);
                      setDirty(true);
                    }}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                      aspectRatio === preset.id
                        ? "bg-violet-600/20 border-violet-500 text-violet-300"
                        : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    {preset.icon}
                    <span className="truncate">{preset.label}</span>
                  </button>
                ))}
              </div>

              {aspectRatio === "custom" && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs space-y-1">
                    <span className="text-zinc-400">{t("customW")}</span>
                    <input
                      type="number"
                      min={100}
                      max={4096}
                      value={customWInput}
                      onChange={(e) => setCustomWInput(e.target.value)}
                      onBlur={() => commitCustomSize("w", customWInput)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitCustomSize("w", customWInput);
                      }}
                      className="w-full rounded bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 text-sm"
                    />
                  </label>
                  <label className="text-xs space-y-1">
                    <span className="text-zinc-400">{t("customH")}</span>
                    <input
                      type="number"
                      min={100}
                      max={4096}
                      value={customHInput}
                      onChange={(e) => setCustomHInput(e.target.value)}
                      onBlur={() => commitCustomSize("h", customHInput)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitCustomSize("h", customHInput);
                      }}
                      className="w-full rounded bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 text-sm"
                    />
                  </label>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs text-zinc-400">{t("fitModeLabel")}</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCrop((c) => ({ ...c, fitMode: "cover" }));
                      setDirty(true);
                    }}
                    className={`px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                      (crop.fitMode ?? "cover") === "cover"
                        ? "bg-violet-600/20 border-violet-500 text-violet-300"
                        : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    {t("fitModeCover")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCrop((c) => ({
                        ...c,
                        fitMode: "blur_bg",
                        blurAmount: c.blurAmount ?? 24,
                      }));
                      setDirty(true);
                    }}
                    className={`px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                      crop.fitMode === "blur_bg"
                        ? "bg-violet-600/20 border-violet-500 text-violet-300"
                        : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    {t("fitModeBlurBg")}
                  </button>
                </div>
              </div>

              {crop.fitMode === "blur_bg" ? (
                <div className="space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-400">{t("blurStrengthLabel")}</span>
                    <span className="font-mono">{crop.blurAmount ?? 24}px</span>
                  </div>
                  <AntSlider
                    min={8}
                    max={45}
                    step={1}
                    value={crop.blurAmount ?? 24}
                    onChange={(v) => {
                      setCrop((c) => ({ ...c, blurAmount: v }));
                      setDirty(true);
                    }}
                  />
                </div>
              ) : (
                <>
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-400">{t("zoomScale")}</span>
                  <span className="font-mono">{crop.scale.toFixed(2)}×</span>
                </div>
                <AntSlider
                  min={1}
                  max={4}
                  step={0.02}
                  value={crop.scale}
                  onChange={(val) => {
                    setCrop((prev) => ({ ...prev, scale: val }));
                    setDirty(true);
                  }}
                  formatTooltip={(v) => `${v.toFixed(2)}×`}
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { label: t("posCenter"), x: 0, y: 0, anchor: "center" },
                    { label: t("posTop"), x: 0, y: -1, anchor: "top" },
                    { label: t("posBottom"), x: 0, y: 1, anchor: "bottom" },
                  ] as const
                ).map((pos) => (
                  <button
                    key={pos.anchor}
                    type="button"
                    onClick={() => {
                      setCrop((prev) => ({
                        ...prev,
                        x: pos.x,
                        y: pos.y,
                        anchor: pos.anchor,
                      }));
                      setDirty(true);
                    }}
                    className="px-2 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs cursor-pointer"
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-2 pt-1 text-xs text-zinc-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showGuides}
                    onChange={(e) => setShowGuides(e.target.checked)}
                    className="accent-violet-500"
                  />
                  <span>{t("guidesLabel")}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={snappingEnabled}
                    onChange={(e) => setSnappingEnabled(e.target.checked)}
                    className="accent-violet-500"
                  />
                  <span>{t("snappingLabel")}</span>
                </label>
              </div>
              <p className="text-[11px] text-zinc-500">{t("panHint")}</p>
                </>
              )}
            </div>
          )}

          {activeTab === "captions" && (
            <div className="space-y-4">
              {/* AI Captions Header Card */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-violet-600/25 border border-violet-500/40 flex items-center justify-center text-violet-400">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold">
                        {t("captionsTitle")}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {subtitles.length} {t("captionsCount")}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1 text-[11px] text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={subtitlesEnabled}
                        onChange={(e) => setSubtitlesEnabled(e.target.checked)}
                        className="accent-violet-500"
                      />
                      <span>{t("captionsOn")}</span>
                    </label>
                    {subtitles.length > 0 && (
                      <button
                        type="button"
                        title={t("clearCaptionsBtn")}
                        onClick={() => void handleClearAllSubtitles()}
                        className="p-1.5 rounded bg-zinc-900 hover:bg-red-950/60 text-zinc-400 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={asrLang}
                    onChange={(e) => setAsrLang(e.target.value)}
                    className="rounded bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-xs"
                  >
                    <option value="">{t("autoLang")}</option>
                    <option value="ru">Русский</option>
                    <option value="en">English</option>
                    <option value="uk">Українська</option>
                  </select>
                  <select
                    value={asrModel}
                    onChange={(e) => setAsrModel(e.target.value)}
                    className="rounded bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-xs"
                  >
                    <option value="tiny">{t("modelTiny")}</option>
                    <option value="base">{t("modelBase")}</option>
                    <option value="small">{t("modelSmall")}</option>
                  </select>
                </div>

                <button
                  type="button"
                  disabled={
                    asrJob?.status === "queued" || asrJob?.status === "running"
                  }
                  onClick={() => void handleGenerateSubtitles()}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-medium cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {asrJob?.status === "running"
                    ? t("recognizingSpeech")
                    : subtitles.length > 0
                    ? t("regenSubs")
                    : t("genSubs")}
                </button>

                {asrJob?.error && (
                  <p className="text-xs text-red-400">{asrJob.error}</p>
                )}
              </div>

              {/* Style Gallery */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  {t("styleLabel")}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {CAPTION_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        void updateAllSubtitlesStyle({
                          ...subStyle,
                          ...preset.style,
                          preset: preset.id,
                        })
                      }
                      className={`rounded-lg border p-2 text-center space-y-1 cursor-pointer transition-colors ${
                        subStyle.preset === preset.id
                          ? "border-violet-500 bg-violet-950/30"
                          : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"
                      }`}
                    >
                      <div className="h-7 flex items-center justify-center">
                        <span
                          style={{
                            fontFamily: preset.style.fontFamily || "Arial",
                            color: preset.style.color || "#FFF",
                            backgroundColor:
                              (preset.style.bgOpacity ?? 0) > 0.05
                                ? preset.style.bgColor
                                : "transparent",
                            fontStyle: preset.style.italic ? "italic" : "normal",
                          }}
                          className="text-xs font-bold px-1.5 py-0.5 rounded"
                        >
                          {preset.sample}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-400 truncate">
                        {preset.label}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Position + S/M/L Size */}
              <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                <div className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    {t("positionLabel")}
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: "top", label: t("posPosTop"), y: 15 },
                        { id: "middle", label: t("posPosMiddle"), y: 50 },
                        { id: "bottom", label: t("posPosBottom"), y: 82 },
                      ] as const
                    ).map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() =>
                          void updateAllSubtitlesStyle({
                            ...subStyle,
                            position: pos.id,
                            posX: 50,
                            posY: pos.y,
                          })
                        }
                        className={`py-1.5 rounded border text-[11px] cursor-pointer ${
                          subStyle.position === pos.id
                            ? "border-violet-500 bg-violet-600/25 text-violet-200"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400"
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    {t("sizeLabel")}
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: "S", px: 32 },
                        { id: "M", px: 44 },
                        { id: "L", px: 60 },
                      ] as const
                    ).map((sz) => (
                      <button
                        key={sz.id}
                        type="button"
                        onClick={() =>
                          void updateAllSubtitlesStyle({
                            ...subStyle,
                            sizePreset: sz.id,
                            fontSize: sz.px,
                          })
                        }
                        className={`px-2.5 py-1.5 rounded border text-[11px] font-medium cursor-pointer ${
                          subStyle.sizePreset === sz.id
                            ? "border-violet-500 bg-violet-600 text-white"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400"
                        }`}
                      >
                        {sz.id}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Fine Subtitle Typography & Area Controls */}
              <div className="space-y-3 border-t border-zinc-800 pt-3">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs space-y-1">
                    <span className="text-zinc-400">{t("fontLabel")}</span>
                    <select
                      value={subStyle.fontFamily}
                      onChange={(e) =>
                        updateAllSubtitlesStyle({
                          ...subStyle,
                          fontFamily: e.target.value,
                        })
                      }
                      className="w-full rounded bg-zinc-950 border border-zinc-800 px-2 py-1.5 text-xs"
                    >
                      <option value="Arial">Arial</option>
                      <option value="Impact">Impact</option>
                      <option value="Verdana">Verdana</option>
                      <option value="Georgia">Georgia</option>
                      <option value="Courier New">Courier New</option>
                    </select>
                  </label>
                  <div className="flex items-end gap-1.5 pb-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateAllSubtitlesStyle({
                          ...subStyle,
                          uppercase: !subStyle.uppercase,
                        })
                      }
                      className={`flex-1 py-1.5 rounded border text-xs font-semibold cursor-pointer ${
                        subStyle.uppercase
                          ? "border-violet-500 bg-violet-600/25 text-violet-200"
                          : "border-zinc-800 bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      AA
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateAllSubtitlesStyle({
                          ...subStyle,
                          italic: !subStyle.italic,
                        })
                      }
                      className={`flex-1 py-1.5 rounded border text-xs italic cursor-pointer ${
                        subStyle.italic
                          ? "border-violet-500 bg-violet-600/25 text-violet-200"
                          : "border-zinc-800 bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      I
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-400">{t("sizeLabel")}</span>
                    <span className="font-mono">{subStyle.fontSize}px</span>
                  </div>
                  <AntSlider
                    min={20}
                    max={88}
                    step={1}
                    value={subStyle.fontSize}
                    onChange={(v) =>
                      updateAllSubtitlesStyle({ ...subStyle, fontSize: v })
                    }
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-400">{t("boxWidthLabel")}</span>
                    <span className="font-mono">{subStyle.maxCharsPerLine} ch</span>
                  </div>
                  <AntSlider
                    min={10}
                    max={50}
                    step={1}
                    value={subStyle.maxCharsPerLine}
                    onChange={(v) =>
                      updateAllSubtitlesStyle({ ...subStyle, maxCharsPerLine: v })
                    }
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between text-xs bg-zinc-950 border border-zinc-800 rounded px-2 py-1.5">
                    <span className="text-zinc-400">{t("colorLabel")}</span>
                    <input
                      type="color"
                      value={subStyle.color}
                      onChange={(e) =>
                        updateAllSubtitlesStyle({
                          ...subStyle,
                          color: e.target.value,
                        })
                      }
                      className="w-6 h-5 bg-transparent cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs bg-zinc-950 border border-zinc-800 rounded px-2 py-1.5">
                    <span className="text-zinc-400">{t("bgColorLabel")}</span>
                    <input
                      type="color"
                      value={subStyle.bgColor}
                      onChange={(e) =>
                        updateAllSubtitlesStyle({
                          ...subStyle,
                          bgColor: e.target.value,
                        })
                      }
                      className="w-6 h-5 bg-transparent cursor-pointer"
                    />
                  </label>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-400">{t("bgOpacityLabel")}</span>
                    <span className="font-mono">
                      {Math.round(subStyle.bgOpacity * 100)}%
                    </span>
                  </div>
                  <AntSlider
                    min={0}
                    max={1}
                    step={0.05}
                    value={subStyle.bgOpacity}
                    onChange={(v) =>
                      updateAllSubtitlesStyle({ ...subStyle, bgOpacity: v })
                    }
                  />
                </div>
              </div>

              {/* Add custom + SRT/VTT */}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleAddCustomSubtitle()}
                  className="flex-1 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-medium cursor-pointer"
                >
                  {t("addCaptionBtn")}
                </button>
                {subtitles.length > 0 && (
                  <>
                    <a
                      href={`/api/projects/${project.id}/subtitles?format=srt`}
                      className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs"
                    >
                      .SRT
                    </a>
                    <a
                      href={`/api/projects/${project.id}/subtitles?format=vtt`}
                      className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs"
                    >
                      .VTT
                    </a>
                  </>
                )}
              </div>

              {/* Editable Caption Blocks */}
              {subtitles.length > 0 && (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {subtitles.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-lg border border-zinc-800 bg-zinc-950 p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] text-zinc-400">
                        <div className="flex items-center gap-1 font-mono">
                          <button
                            type="button"
                            onClick={() => seekTo(s.startTime)}
                            className="hover:text-violet-400 cursor-pointer"
                          >
                            {formatDuration(s.startTime)}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void updateSubtitleBlock(s.id, {
                                startTime: Math.max(
                                  0,
                                  Number((s.startTime - 0.1).toFixed(2))
                                ),
                              })
                            }
                            className="px-1 rounded bg-zinc-900 hover:bg-zinc-800 cursor-pointer"
                          >
                            -
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void updateSubtitleBlock(s.id, {
                                startTime: Math.min(
                                  s.endTime - 0.1,
                                  Number((s.startTime + 0.1).toFixed(2))
                                ),
                              })
                            }
                            className="px-1 rounded bg-zinc-900 hover:bg-zinc-800 cursor-pointer"
                          >
                            +
                          </button>
                          <span>→</span>
                          <button
                            type="button"
                            onClick={() =>
                              void updateSubtitleBlock(s.id, {
                                endTime: Math.max(
                                  s.startTime + 0.1,
                                  Number((s.endTime - 0.1).toFixed(2))
                                ),
                              })
                            }
                            className="px-1 rounded bg-zinc-900 hover:bg-zinc-800 cursor-pointer"
                          >
                            -
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void updateSubtitleBlock(s.id, {
                                endTime: Number((s.endTime + 0.1).toFixed(2)),
                              })
                            }
                            className="px-1 rounded bg-zinc-900 hover:bg-zinc-800 cursor-pointer"
                          >
                            +
                          </button>
                          <span>{formatDuration(s.endTime)}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void splitSubtitleBlock(s)}
                            className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] cursor-pointer"
                          >
                            {t("splitBtn")}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteSubtitleBlock(s.id)}
                            className="p-0.5 text-red-400 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <input
                        value={s.text}
                        onChange={(e) =>
                          void updateSubtitleBlock(s.id, { text: e.target.value })
                        }
                        className="w-full bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-xs focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "text" && (
            <div className="space-y-4">
              <h3 className="text-sm font-semibold">{t("textTitle")}</h3>

              {/* Quick Hook Input + Add */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = quickHookInput.trim() || "Hook text";
                  addLocalTextOverlay(text, DEFAULT_TEXT_STYLE);
                  setQuickHookInput("");
                }}
                className="flex gap-2"
              >
                <input
                  value={quickHookInput}
                  onChange={(e) => setQuickHookInput(e.target.value)}
                  placeholder={t("textPlaceholder")}
                  className="flex-1 rounded-lg bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 text-xs focus:outline-none focus:border-violet-500"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium cursor-pointer shrink-0"
                >
                  {t("addBtn")}
                </button>
              </form>

              {/* Layer list */}
              <div className="space-y-2">
                {overlays
                  .filter((o) => o.type === "text")
                  .map((ov, idx) => {
                    const st = parseTextStyle(ov.style);
                    return (
                      <div
                        key={ov.id}
                        onClick={() => setSelectedOverlayId(ov.id)}
                        className={`rounded-lg border p-2 space-y-2 cursor-pointer ${
                          selectedOverlayId === ov.id
                            ? "border-pink-500 bg-pink-950/15"
                            : "border-zinc-800 bg-zinc-950"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono text-pink-400 shrink-0">
                            T{idx + 1}
                          </span>
                          <input
                            value={ov.content}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedOverlayId(ov.id);
                            }}
                            onChange={(e) =>
                              void updateOverlay(ov.id, { content: e.target.value })
                            }
                            className="flex-1 min-w-0 bg-transparent text-xs font-medium focus:outline-none"
                          />
                          <select
                            value={st.presetId || "textbox"}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const preset = HOOK_PRESETS.find(
                                (p) => p.id === e.target.value
                              );
                              if (!preset) return;
                              const nextStyle: TextOverlayStyle = {
                                ...st,
                                ...preset.style,
                                presetId: preset.id,
                              };
                              void updateOverlay(ov.id, { style: nextStyle });
                            }}
                            className="rounded bg-zinc-900 border border-zinc-700 px-1.5 py-0.5 text-[11px] max-w-[95px]"
                          >
                            {HOOK_PRESETS.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void duplicateOverlay(ov);
                            }}
                            className="p-1 hover:bg-zinc-800 rounded text-zinc-400 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void deleteOverlay(ov.id);
                            }}
                            className="p-1 hover:bg-red-950/60 rounded text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>

              <p className="text-[11px] text-zinc-500">{t("textHint")}</p>

              {/* Selected Layer Properties */}
              {selectedOverlay &&
                selectedOverlay.type === "text" &&
                (() => {
                  const st = parseTextStyle(selectedOverlay.style);
                  const pos = JSON.parse(selectedOverlay.position || "{}") as {
                    x?: number;
                    y?: number;
                    scale?: number;
                    rotation?: number;
                  };
                  const updateSt = (patch: Partial<TextOverlayStyle>) => {
                    void updateOverlay(selectedOverlay.id, {
                      style: { ...st, ...patch },
                    });
                  };
                  return (
                    <div className="space-y-3 border-t border-zinc-800 pt-3">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-xs space-y-1">
                          <span className="text-zinc-400">{t("fontLabel")}</span>
                          <select
                            value={st.fontFamily}
                            onChange={(e) =>
                              updateSt({ fontFamily: e.target.value })
                            }
                            className="w-full rounded bg-zinc-950 border border-zinc-800 px-2 py-1.5 text-xs"
                          >
                            <option value="Arial">Arial</option>
                            <option value="Impact">Impact</option>
                            <option value="Verdana">Verdana</option>
                            <option value="Georgia">Georgia</option>
                            <option value="Courier New">Courier New</option>
                          </select>
                        </label>
                        <div className="text-xs space-y-1">
                          <span className="text-zinc-400">{t("alignLabel")}</span>
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                { id: "left", icon: <AlignLeft className="w-3.5 h-3.5" /> },
                                { id: "center", icon: <AlignCenter className="w-3.5 h-3.5" /> },
                                { id: "right", icon: <AlignRight className="w-3.5 h-3.5" /> },
                              ] as const
                            ).map((a) => (
                              <button
                                key={a.id}
                                type="button"
                                onClick={() => updateSt({ textAlign: a.id })}
                                className={`py-1.5 rounded border flex justify-center cursor-pointer ${
                                  st.textAlign === a.id
                                    ? "border-violet-500 bg-violet-500/20 text-violet-300"
                                    : "border-zinc-800 bg-zinc-950 text-zinc-400"
                                }`}
                              >
                                {a.icon}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-zinc-400">{t("sizeLabel")}</span>
                          <span className="font-mono">{st.fontSize}px</span>
                        </div>
                        <AntSlider
                          min={16}
                          max={96}
                          step={1}
                          value={st.fontSize}
                          onChange={(v) => updateSt({ fontSize: v })}
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-zinc-400">{t("boxWidthLabel")}</span>
                          <span className="font-mono">{st.boxWidthPct}%</span>
                        </div>
                        <AntSlider
                          min={25}
                          max={100}
                          step={1}
                          value={st.boxWidthPct}
                          onChange={(v) => updateSt({ boxWidthPct: v })}
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-zinc-400">{t("rotationLabel")}</span>
                          <span className="font-mono">{pos.rotation ?? 0}°</span>
                        </div>
                        <AntSlider
                          min={-45}
                          max={45}
                          step={1}
                          value={pos.rotation ?? 0}
                          onChange={(v) =>
                            void updateOverlay(selectedOverlay.id, {
                              position: { ...pos, rotation: v },
                            })
                          }
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex items-center justify-between text-xs bg-zinc-950 border border-zinc-800 rounded px-2 py-1.5">
                          <span className="text-zinc-400">{t("colorLabel")}</span>
                          <input
                            type="color"
                            value={st.color}
                            onChange={(e) => updateSt({ color: e.target.value })}
                            className="w-6 h-5 bg-transparent cursor-pointer"
                          />
                        </label>
                        <label className="flex items-center justify-between text-xs bg-zinc-950 border border-zinc-800 rounded px-2 py-1.5">
                          <span className="text-zinc-400">{t("bgColorLabel")}</span>
                          <input
                            type="color"
                            value={st.bgColor}
                            onChange={(e) => updateSt({ bgColor: e.target.value })}
                            className="w-6 h-5 bg-transparent cursor-pointer"
                          />
                        </label>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-zinc-400">{t("bgOpacityLabel")}</span>
                          <span className="font-mono">
                            {Math.round(st.bgOpacity * 100)}%
                          </span>
                        </div>
                        <AntSlider
                          min={0}
                          max={1}
                          step={0.05}
                          value={st.bgOpacity}
                          onChange={(v) => updateSt({ bgOpacity: v })}
                        />
                      </div>
                    </div>
                  );
                })()}

              {/* Hook Captions Visual Gallery */}
              <div className="space-y-2 border-t border-zinc-800 pt-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  {t("hookPresetsTitle")}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {HOOK_PRESETS.filter((p) => p.id !== "textbox").map(
                    (preset: HookPreset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          if (selectedOverlay && selectedOverlay.type === "text") {
                            const cur = parseTextStyle(selectedOverlay.style);
                            updateOverlay(selectedOverlay.id, {
                              style: { ...cur, ...preset.style, presetId: preset.id },
                            });
                          } else {
                            addLocalTextOverlay(preset.sampleText, {
                              ...DEFAULT_TEXT_STYLE,
                              ...preset.style,
                              presetId: preset.id,
                            });
                          }
                        }}
                        className="rounded-lg border border-zinc-800 hover:border-violet-500 bg-zinc-950 p-2 text-center space-y-1.5 cursor-pointer transition-colors"
                      >
                        <div className="h-10 rounded bg-zinc-900 flex items-center justify-center px-1.5 overflow-hidden">
                          <span
                            style={{
                              color: preset.style.color || "#fff",
                              backgroundColor:
                                (preset.style.bgOpacity ?? 0) > 0.05
                                  ? preset.style.bgColor
                                  : "transparent",
                              fontFamily: preset.style.fontFamily || "Arial",
                            }}
                            className="text-[10px] font-bold px-1.5 py-0.5 rounded truncate"
                          >
                            {preset.sampleText}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {preset.label}
                        </div>
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === "audio" && (
            <div className="space-y-5">
              {/* Original Video Volume & Mute */}
              <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">
                    {t("origAudioLabel")}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSourceMuted(!sourceMuted);
                      setDirty(true);
                    }}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] cursor-pointer ${
                      sourceMuted
                        ? "bg-red-950/60 text-red-300 border border-red-500/40"
                        : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                    }`}
                  >
                    {sourceMuted ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" />
                        {t("mutedLabel")}
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        {t("muteLabel")}
                      </>
                    )}
                  </button>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-zinc-400">
                    <span>{t("volumeLabel")}</span>
                    <span className="font-mono">
                      {sourceMuted ? "0%" : `${Math.round(sourceVolume * 100)}%`}
                    </span>
                  </div>
                  <AntSlider
                    min={0}
                    max={2}
                    step={0.05}
                    value={sourceMuted ? 0 : sourceVolume}
                    onChange={(v) => {
                      setSourceMuted(v === 0);
                      setSourceVolume(v);
                      setDirty(true);
                    }}
                  />
                </div>
              </div>

              {/* Custom Audio Upload & Volume */}
              <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">
                    {t("customAudioLabel")}
                  </span>
                  {customAudioMediaId && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomAudioMediaId(null);
                        setDirty(true);
                      }}
                      className="text-[11px] text-red-400 hover:text-red-300 cursor-pointer"
                    >
                      {t("removeAudioBtn")}
                    </button>
                  )}
                </div>

                <input
                  ref={audioUploadRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleCustomAudioUpload(f);
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingAudio}
                  onClick={() => audioUploadRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs font-medium cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingAudio ? "..." : t("uploadAudioBtn")}
                </button>

                {customAudioMediaId && (
                  <div className="space-y-1 pt-1">
                    <div className="flex justify-between text-[11px] text-zinc-400">
                      <span>{t("volumeLabel")}</span>
                      <span className="font-mono">
                        {Math.round(customAudioVolume * 100)}%
                      </span>
                    </div>
                    <AntSlider
                      min={0}
                      max={2}
                      step={0.05}
                      value={customAudioVolume}
                      onChange={(v) => {
                        setCustomAudioVolume(v);
                        setDirty(true);
                      }}
                    />
                  </div>
                )}
              </div>

              <div className="border-t border-zinc-800 pt-4 space-y-3">
                <h3 className="text-sm font-semibold">{t("audioTitle")}</h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAudioMode("clip")}
                  className={`px-3 py-2 rounded-lg text-xs border cursor-pointer ${
                    audioMode === "clip"
                      ? "bg-violet-600/20 border-violet-500 text-violet-300"
                      : "bg-zinc-950 border-zinc-800 text-zinc-300"
                  }`}
                >
                  {t("segmentOnly")}
                </button>
                <button
                  type="button"
                  onClick={() => setAudioMode("full")}
                  className={`px-3 py-2 rounded-lg text-xs border cursor-pointer ${
                    audioMode === "full"
                      ? "bg-violet-600/20 border-violet-500 text-violet-300"
                      : "bg-zinc-950 border-zinc-800 text-zinc-300"
                  }`}
                >
                  {t("fullVideo")}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs space-y-1">
                  <span className="text-zinc-400">{t("infoFormat")}</span>
                  <select
                    value={audioFmt}
                    onChange={(e) =>
                      setAudioFmt(e.target.value as "mp3" | "wav" | "m4a")
                    }
                    className="w-full rounded bg-zinc-950 border border-zinc-800 px-2 py-1.5 text-sm"
                  >
                    <option value="mp3">MP3</option>
                    <option value="wav">WAV</option>
                    <option value="m4a">M4A / AAC</option>
                  </select>
                </label>
                <label className="text-xs space-y-1">
                  <span className="text-zinc-400">{t("bitrateLabel")}</span>
                  <select
                    value={audioBitrate}
                    disabled={audioFmt === "wav"}
                    onChange={(e) => setAudioBitrate(e.target.value)}
                    className="w-full rounded bg-zinc-950 border border-zinc-800 px-2 py-1.5 text-sm disabled:opacity-50"
                  >
                    <option value="128k">128 kbps</option>
                    <option value="192k">192 kbps</option>
                    <option value="320k">320 kbps</option>
                  </select>
                </label>
              </div>
              <button
                type="button"
                onClick={() => void handleExtractAudio()}
                disabled={
                  audioJob?.status === "queued" || audioJob?.status === "running"
                }
                className="w-full py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-medium cursor-pointer"
              >
                {t("extractAudioBtn")}
              </button>
              {audioJob && (
                <div className="p-3 rounded-lg bg-zinc-950 border border-zinc-800 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span>{formatStatusLabel(audioJob.status, locale)}</span>
                    <span>{audioJob.progress}%</span>
                  </div>
                  {audioJob.status === "completed" && audioJob.outputMediaId && (
                    <a
                      href={`/api/media/${audioJob.outputMediaId}/stream?download=1`}
                      className="block text-center py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                    >
                      {t("downloadAudio")} ({audioFmt.toUpperCase()})
                    </a>
                  )}
                  {audioJob.error && (
                    <p className="text-red-400">{audioJob.error}</p>
                  )}
                </div>
              )}
              </div>
            </div>
          )}

          {activeTab === "highlights" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-violet-400" />
                  {t("highlightsTitle")}
                </h3>
                {highlights.length > 0 && (
                  <span className="text-[11px] px-2 py-0.5 rounded bg-violet-500/15 text-violet-300">
                    {highlights.length}
                  </span>
                )}
              </div>

              {!sourceMedia && (
                <label className="block text-xs space-y-1">
                  <span className="text-zinc-400">YouTube / Twitch URL</span>
                  <input
                    type="url"
                    value={highlightUrlInput}
                    onChange={(e) => setHighlightUrlInput(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full rounded bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 text-xs focus:outline-none focus:border-violet-500"
                  />
                </label>
              )}

              <label className="flex items-center justify-between gap-2 text-xs">
                <span className="text-zinc-400">{t("highlightsSensitivity")}</span>
                <select
                  value={highlightSensitivity}
                  disabled={
                    highlightJob?.status === "queued" ||
                    highlightJob?.status === "running"
                  }
                  onChange={(e) =>
                    setHighlightSensitivity(
                      e.target.value as "low" | "medium" | "high"
                    )
                  }
                  className="rounded bg-zinc-950 border border-zinc-800 px-2 py-1.5 text-xs"
                >
                  <option value="low">{t("highlightsSensLow")}</option>
                  <option value="medium">{t("highlightsSensMedium")}</option>
                  <option value="high">{t("highlightsSensHigh")}</option>
                </select>
              </label>

              {!sourceMedia && (
                <label className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-zinc-400">{t("highlightsDownloadQuality")}</span>
                  <select
                    value={highlightQuality}
                    onChange={(e) =>
                      setHighlightQuality(
                        e.target.value as "best" | "1080p" | "720p" | "480p"
                      )
                    }
                    className="rounded bg-zinc-950 border border-zinc-800 px-2 py-1.5 text-xs"
                  >
                    <option value="best">{t("qBest")}</option>
                    <option value="1080p">{t("q1080")}</option>
                    <option value="720p">{t("q720")}</option>
                    <option value="480p">{t("q480")}</option>
                  </select>
                </label>
              )}

              <button
                type="button"
                onClick={() => void handleRunHighlights()}
                disabled={
                  highlightJob?.status === "queued" ||
                  highlightJob?.status === "running" ||
                  (!sourceMedia && !highlightUrlInput.trim())
                }
                className="w-full py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {highlights.length > 0
                  ? t("highlightsReanalyzeBtn")
                  : t("highlightsFindBtn")}
              </button>

              {highlightJob &&
                (highlightJob.status === "queued" ||
                  highlightJob.status === "running") && (
                  <div className="p-3 rounded-lg bg-zinc-950 border border-violet-500/30 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-200 truncate">
                        {formatHighlightStage(highlightJob.stage)}
                      </span>
                      <span className="text-violet-300 shrink-0">
                        {highlightJob.progress}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-violet-500 transition-all duration-300"
                        style={{ width: `${highlightJob.progress}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCancelHighlightJob()}
                      className="text-[11px] text-red-400 hover:text-red-300 cursor-pointer"
                    >
                      {t("cancel")}
                    </button>
                  </div>
                )}

              {applyImportJob &&
                (applyImportJob.status === "queued" ||
                  applyImportJob.status === "running") && (
                  <div className="p-3 rounded-lg bg-zinc-950 border border-emerald-500/30 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-200 truncate">
                        {t("highlightsApplyingImport")}
                      </span>
                      <span className="text-emerald-300 shrink-0">
                        {applyImportJob.progress}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-300"
                        style={{ width: `${applyImportJob.progress}%` }}
                      />
                    </div>
                  </div>
                )}

              {highlights.length === 0 ? (
                <p className="text-xs text-zinc-500 leading-relaxed">
                  {t("highlightsEmpty")}
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedHighlightIds(highlights.map((h) => h.id))
                        }
                        className="hover:text-zinc-200 cursor-pointer"
                      >
                        {t("highlightsSelectAll")}
                      </button>
                      <span>·</span>
                      <button
                        type="button"
                        onClick={() => setSelectedHighlightIds([])}
                        className="hover:text-zinc-200 cursor-pointer"
                      >
                        {t("highlightsClearSel")}
                      </button>
                    </div>
                    <span>
                      {selectedHighlightIds.length} / {highlights.length}
                    </span>
                  </div>

                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {highlights.map((h) => {
                      const checked = selectedHighlightIds.includes(h.id);
                      const tsUrl = buildTimestampUrl(
                        highlightSourceUrl,
                        h.startTime
                      );
                      return (
                        <div
                          key={h.id}
                          onClick={() => {
                            if (playbackMedia) seekAndPlay(h.startTime);
                          }}
                          className={`p-2.5 rounded-lg border text-xs space-y-1.5 transition-colors cursor-pointer ${
                            checked
                              ? "border-violet-500/60 bg-violet-500/10"
                              : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <label
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-2 font-medium text-zinc-100 cursor-pointer min-w-0"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const isChecked = e.target.checked;
                                  setSelectedHighlightIds((prev) =>
                                    isChecked
                                      ? [...prev, h.id]
                                      : prev.filter((id) => id !== h.id)
                                  );
                                }}
                                className="accent-violet-500 shrink-0"
                              />
                              <span className="truncate">{h.title}</span>
                            </label>
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-semibold shrink-0">
                              {formatHighlightScore(h.score)}%
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-violet-300">
                                {formatDuration(h.startTime)} –{" "}
                                {formatDuration(h.endTime)}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                                {h.category}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {playbackMedia && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    seekAndPlay(h.startTime);
                                  }}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 transition-colors cursor-pointer"
                                >
                                  <Play className="w-2.5 h-2.5" />
                                  <span>{t("highlightsPlayFrom")}</span>
                                </button>
                              )}
                              {tsUrl && (
                                <a
                                  href={tsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 transition-colors"
                                >
                                  <ExternalLink className="w-2.5 h-2.5" />
                                  <span>{t("highlightsOpenAtTs")}</span>
                                </a>
                              )}
                            </div>
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-snug">
                            {h.reason}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={
                      applyingHighlights || selectedHighlightIds.length === 0
                    }
                    onClick={handleOpenTimingReview}
                    className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {applyingHighlights ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t("highlightsCreatingClips")}</span>
                      </>
                    ) : (
                      <span>
                        {t("highlightsCreateClips")} ({selectedHighlightIds.length})
                      </span>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === "facecam" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{t("facecamTitle")}</h3>
                <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={facecam.enabled}
                    onChange={(e) => {
                      setFacecam((prev) => ({
                        ...prev,
                        enabled: e.target.checked,
                      }));
                      setDirty(true);
                    }}
                    className="accent-violet-500"
                  />
                  <span>{t("facecamEnable")}</span>
                </label>
              </div>

              <div className="space-y-1">
                <span className="text-xs text-zinc-400">{t("facecamSource")}</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFacecam((prev) => ({
                        ...prev,
                        enabled: true,
                        sourceMode: "footage",
                      }));
                      setFacecamEditRegion(true);
                      setDirty(true);
                    }}
                    className={`py-2 px-2 rounded-lg border text-xs font-medium cursor-pointer ${
                      facecam.sourceMode === "footage"
                        ? "border-emerald-500 bg-emerald-600/20 text-emerald-300"
                        : "border-zinc-800 bg-zinc-950 text-zinc-400"
                    }`}
                  >
                    {t("facecamFromFootage")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFacecam((prev) => ({
                        ...prev,
                        sourceMode: "upload",
                      }));
                      setDirty(true);
                    }}
                    className={`py-2 px-2 rounded-lg border text-xs font-medium cursor-pointer ${
                      facecam.sourceMode === "upload"
                        ? "border-violet-500 bg-violet-600/20 text-violet-300"
                        : "border-zinc-800 bg-zinc-950 text-zinc-400"
                    }`}
                  >
                    {t("facecamFromUpload")}
                  </button>
                </div>
              </div>

              {facecam.sourceMode === "footage" && facecam.enabled && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFacecamEditRegion(true)}
                    className={`py-1.5 rounded-lg border text-xs cursor-pointer ${
                      facecamEditRegion
                        ? "border-emerald-500 bg-emerald-600/20 text-emerald-300"
                        : "border-zinc-800 bg-zinc-950 text-zinc-400"
                    }`}
                  >
                    {t("facecamEditRegion")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFacecamEditRegion(false)}
                    className={`py-1.5 rounded-lg border text-xs cursor-pointer ${
                      !facecamEditRegion
                        ? "border-violet-500 bg-violet-600/20 text-violet-300"
                        : "border-zinc-800 bg-zinc-950 text-zinc-400"
                    }`}
                  >
                    {t("facecamPreviewSplit")}
                  </button>
                </div>
              )}

              {facecam.sourceMode === "upload" && (
                <>
                  <p className="text-[11px] text-zinc-400">{t("facecamHint")}</p>
                  <input
                    ref={facecamUploadRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFacecamUpload(f);
                    }}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={uploadingFacecam}
                      onClick={() => facecamUploadRef.current?.click()}
                      className="flex-1 flex items-center justify-center gap-2 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-medium cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingFacecam ? "..." : t("facecamUpload")}
                    </button>
                    {facecam.mediaId && (
                      <button
                        type="button"
                        onClick={() => {
                          setFacecam((prev) => ({
                            ...prev,
                            enabled: false,
                            mediaId: null,
                          }));
                          setDirty(true);
                        }}
                        className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-red-950/60 text-red-400 text-xs cursor-pointer"
                      >
                        {t("facecamRemove")}
                      </button>
                    )}
                  </div>
                </>
              )}

              {facecam.enabled &&
                (facecam.sourceMode === "footage" || facecam.mediaId) && (
                  <div className="space-y-3 border-t border-zinc-800 pt-3">
                    <div className="space-y-1">
                      <span className="text-xs text-zinc-400">
                        {t("facecamLayout")}
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {(["top", "bottom"] as const).map((pos) => (
                          <button
                            key={pos}
                            type="button"
                            onClick={() => {
                              setFacecam((prev) => ({ ...prev, layout: pos }));
                              setDirty(true);
                            }}
                            className={`py-2 rounded-lg border text-xs font-medium cursor-pointer ${
                              facecam.layout === pos
                                ? "border-violet-500 bg-violet-600/20 text-violet-300"
                                : "border-zinc-800 bg-zinc-950 text-zinc-400"
                            }`}
                          >
                            {pos === "top"
                              ? t("facecamTop")
                              : t("facecamBottom")}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-400">
                          {t("facecamHeight")}
                        </span>
                        <span className="font-mono">{facecam.heightPct}%</span>
                      </div>
                      <AntSlider
                        min={20}
                        max={60}
                        step={1}
                        value={facecam.heightPct}
                        onChange={(v) => {
                          setFacecam((prev) => ({ ...prev, heightPct: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    {facecam.sourceMode === "upload" && (
                      <>
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-zinc-400">
                              {t("facecamZoom")}
                            </span>
                            <span className="font-mono">
                              {facecam.crop.scale.toFixed(2)}×
                            </span>
                          </div>
                          <AntSlider
                            min={1}
                            max={3}
                            step={0.05}
                            value={facecam.crop.scale}
                            onChange={(v) => {
                              setFacecam((prev) => ({
                                ...prev,
                                crop: { ...prev.crop, scale: v },
                              }));
                              setDirty(true);
                            }}
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-zinc-400">
                              {t("facecamPanX")}
                            </span>
                            <span className="font-mono">
                              {Math.round(facecam.crop.x * 100)}%
                            </span>
                          </div>
                          <AntSlider
                            min={-1}
                            max={1}
                            step={0.02}
                            value={facecam.crop.x}
                            onChange={(v) => {
                              setFacecam((prev) => ({
                                ...prev,
                                crop: { ...prev.crop, x: v },
                              }));
                              setDirty(true);
                            }}
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-zinc-400">
                              {t("facecamPanY")}
                            </span>
                            <span className="font-mono">
                              {Math.round(facecam.crop.y * 100)}%
                            </span>
                          </div>
                          <AntSlider
                            min={-1}
                            max={1}
                            step={0.02}
                            value={facecam.crop.y}
                            onChange={(v) => {
                              setFacecam((prev) => ({
                                ...prev,
                                crop: { ...prev.crop, y: v },
                              }));
                              setDirty(true);
                            }}
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-zinc-400">
                              {t("facecamSync")}
                            </span>
                            <span className="font-mono">
                              {facecam.syncOffsetSec.toFixed(1)}s
                            </span>
                          </div>
                          <AntSlider
                            min={-10}
                            max={10}
                            step={0.1}
                            value={facecam.syncOffsetSec}
                            onChange={(v) => {
                              setFacecam((prev) => ({
                                ...prev,
                                syncOffsetSec: v,
                              }));
                              setDirty(true);
                            }}
                          />
                        </div>
                      </>
                    )}

                    <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-zinc-400">
                            {t("facecamDivider")}
                          </span>
                          <span className="font-mono">
                            {facecam.dividerHeight}px
                          </span>
                        </div>
                        <AntSlider
                          min={0}
                          max={12}
                          step={2}
                          value={facecam.dividerHeight}
                          onChange={(v) => {
                            setFacecam((prev) => ({
                              ...prev,
                              dividerHeight: v,
                            }));
                            setDirty(true);
                          }}
                        />
                      </div>
                      <input
                        type="color"
                        value={facecam.dividerColor}
                        onChange={(e) => {
                          setFacecam((prev) => ({
                            ...prev,
                            dividerColor: e.target.value,
                          }));
                          setDirty(true);
                        }}
                        className="w-8 h-7 rounded bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>
                )}
            </div>
          )}
        </aside>
      </div>

      {reviewItems && reviewItems.length > 0 && (
        <div
          onClick={() => !applyingHighlights && setReviewItems(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Flame className="w-4 h-4 text-violet-400" />
                  <span>{t("reviewModalTitle")}</span>
                </h3>
                <p className="text-xs text-zinc-400">{t("reviewModalDesc")}</p>
              </div>
              <button
                type="button"
                disabled={applyingHighlights}
                onClick={() => setReviewItems(null)}
                className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const activeItem =
                reviewItems.find((i) => i.highlightId === activeReviewId) ||
                reviewItems[0];
              const updateActiveItem = (
                patch: Partial<typeof activeItem>
              ) => {
                setReviewItems((prev) =>
                  prev
                    ? prev.map((it) =>
                        it.highlightId === activeItem.highlightId
                          ? { ...it, ...patch }
                          : it
                      )
                    : prev
                );
              };

              return (
                <div className="flex-1 min-h-0 grid md:grid-cols-[260px_1fr] overflow-hidden">
                  <div className="border-b md:border-b-0 md:border-r border-zinc-800 p-3 space-y-2 overflow-y-auto max-h-[30vh] md:max-h-none">
                    {reviewItems.map((it, idx) => {
                      const isActive = it.highlightId === activeItem.highlightId;
                      return (
                        <button
                          key={it.highlightId}
                          type="button"
                          onClick={() => {
                            setActiveReviewId(it.highlightId);
                            previewPlayerRef.current?.seekTo(it.startTime);
                          }}
                          className={`w-full text-left p-2.5 rounded-xl border text-xs space-y-1 transition-colors cursor-pointer ${
                            isActive
                              ? "border-violet-500 bg-violet-500/15"
                              : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-zinc-100 truncate">
                              {idx + 1}. {it.title}
                            </span>
                            <span className="text-[11px] text-emerald-300 font-semibold shrink-0">
                              {formatHighlightScore(it.score)}%
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-violet-300">
                            {formatDuration(it.startTime)} –{" "}
                            {formatDuration(it.endTime)} (
                            {Math.round(it.endTime - it.startTime)}s)
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="p-4 space-y-3 overflow-y-auto">
                    <SourcePreviewPlayer
                      ref={previewPlayerRef}
                      url={highlightSourceUrl}
                      localSrc={
                        sourceMedia?.status === "ready" && playbackMedia
                          ? `/api/media/${playbackMedia.id}/stream`
                          : null
                      }
                      initialTime={activeItem.startTime}
                      onTime={(sec) => setReviewCurrentTime(sec)}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            previewPlayerRef.current?.seekTo(activeItem.startTime);
                            previewPlayerRef.current?.play();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{t("reviewPreviewRange")}</span>
                        </button>
                        <span className="font-mono text-zinc-400">
                          {formatDuration(reviewCurrentTime)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const cur =
                              previewPlayerRef.current?.getCurrentTime() ??
                              reviewCurrentTime;
                            const nextStart = Number(Math.max(0, cur).toFixed(1));
                            updateActiveItem({
                              startTime: nextStart,
                              endTime: Math.max(nextStart + 5, activeItem.endTime),
                            });
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                        >
                          {t("reviewSetStartCurrent")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const cur =
                              previewPlayerRef.current?.getCurrentTime() ??
                              reviewCurrentTime;
                            const nextEnd = Number(
                              Math.max(activeItem.startTime + 5, cur).toFixed(1)
                            );
                            updateActiveItem({ endTime: nextEnd });
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                        >
                          {t("reviewSetEndCurrent")}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1">
                        <span className="text-zinc-400">{t("startSec")}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const ns = Number(
                                Math.max(0, activeItem.startTime - 5).toFixed(1)
                              );
                              updateActiveItem({ startTime: ns });
                              previewPlayerRef.current?.seekTo(ns);
                            }}
                            className="px-2 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 cursor-pointer"
                          >
                            -5s
                          </button>
                          <input
                            type="number"
                            step={0.5}
                            min={0}
                            value={activeItem.startTime}
                            onChange={(e) => {
                              const v = Math.max(0, Number(e.target.value) || 0);
                              updateActiveItem({
                                startTime: v,
                                endTime: Math.max(v + 3, activeItem.endTime),
                              });
                            }}
                            className="w-full rounded bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const ns = Number(
                                Math.min(
                                  activeItem.endTime - 3,
                                  activeItem.startTime + 5
                                ).toFixed(1)
                              );
                              updateActiveItem({ startTime: ns });
                              previewPlayerRef.current?.seekTo(ns);
                            }}
                            className="px-2 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 cursor-pointer"
                          >
                            +5s
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <span className="text-zinc-400">{t("endSec")}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const ne = Number(
                                Math.max(
                                  activeItem.startTime + 3,
                                  activeItem.endTime - 5
                                ).toFixed(1)
                              );
                              updateActiveItem({ endTime: ne });
                            }}
                            className="px-2 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 cursor-pointer"
                          >
                            -5s
                          </button>
                          <input
                            type="number"
                            step={0.5}
                            min={activeItem.startTime + 3}
                            value={activeItem.endTime}
                            onChange={(e) => {
                              const v = Math.max(
                                activeItem.startTime + 3,
                                Number(e.target.value) || 0
                              );
                              updateActiveItem({ endTime: v });
                            }}
                            className="w-full rounded bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const ne = Number(
                                (activeItem.endTime + 5).toFixed(1)
                              );
                              updateActiveItem({ endTime: ne });
                            }}
                            className="px-2 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 cursor-pointer"
                          >
                            +5s
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="px-5 py-3.5 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-zinc-400">
                <span>{t("highlightsDownloadQuality")}:</span>
                <select
                  value={highlightQuality}
                  onChange={(e) =>
                    setHighlightQuality(
                      e.target.value as "best" | "1080p" | "720p" | "480p"
                    )
                  }
                  className="rounded bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  <option value="best">{t("qBest")}</option>
                  <option value="1080p">{t("q1080")}</option>
                  <option value="720p">{t("q720")}</option>
                  <option value="480p">{t("q480")}</option>
                </select>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={applyingHighlights}
                  onClick={() => setReviewItems(null)}
                  className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer"
                >
                  {t("cancel")}
                </button>
                <button
                  type="button"
                  disabled={applyingHighlights}
                  onClick={() => void handleConfirmApplyHighlights()}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-2 cursor-pointer"
                >
                  {applyingHighlights ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t("highlightsCreatingClips")}</span>
                    </>
                  ) : (
                    <span>
                      {t("reviewDownloadBtn")} ({reviewItems.length})
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
