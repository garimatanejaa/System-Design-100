"use client";
import Link from "next/link";
import { ArrowRight, Check, ChevronRight, Layers, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { IndexEntry } from "../lib/data";
import { questionHref } from "../lib/links";
import { isFinished, questionFraction, readProgress, stepsFor, type QuestionProgress } from "../lib/progress";
import { LearningLoop } from "./LearningLoop";
import { PracticePulse } from "./PracticePulse";
import { RecentPractice } from "./RecentPractice";
import { ProgressBar } from "./ui/ProgressBar";

export const TRACK_FILTERS = ["Infrastructure", "Communication", "Commerce", "Collaboration"] as const;
type Filter = "All" | (typeof TRACK_FILTERS)[number];

export function filterEntries(entries: IndexEntry[], query: string, filter: Filter): IndexEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((e) => {
    if (filter !== "All" && e.track !== filter) return false;
    if (!q) return true;
    return [e.title, e.category, e.tagline, e.track].some((f) => f?.toLowerCase().includes(q));
  });
}

export function ProblemList({ entries }: { entries: IndexEntry[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [progress, setProgress] = useState<Record<string, QuestionProgress>>({});
  useEffect(() => setProgress(readProgress()), []);
  const shown = useMemo(() => filterEntries(entries, query, filter), [entries, query, filter]);

  const stepsOf = (e: IndexEntry) => stepsFor({ design: e.hasDesign ? {} : undefined });
  const done = entries.filter((e) => isFinished(progress[e.id], stepsOf(e))).length;
  const next = entries.find((e) => !isFinished(progress[e.id], stepsOf(e))) ?? entries[0];
  const nextHref = next ? questionHref(next.id) : "/";

  return (
    <div className="home">
      <section className="hero">
        <div>
          <div className="eyebrow eyebrow-brand"><span className="eyebrow-dot" aria-hidden="true" />Your practice desk</div>
          <h1>
            Think in systems.<br />Build from first principles.
          </h1>
          <p>A focused trail through the decisions, data, and Java behind great system design.</p>
        </div>
        <Link href={nextHref} className="trail-card">
          <span className="trail-icon" aria-hidden="true"><Layers size={20} /></span>
          <span>
            <span className="trail-label">Your study trail</span>
            <span className="trail-count">{done} of {entries.length} complete</span>
          </span>
          <ChevronRight size={18} className="trail-chev" aria-hidden="true" />
        </Link>
      </section>

      <div className="home-grid">
        <div>
          <div className="lib-head">
            <div>
              <div className="eyebrow">The question library</div>
              <h2>Choose a system to study</h2>
            </div>
            <span className="lib-count">{entries.length} questions</span>
          </div>
          <div className="search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search systems or topics"
              aria-label="Search problems"
            />
          </div>
          <div className="chips" role="group" aria-label="Filter by track">
            {(["All", ...TRACK_FILTERS] as Filter[]).map((f) => (
              <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f}
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="lib-empty">
              No problems match {query.trim() ? <>&ldquo;{query}&rdquo;</> : "this filter"}.
            </p>
          ) : (
            <ul className="q-list">
              {shown.map((e) => {
                const steps = stepsOf(e);
                const q = progress[e.id];
                const frac = questionFraction(q, steps);
                const finished = isFinished(q, steps);
                const started = frac > 0 || (q?.skipped.length ?? 0) > 0;
                return (
                  <li key={e.id}>
                    <Link href={questionHref(e.id)} className="q-row">
                      <span className="sr-only">{Math.round(frac * 100)}% complete</span>
                      <span className="q-num" aria-hidden="true">{String(e.n).padStart(2, "0")}</span>
                      <span className="min-w-0">
                        <span className="q-title">
                          <span>{e.title}</span>
                          {e.track ? <span className={`tag tag-${e.track.toLowerCase()}`}>{e.track}</span> : null}
                          {finished ? (
                            <span role="img" aria-label="Finished" className="q-check anim-pop-in">
                              <Check size={12} strokeWidth={3} aria-hidden="true" />
                            </span>
                          ) : null}
                        </span>
                        {e.tagline ? <span className="q-tagline">{e.tagline}</span> : null}
                        <span className="q-meta">
                          {e.level ? <span>{e.level}</span> : null}
                          <span>{e.snippetCount} Java {e.snippetCount === 1 ? "snippet" : "snippets"}</span>
                          <span>{e.conceptCount} {e.conceptCount === 1 ? "concept" : "concepts"}</span>
                        </span>
                        <span className={`q-bar${frac === 0 ? " is-empty" : ""}`}>
                          <ProgressBar value={frac} label={`${e.title} progress`} />
                        </span>
                      </span>
                      <span className="q-go" aria-hidden="true">
                        {finished ? "Review" : started ? "Continue" : "View path"}
                        <ArrowRight size={14} />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <aside className="aside" aria-label="Progress and learning loop">
          <PracticePulse done={done} total={entries.length} href={nextHref} />
          <LearningLoop />
          <RecentPractice hideWhenEmpty limit={5} />
        </aside>
      </div>
    </div>
  );
}
