import fs from "node:fs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveStoragePath } from "@/lib/storage";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      media: { orderBy: { createdAt: "asc" } },
      clips: { orderBy: { createdAt: "asc" } },
      subtitles: { orderBy: { startTime: "asc" } },
      overlays: { orderBy: { createdAt: "asc" } },
      highlights: { orderBy: [{ score: "desc" }, { startTime: "asc" }] },
      exportJobs: { orderBy: { createdAt: "desc" }, take: 10 },
      children: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          status: true,
          settings: true,
          createdAt: true,
          media: {
            where: { role: { in: ["source", "proxy"] } },
            select: { id: true, role: true, status: true, duration: true, error: true },
          },
          exportJobs: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { id: true, kind: true, status: true, progress: true, error: true },
          },
        },
      },
      parent: {
        select: {
          id: true,
          name: true,
          children: {
            orderBy: { createdAt: "asc" },
            select: { id: true, name: true, status: true },
          },
        },
      },
    },
  });

  if (!project) {
    return NextResponse.json({ error: "Проект не найден" }, { status: 404 });
  }

  return NextResponse.json({ project });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    settings?: Record<string, unknown>;
  };

  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) {
    data.name = body.name.trim();
  }
  if (body.settings && typeof body.settings === "object") {
    data.settings = JSON.stringify(body.settings);
  }

  const project = await prisma.project.update({
    where: { id },
    data,
  });

  return NextResponse.json({ project });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  // Include child clip projects' files (they are cascade-deleted with the parent)
  const mediaList = await prisma.media.findMany({
    where: { OR: [{ projectId: id }, { project: { parentProjectId: id } }] },
  });

  await prisma.project.delete({ where: { id } });

  for (const m of mediaList) {
    if (!m.storageKey) continue;
    try {
      const fullPath = resolveStoragePath(m.storageKey);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    } catch {
      // Ignore missing or already deleted files
    }
  }

  return NextResponse.json({ ok: true });
}
