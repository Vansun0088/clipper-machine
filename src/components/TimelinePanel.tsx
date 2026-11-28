"use client";

import { useRef } from "react";
import { Play, Pause, Repeat } from "lucide-react";
import { formatDuration } from "@/lib/format";

export interface TimelineSubtitle {
  id: string;
  startTime: number;
  endTime: number;
  text: string;
}

export interface TimelineOverlay {
  id: string;
  type: string;
  startTime: number;
  endTime: number;
  content: string;
}

interface TimelinePanelProps {
  duration: number;
  currentTime: number;
  startTime: number;
  endTime: number;
  playing: boolean;
  loopClip: boolean;
  clipName: string;
  hasMedia: boolean;
  subtitles: TimelineSubtitle[];
  overlays: TimelineOverlay[];
  selectedOverlayId: string | null;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onSeek: (sec: number) => void;
  onUpdateStart: (sec: number) => void;
  onUpdateEnd: (sec: number) => void;
  onSelectOverlay: (id: string) => void;
  onChangeOverlayTiming: (
    id: string,
    startTime: number,
    endTime: number,
    commit: boolean
  ) => void;
  onChangeSubtitleTiming: (
    id: string,
    startTime: number,
    endTime: number,
    commit: boolean
  ) => void;
  loopLabel: string;
  clipLabel: string;
  wholeVideoLabel: string;
}

const WAVEFORM_BARS = Array.from({ length: 96 }, (_, i) => {
  const v = Math.abs(Math.sin(i * 0.45) * 0.6 + Math.cos(i * 1.15) * 0.4);
  return Math.max(18, Math.min(95, Math.round(v * 100)));
});

export default function TimelinePanel({
  duration,
  currentTime,
  startTime,
  endTime,
  playing,
  loopClip,
  clipName,
  hasMedia,
  subtitles,
  overlays,
  selectedOverlayId,
  onTogglePlay,
  onToggleLoop,
  onSeek,
  onUpdateStart,
  onUpdateEnd,
  onSelectOverlay,
  onChangeOverlayTiming,
  onChangeSubtitleTiming,
  loopLabel,
  clipLabel,
  wholeVideoLabel,
}: TimelinePanelProps) {
  const tracksRef = useRef<HTMLDivElement>(null);
  const suppressNextClickRef = useRef(false);

  const safeDur = duration > 0 ? duration : 1;
  const startPct = (startTime / safeDur) * 100;
  const endPct = (endTime / safeDur) * 100;
  const playPct = (currentTime / safeDur) * 100;

  function startTrimDrag(which: "start" | "end", e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const box = tracksRef.current;
    if (!box || !duration) return;
    const rect = box.getBoundingClientRect();

    const onMove = (ev: MouseEvent) => {
      suppressNextClickRef.current = true;
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const sec = ratio * duration;
      if (which === "start") onUpdateStart(sec);
      else onUpdateEnd(sec);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 50);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function startBarDrag(
    item: { id: string; startTime: number; endTime: number },
    mode: "move" | "left" | "right",
    e: React.MouseEvent,
    onChange: (id: string, s: number, end: number, commit: boolean) => void,
    onSelect?: (id: string) => void
  ) {
    e.preventDefault();
    e.stopPropagation();
    if (onSelect) onSelect(item.id);
    const box = tracksRef.current;
    if (!box || !duration) return;
    const rect = box.getBoundingClientRect();
    const startX = e.clientX;
    const origStart = item.startTime;
    const origEnd = item.endTime;
    const len = Math.max(0.3, origEnd - origStart);

    let lastStart = origStart;
    let lastEnd = origEnd;

    const onMove = (ev: MouseEvent) => {
      suppressNextClickRef.current = true;
      const dt = ((ev.clientX - startX) / rect.width) * duration;
      if (mode === "move") {
        lastStart = Math.max(0, Math.min(duration - len, origStart + dt));
        lastEnd = lastStart + len;
      } else if (mode === "left") {
        lastStart = Math.max(0, Math.min(origEnd - 0.2, origStart + dt));
        lastEnd = origEnd;
      } else {
        lastStart = origStart;
        lastEnd = Math.min(duration, Math.max(origStart + 0.2, origEnd + dt));
      }
      onChange(
        item.id,
        Number(lastStart.toFixed(2)),
        Number(lastEnd.toFixed(2)),
        false
      );
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      onChange(
        item.id,
        Number(lastStart.toFixed(2)),
        Number(lastEnd.toFixed(2)),
        true
      );
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 50);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  const textOverlays = overlays.filter((o) => o.type === "text");
  const rulerTicks = 8;

  return (
    <div className="border-t border-zinc-800 bg-zinc-900/80 px-3 py-2.5 space-y-2 select-none">
      {/* Transport controls */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onTogglePlay}
          disabled={!hasMedia}
          className="w-8 h-8 rounded-full bg-violet-600 hover:bg-violet-500 disabled:opacity-50 flex items-center justify-center cursor-pointer"
        >
          {playing ? (
            <Pause className="w-4 h-4" />
          ) : (
            <Play className="w-4 h-4 ml-0.5" />
          )}
        </button>
        <span className="text-xs font-mono text-zinc-300 w-32">
          {formatDuration(currentTime)} / {formatDuration(duration)}
        </span>

        <button
          type="button"
          onClick={onToggleLoop}
          className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs cursor-pointer ${
            loopClip
              ? "bg-violet-600/20 text-violet-300 border border-violet-500/40"
              : "bg-zinc-800 text-zinc-400"
          }`}
        >
          <Repeat className="w-3.5 h-3.5" />
          {loopLabel}
        </button>

        <span className="ml-auto text-xs text-zinc-400">
          {clipLabel}: {formatDuration(Math.max(0, endTime - startTime))}
        </span>
      </div>

      {/* Multi-track area */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden">
        <div className="grid grid-cols-[36px_1fr]">
          {/* Track labels column */}
          <div className="border-r border-zinc-800 bg-zinc-900/60 text-[10px] font-mono text-zinc-400">
            <div className="h-5 border-b border-zinc-800/80" />
            <div className="h-8 flex items-center justify-center border-b border-zinc-800/60 text-sky-400">
              V1
            </div>
            <div className="h-6 flex items-center justify-center border-b border-zinc-800/60 text-emerald-400">
              A1
            </div>
            <div className="h-6 flex items-center justify-center border-b border-zinc-800/60 text-amber-400">
              CC
            </div>
            <div className="h-6 flex items-center justify-center text-pink-400">
              T1
            </div>
          </div>

          {/* Tracks timeline */}
          <div
            ref={tracksRef}
            onClick={(e) => {
              if (suppressNextClickRef.current) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(
                0,
                Math.min(1, (e.clientX - rect.left) / rect.width)
              );
              onSeek(ratio * duration);
            }}
            className="relative cursor-pointer"
          >
            {/* Time ruler */}
            <div className="h-5 border-b border-zinc-800/80 relative flex items-center text-[10px] font-mono text-zinc-500">
              {Array.from({ length: rulerTicks + 1 }, (_, i) => {
                const pct = (i / rulerTicks) * 100;
                const sec = (i / rulerTicks) * duration;
                return (
                  <span
                    key={i}
                    style={{ left: `${pct}%` }}
                    className="absolute -translate-x-1/2 first:translate-x-1 last:-translate-x-full"
                  >
                    {formatDuration(sec)}
                  </span>
                );
              })}
            </div>

            {/* V1 Video clip track */}
            <div className="h-8 border-b border-zinc-800/60 relative bg-zinc-950">
              <div
                style={{
                  left: `${startPct}%`,
                  width: `${Math.max(1, endPct - startPct)}%`,
                }}
                className="absolute inset-y-0 bg-sky-900/35 flex items-center px-2.5 overflow-hidden"
              >
                <span className="text-[10px] text-sky-100 truncate">
                  {clipName}
                </span>
              </div>
            </div>

            {/* A1 Audio waveform track */}
            <div className="h-6 border-b border-zinc-800/60 relative flex items-center px-0.5 gap-px overflow-hidden">
              {WAVEFORM_BARS.map((h, idx) => (
                <div
                  key={idx}
                  style={{ height: `${h}%` }}
                  className="flex-1 bg-emerald-500/50 rounded-full"
                />
              ))}
            </div>

            {/* CC Captions track (Draggable & Resizable) */}
            <div className="h-6 border-b border-zinc-800/60 relative">
              {subtitles.map((s) => {
                const l = (s.startTime / safeDur) * 100;
                const w = Math.max(1, ((s.endTime - s.startTime) / safeDur) * 100);
                return (
                  <div
                    key={s.id}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) =>
                      startBarDrag(s, "move", e, onChangeSubtitleTiming)
                    }
                    title={s.text}
                    style={{ left: `${l}%`, width: `${w}%` }}
                    className="absolute inset-y-0.5 rounded-sm bg-amber-600/80 hover:bg-amber-500 border border-amber-300/60 flex items-center px-1.5 cursor-grab active:cursor-grabbing overflow-hidden z-10"
                  >
                    <span
                      onMouseDown={(e) =>
                        startBarDrag(s, "left", e, onChangeSubtitleTiming)
                      }
                      className="absolute left-0 inset-y-0 w-1.5 bg-white/75 hover:bg-white cursor-ew-resize"
                    />
                    <span className="text-[9px] text-amber-50 truncate px-1">
                      {s.text}
                    </span>
                    <span
                      onMouseDown={(e) =>
                        startBarDrag(s, "right", e, onChangeSubtitleTiming)
                      }
                      className="absolute right-0 inset-y-0 w-1.5 bg-white/75 hover:bg-white cursor-ew-resize"
                    />
                  </div>
                );
              })}
            </div>

            {/* T1 Text Overlays track (Draggable & Resizable) */}
            <div className="h-6 relative">
              {textOverlays.map((ov) => {
                const l = (ov.startTime / safeDur) * 100;
                const w = Math.max(1.5, ((ov.endTime - ov.startTime) / safeDur) * 100);
                const selected = ov.id === selectedOverlayId;
                return (
                  <div
                    key={ov.id}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) =>
                      startBarDrag(ov, "move", e, onChangeOverlayTiming, onSelectOverlay)
                    }
                    style={{ left: `${l}%`, width: `${w}%` }}
                    className={`absolute inset-y-0.5 rounded flex items-center px-1.5 cursor-grab active:cursor-grabbing overflow-hidden z-10 ${
                      selected
                        ? "bg-pink-600 border border-white text-white"
                        : "bg-pink-700/85 hover:bg-pink-600 border border-pink-400/50 text-pink-100"
                    }`}
                  >
                    <span
                      onMouseDown={(e) =>
                        startBarDrag(ov, "left", e, onChangeOverlayTiming, onSelectOverlay)
                      }
                      className="absolute left-0 inset-y-0 w-1.5 bg-white/75 hover:bg-white cursor-ew-resize"
                    />
                    <span className="text-[10px] truncate px-1">{ov.content}</span>
                    <span
                      onMouseDown={(e) =>
                        startBarDrag(ov, "right", e, onChangeOverlayTiming, onSelectOverlay)
                      }
                      className="absolute right-0 inset-y-0 w-1.5 bg-white/75 hover:bg-white cursor-ew-resize"
                    />
                  </div>
                );
              })}
            </div>

            {/* Master Clip Frame spanning V1 + A1 + CC + T1 */}
            <div
              style={{
                left: `${startPct}%`,
                width: `${Math.max(1, endPct - startPct)}%`,
              }}
              className="absolute top-5 bottom-0 border-y-2 border-white/90 pointer-events-none z-20"
            />
            <div
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => startTrimDrag("start", e)}
              style={{ left: `${startPct}%` }}
              title="Trim clip start"
              className="absolute top-5 bottom-0 -ml-2 w-2.5 bg-white hover:bg-violet-300 rounded-l flex items-center justify-center cursor-ew-resize z-30 shadow"
            >
              <span className="text-[8px] text-zinc-900 font-bold leading-none">
                ⋮
              </span>
            </div>
            <div
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => startTrimDrag("end", e)}
              style={{ left: `${endPct}%` }}
              title="Trim clip end"
              className="absolute top-5 bottom-0 -ml-0.5 w-2.5 bg-white hover:bg-violet-300 rounded-r flex items-center justify-center cursor-ew-resize z-30 shadow"
            >
              <span className="text-[8px] text-zinc-900 font-bold leading-none">
                ⋮
              </span>
            </div>

            {/* Playhead line across all tracks */}
            <div
              style={{ left: `${playPct}%` }}
              className="absolute inset-y-0 w-0.5 bg-sky-400 pointer-events-none z-40"
            />
          </div>
        </div>
      </div>

      {/* Whole video overview bar */}
      <div className="flex items-center gap-2 text-[10px] text-zinc-400">
        <span className="shrink-0 font-mono">{wholeVideoLabel}</span>
        <div
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(
              0,
              Math.min(1, (e.clientX - rect.left) / rect.width)
            );
            onSeek(ratio * duration);
          }}
          className="relative flex-1 h-3 rounded bg-zinc-950 border border-zinc-800 cursor-pointer overflow-hidden"
        >
          <div
            style={{
              left: `${startPct}%`,
              width: `${Math.max(1, endPct - startPct)}%`,
            }}
            className="absolute inset-y-0 bg-violet-500/35 border-x border-violet-400"
          />
          <div
            style={{ left: `${playPct}%` }}
            className="absolute inset-y-0 w-0.5 bg-white pointer-events-none"
          />
        </div>
      </div>
    </div>
  );
}
