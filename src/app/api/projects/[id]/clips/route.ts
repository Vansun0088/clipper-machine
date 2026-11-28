import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    startTime?: number;
    endTime?: number;
    aspectRatio?: string;
  };

  const count = await prisma.clip.count({ where: { projectId: id } });
  const clip = await prisma.clip.create({
    data: {
      projectId: id,
      name: body.name?.trim() || `Клип ${count + 1}`,
      startTime: body.startTime ?? 0,
      endTime: body.endTime ?? 0,
      aspectRatio: body.aspectRatio || "9:16",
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

  return NextResponse.json({ clip }, { status: 201 });
}
