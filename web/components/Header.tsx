"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { playbookUrl } from "../lib/site";
import { ThemePicker } from "./ThemePicker";

export function Header() {
  const [href, setHref] = useState(() => playbookUrl());
  useEffect(() => setHref(playbookUrl(window.location.hostname)), []);
  return (
    <header className="flex items-center justify-between gap-4 border-b-2 border-[var(--ctp-surface0)] bg-[var(--ctp-mantle)] px-5 py-3">
      <Link href="/" className="text-xl font-extrabold !text-[var(--pd-green-text)] no-underline">
        Practice
      </Link>
      <nav className="flex items-center gap-3">
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm">
          Study trail →
        </a>
        <ThemePicker />
      </nav>
    </header>
  );
}
