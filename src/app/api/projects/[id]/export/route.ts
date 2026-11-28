import { NextResponse } from "next/server";
import { ensureJobsRegistered } from "@/lib/jobs";
import { enqueueJob } from "@/lib/worker";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  ensureJobsRegistered();
  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    kind?: "video" | "audio";
    clipId?: string;
    settings?: Record<string, unknown>;
  };

  const kind = body.kind === "audio" ? "audio" : "video";
  const job = await enqueueJob({
    projectId: id,
    clipId: body.clipId,
    kind,
    settings: body.settings ?? {},
  });

  return NextResponse.json({ job }, { status: 201 });
}
