"use client";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../ui/Button";
import { prefersReducedMotion } from "../../lib/motion";

export type StepFrameProps = {
  title: string;
  /** 1-based position and total, shown as the "STEP 3 OF 5" eyebrow. */
  stepNumber?: number;
  stepCount?: number;
  onContinue?: () => void;
  onSkip?: () => void;
  continueLabel?: string;
  canContinue?: boolean;
  children?: ReactNode;
};

export function StepFrame({ title, stepNumber, stepCount, onContinue, onSkip, continueLabel = "Continue", canContinue = true, children }: StepFrameProps) {
  return (
    <section aria-label={title} className={`step-card ${prefersReducedMotion() ? "" : "step-enter"}`.trim()}>
      {stepNumber && stepCount ? <div className="eyebrow">Step {stepNumber} of {stepCount}</div> : null}
      <h2 className="step-title">{title}</h2>
      <div className="step-body">{children}</div>
      {onContinue || onSkip ? (
        <div className="step-foot">
          {onContinue ? (
            <Button size="lg" disabled={!canContinue} onClick={onContinue} className="w-full sm:w-auto">
              {continueLabel}
              <ArrowRight size={18} aria-hidden="true" />
            </Button>
          ) : null}
          {onSkip ? (
            <Button variant="ghost" onClick={onSkip}>
              Skip
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
