import net from "node:net";

const ALLOWED_VIDEO_EXTENSIONS = new Set([
  ".mp4",
  ".mov",
  ".mkv",
  ".webm",
  ".avi",
  ".m4v",
]);

const ALLOWED_AUDIO_EXTENSIONS = new Set([
  ".mp3",
  ".wav",
  ".m4a",
  ".aac",
  ".ogg",
  ".flac",
]);

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024 * 1024; // 4 GB for local use

export function isAllowedMediaFilename(filename: string): {
  allowed: boolean;
  type: "video" | "audio" | null;
} {
  const lower = filename.toLowerCase();
  const dotIdx = lower.lastIndexOf(".");
  if (dotIdx === -1) return { allowed: false, type: null };
  const ext = lower.slice(dotIdx);
  if (ALLOWED_VIDEO_EXTENSIONS.has(ext)) return { allowed: true, type: "video" };
  if (ALLOWED_AUDIO_EXTENSIONS.has(ext)) return { allowed: true, type: "audio" };
  return { allowed: false, type: null };
}

function isPrivateOrLoopbackIp(host: string): boolean {
  const cleaned = host.replace(/^\[|\]$/g, "");
  if (cleaned === "localhost" || cleaned.endsWith(".localhost")) return true;
  if (!net.isIP(cleaned)) return false;

  if (net.isIPv4(cleaned)) {
    const parts = cleaned.split(".").map(Number);
    if (parts[0] === 127) return true; // 127.0.0.0/8
    if (parts[0] === 10) return true; // 10.0.0.0/8
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true; // 172.16.0.0/12
    if (parts[0] === 192 && parts[1] === 168) return true; // 192.168.0.0/16
    if (parts[0] === 169 && parts[1] === 254) return true; // 169.254.0.0/16
    if (parts[0] === 0) return true;
    return false;
  }

  // IPv6 loopback / link-local / unique local
  const lower = cleaned.toLowerCase();
  return (
    lower === "::1" ||
    lower === "::" ||
    lower.startsWith("fe80:") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd")
  );
}

export function validateExternalMediaUrl(rawUrl: string): {
  valid: boolean;
  url?: URL;
  error?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: "Некорректный формат URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { valid: false, error: "Поддерживаются только http:// и https:// ссылки" };
  }

  if (isPrivateOrLoopbackIp(parsed.hostname)) {
    return { valid: false, error: "Локальные и приватные адреса запрещены" };
  }

  return { valid: true, url: parsed };
}
