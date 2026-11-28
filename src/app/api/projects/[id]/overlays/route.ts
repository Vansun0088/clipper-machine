import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    type?: "text" | "facecam";
    startTime?: number;
    endTime?: number;
    content?: string;
    position?: Record<string, unknown>;
    style?: Record<string, unknown>;
    sourceMediaId?: string;
  };

  const overlay = await prisma.overlay.create({
    data: {
      projectId: id,
      type: body.type === "facecam" ? "facecam" : "text",
      startTime: body.startTime ?? 0,
      endTime: body.endTime ?? 10,
      content: body.content ?? "Заголовок",
      position: JSON.stringify(
        body.position ?? { x: 50, y: 20, scale: 1, rotation: 0 }
      ),
      style: JSON.stringify(
        body.style ?? {
          fontSize: 36,
          color: "#FFFFFF",
          bgColor: "#000000",
          bgOpacity: 0.6,
          bold: true,
        }
      ),
      sourceMediaId: body.sourceMediaId ?? null,
    },
  });

  return NextResponse.json({ overlay }, { status: 201 });
}
