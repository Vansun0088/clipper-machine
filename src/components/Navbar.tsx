"use client";

import Link from "next/link";
import { Scissors } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function Navbar() {
  const { locale, setLocale, t } = useI18n();

  return (
    <header className="border-b border-zinc-800 bg-zinc-950/90 backdrop-blur sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between">
        <Link
          href="/"
          className="flex items-center gap-2 font-semibold text-zinc-100 hover:text-white"
        >
          <Scissors className="w-5 h-5 text-violet-400" />
          <span>Clipper Machine</span>
        </Link>
        <nav className="flex items-center gap-4 text-sm">
          <Link
            href="/"
            className="text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            {t("navHome")}
          </Link>
          <Link
            href="/projects"
            className="text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            {t("navProjects")}
          </Link>
          <button
            type="button"
            onClick={() => setLocale(locale === "en" ? "ru" : "en")}
            className="px-2 py-1 rounded border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-mono text-zinc-300 cursor-pointer"
          >
            {locale.toUpperCase()}
          </button>
        </nav>
      </div>
    </header>
  );
}
