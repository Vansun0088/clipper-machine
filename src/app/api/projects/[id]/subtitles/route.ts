import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatSrt, formatVtt } from "@/lib/subtitles";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const url = new URL(req.url);
  const format = url.searchParams.get("format");

  const subtitles = await prisma.subtitle.findMany({
    where: { projectId: id },
    orderBy: { startTime: "asc" },
  });

  if (format === "srt") {
    return new NextResponse(formatSrt(subtitles), {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="subtitles_${id}.srt"`,
      },
    });
  }

  if (format === "vtt") {
    return new NextResponse(formatVtt(subtitles), {
      headers: {
        "Content-Type": "text/vtt; charset=utf-8",
        "Content-Disposition": `attachment; filename="subtitles_${id}.vtt"`,
      },
    });
  }

  return NextResponse.json({ subtitles });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    startTime?: number;
    endTime?: number;
    text?: string;
  };

  const subtitle = await prisma.subtitle.create({
    data: {
      projectId: id,
      startTime: body.startTime ?? 0,
      endTime: body.endTime ?? 2,
      text: body.text?.trim() || "New caption",
    },
  });

  return NextResponse.json({ subtitle }, { status: 201 });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  await prisma.subtitle.deleteMany({ where: { projectId: id } });
  return NextResponse.json({ ok: true });
}
