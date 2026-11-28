"use client";

import { useRef, useState } from "react";

interface AntSliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  formatTooltip?: (value: number) => string;
}

export default function AntSlider({
  min,
  max,
  step = 0.01,
  value,
  onChange,
  formatTooltip,
}: AntSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const clamped = Math.max(min, Math.min(max, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  function computeValue(clientX: number) {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    const finalVal = Math.max(min, Math.min(max, Number(snapped.toFixed(4))));
    onChange(finalVal);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    computeValue(e.clientX);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    computeValue(e.clientX);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  return (
    <div
      ref={trackRef}
      role="slider"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clamped}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowUp") {
          e.preventDefault();
          onChange(Math.min(max, Number((clamped + step).toFixed(4))));
        } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
          e.preventDefault();
          onChange(Math.max(min, Number((clamped - step).toFixed(4))));
        }
      }}
      className="relative h-6 flex items-center cursor-pointer select-none touch-none group"
    >
      {/* Rail */}
      <div className="w-full h-1 rounded-full bg-zinc-800 group-hover:bg-zinc-700 transition-colors" />

      {/* Active Track */}
      <div
        style={{ width: `${pct}%` }}
        className="absolute left-0 h-1 rounded-full bg-violet-500 group-hover:bg-violet-400 transition-colors pointer-events-none"
      />

      {/* Ant Design Thumb */}
      <div
        style={{ left: `${pct}%` }}
        className={`absolute -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-zinc-950 border-2 border-violet-500 transition-transform pointer-events-none ${
          dragging
            ? "scale-125 ring-4 ring-violet-500/25 border-violet-400"
            : "group-hover:scale-110 group-hover:ring-4 group-hover:ring-violet-500/20"
        }`}
      >
        {dragging && formatTooltip && (
          <div className="absolute -top-7 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-zinc-800 text-[10px] font-mono text-zinc-100 whitespace-nowrap shadow">
            {formatTooltip(clamped)}
          </div>
        )}
      </div>
    </div>
  );
}
