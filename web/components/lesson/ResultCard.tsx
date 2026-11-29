"use client";
import { Button } from "../ui/Button";
import { prefersReducedMotion } from "../../lib/motion";
import type { Best } from "../../lib/stats";
import { formatTime } from "./StatsHud";

export type TypeResult = { wpm: number; accuracy: number; ms: number; isNewBest: boolean; xp: number };

export type ResultCardProps = {
  result: TypeResult;
  best?: Best | null;
  onNext: () => void;
  onRetry: () => void;
  nextLabel?: string;
};

export function ResultCard({ result, best, onNext, onRetry, nextLabel = "Next snippet" }: ResultCardProps) {
  const stat = "rounded-xl bg-[var(--ctp-mantle)] px-3 py-2 text-center";
  return (
    <div
      role="status"
      aria-label="Snippet result"
      className={`${prefersReducedMotion() ? "" : "anim-pop-in"} mt-3 rounded-2xl border-2 border-[var(--pd-green)] bg-[var(--pd-card)] p-4`}
    >
      <p className="text-lg font-extrabold text-[var(--ctp-text)]">
        Snippet complete!
        {result.isNewBest ? <span className="ml-2 rounded-full bg-[var(--pd-yellow)] px-2 py-0.5 text-xs text-[var(--pd-yellow-on)]">New best</span> : null}
      </p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className={stat}><div className="text-xs font-bold text-[var(--ctp-subtext)]">WPM</div><div className="text-xl font-extrabold" data-testid="res-wpm">{result.wpm}</div></div>
        <div className={stat}><div className="text-xs font-bold text-[var(--ctp-subtext)]">ACCURACY</div><div className="text-xl font-extrabold" data-testid="res-acc">{result.accuracy}%</div></div>
        <div className={stat}><div className="text-xs font-bold text-[var(--ctp-subtext)]">TIME</div><div className="text-xl font-extrabold" data-testid="res-time">{formatTime(result.ms)}</div></div>
      </div>
      <p className="mt-2 text-sm text-[var(--ctp-subtext)]">
        <span data-testid="res-xp">+{result.xp} XP</span>
        {best ? <span> · Best: {best.wpm} WPM at {best.accuracy}%</span> : null}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button variant="secondary" onClick={onRetry}>Retry</Button>
        <Button onClick={onNext}>{nextLabel}</Button>
      </div>
    </div>
  );
}
