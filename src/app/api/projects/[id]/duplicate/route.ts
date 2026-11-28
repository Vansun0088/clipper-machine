import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const source = await prisma.project.findUnique({
    where: { id },
    include: {
      media: true,
      clips: true,
      subtitles: true,
      overlays: true,
    },
  });

  if (!source) {
    return NextResponse.json({ error: "Проект не найден" }, { status: 404 });
  }

  const copy = await prisma.project.create({
    data: {
      name: `${source.name} (копия)`,
      status: source.status,
      settings: source.settings,
    },
  });

  const mediaIdMap = new Map<string, string>();
  for (const m of source.media) {
    if (m.role === "export_video" || m.role === "export_audio") continue;
    const created = await prisma.media.create({
      data: {
        projectId: copy.id,
        role: m.role,
        type: m.type,
        sourceUrl: m.sourceUrl,
        storageKey: m.storageKey,
        duration: m.duration,
        width: m.width,
        height: m.height,
        fps: m.fps,
        format: m.format,
        fileSize: m.fileSize,
        status: m.status,
      },
    });
    mediaIdMap.set(m.id, created.id);
  }

  if (source.sourceMediaId && mediaIdMap.has(source.sourceMediaId)) {
    await prisma.project.update({
      where: { id: copy.id },
      data: { sourceMediaId: mediaIdMap.get(source.sourceMediaId) },
    });
  }

  for (const c of source.clips) {
    await prisma.clip.create({
      data: {
        projectId: copy.id,
        name: c.name,
        startTime: c.startTime,
        endTime: c.endTime,
        aspectRatio: c.aspectRatio,
        cropSettings: c.cropSettings,
        exportSettings: c.exportSettings,
      },
    });
  }

  for (const s of source.subtitles) {
    await prisma.subtitle.create({
      data: {
        projectId: copy.id,
        startTime: s.startTime,
        endTime: s.endTime,
        text: s.text,
        words: s.words,
        style: s.style,
      },
    });
  }

  for (const o of source.overlays) {
    await prisma.overlay.create({
      data: {
        projectId: copy.id,
        type: o.type,
        startTime: o.startTime,
        endTime: o.endTime,
        position: o.position,
        style: o.style,
        content: o.content,
        sourceMediaId: o.sourceMediaId
          ? mediaIdMap.get(o.sourceMediaId) ?? null
          : null,
      },
    });
  }

  return NextResponse.json({ project: copy }, { status: 201 });
}
