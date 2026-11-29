"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { loadIndex } from "../lib/data";
import { questionHref } from "../lib/links";
import { clearHistory, readHistory, type HistoryEntry } from "../lib/storage";

const SHOWN = 10;

export function RecentPractice({ hideWhenEmpty = false, limit = SHOWN }: { hideWhenEmpty?: boolean; limit?: number } = {}) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [titles, setTitles] = useState<Record<string, string>>({});

  useEffect(() => {
    setEntries(readHistory());
    let live = true;
    loadIndex()
      .then((ps) => live && setTitles(Object.fromEntries(ps.map((p) => [p.id, p.title]))))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const recent = [...entries].sort((a, b) => b.at - a.at).slice(0, limit);

  if (hideWhenEmpty && recent.length === 0) return null;
  return (
    <section aria-label="Recent practice" className="recent">
      <h2 className="eyebrow">Recent practice</h2>
      {recent.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">Complete a function or check a concept to start your history.</p>
      ) : (
        <>
          <ul className="recent-list">
            {recent.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                <Link href={questionHref(e.problemId)}>{titles[e.problemId] ?? e.problemId}</Link>
                <span className="recent-meta">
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
            className="recent-clear"
          >
            Clear history
          </button>
        </>
      )}
    </section>
  );
}
