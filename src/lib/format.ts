import type { Locale } from "./i18n";

export function formatDuration(seconds?: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatBytes(
  bytes?: number | null,
  locale: Locale = "en"
): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return "—";
  const units = locale === "ru" ? ["Б", "КБ", "МБ", "ГБ"] : ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatStatusLabel(
  status: string,
  locale: Locale = "en"
): string {
  const ruMap: Record<string, string> = {
    draft: "Черновик",
    pending: "Ожидание",
    uploading: "Загрузка",
    processing: "Обработка",
    queued: "В очереди",
    running: "Выполняется",
    ready: "Готово",
    completed: "Готово",
    error: "Ошибка",
    failed: "Ошибка",
    cancelled: "Отменено",
  };
  const enMap: Record<string, string> = {
    draft: "Draft",
    pending: "Pending",
    uploading: "Uploading",
    processing: "Processing",
    queued: "Queued",
    running: "Running",
    ready: "Ready",
    completed: "Completed",
    error: "Error",
    failed: "Failed",
    cancelled: "Cancelled",
  };
  const map = locale === "ru" ? ruMap : enMap;
  return map[status] || status;
}
