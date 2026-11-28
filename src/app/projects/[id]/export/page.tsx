import { Suspense } from "react";
import ExportClient from "@/components/ExportClient";

async function ExportBody({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ clipId?: string }>;
}) {
  const { id } = await params;
  const { clipId } = await searchParams;
  return <ExportClient projectId={id} clipId={clipId} />;
}

export default function ProjectExportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ clipId?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center text-zinc-400 text-sm">
          Загрузка экспорта...
        </div>
      }
    >
      <ExportBody params={params} searchParams={searchParams} />
    </Suspense>
  );
}
