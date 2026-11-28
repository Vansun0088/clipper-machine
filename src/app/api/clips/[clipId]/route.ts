import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ clipId: string }> }
) {
  const { clipId } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    startTime?: number;
    endTime?: number;
    aspectRatio?: string;
    cropSettings?: Record<string, unknown>;
    exportSettings?: Record<string, unknown>;
  };

  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (typeof body.startTime === "number") data.startTime = Math.max(0, body.startTime);
  if (typeof body.endTime === "number") data.endTime = Math.max(0, body.endTime);
  if (typeof body.aspectRatio === "string") data.aspectRatio = body.aspectRatio;
  if (body.cropSettings) data.cropSettings = JSON.stringify(body.cropSettings);
  if (body.exportSettings) data.exportSettings = JSON.stringify(body.exportSettings);

  const clip = await prisma.clip.update({
    where: { id: clipId },
    data,
  });

  return NextResponse.json({ clip });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ clipId: string }> }
) {
  const { clipId } = await context.params;
  await prisma.clip.delete({ where: { id: clipId } });
  return NextResponse.json({ ok: true });
}
