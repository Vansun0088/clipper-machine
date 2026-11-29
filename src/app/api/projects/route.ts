import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const projects = await prisma.project.findMany({
    where: { parentProjectId: null },
    orderBy: { updatedAt: "desc" },
    include: {
      _count: { select: { children: true } },
      media: {
        where: { role: { in: ["source", "proxy"] } },
        orderBy: { createdAt: "asc" },
      },
      exportJobs: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  return NextResponse.json({ projects });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { name?: string };
  const name = body.name?.trim() || `Проект ${new Date().toLocaleString("ru-RU")}`;

  const project = await prisma.project.create({
    data: {
      name,
      status: "draft",
    },
  });

  return NextResponse.json({ project }, { status: 201 });
}
