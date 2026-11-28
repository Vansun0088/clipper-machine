import { NextResponse } from "next/server";
import { ensureJobsRegistered } from "@/lib/jobs";
import { prisma } from "@/lib/prisma";
import { enqueueJob } from "@/lib/worker";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  ensureJobsRegistered();
  const { id } = await context.params;

  const body = (await req.json().catch(() => ({}))) as {
    highlightIds?: string[];
    quality?: "best" | "1080p" | "720p" | "480p" | "audio";
  };

  const highlightIds = Array.isArray(body.highlightIds) ? body.highlightIds : [];
  if (highlightIds.length === 0) {
    return NextResponse.json(
      { error: "Выберите хотя бы один момент" },
      { status: 400 }
    );
  }

  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      media: true,
      highlights: {
        where: { id: { in: highlightIds } },
        orderBy: { startTime: "asc" },
      },
    },
  });

  if (!project) {
    return NextResponse.json({ error: "Проект не найден" }, { status: 404 });
  }

  const hasSource = project.media.some(
    (m) => m.role === "source" && m.storageKey
  );

  function fmtVodTs(sec: number): string {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
    }
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  let importJob = null;

  if (!hasSource) {
    const ps = JSON.parse(project.settings || "{}") as { pendingUrl?: string };
    const url = ps.pendingUrl;
    if (url) {
      const padSec = 8;
      // Merge overlapping padded segments so we download each range once
      const rawItems = project.highlights.map((h) => ({
        h,
        segStart: Math.max(0, Math.floor(h.startTime - padSec)),
        segEnd: Math.ceil(h.endTime + padSec),
      }));

      const mergedSegments: Array<{
        start: number;
        end: number;
        items: typeof rawItems;
      }> = [];

      for (const item of rawItems) {
        const last = mergedSegments[mergedSegments.length - 1];
        if (last && item.segStart <= last.end + 5) {
          last.end = Math.max(last.end, item.segEnd);
          last.items.push(item);
        } else {
          mergedSegments.push({
            start: item.segStart,
            end: item.segEnd,
            items: [item],
          });
        }
      }

      const createdClips = [];
      let reelOffset = 0;
      const segmentSpecs: Array<{
        start: number;
        end: number;
        clips: Array<{ clipId: string; relStart: number; relEnd: number }>;
      }> = [];

      for (let sIdx = 0; sIdx < mergedSegments.length; sIdx++) {
        const seg = mergedSegments[sIdx];
        const segClips: Array<{ clipId: string; relStart: number; relEnd: number }> = [];
        for (const { h } of seg.items) {
          const relStart = Math.max(0, h.startTime - seg.start);
          const relEnd = Math.max(relStart + 5, h.endTime - seg.start);
          const clip = await prisma.clip.create({
            data: {
              projectId: project.id,
              name: `${h.title.slice(0, 34)} [${fmtVodTs(h.startTime)}]`,
              startTime: Number((reelOffset + relStart).toFixed(2)),
              endTime: Number((reelOffset + relEnd).toFixed(2)),
              aspectRatio: "9:16",
              cropSettings: JSON.stringify({ x: 0, y: 0, scale: 1, anchor: "center" }),
              exportSettings: JSON.stringify({
                resolution: "1080p",
                fps: "source",
                quality: "high",
                includeSubtitles: true,
                includeOverlays: true,
              }),
            },
          });
          createdClips.push(clip);
          segClips.push({ clipId: clip.id, relStart, relEnd });
        }
        segmentSpecs.push({ start: seg.start, end: seg.end, clips: segClips });
        reelOffset += seg.end - seg.start;
      }

      const quality = body.quality || "720p";
      const media = await prisma.media.create({
        data: {
          projectId: project.id,
          role: "source",
          type: quality === "audio" ? "audio" : "video",
          sourceUrl: url,
          storageKey: "",
          status: "pending",
        },
      });
      await prisma.project.update({
        where: { id: project.id },
        data: { status: "processing", sourceMediaId: media.id },
      });
      importJob = await enqueueJob({
        projectId: project.id,
        kind: "import_segments",
        settings: {
          mediaId: media.id,
          url,
          quality,
          segments: segmentSpecs,
        },
      });

      return NextResponse.json({ clips: createdClips, importJob }, { status: 201 });
    }
  }

  const createdClips = [];
  for (let i = 0; i < project.highlights.length; i++) {
    const h = project.highlights[i];
    const clip = await prisma.clip.create({
      data: {
        projectId: project.id,
        name: `${h.title.slice(0, 34)} [${fmtVodTs(h.startTime)}]`,
        startTime: h.startTime,
        endTime: h.endTime,
        aspectRatio: "9:16",
        cropSettings: JSON.stringify({ x: 0, y: 0, scale: 1, anchor: "center" }),
        exportSettings: JSON.stringify({
          resolution: "1080p",
          fps: "source",
          quality: "high",
          includeSubtitles: true,
          includeOverlays: true,
        }),
      },
    });
    createdClips.push(clip);
  }

  return NextResponse.json({ clips: createdClips, importJob }, { status: 201 });
}
