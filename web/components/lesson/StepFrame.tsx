"use client";
import type { ReactNode } from "react";
import { Button } from "../ui/Button";
import { prefersReducedMotion } from "../../lib/motion";

export type StepFrameProps = {
  title: string;
  onContinue?: () => void;
  onSkip?: () => void;
  continueLabel?: string;
  canContinue?: boolean;
  children?: ReactNode;
};

export function StepFrame({ title, onContinue, onSkip, continueLabel = "Continue", canContinue = true, children }: StepFrameProps) {
  return (
    <section aria-label={title} className={prefersReducedMotion() ? "" : "anim-pop-in"}>
      <h2 className="mb-3 text-lg font-extrabold">{title}</h2>
      <div className="mb-4">{children}</div>
      <div className="flex flex-wrap items-center gap-3">
        {onContinue ? (
          <Button size="lg" disabled={!canContinue} onClick={onContinue} className="w-full sm:w-auto">
            {continueLabel}
          </Button>
        ) : null}
        {onSkip ? (
          <Button variant="ghost" onClick={onSkip}>
            Skip
          </Button>
        ) : null}
      </div>
    </section>
  );
}
