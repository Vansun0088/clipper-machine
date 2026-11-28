import { NextResponse } from "next/server";
import { cancelJob } from "@/lib/worker";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  await cancelJob(id);
  return NextResponse.json({ ok: true });
}
