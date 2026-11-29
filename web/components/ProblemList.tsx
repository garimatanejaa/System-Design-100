"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { IndexEntry } from "../lib/data";
import { isFinished, questionFraction, readProgress, stepsFor, type QuestionProgress } from "../lib/progress";
import { RecentPractice } from "./RecentPractice";
import { ProgressBar } from "./ui/ProgressBar";

export function groupByCategory(entries: IndexEntry[], query: string): [string, IndexEntry[]][] {
  const q = query.trim().toLowerCase();
  const groups = new Map<string, IndexEntry[]>();
  for (const e of entries) {
    if (q && !e.title.toLowerCase().includes(q) && !e.category.toLowerCase().includes(q)) continue;
    const list = groups.get(e.category) ?? [];
    list.push(e);
    groups.set(e.category, list);
  }
  return [...groups.entries()];
}

export function ProblemList({ entries }: { entries: IndexEntry[] }) {
  const [query, setQuery] = useState("");
  const [progress, setProgress] = useState<Record<string, QuestionProgress>>({});
  useEffect(() => setProgress(readProgress()), []);
  const groups = useMemo(() => groupByCategory(entries, query), [entries, query]);
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <h1 className="mb-1 text-2xl font-extrabold">Ready to practice?</h1>
      <p className="mb-5 text-[var(--ctp-subtext)]">Pick a question, learn it step by step, and type it from memory.</p>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by title or category"
        aria-label="Search problems"
        className="mb-6 w-full rounded-2xl border-2 border-[var(--ctp-surface1)] bg-[var(--pd-card)] px-4 py-3 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[var(--pd-yellow)]"
      />
      <div className="mb-6 empty:hidden">
        <RecentPractice hideWhenEmpty />
      </div>
      {groups.length === 0 ? (
        <p className="text-[var(--ctp-subtext)]">No problems match &ldquo;{query}&rdquo;.</p>
      ) : (
        groups.map(([category, items]) => (
          <section key={category} className="mb-6">
            <h2 className="mb-3 text-sm font-extrabold uppercase tracking-wide text-[var(--pd-blue-text)]">{category}</h2>
            <ul className="grid gap-3">
              {items.map((e) => {
                const steps = stepsFor({ design: e.hasDesign ? {} : undefined });
                const q = progress[e.id];
                const frac = questionFraction(q, steps);
                const finished = isFinished(q, steps);
                const started = frac > 0 || (q?.skipped.length ?? 0) > 0;
                return (
                  <li key={e.id}>
                    <Link href={`/q/${e.id}/`} className="q-card">
                      <span className="sr-only">{Math.round(frac * 100)}% complete</span>
                      <span className="q-badge" aria-hidden="true">{e.n}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 font-extrabold">
                          <span>{e.title}</span>
                          {finished ? (
                            <span role="img" aria-label="Finished" className="q-check anim-pop-in">✓</span>
                          ) : null}
                        </span>
                        <span className="block text-xs text-[var(--ctp-subtext)]">
                          {e.snippetCount} snippets · {e.conceptCount} concepts
                        </span>
                        <span className="mt-2 block">
                          <ProgressBar value={frac} label={`${e.title} progress`} />
                        </span>
                      </span>
                      <span className={`btn btn-md ${finished ? "btn-ghost" : "btn-primary"}`} aria-hidden="true">
                        {finished ? "Review" : started ? "Continue" : "Start"}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
