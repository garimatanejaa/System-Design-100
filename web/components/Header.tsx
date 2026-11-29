"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { playbookUrl } from "../lib/site";
import { readStreak, readXp } from "../lib/progress";
import { ThemePicker } from "./ThemePicker";
import { Pill } from "./ui/Pill";

export function Header() {
  const [href, setHref] = useState(() => playbookUrl());
  const [xp, setXp] = useState(0);
  const [streak, setStreak] = useState(0);
  useEffect(() => setHref(playbookUrl(window.location.hostname)), []);
  useEffect(() => {
    setXp(readXp());
    setStreak(readStreak().count);
  }, []);
  return (
    <header className="flex items-center justify-between gap-4 flex-wrap border-b-2 border-[var(--ctp-surface0)] bg-[var(--ctp-mantle)] px-4 py-3">
      <Link href="/" className="text-xl font-extrabold !text-[var(--pd-green-text)] no-underline">
        Practice
      </Link>
      <nav className="flex flex-wrap items-center gap-2">
        <Pill tone="fire" icon="🔥" label={String(streak)} />
        <Pill tone="xp" icon="⭐" label={String(xp)} />
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm">
          Study trail →
        </a>
        <ThemePicker />
      </nav>
    </header>
  );
}
