"use client";
import Link from "next/link";
import { useState } from "react";
import type { Problem } from "../../lib/data";
import {
  XP_QUESTION, XP_STEP, addXp, isFinished, markStepDone, questionFraction, readProgress, readXp,
  readStreak, skipStep, stepState, touchStreak, stepsFor, type QuestionProgress, type StepId,
} from "../../lib/progress";
import { burst } from "../../lib/confetti";
import { Pill } from "../ui/Pill";
import { ProgressBar } from "../ui/ProgressBar";
import { TypingPane } from "../TypingPane";
import { ConceptPane } from "../ConceptPane";
import { LearnStep } from "./LearnStep";
import { LessonPath, STEP_TITLES } from "./LessonPath";
import { StepFrame } from "./StepFrame";

export type LessonViewProps = {
  problem: Problem;
  initialStep?: StepId;
  initialConceptId?: string | null;
  next?: { id: string; title: string } | null;
};

const empty = (): QuestionProgress => ({ done: [], skipped: [], snippets: [] });

export function LessonView({ problem, initialStep, initialConceptId = null, next = null }: LessonViewProps) {
  const steps = stepsFor(problem);
  // In-memory mirror of progress so the lesson works even when storage is unavailable.
  const [q, setQ] = useState<QuestionProgress>(() => readProgress()[problem.id] ?? empty());
  const [xp, setXp] = useState(() => readXp());
  const [streak, setStreak] = useState(() => readStreak().count);
  const [finished, setFinished] = useState(false);
  const firstOpen = steps.find((s) => stepState(q, s, steps) === "available") ?? steps[steps.length - 1];
  const [current, setCurrent] = useState<StepId>(initialStep && steps.includes(initialStep) ? initialStep : firstOpen);

  const states = steps.map((s) => stepState(q, s, steps));
  const curState = stepState(q, current, steps);
  const nextAfter = (s: StepId): StepId => steps[Math.min(steps.length - 1, steps.indexOf(s) + 1)];

  function complete() {
    const wasFinished = isFinished(q, steps);
    const nq: QuestionProgress = {
      ...q,
      done: q.done.includes(current) ? q.done : [...q.done, current],
      skipped: q.skipped.filter((s) => s !== current),
    };
    const res = markStepDone(problem.id, current, steps);
    setQ(nq);
    if (res.newlyDone || !q.done.includes(current)) {
      const fin = !wasFinished && isFinished(nq, steps);
      let total = addXp(XP_STEP);
      if (fin) total = addXp(XP_QUESTION);
      // addXp reads storage; fall back to in-memory math when storage is unavailable.
      setXp(Math.max(total, xp + XP_STEP + (fin ? XP_QUESTION : 0)));
      setStreak(touchStreak(new Date()).count);
      burst(fin ? "question" : "step");
      if (fin) setFinished(true);
    }
    setCurrent(nextAfter(current));
  }

  function skip() {
    // Skipping opens the next step: it resolves the earliest unresolved step up to the one in view.
    const blocker = steps.find((s) => stepState(q, s, steps) === "available") ?? current;
    skipStep(problem.id, blocker);
    setQ((p) => (p.skipped.includes(blocker) || p.done.includes(blocker) ? p : { ...p, skipped: [...p.skipped, blocker] }));
    setCurrent(nextAfter(blocker));
  }

  const frameProps = {
    title: STEP_TITLES[current],
    onContinue: complete,
    onSkip: curState === "locked" ? skip : undefined,
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/" aria-label="Back to all problems" className="text-sm">←</Link>
        <div className="min-w-[8rem] flex-1">
          <ProgressBar value={questionFraction(q, steps)} label="Question progress" />
        </div>
        <Pill tone="fire" icon="🔥" label={String(streak)} />
        <Pill tone="xp" label={`${xp} XP`} />
      </div>
      <h1 className="mt-3 text-2xl font-extrabold">{problem.title}</h1>
      <p className="text-sm text-[var(--ctp-subtext)]">{problem.category}</p>

      {finished ? (
        <div role="status" className="anim-pop-in my-4 rounded-2xl border-2 border-[var(--pd-green)] p-4">
          <p className="text-lg font-extrabold">Question complete! +{XP_QUESTION} XP</p>
          <p className="mt-2 flex flex-wrap gap-4">
            <Link href="/">All problems</Link>
            {next ? <Link href={`/q/${next.id}/`}>Next: {next.title}</Link> : null}
          </p>
        </div>
      ) : null}

      <LessonPath steps={steps} states={states} current={current} onSelect={setCurrent} />

      <StepFrame key={current} {...frameProps}>
        {current === "learn" ? (
          <LearnStep problem={problem} />
        ) : current === "type" ? (
          <TypingPane problem={problem} />
        ) : current === "recall" ? (
          <ConceptPane problem={problem} initialConceptId={initialConceptId} />
        ) : (
          <p>Coming in the next task</p>
        )}
      </StepFrame>
    </div>
  );
}
