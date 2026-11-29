"use client";
import { useEffect, useState } from "react";
import { accuracy, elapsedMs, wpm, type Run } from "../../lib/stats";

export function formatTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 60))}:${p(s % 60)}`;
}

export type StatsHudProps = {
  run: Run;
  /** Clock source; defaults to Date.now. */
  now?: () => number;
  /** Known number of correct characters (final result). Defaults to keystrokes minus errors. */
  correctChars?: number;
};

export function StatsHud({ run, now = Date.now, correctChars }: StatsHudProps) {
  const active = run.startedAt !== null && run.stoppedAt === null;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setTick((t) => t + 1), 200);
    return () => clearInterval(id);
  }, [active]);

  const ms = elapsedMs(run, now());
  const chars = correctChars ?? Math.max(0, run.keystrokes - run.errors);
  const tile = "flex-1 rounded-2xl border-2 border-[var(--ctp-surface1)] bg-[var(--pd-card)] px-3 py-2 text-center";
  const label = "text-xs font-extrabold tracking-wide text-[var(--ctp-subtext)]";
  const val = "text-xl font-extrabold text-[var(--ctp-text)] tabular-nums";
  return (
    <div className="mb-3 flex gap-2" data-testid="stats-hud">
      <div className={tile}><div className={label}>TIME</div><div className={val} data-testid="hud-time">{formatTime(ms)}</div></div>
      <div className={tile}><div className={label}>WPM</div><div className={val} data-testid="hud-wpm">{wpm(chars, ms)}</div></div>
      <div className={tile}><div className={label}>ACCURACY</div><div className={val} data-testid="hud-acc">{accuracy(run)}%</div></div>
    </div>
  );
}
