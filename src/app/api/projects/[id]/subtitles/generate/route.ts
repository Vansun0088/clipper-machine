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
    language?: string;
    model?: string;
    startTime?: number;
    endTime?: number;
  };

  const job = await enqueueJob({
    projectId: id,
    kind: "asr",
    settings: {
      language: body.language || "",
      model: body.model || "base",
      startTime: typeof body.startTime === "number" ? body.startTime : undefined,
      endTime: typeof body.endTime === "number" ? body.endTime : undefined,
    },
  });

  return NextResponse.json({ job }, { status: 201 });
}
