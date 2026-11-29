"use client";
import { useEffect, useRef, useState } from "react";
import type { Problem } from "../../lib/data";
import { readHistory } from "../../lib/storage";
import { ConceptPane } from "../ConceptPane";
import { ProgressBar } from "../ui/ProgressBar";
import { Button } from "../ui/Button";

export type RecallStepProps = {
  problem: Problem;
  initialConceptId?: string | null;
  /** Called once when the learner presses Continue. */
  onComplete?: () => void;
  /** Label of the step's Continue button; the button renders only when onComplete is given. */
  continueLabel?: string;
};

export function RecallStep({ problem, initialConceptId = null, onComplete, continueLabel = "Continue" }: RecallStepProps) {
  const ids = problem.concepts.map((c) => c.id);
  const total = ids.length;
  // Mirrored in state so marking works even when storage throws; history is read after mount to avoid hydration mismatch.
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set());
  const fired = useRef(false);

  useEffect(() => {
    const prior = readHistory().filter((h) => h.kind === "concept" && h.problemId === problem.id && (h.result === "recalled" || h.result === "revisit"));
    if (prior.length === 0) return;
    setMarked((m) => {
      const n = new Set(m);
      for (const h of prior) if (ids.includes(h.refId)) n.add(h.refId);
      return n;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem.id]);

  const count = ids.filter((id) => marked.has(id)).length;
  const done = total === 0 || count >= total;

  function finish() {
    if (fired.current) return;
    fired.current = true;
    onComplete?.();
  }

  return (
    <div>
      {total > 0 ? (
        <div className="mb-4">
          <p className="mb-1 text-sm font-bold" aria-live="polite">{count} / {total} marked</p>
          <ProgressBar value={count / total} label="Concepts marked" />
        </div>
      ) : null}
      <ConceptPane
        problem={problem}
        initialConceptId={initialConceptId}
        onMark={(id) => setMarked((m) => (m.has(id) ? m : new Set(m).add(id)))}
      />
      {onComplete ? (
        <div className="mt-5">
          <Button size="lg" disabled={!done} onClick={finish} className="w-full sm:w-auto">{continueLabel}</Button>
        </div>
      ) : null}
    </div>
  );
}
