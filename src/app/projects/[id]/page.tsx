import { Suspense } from "react";
import EditorClient from "@/components/EditorClient";

async function ProjectEditorBody({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <EditorClient projectId={id} />;
}

export default function ProjectEditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center text-zinc-400 text-sm">
          Загрузка редактора...
        </div>
      }
    >
      <ProjectEditorBody params={params} />
    </Suspense>
  );
}
