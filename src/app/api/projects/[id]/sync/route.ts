import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

interface SyncClipPayload {
  id: string;
  startTime: number;
  endTime: number;
  aspectRatio: string;
  cropSettings: Record<string, unknown>;
}

interface SyncSubtitlePayload {
  id?: string;
  startTime: number;
  endTime: number;
  text: string;
  words?: string;
  style?: string;
}

interface SyncOverlayPayload {
  id?: string;
  type: string;
  startTime: number;
  endTime: number;
  position: string;
  style: string;
  content: string;
  sourceMediaId?: string | null;
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json()) as {
    name?: string;
    settings?: Record<string, unknown>;
    clip?: SyncClipPayload;
    subtitles?: SyncSubtitlePayload[];
    overlays?: SyncOverlayPayload[];
  };

  await prisma.$transaction(async (tx) => {
    const projData: Record<string, unknown> = {};
    if (typeof body.name === "string" && body.name.trim()) {
      projData.name = body.name.trim();
    }
    if (body.settings && typeof body.settings === "object") {
      projData.settings = JSON.stringify(body.settings);
    }
    if (Object.keys(projData).length > 0) {
      await tx.project.update({ where: { id }, data: projData });
    }

    if (body.clip?.id) {
      await tx.clip.update({
        where: { id: body.clip.id },
        data: {
          startTime: Math.max(0, body.clip.startTime),
          endTime: Math.max(0, body.clip.endTime),
          aspectRatio: body.clip.aspectRatio,
          cropSettings: JSON.stringify(body.clip.cropSettings ?? {}),
        },
      });
    }

    if (Array.isArray(body.subtitles)) {
      await tx.subtitle.deleteMany({ where: { projectId: id } });
      for (const s of body.subtitles) {
        await tx.subtitle.create({
          data: {
            projectId: id,
            startTime: Math.max(0, s.startTime),
            endTime: Math.max(0, s.endTime),
            text: s.text,
            words: s.words || "[]",
            style: s.style || "{}",
          },
        });
      }
    }

    if (Array.isArray(body.overlays)) {
      await tx.overlay.deleteMany({ where: { projectId: id } });
      for (const o of body.overlays) {
        await tx.overlay.create({
          data: {
            projectId: id,
            type: o.type,
            startTime: Math.max(0, o.startTime),
            endTime: Math.max(0, o.endTime),
            position: o.position || "{}",
            style: o.style || "{}",
            content: o.content || "",
            sourceMediaId: o.sourceMediaId ?? null,
          },
        });
      }
    }
  });

  return NextResponse.json({ ok: true });
}
