"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { loadProblems } from "../lib/data";
import { clearHistory, readHistory, type HistoryEntry } from "../lib/storage";

const SHOWN = 10;

export function RecentPractice({ hideWhenEmpty = false }: { hideWhenEmpty?: boolean } = {}) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [titles, setTitles] = useState<Record<string, string>>({});

  useEffect(() => {
    setEntries(readHistory());
    let live = true;
    loadProblems()
      .then((ps) => live && setTitles(Object.fromEntries(ps.map((p) => [p.id, p.title]))))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const recent = [...entries].sort((a, b) => b.at - a.at).slice(0, SHOWN);

  if (hideWhenEmpty && recent.length === 0) return null;
  return (
    <section aria-label="Recent practice" className="mb-6">
      <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[var(--pd-blue-text)]">Recent practice</h2>
      {recent.length === 0 ? (
        <p className="text-sm text-[var(--ctp-subtext)]">Complete a function or check a concept to start your history.</p>
      ) : (
        <>
          <ul className="divide-y divide-[var(--ctp-surface0)] rounded-2xl border-2 border-[var(--ctp-surface0)] bg-[var(--pd-card)]">
            {recent.map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex items-center justify-between px-3 py-2 text-sm">
                <Link href={`/q/${e.problemId}/`} className="underline">{titles[e.problemId] ?? e.problemId}</Link>
                <span className="text-xs text-[var(--ctp-subtext)]">
                  {e.kind} · {e.refId} · {e.result} · {new Date(e.at).toLocaleDateString()}
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              clearHistory();
              setEntries(readHistory());
            }}
            className="mt-2 text-sm underline"
          >
            Clear history
          </button>
        </>
      )}
    </section>
  );
}
