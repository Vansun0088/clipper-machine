"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";

interface AntPopconfirmProps {
  title: string;
  okText?: string;
  cancelText?: string;
  onConfirm: () => void | Promise<void>;
  children: React.ReactNode;
}

export default function AntPopconfirm({
  title,
  okText = "Delete",
  cancelText = "Cancel",
  onConfirm,
  children,
}: AntPopconfirmProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <div onClick={() => setOpen((v) => !v)}>{children}</div>

      {open && (
        <div className="absolute right-0 top-full mt-2 z-50 w-64 rounded-xl border border-zinc-700 bg-zinc-900 p-3 shadow-2xl space-y-3">
          <div className="flex items-start gap-2 text-xs text-zinc-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span className="leading-snug">{title}</span>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setOpen(false)}
              className="px-2.5 py-1 rounded-md border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 cursor-pointer"
            >
              {cancelText}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onConfirm();
                  setOpen(false);
                } finally {
                  setBusy(false);
                }
              }}
              className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-500 disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
            >
              {okText}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
