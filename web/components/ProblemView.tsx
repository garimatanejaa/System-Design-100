"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LessonView } from "./lesson/LessonView";
import { isFixture, loadProblems, type Problem } from "../lib/data";

type State = { status: "loading" } | { status: "error" } | { status: "ready"; problem: Problem | null; next: { id: string; title: string } | null };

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

export function ProblemView({ id }: { id: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  // Deep link: /q/<id>/?c=<conceptId> opens the Recall step (read client-side; static export).
  const [conceptId, setConceptId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    setConceptId(new URLSearchParams(window.location.search).get("c"));
  }, [id]);

  useEffect(() => {
    let live = true;
    loadProblems()
      .then((ps) => {
        if (!live) return;
        const i = ps.findIndex((p) => p.id === id);
        // The fixture (n === 0) is never offered as a "next" question.
        const n = i >= 0 ? ps.slice(i + 1).find((p) => !isFixture(p)) : undefined;
        setState({ status: "ready", problem: i >= 0 ? ps[i] : null, next: n ? { id: n.id, title: n.title } : null });
      })
      .catch(() => live && setState({ status: "error" }));
    return () => {
      live = false;
    };
  }, [id]);

  if (state.status === "loading" || conceptId === undefined) return <p className="lesson text-[var(--muted)]">Loading…</p>;
  if (state.status === "error") return <p className="lesson">Could not load problem data. <Link href="/">Back home</Link></p>;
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
