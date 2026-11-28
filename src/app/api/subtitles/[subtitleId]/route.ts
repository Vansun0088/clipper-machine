import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ subtitleId: string }> }
) {
  const { subtitleId } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    startTime?: number;
    endTime?: number;
    text?: string;
    style?: Record<string, unknown>;
  };

  const data: Record<string, unknown> = {};
  if (typeof body.startTime === "number") data.startTime = Math.max(0, body.startTime);
  if (typeof body.endTime === "number") data.endTime = Math.max(0, body.endTime);
  if (typeof body.text === "string") data.text = body.text;
  if (body.style) data.style = JSON.stringify(body.style);

  const subtitle = await prisma.subtitle.update({
    where: { id: subtitleId },
    data,
  });

  return NextResponse.json({ subtitle });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ subtitleId: string }> }
) {
  const { subtitleId } = await context.params;
  await prisma.subtitle.delete({ where: { id: subtitleId } });
  return NextResponse.json({ ok: true });
}
