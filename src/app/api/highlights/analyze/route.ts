import { NextResponse } from "next/server";
import { ensureJobsRegistered } from "@/lib/jobs";
import { prisma } from "@/lib/prisma";
import { validateExternalMediaUrl } from "@/lib/security";
import { enqueueJob } from "@/lib/worker";

export async function POST(req: Request) {
  ensureJobsRegistered();

  const body = (await req.json().catch(() => ({}))) as {
    url?: string;
    projectId?: string;
    sensitivity?: "low" | "medium" | "high";
  };

  let projectId = body.projectId || "";
  let validatedUrl: string | undefined;

  if (body.url?.trim()) {
    const check = validateExternalMediaUrl(body.url);
    if (!check.valid || !check.url) {
      return NextResponse.json(
        { error: check.error || "Некорректный URL" },
        { status: 400 }
      );
    }
    validatedUrl = check.url.toString();
  }

  if (!projectId) {
    if (!validatedUrl) {
      return NextResponse.json(
        { error: "Укажите ссылку на YouTube или Twitch VOD" },
        { status: 400 }
      );
    }
    const parsed = new URL(validatedUrl);
    const project = await prisma.project.create({
      data: {
        name: `Highlights (${parsed.hostname})`,
        status: "draft",
        settings: JSON.stringify({ pendingUrl: validatedUrl }),
      },
    });
    projectId = project.id;
  } else if (validatedUrl) {
    const existing = await prisma.project.findUnique({
      where: { id: projectId },
    });
    if (existing) {
      const prev = JSON.parse(existing.settings || "{}") as Record<string, unknown>;
      await prisma.project.update({
        where: { id: projectId },
        data: {
          settings: JSON.stringify({ ...prev, pendingUrl: validatedUrl }),
        },
      });
    }
  }

  const sensitivity =
    body.sensitivity && ["low", "medium", "high"].includes(body.sensitivity)
      ? body.sensitivity
      : "medium";

  const job = await enqueueJob({
    projectId,
    kind: "find_highlights",
    settings: {
      url: validatedUrl,
      sensitivity,
    },
  });

  return NextResponse.json({ projectId, job }, { status: 201 });
}
