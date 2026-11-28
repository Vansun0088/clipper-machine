import { NextResponse } from "next/server";
import { ensureJobsRegistered } from "@/lib/jobs";
import { prisma } from "@/lib/prisma";
import { validateExternalMediaUrl } from "@/lib/security";
import { enqueueJob } from "@/lib/worker";

export type ImportQuality = "best" | "1080p" | "720p" | "480p" | "audio";

export async function POST(req: Request) {
  ensureJobsRegistered();

  const body = (await req.json().catch(() => ({}))) as {
    url?: string;
    projectId?: string;
    name?: string;
    quality?: ImportQuality;
  };

  if (!body.url) {
    return NextResponse.json({ error: "Укажите ссылку на видео" }, { status: 400 });
  }

  const validation = validateExternalMediaUrl(body.url);
  if (!validation.valid || !validation.url) {
    return NextResponse.json(
      { error: validation.error || "Некорректная ссылка" },
      { status: 400 }
    );
  }

  const quality: ImportQuality =
    body.quality &&
    ["best", "1080p", "720p", "480p", "audio"].includes(body.quality)
      ? body.quality
      : "best";

  let projectId = body.projectId || "";
  if (!projectId) {
    const project = await prisma.project.create({
      data: {
        name: body.name?.trim() || `Импорт (${validation.url.hostname})`,
        status: "processing",
      },
    });
    projectId = project.id;
  } else {
    await prisma.project.update({
      where: { id: projectId },
      data: { status: "processing" },
    });
  }

  const media = await prisma.media.create({
    data: {
      projectId,
      role: "source",
      type: quality === "audio" ? "audio" : "video",
      sourceUrl: validation.url.toString(),
      storageKey: "",
      status: "pending",
    },
  });

  await prisma.project.update({
    where: { id: projectId },
    data: { sourceMediaId: media.id },
  });

  const job = await enqueueJob({
    projectId,
    kind: "import_url",
    settings: {
      mediaId: media.id,
      url: validation.url.toString(),
      quality,
    },
  });

  return NextResponse.json({ projectId, mediaId: media.id, job }, { status: 201 });
}
