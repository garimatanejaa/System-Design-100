"use client";
import { useEffect, useRef, useState } from "react";
import type { Problem } from "../../lib/data";
import { TypingPane } from "../TypingPane";
import { accuracy, typedChars, elapsedMs, getBest, newRun, recordKeystroke, saveBest, stopRun, wpm, type Best, type Run } from "../../lib/stats";
import { addXp, markSnippetTyped, readProgress, touchStreak, xpForSnippet } from "../../lib/progress";
import { burst } from "../../lib/confetti";
import { StatsHud } from "./StatsHud";
import { ResultCard, type TypeResult } from "./ResultCard";

export function TypeStep({ problem, onComplete, onAllTyped }: { problem: Problem; onComplete?: () => void; onAllTyped?: () => void }) {
  const snippets = problem.snippets;
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [run, setRun] = useState<Run>(newRun);
  const runRef = useRef<Run>(run);
  const [result, setResult] = useState<(TypeResult & { best: Best | null }) | null>(null);
  // In-memory mirror of typed snippet ids so the step works even when storage throws.
  const [typed, setTyped] = useState<string[]>(() => {
    const saved = readProgress()[problem.id]?.snippets ?? [];
    return saved.filter((id) => snippets.some((s) => s.id === id));
  });
  const typedRef = useRef(typed);
  const completedRef = useRef(false);

  const allTypedNow = snippets.length > 0 && snippets.every((s) => typed.includes(s.id));
  const allTypedCb = useRef(onAllTyped);
  allTypedCb.current = onAllTyped;
  useEffect(() => {
    if (allTypedNow) allTypedCb.current?.();
  }, [allTypedNow]);

  if (snippets.length === 0) return <p>No Java snippets for this question yet.</p>;
  const i = Math.min(index, snippets.length - 1);
  const snippet = snippets[i];

  function reset() {
    const r = newRun();
    runRef.current = r;
    setRun(r);
    setResult(null);
  }
  function go(n: number) {
    reset();
    setIndex(n);
    setAttempt((a) => a + 1);
  }
  function retry() {
    reset();
    setAttempt((a) => a + 1);
  }

  function handleKeystroke(correct: boolean) {
    if (runRef.current.stoppedAt !== null) return;
    runRef.current = recordKeystroke(runRef.current, correct, Date.now());
    setRun(runRef.current);
  }

  function handleComplete() {
    const stopped = stopRun(runRef.current, Date.now());
    runRef.current = stopped;
    setRun(stopped);
    const ms = elapsedMs(stopped, Date.now());
    const w = wpm(typedChars(snippet.code), ms);
    const acc = accuracy(stopped);
    const key = `${problem.id}:${snippet.id}`;
    const isNewBest = saveBest(key, { wpm: w, accuracy: acc });
    const stored = markSnippetTyped(problem.id, snippet.id);
    const first = stored && !typedRef.current.includes(snippet.id);
    let xp = 0;
    if (first) {
      xp = xpForSnippet(acc, isNewBest);
      addXp(xp);
      touchStreak(new Date());
      burst("snippet");
      typedRef.current = [...typedRef.current, snippet.id];
      setTyped(typedRef.current);
    }
    setResult({ wpm: w, accuracy: acc, ms, isNewBest, xp, best: getBest(key) ?? { wpm: w, accuracy: acc } });
  }

  const allTyped = snippets.every((s) => typed.includes(s.id));

  function next() {
    if (allTyped) {
      if (!completedRef.current) {
        completedRef.current = true;
        onComplete?.();
      }
      return;
    }
    const n = snippets.findIndex((s, k) => k > i && !typed.includes(s.id));
    go(n >= 0 ? n : snippets.findIndex((s) => !typed.includes(s.id)));
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Snippets">
        {snippets.map((s, k) => {
          const done = typed.includes(s.id);
          return (
            <button
              key={s.id}
              type="button"
              aria-label={`Snippet ${k + 1}: ${s.label}${done ? " (typed)" : ""}`}
              aria-current={k === i ? "true" : undefined}
              onClick={() => k !== i && go(k)}
              className={`h-9 min-w-9 rounded-full border-2 px-2 text-sm font-extrabold focus-visible:outline-[3px] focus-visible:outline-[var(--pd-yellow)] ${
                done ? "border-[var(--pd-green)] bg-[var(--pd-green)] text-[var(--pd-on-accent)]" : "border-[var(--ctp-surface1)] bg-[var(--ctp-surface0)] text-[var(--ctp-text)]"
              } ${k === i ? "ring-2 ring-[var(--pd-blue)]" : ""}`}
            >
              {k + 1}
            </button>
          );
        })}
      </div>
      <StatsHud run={run} correctChars={result ? typedChars(snippet.code) : undefined} />
      <TypingPane
        key={`${snippet.id}:${attempt}`}
        problem={problem}
        snippetIndex={i}
        hideNav
        onKeystroke={handleKeystroke}
        onComplete={handleComplete}
        onRestart={reset}
      />
      {result ? (
        <ResultCard
          result={result}
          best={result.best}
          onRetry={retry}
          onNext={next}
          nextLabel={allTyped ? "Continue" : "Next snippet"}
        />
      ) : null}
    </div>
  );
}
