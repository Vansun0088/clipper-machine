import fs from "node:fs";
import path from "node:path";

export type StorageBucket = "uploads" | "proxies" | "exports" | "temp";

const STORAGE_ROOT = path.resolve(
  /*turbopackIgnore: true*/ process.cwd(),
  process.env.STORAGE_DIR || "./storage"
);

export function getStorageRoot(): string {
  return STORAGE_ROOT;
}

export function ensureStorageDirs(): void {
  const buckets: StorageBucket[] = ["uploads", "proxies", "exports", "temp"];
  if (!fs.existsSync(STORAGE_ROOT)) {
    fs.mkdirSync(STORAGE_ROOT, { recursive: true });
  }
  for (const bucket of buckets) {
    const dir = path.join(/*turbopackIgnore: true*/ STORAGE_ROOT, bucket);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

/**
 * Resolve a storageKey (e.g. "uploads/abc.mp4") safely inside STORAGE_ROOT.
 * Throws if path escapes STORAGE_ROOT.
 */
export function resolveStoragePath(storageKey: string): string {
  ensureStorageDirs();
  const normalized = path.normalize(storageKey).replace(/^([/\\])+/, "");
  const resolved = path.resolve(/*turbopackIgnore: true*/ STORAGE_ROOT, normalized);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep) && resolved !== STORAGE_ROOT) {
    throw new Error("Invalid storage key: path traversal detected");
  }
  return resolved;
}

export function buildStorageKey(bucket: StorageBucket, filename: string): string {
  const safeName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_");
  return `${bucket}/${safeName}`;
}
