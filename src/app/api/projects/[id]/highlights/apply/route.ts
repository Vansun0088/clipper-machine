import { NextResponse } from "next/server";
import { ensureJobsRegistered } from "@/lib/jobs";
import { prisma } from "@/lib/prisma";
import { enqueueJob } from "@/lib/worker";

type Quality = "best" | "1080p" | "720p" | "480p" | "audio";

interface ApplyItem {
  highlightId: string;
  startTime?: number;
  endTime?: number;
}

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

/**
 * Creates one child project per selected highlight. Each child downloads ONLY
 * its own time range (the parent stream is never downloaded in full).
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  ensureJobsRegistered();
  const { id } = await context.params;

  const body = (await req.json().catch(() => ({}))) as {
    items?: ApplyItem[];
    highlightIds?: string[];
    quality?: Quality;
  };

  const items: ApplyItem[] = Array.isArray(body.items)
    ? body.items.filter((i) => i && typeof i.highlightId === "string")
    : Array.isArray(body.highlightIds)
      ? body.highlightIds.map((highlightId) => ({ highlightId }))
      : [];

  if (items.length === 0) {
    return NextResponse.json(
      { error: "Выберите хотя бы один момент" },
      { status: 400 }
    );
  }

  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      media: true,
      highlights: { where: { id: { in: items.map((i) => i.highlightId) } } },
    },
  });

  if (!project) {
    return NextResponse.json({ error: "Проект не найден" }, { status: 404 });
  }

  const ps = JSON.parse(project.settings || "{}") as { pendingUrl?: string };
  const localSource = project.media.find(
    (m) =>
      (m.id === project.sourceMediaId || m.role === "source") &&
      m.storageKey &&
      m.status === "ready"
  );
  const remoteUrl = ps.pendingUrl || localSource?.sourceUrl || null;

  if (!localSource && !remoteUrl) {
    return NextResponse.json(
      { error: "Нет ссылки или исходного файла для нарезки" },
      { status: 400 }
    );
  }

  const quality: Quality = body.quality || "1080p";
  const created: Array<{ id: string; name: string; status: string }> = [];

  for (const item of items) {
    const h = project.highlights.find((x) => x.id === item.highlightId);
    if (!h) continue;

    const start = Math.max(
      0,
      typeof item.startTime === "number" && Number.isFinite(item.startTime)
        ? item.startTime
        : h.startTime
    );
    let end =
      typeof item.endTime === "number" && Number.isFinite(item.endTime)
        ? item.endTime
        : h.endTime;
    if (end <= start + 1) end = start + Math.max(5, h.endTime - h.startTime);
    end = Math.min(end, start + 180); // hard cap 3 min per clip
    const len = Number((end - start).toFixed(2));

    const child = await prisma.project.create({
      data: {
        name: `${h.title.slice(0, 40)} [${fmtVodTs(start)}]`,
        status: "processing",
        parentProjectId: project.id,
        settings: JSON.stringify({
          highlightId: h.id,
          sourceUrl: remoteUrl,
          sourceStart: start,
          sourceEnd: end,
          score: h.score,
        }),
      },
    });

    const media = await prisma.media.create({
      data: {
        projectId: child.id,
        role: "source",
        type: quality === "audio" ? "audio" : "video",
        sourceUrl: remoteUrl,
        storageKey: "",
        status: "pending",
      },
    });

    const clip = await prisma.clip.create({
      data: {
        projectId: child.id,
        name: h.title.slice(0, 48) || "Клип",
        startTime: 0,
        endTime: len,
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

    await prisma.project.update({
      where: { id: child.id },
      data: { sourceMediaId: media.id },
    });

    if (localSource) {
      await enqueueJob({
        projectId: child.id,
        kind: "cut_local_segment",
        settings: {
          mediaId: media.id,
          sourceStorageKey: localSource.storageKey,
          start,
          end,
          clipId: clip.id,
        },
      });
    } else {
      await enqueueJob({
        projectId: child.id,
        kind: "import_segments",
        settings: {
          mediaId: media.id,
          url: remoteUrl,
          quality,
          segments: [
            {
              start,
              end,
              clips: [{ clipId: clip.id, relStart: 0, relEnd: len }],
            },
          ],
        },
      });
    }

    created.push({ id: child.id, name: child.name, status: child.status });
  }

  return NextResponse.json({ children: created }, { status: 201 });
}
