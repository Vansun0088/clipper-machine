import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ overlayId: string }> }
) {
  const { overlayId } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    startTime?: number;
    endTime?: number;
    content?: string;
    position?: Record<string, unknown>;
    style?: Record<string, unknown>;
  };

  const data: Record<string, unknown> = {};
  if (typeof body.startTime === "number") data.startTime = Math.max(0, body.startTime);
  if (typeof body.endTime === "number") data.endTime = Math.max(0, body.endTime);
  if (typeof body.content === "string") data.content = body.content;
  if (body.position) data.position = JSON.stringify(body.position);
  if (body.style) data.style = JSON.stringify(body.style);

  const overlay = await prisma.overlay.update({
    where: { id: overlayId },
    data,
  });

  return NextResponse.json({ overlay });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ overlayId: string }> }
) {
  const { overlayId } = await context.params;
  await prisma.overlay.delete({ where: { id: overlayId } });
  return NextResponse.json({ ok: true });
}
