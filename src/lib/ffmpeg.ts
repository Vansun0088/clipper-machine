import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface MediaProbeResult {
  duration: number;
  width: number | null;
  height: number | null;
  fps: number | null;
  format: string;
  hasAudio: boolean;
  hasVideo: boolean;
}

export async function checkBinary(bin: string): Promise<boolean> {
  try {
    await execFileAsync(bin, ["-version"], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function checkYtDlp(): Promise<boolean> {
  try {
    await execFileAsync("yt-dlp", ["--version"], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

function parseFps(rate?: string): number | null {
  if (!rate) return null;
  const parts = rate.split("/");
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num)) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const val = Number(rate);
  return Number.isFinite(val) ? val : null;
}

export async function probeMedia(filePath: string): Promise<MediaProbeResult> {
  const { stdout } = await execFileAsync(
    "ffprobe",
    [
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ],
    { timeout: 30000 }
  );

  const data = JSON.parse(stdout) as {
    format?: { duration?: string; format_name?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
    }>;
  };

  const streams = data.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === "video");
  const audioStream = streams.find((s) => s.codec_type === "audio");

  return {
    duration: Number(data.format?.duration ?? 0) || 0,
    width: videoStream?.width ?? null,
    height: videoStream?.height ?? null,
    fps: parseFps(videoStream?.avg_frame_rate || videoStream?.r_frame_rate),
    format: data.format?.format_name?.split(",")[0] ?? "unknown",
    hasAudio: Boolean(audioStream),
    hasVideo: Boolean(videoStream),
  };
}
