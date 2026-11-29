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
import { RecallStep } from "./RecallStep";
import { LearnStep } from "./LearnStep";
import { LessonPath, STEP_TITLES } from "./LessonPath";
import { SchemaStep } from "./SchemaStep";
import { DesignStep } from "./DesignStep";
import { TypeStep } from "./TypeStep";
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
  const [allTyped, setAllTyped] = useState(false);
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
    if (!q.done.includes(current)) {
      // Storage may be unavailable (markStepDone then sees empty progress), so also use the in-memory transition.
      const fin = res.questionFinished || (!wasFinished && isFinished(nq, steps));
      let total = addXp(XP_STEP);
      if (fin) total = addXp(XP_QUESTION);
      setXp(Math.max(total, xp + XP_STEP + (fin ? XP_QUESTION : 0)));
      setStreak(touchStreak(new Date()).count);
      burst("step");
      if (fin) {
        burst("question");
        setFinished(true);
      }
    }
    setCurrent(nextAfter(current));
  }

  function skip() {
    // Skip on a locked step resolves every unresolved step before it; the step in view stays and becomes available.
    const upTo = steps.indexOf(current);
    const toSkip = steps.slice(0, upTo).filter((s) => !q.done.includes(s) && !q.skipped.includes(s));
    for (const s of toSkip) skipStep(problem.id, s);
    setQ((p) => ({ ...p, skipped: [...p.skipped, ...toSkip.filter((s) => !p.skipped.includes(s) && !p.done.includes(s))] }));
  }

  const frameProps = {
    title: STEP_TITLES[current],
    onContinue:
      curState === "locked" || current === "recall" || (current === "type" && problem.snippets.length > 0 && !allTyped) ? undefined : complete,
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
          <TypeStep problem={problem} onComplete={complete} onAllTyped={() => setAllTyped(true)} />
        ) : current === "recall" ? (
          <RecallStep problem={problem} initialConceptId={initialConceptId} onComplete={curState === "locked" ? undefined : complete} />
        ) : current === "schema" && problem.design ? (
          <SchemaStep design={problem.design} />
        ) : current === "design" && problem.design ? (
          <DesignStep design={problem.design} />
        ) : null}
      </StepFrame>
    </div>
  );
}
