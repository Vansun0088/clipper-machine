import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveStoragePath } from "@/lib/storage";

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".mkv": "video/x-matroska",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
  };
  return map[ext] || "application/octet-stream";
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const url = new URL(req.url);
  const download = url.searchParams.get("download") === "1";

  const media = await prisma.media.findUnique({
    where: { id },
    include: { project: true },
  });
  if (!media || !media.storageKey) {
    return NextResponse.json({ error: "Медиа не найдено" }, { status: 404 });
  }

  const filePath = resolveStoragePath(media.storageKey);
  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: "Файл отсутствует на диске" }, { status: 404 });
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const contentType = getMimeType(filePath);
  const range = req.headers.get("range");

  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
  };

  if (download) {
    const ext = path.extname(filePath);
    const baseTitle = (media.project?.name || "clipper-export")
      .replace(/[<>:"/\\|?*]+/g, "_")
      .trim();
    const asciiFallback = baseTitle.replace(/[^\x20-\x7E]/g, "_") || "export";
    headers["Content-Disposition"] = `attachment; filename="${asciiFallback}${ext}"; filename*=UTF-8''${encodeURIComponent(baseTitle + ext)}`;
  }

  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
      if (start >= fileSize || start > end) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${fileSize}` },
        });
      }

      const chunkSize = end - start + 1;
      const stream = fs.createReadStream(filePath, { start, end });
      const webStream = new ReadableStream({
        start(controller) {
          stream.on("data", (chunk) => controller.enqueue(chunk));
          stream.on("end", () => controller.close());
          stream.on("error", (err) => controller.error(err));
        },
        cancel() {
          stream.destroy();
        },
      });

      return new NextResponse(webStream, {
        status: 206,
        headers: {
          ...headers,
          "Content-Range": `bytes ${start}-${end}/${fileSize}`,
          "Content-Length": String(chunkSize),
        },
      });
    }
  }

  const stream = fs.createReadStream(filePath);
  const webStream = new ReadableStream({
    start(controller) {
      stream.on("data", (chunk) => controller.enqueue(chunk));
      stream.on("end", () => controller.close());
      stream.on("error", (err) => controller.error(err));
    },
    cancel() {
      stream.destroy();
    },
  });

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      ...headers,
      "Content-Length": String(fileSize),
    },
  });
}
