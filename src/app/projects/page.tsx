"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Copy,
  Edit3,
  Film,
  Plus,
  Trash2,
  ExternalLink,
} from "lucide-react";
import { formatBytes, formatDuration, formatStatusLabel } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import AntPopconfirm from "@/components/AntPopconfirm";

interface ProjectRow {
  id: string;
  name: string;
  status: string;
  updatedAt: string;
  _count?: { children: number };
  media: Array<{
    duration: number | null;
    width: number | null;
    height: number | null;
    fileSize: number | null;
  }>;
}

export default function ProjectsPage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  async function load() {
    const res = await fetch("/api/projects");
    const data = await res.json();
    setProjects(data.projects || []);
    setLoading(false);
  }

  useEffect(() => {
    let active = true;
    fetch("/api/projects")
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setProjects(data.projects || []);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleRename(id: string) {
    if (!editName.trim()) {
      setEditingId(null);
      return;
    }
    await fetch(`/api/projects/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: editName.trim() }),
    });
    setEditingId(null);
    await load();
  }

  async function handleDuplicate(id: string) {
    const res = await fetch(`/api/projects/${id}/duplicate`, { method: "POST" });
    if (res.ok) {
      await load();
    }
  }

  async function handleDelete(id: string) {
    await fetch(`/api/projects/${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="max-w-6xl mx-auto w-full px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("projectsTitle")}</h1>
        <button
          type="button"
          onClick={() => router.push("/")}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-sm font-medium cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {t("createProject")}
        </button>
      </div>

      {loading ? (
        <div className="text-sm text-zinc-400">{t("loadingProjects")}</div>
      ) : projects.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-10 text-center text-sm text-zinc-400">
          {t("emptyProjectsList")}
        </div>
      ) : (
        <div className="rounded-xl border border-zinc-800 overflow-hidden bg-zinc-900/30">
          <table className="w-full text-sm text-left">
            <thead className="bg-zinc-900 text-zinc-400 text-xs uppercase border-b border-zinc-800">
              <tr>
                <th className="px-4 py-3">{t("colName")}</th>
                <th className="px-4 py-3">{t("colDuration")}</th>
                <th className="px-4 py-3">{t("colSize")}</th>
                <th className="px-4 py-3">{t("colStatus")}</th>
                <th className="px-4 py-3">{t("colUpdated")}</th>
                <th className="px-4 py-3 text-right">{t("colActions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {projects.map((p) => {
                const m = p.media?.[0];
                return (
                  <tr key={p.id} className="hover:bg-zinc-900/50">
                    <td className="px-4 py-3 font-medium">
                      {editingId === p.id ? (
                        <input
                          autoFocus
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onBlur={() => void handleRename(p.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleRename(p.id);
                            if (e.key === "Escape") setEditingId(null);
                          }}
                          className="bg-zinc-950 border border-violet-500 rounded px-2 py-1 text-sm w-full max-w-xs"
                        />
                      ) : (
                        <Link
                          href={`/projects/${p.id}`}
                          className="flex items-center gap-2 hover:text-violet-400"
                        >
                          <Film className="w-4 h-4 text-violet-400 shrink-0" />
                          <span>{p.name}</span>
                          {p._count && p._count.children > 0 && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300">
                              {p._count.children} {t("clipsBadge")}
                            </span>
                          )}
                        </Link>
                      )}
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {formatDuration(m?.duration)}
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {formatBytes(m?.fileSize, locale)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">
                        {formatStatusLabel(p.status, locale)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zinc-400 text-xs">
                      {new Date(p.updatedAt).toLocaleString(
                        locale === "ru" ? "ru-RU" : "en-US"
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          href={`/projects/${p.id}`}
                          title={t("actionOpen")}
                          className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </Link>
                        <button
                          type="button"
                          title={t("actionRename")}
                          onClick={() => {
                            setEditingId(p.id);
                            setEditName(p.name);
                          }}
                          className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title={t("actionDuplicate")}
                          onClick={() => void handleDuplicate(p.id)}
                          className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 cursor-pointer"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <AntPopconfirm
                          title={t("deleteConfirm")}
                          okText={t("deleteProject")}
                          cancelText={t("revertBtn")}
                          onConfirm={() => handleDelete(p.id)}
                        >
                          <button
                            type="button"
                            title={t("actionDelete")}
                            className="p-1.5 rounded hover:bg-red-600/20 text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </AntPopconfirm>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
