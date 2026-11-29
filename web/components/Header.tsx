"use client";
import Link from "next/link";
import { Network, Sparkles, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { playbookUrl } from "../lib/site";
import { readStreak, readXp } from "../lib/progress";
import { ThemePicker } from "./ThemePicker";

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
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Network size={20} strokeWidth={2} />
          </span>
          <span>
            <span className="brand-name">Archetype</span>
            <span className="brand-sub">System design practice</span>
          </span>
        </Link>
        <nav className="site-nav" aria-label="Main">
          <Link href="/" className="nav-pill" aria-current="page">Library</Link>
          <a href={href} target="_blank" rel="noopener noreferrer" className="nav-pill">Study trail</a>
        </nav>
        <div className="header-right">
          <span className="stat-pill stat-pill-xp">
            <Sparkles size={15} aria-hidden="true" />
            <span>{xp} XP</span>
          </span>
          <span className="stat-pill stat-pill-fire">
            <Zap size={15} aria-hidden="true" />
            <span>{streak}<span className="stat-pill-label"> day streak</span></span>
          </span>
          <ThemePicker />
        </div>
      </div>
    </header>
  );
}
