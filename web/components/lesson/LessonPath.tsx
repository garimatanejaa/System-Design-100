"use client";
import type { StepId, StepState } from "../../lib/progress";

export const STEP_TITLES: Record<StepId, string> = {
  learn: "Learn",
  schema: "Schema",
  design: "Design",
  type: "Type",
  recall: "Recall",
};

const GLYPH: Record<StepState, string> = { done: "✓", skipped: "–", locked: "🔒", available: "" };

export type LessonPathProps = {
  steps: StepId[];
  states: StepState[];
  current: StepId;
  onSelect: (s: StepId) => void;
};

export function LessonPath({ steps, states, current, onSelect }: LessonPathProps) {
  return (
    <nav aria-label="Lesson path" className="my-4 flex items-center justify-between gap-1">
      {steps.map((s, i) => {
        const st = states[i];
        const isCur = s === current;
        const tone =
          st === "done"
            ? "bg-[var(--pd-green)] text-[var(--pd-on-accent)]"
            : st === "skipped"
              ? "border-2 border-dashed border-[var(--ctp-subtext)] text-[var(--ctp-subtext)]"
              : st === "locked"
                ? "bg-[var(--ctp-surface0)] text-[var(--ctp-subtext)]"
                : "bg-[var(--pd-blue)] text-[var(--pd-on-accent)]";
        return (
          <div key={s} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <button
              type="button"
              aria-label={`Step ${i + 1}: ${STEP_TITLES[s]}, ${st}`}
              aria-current={isCur ? "step" : undefined}
              onClick={() => onSelect(s)}
              className={`flex h-11 w-11 items-center justify-center rounded-full text-base font-extrabold ${tone} ${isCur ? "outline outline-4 outline-offset-2 outline-[var(--pd-blue)]" : ""}`}
            >
              <span aria-hidden="true">{GLYPH[st] || i + 1}</span>
            </button>
            <span className="truncate text-xs text-[var(--ctp-subtext)]">{STEP_TITLES[s]}</span>
          </div>
        );
      })}
    </nav>
  );
}
