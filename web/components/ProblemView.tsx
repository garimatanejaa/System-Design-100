"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { LessonView } from "./lesson/LessonView";
import { fetchIndex, fetchProblem } from "../lib/api";
import { isFixture, type Problem } from "../lib/data";

type State =
  | { status: "loading" }
  | { status: "error"; id: string }
  | { status: "ready"; id: string; problem: Problem | null; next: { id: string; title: string } | null };

export function NotFound() {
  return (
    <div className="lesson">
      <h1 className="mb-2 text-xl font-bold">Problem not found</h1>
      <p>
        <Link href="/" className="back-link">Back to all problems</Link>
      </p>
    </div>
  );
}

export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="lesson" role="alert">
      <h1 className="mb-2 text-xl font-bold">Could not load {what}</h1>
      <p className="mb-3 text-[var(--muted)]">The question service did not respond. Check your connection and try again.</p>
      <p className="flex items-center gap-4">
        <button type="button" className="chip" onClick={onRetry}>Retry</button>
        <Link href="/" className="back-link">Back to all problems</Link>
      </p>
    </div>
  );
}

export function LessonSkeleton() {
  return (
    <div className="lesson" aria-busy="true" aria-label="Loading problem">
      <div className="skeleton" style={{ height: 28, width: "55%" }} />
      <div className="skeleton" style={{ height: 14, width: "80%", marginTop: 16 }} />
      <div className="skeleton" style={{ height: 14, width: "70%", marginTop: 8 }} />
      <div className="skeleton" style={{ height: 220, marginTop: 24 }} />
    </div>
  );
}

/** Question page body. `id` is null when the `?id=` query parameter is missing. */
export function ProblemView({ id, conceptId }: { id: string | null; conceptId: string | null }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  useEffect(() => {
    if (!id) return;
    let live = true;
    setState({ status: "loading" });
    (async () => {
      try {
        const problem = await fetchProblem(id);
        // The ordered index drives "next question"; a failure there only hides the link.
        const next = problem
          ? await fetchIndex()
              .then((idx) => {
                const i = idx.findIndex((e) => e.id === id);
                const n = i >= 0 ? idx.slice(i + 1).find((e) => !isFixture(e)) : undefined;
                return n ? { id: n.id, title: n.title } : null;
              })
              .catch(() => null)
          : null;
        if (live) setState({ status: "ready", id, problem, next });
      } catch {
        if (live) setState({ status: "error", id });
      }
    })();
    return () => {
      live = false;
    };
  }, [id, attempt]);

  if (!id) return <NotFound />;
  // A result for a previous id must never render for the current one.
  if (state.status === "loading" || state.id !== id) return <LessonSkeleton />;
  if (state.status === "error") return <LoadError what="this problem" onRetry={retry} />;
  if (!state.problem) return <NotFound />;
  return (
    <LessonView
      key={`${id}:${conceptId ?? ""}`}
      problem={state.problem}
      next={state.next}
      initialStep={conceptId ? "recall" : undefined}
      initialConceptId={conceptId}
    />
  );
}
