import fs from "node:fs";
import { NextResponse } from "next/server";
import { ensureJobsRegistered } from "@/lib/jobs";
import { prisma } from "@/lib/prisma";
import { isAllowedMediaFilename, MAX_UPLOAD_BYTES } from "@/lib/security";
import { buildStorageKey, resolveStoragePath } from "@/lib/storage";
import { enqueueJob } from "@/lib/worker";

export async function POST(req: Request) {
  ensureJobsRegistered();

  const formData = await req.formData();
  const file = formData.get("file");
  const projectIdInput = formData.get("projectId");
  const roleInput = formData.get("role");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Файл не передан" }, { status: 400 });
  }

  const check = isAllowedMediaFilename(file.name);
  if (!check.allowed || !check.type) {
    return NextResponse.json(
      { error: "Неподдерживаемый формат файла. Используйте MP4, MOV, MKV, WebM, MP3, WAV, M4A." },
      { status: 400 }
    );
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "Файл превышает допустимый размер (4 ГБ)" },
      { status: 400 }
    );
  }

  let projectId = typeof projectIdInput === "string" ? projectIdInput : "";
  if (!projectId) {
    const project = await prisma.project.create({
      data: {
        name: file.name.replace(/\.[^.]+$/, "") || "Новый проект",
        status: "processing",
      },
    });
    projectId = project.id;
  } else {
    await prisma.project.update({
      where: { id: projectId },
      data: { status: "processing" },
    });
  }

  const role =
    roleInput === "facecam"
      ? "facecam"
      : roleInput === "custom_audio"
      ? "custom_audio"
      : "source";
  const media = await prisma.media.create({
    data: {
      projectId,
      role,
      type: check.type,
      storageKey: "",
      fileSize: file.size,
      status: "uploading",
    },
  });

  const storageKey = buildStorageKey(
    "uploads",
    `${projectId}_${media.id}_${file.name}`
  );
  const fullPath = resolveStoragePath(storageKey);

  const buffer = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(fullPath, buffer);

  await prisma.media.update({
    where: { id: media.id },
    data: { storageKey, status: "pending" },
  });

  if (role === "source") {
    await prisma.project.update({
      where: { id: projectId },
      data: { sourceMediaId: media.id },
    });
  }

  const job = await enqueueJob({
    projectId,
    kind: "prepare_media",
    settings: { mediaId: media.id },
  });

  return NextResponse.json({ projectId, mediaId: media.id, job }, { status: 201 });
}
