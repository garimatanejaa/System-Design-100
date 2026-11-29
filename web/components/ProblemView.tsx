"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { TypingPane } from "./TypingPane";
import { ConceptPane } from "./ConceptPane";
import { loadProblems, type Problem } from "../lib/data";

type State = { status: "loading" } | { status: "error" } | { status: "ready"; problem: Problem | null };

export function NotFound() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="mb-2 text-xl font-semibold">Problem not found</h1>
      <p>
        <Link href="/">Back to all problems</Link>
      </p>
    </div>
  );
}

export function ProblemView({ id }: { id: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [tab, setTab] = useState<"typing" | "concepts">("typing");
  const [conceptId, setConceptId] = useState<string | null>(null);

  // Deep link: /q/<id>/?c=<conceptId> opens the Concepts tab (read client-side; static export).
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("c");
    if (c) {
      setConceptId(c);
      setTab("concepts");
    }
  }, [id]);

  useEffect(() => {
    let live = true;
    loadProblems()
      .then((ps) => live && setState({ status: "ready", problem: ps.find((p) => p.id === id) ?? null }))
      .catch(() => live && setState({ status: "error" }));
    return () => {
      live = false;
    };
  }, [id]);

  if (state.status === "loading") return <p className="px-4 py-6">Loading…</p>;
  if (state.status === "error") return <p className="px-4 py-6">Could not load problem data. <Link href="/">Back home</Link></p>;
  if (!state.problem) return <NotFound />;
  const p = state.problem;
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <Link href="/" className="text-sm">← All problems</Link>
      <h1 className="mt-2 text-2xl font-semibold">{p.title}</h1>
      <p className="mb-4 text-sm text-[var(--ctp-subtext)]">{p.category}</p>
      <div role="tablist" className="mb-4 flex gap-2">
        {(["typing", "concepts"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`rounded px-3 py-1 text-sm ${tab === t ? "bg-[var(--ctp-surface1)]" : "bg-[var(--ctp-surface0)]"}`}
          >
            {t === "typing" ? "Typing" : "Concepts"}
          </button>
        ))}
      </div>
      {tab === "typing" ? (
        <TypingPane problem={p} />
      ) : (
        <ConceptPane problem={p} initialConceptId={conceptId} />
      )}
    </div>
  );
}
