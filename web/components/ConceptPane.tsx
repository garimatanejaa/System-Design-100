"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { loadProblems, type Problem } from "../lib/data";
import { questionHref } from "../lib/links";
import { addHistory } from "../lib/storage";
import { Button } from "./ui/Button";

export type MarkResult = "recalled" | "revisit";

type Concept = Problem["concepts"][number];

/** Classify a readFirst target. Only in-site paths and http(s) URLs are linkable. */
export function safeLink(href: string): { kind: "internal" | "external"; href: string } | null {
  const h = href.trim();
  if (h.startsWith("/") && !h.startsWith("//") && !h.includes("\\")) return { kind: "internal", href: h };
  try {
    const u = new URL(h);
    if (u.protocol === "http:" || u.protocol === "https:") return { kind: "external", href: u.href };
  } catch {
    /* not an absolute URL */
  }
  return null;
}

function ReadFirst({ href }: { href: string }) {
  const l = safeLink(href);
  if (!l) return null;
  const cls = "text-sm font-semibold underline underline-offset-4";
  return l.kind === "internal" ? (
    <Link href={l.href} className={cls}>Read first →</Link>
  ) : (
    <a href={l.href} target="_blank" rel="noopener noreferrer" className={cls}>Read first →</a>
  );
}

function Browse({ current, onSelect }: { current: Problem; onSelect: (conceptId: string) => void }) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState<Problem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const q = query.trim().toLowerCase();

  useEffect(() => {
    if (!q || all || failed) return;
    let live = true;
    loadProblems().then((ps) => live && setAll(ps)).catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [q, all, failed]);

  const results = useMemo(() => {
    if (!q || !all) return [];
    return all.flatMap((p) =>
      p.concepts
        .filter((c) => c.title.toLowerCase().includes(q) || c.question.toLowerCase().includes(q))
        .map((c) => ({ p, c })),
    );
  }, [q, all]);

  return (
    <section className="mt-8 border-t border-[var(--line)] pt-5">
      <input
        type="search"
        aria-label="Browse concepts"
        placeholder="Browse concepts across all problems"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="browse-input"
      />
      {q && failed && <p className="mt-2 text-sm">Could not load concepts.</p>}
      {q && !failed && all && results.length === 0 && <p className="mt-2 text-sm">No concepts match.</p>}
      <ul className="mt-2 space-y-1">
        {results.map(({ p, c }) => (
          <li key={`${p.id}/${c.id}`} className="text-sm">
            {p.id === current.id ? (
              <button type="button" className="underline" onClick={() => onSelect(c.id)}>{c.title}</button>
            ) : (
              <Link href={questionHref(p.id, c.id)} className="underline">{c.title}</Link>
            )}
            <span className="ml-2 text-xs text-[var(--muted)]">{p.title}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Card({ problem, concept, onMark }: { problem: Problem; concept: Concept; onMark?: (conceptId: string, result: MarkResult) => void }) {
  const [revealed, setRevealed] = useState(false);
  const [recorded, setRecorded] = useState<string | null>(null);
  const record = (result: MarkResult) => {
    addHistory({ at: Date.now(), kind: "concept", problemId: problem.id, refId: concept.id, result });
    setRecorded(result);
    onMark?.(concept.id, result);
  };
  return (
    <article className="concept-card">
      <p className="eyebrow">{problem.category}</p>
      <h2 className="mt-2 text-lg font-bold">{concept.title}</h2>
      <p className="mt-2 whitespace-pre-wrap">{concept.question}</p>
      {concept.readFirst && <div className="mt-2"><ReadFirst href={concept.readFirst} /></div>}
      {concept.notes && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm">Notes</summary>
          <p className="mt-1 whitespace-pre-wrap text-sm">{concept.notes}</p>
        </details>
      )}
      <div className="mt-4">
        {!revealed ? (
          <button type="button" onClick={() => setRevealed(true)} className="btn btn-secondary btn-md">
            Reveal reference
          </button>
        ) : (
          <>
            <div className="reference-box">{concept.reference}</div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button onClick={() => record("recalled")} className={recorded === "recalled" ? "anim-pop-in" : ""}>Recalled</Button>
              <Button variant="secondary" onClick={() => record("revisit")} className={recorded === "revisit" ? "anim-pop-in" : ""}>Revisit</Button>
              {recorded && <span role="status" className="text-sm text-[var(--muted)]">Marked {recorded}</span>}
            </div>
          </>
        )}
      </div>
    </article>
  );
}

export function ConceptPane({
  problem, initialConceptId, conceptId, onMark,
}: {
  problem: Problem;
  initialConceptId?: string | null;
  /** When set, selects this concept (initial value; unknown ids fall back to the first). */
  conceptId?: string | null;
  onMark?: (conceptId: string, result: MarkResult) => void;
}) {
  const list = problem.concepts;
  const start = Math.max(0, list.findIndex((c) => c.id === (conceptId ?? initialConceptId)));
  const [index, setIndex] = useState(start);
  const total = list.length;
  const concept = list[index];

  return (
    <div>
      {total === 0 ? (
        <p className="text-[var(--muted)]">No concept questions for this question yet.</p>
      ) : (
        <>
          <Card key={concept.id} problem={problem} concept={concept} onMark={onMark} />
          <div className="mt-5 flex items-center gap-3">
            <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)} className="btn btn-secondary btn-sm">Prev</button>
            <span className="text-sm text-[var(--muted)]">Question {index + 1} / {total}</span>
            <button type="button" disabled={index >= total - 1} onClick={() => setIndex(index + 1)} className="btn btn-secondary btn-sm">Next</button>
          </div>
        </>
      )}
      <Browse current={problem} onSelect={(id) => setIndex(Math.max(0, list.findIndex((c) => c.id === id)))} />
    </div>
  );
}
