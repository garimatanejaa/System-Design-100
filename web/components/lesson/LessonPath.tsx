"use client";
import { BookOpen, Brain, Check, Code, Database, Lock, Network, type LucideIcon } from "lucide-react";
import type { StepId, StepState } from "../../lib/progress";

export const STEP_TITLES: Record<StepId, string> = {
  learn: "Learn",
  schema: "Schema",
  design: "Design",
  type: "Type it",
  recall: "Recall",
};

const ICONS: Record<StepId, LucideIcon> = { learn: BookOpen, schema: Database, design: Network, type: Code, recall: Brain };

export type LessonPathProps = {
  steps: StepId[];
  states: StepState[];
  current: StepId;
  onSelect: (s: StepId) => void;
};

/** The "Learning loop" stepper: icon circles joined by a connector line. */
export function LessonPath({ steps, states, current, onSelect }: LessonPathProps) {
  return (
    <nav aria-label="Lesson path">
      <ol className="path">
        {steps.map((s, i) => {
          const st = states[i];
          const isCur = s === current;
          const Icon = ICONS[s];
          return (
            <li key={s} className="path-item" data-state={st} data-current={isCur}>
              <button
                type="button"
                aria-label={`Step ${i + 1}: ${STEP_TITLES[s]}, ${st}`}
                aria-current={isCur ? "step" : undefined}
                onClick={() => onSelect(s)}
                className="path-node"
              >
                <span aria-hidden="true" className="path-circle">
                  {st === "done" ? <Check size={18} strokeWidth={2.5} /> : <Icon size={18} />}
                  {st === "locked" ? <span className="path-lock"><Lock size={9} strokeWidth={2.5} /></span> : null}
                </span>
                <span className="path-label">{STEP_TITLES[s]}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
