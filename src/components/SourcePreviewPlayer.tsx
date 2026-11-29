"use client";

import { useEffect, useId, useImperativeHandle, useRef } from "react";

/**
 * Lightweight preview player for highlight review — streams directly from
 * YouTube / Twitch embeds so nothing is downloaded before the user confirms.
 * Falls back to a native <video> for already-local sources.
 */

export interface PreviewPlayerHandle {
  seekTo: (sec: number) => void;
  play: () => void;
  pause: () => void;
  getCurrentTime: () => number;
}

interface YTPlayer {
  seekTo: (sec: number, allowSeekAhead: boolean) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  getCurrentTime: () => number;
  destroy: () => void;
}

interface TwitchPlayer {
  seek: (sec: number) => void;
  play: () => void;
  pause: () => void;
  getCurrentTime: () => number;
  destroy?: () => void;
}

interface EmbedWindow extends Window {
  YT?: {
    Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
  };
  onYouTubeIframeAPIReady?: () => void;
  Twitch?: {
    Player: new (elId: string, opts: Record<string, unknown>) => TwitchPlayer;
  };
}

type Source =
  | { kind: "youtube"; id: string }
  | { kind: "twitch"; id: string }
  | { kind: "none" };

export function detectEmbedSource(url?: string | null): Source {
  if (!url) return { kind: "none" };
  try {
    const u = new URL(url.trim());
    const host = u.hostname.toLowerCase();
    if (host.includes("youtu.be")) {
      const id = u.pathname.split("/").filter(Boolean)[0];
      if (id) return { kind: "youtube", id };
    }
    if (host.includes("youtube.com")) {
      const v = u.searchParams.get("v");
      if (v) return { kind: "youtube", id: v };
      const m = u.pathname.match(/\/(?:shorts|live|embed)\/([\w-]{6,})/);
      if (m) return { kind: "youtube", id: m[1] };
    }
    if (host.includes("twitch.tv")) {
      const m = u.pathname.match(/\/videos\/(\d+)/);
      if (m) return { kind: "twitch", id: m[1] };
    }
  } catch {
    // invalid URL
  }
  return { kind: "none" };
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  const w = window as EmbedWindow;
  if (w.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise<void>((resolve) => {
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    document.head.appendChild(s);
  });
  return ytApiPromise;
}

let twitchApiPromise: Promise<void> | null = null;
function loadTwitchApi(): Promise<void> {
  const w = window as EmbedWindow;
  if (w.Twitch?.Player) return Promise.resolve();
  if (twitchApiPromise) return twitchApiPromise;
  twitchApiPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://player.twitch.tv/js/embed/v1.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Twitch embed failed to load"));
    document.head.appendChild(s);
  });
  return twitchApiPromise;
}

function twitchTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}m${s % 60}s`;
}

export default function SourcePreviewPlayer({
  url,
  localSrc,
  initialTime = 0,
  onTime,
  ref,
  className = "",
}: {
  url?: string | null;
  localSrc?: string | null;
  initialTime?: number;
  onTime?: (sec: number) => void;
  ref?: React.Ref<PreviewPlayerHandle>;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ytRef = useRef<YTPlayer | null>(null);
  const twRef = useRef<TwitchPlayer | null>(null);
  const onTimeRef = useRef(onTime);
  const initialTimeRef = useRef(initialTime);
  const rawId = useId();
  const domId = `tw-${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;

  const source = localSrc ? ({ kind: "none" } as Source) : detectEmbedSource(url);
  const sourceKind = source.kind;
  const sourceId = source.kind === "none" ? "" : source.id;

  useEffect(() => {
    onTimeRef.current = onTime;
  }, [onTime]);

  useEffect(() => {
    initialTimeRef.current = initialTime;
  }, [initialTime]);

  useImperativeHandle(
    ref,
    () => ({
      seekTo: (sec: number) => {
        const t = Math.max(0, sec);
        if (videoRef.current) videoRef.current.currentTime = t;
        ytRef.current?.seekTo(t, true);
        twRef.current?.seek(t);
      },
      play: () => {
        if (videoRef.current) void videoRef.current.play().catch(() => {});
        ytRef.current?.playVideo();
        twRef.current?.play();
      },
      pause: () => {
        videoRef.current?.pause();
        ytRef.current?.pauseVideo();
        twRef.current?.pause();
      },
      getCurrentTime: () => {
        if (videoRef.current) return videoRef.current.currentTime;
        try {
          if (ytRef.current) return ytRef.current.getCurrentTime() || 0;
          if (twRef.current) return twRef.current.getCurrentTime() || 0;
        } catch {
          // player not ready yet
        }
        return 0;
      },
    }),
    []
  );

  // Mount the embed player imperatively (embeds replace their host node)
  useEffect(() => {
    const host = hostRef.current;
    if (!host || sourceKind === "none") return;
    let disposed = false;
    const inner = document.createElement("div");
    inner.id = domId;
    inner.style.width = "100%";
    inner.style.height = "100%";
    host.appendChild(inner);
    const start = Math.floor(initialTimeRef.current || 0);

    if (sourceKind === "youtube") {
      void loadYouTubeApi().then(() => {
        const w = window as EmbedWindow;
        if (disposed || !w.YT) return;
        ytRef.current = new w.YT.Player(inner, {
          width: "100%",
          height: "100%",
          videoId: sourceId,
          playerVars: {
            start,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            origin: window.location.origin,
          },
        });
      });
    } else if (sourceKind === "twitch") {
      void loadTwitchApi()
        .then(() => {
          const w = window as EmbedWindow;
          if (disposed || !w.Twitch) return;
          twRef.current = new w.Twitch.Player(domId, {
            width: "100%",
            height: "100%",
            video: `v${sourceId}`,
            time: twitchTime(start),
            autoplay: false,
            parent: [window.location.hostname],
          });
        })
        .catch(() => {});
    }

    return () => {
      disposed = true;
      try {
        ytRef.current?.destroy();
      } catch {
        // ignore
      }
      try {
        twRef.current?.destroy?.();
      } catch {
        // ignore
      }
      ytRef.current = null;
      twRef.current = null;
      host.innerHTML = "";
    };
  }, [sourceKind, sourceId, domId]);

  // Report playback position for "Start = current" / auto-stop at range end
  useEffect(() => {
    const id = window.setInterval(() => {
      let t = -1;
      try {
        if (videoRef.current) t = videoRef.current.currentTime;
        else if (ytRef.current?.getCurrentTime) t = ytRef.current.getCurrentTime();
        else if (twRef.current?.getCurrentTime) t = twRef.current.getCurrentTime();
      } catch {
        t = -1;
      }
      if (t >= 0) onTimeRef.current?.(t);
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  if (localSrc) {
    return (
      <video
        ref={videoRef}
        src={localSrc}
        controls
        playsInline
        onLoadedMetadata={(e) => {
          e.currentTarget.currentTime = initialTimeRef.current || 0;
        }}
        className={`w-full aspect-video bg-black rounded-lg ${className}`}
      />
    );
  }

  if (sourceKind === "none") {
    return (
      <div
        className={`w-full aspect-video bg-zinc-950 border border-zinc-800 rounded-lg flex items-center justify-center text-xs text-zinc-500 ${className}`}
      >
        Preview unavailable
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      className={`w-full aspect-video bg-black rounded-lg overflow-hidden ${className}`}
    />
  );
}
