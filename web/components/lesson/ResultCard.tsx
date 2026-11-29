"use client";
import { ArrowRight } from "lucide-react";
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
  return (
    <div
      role="status"
      aria-label="Snippet result"
      className={`${prefersReducedMotion() ? "" : "anim-pop-in"} result-card mt-4`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="result-title">Snippet complete</p>
        {result.isNewBest ? <span className="new-best">New best</span> : null}
        <span className="pill pill-xp ml-auto" data-testid="res-xp">+{result.xp} XP</span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        <div className="stat-tile"><div className="stat-label">WPM</div><div className="stat-value stat-hero" data-testid="res-wpm">{result.wpm}</div></div>
        <div className="stat-tile"><div className="stat-label">ACCURACY</div><div className="stat-value" data-testid="res-acc">{result.accuracy}%</div></div>
        <div className="stat-tile"><div className="stat-label">TIME</div><div className="stat-value" data-testid="res-time">{formatTime(result.ms)}</div></div>
      </div>
      {best ? <p className="mt-3 text-sm text-[var(--muted)]">Best: {best.wpm} WPM at {best.accuracy}%</p> : null}
      <div className="mt-4 flex flex-wrap gap-3">
        <Button variant="secondary" onClick={onRetry}>Retry</Button>
        <Button onClick={onNext}>{nextLabel}<ArrowRight size={16} aria-hidden="true" /></Button>
      </div>
    </div>
  );
}
