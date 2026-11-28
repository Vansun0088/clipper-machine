import { NextResponse } from "next/server";
import { checkBinary, checkYtDlp } from "@/lib/ffmpeg";
import { prisma } from "@/lib/prisma";
import { ensureStorageDirs, getStorageRoot } from "@/lib/storage";

export async function GET() {
  ensureStorageDirs();

  let dbOk = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbOk = true;
  } catch {
    dbOk = false;
  }

  const [ffmpegOk, ffprobeOk, ytDlpOk] = await Promise.all([
    checkBinary("ffmpeg"),
    checkBinary("ffprobe"),
    checkYtDlp(),
  ]);

  return NextResponse.json({
    ok: dbOk && ffmpegOk && ffprobeOk,
    db: dbOk,
    storageRoot: getStorageRoot(),
    tools: {
      ffmpeg: ffmpegOk,
      ffprobe: ffprobeOk,
      ytDlp: ytDlpOk,
    },
  });
}
