"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { IndexEntry } from "../lib/data";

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
  const groups = useMemo(() => groupByCategory(entries, query), [entries, query]);
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by title or category"
        aria-label="Search problems"
        className="mb-6 w-full rounded border border-[var(--ctp-surface1)] bg-[var(--ctp-mantle)] px-3 py-2"
      />
      {groups.length === 0 ? (
        <p className="text-[var(--ctp-subtext)]">No problems match &ldquo;{query}&rdquo;.</p>
      ) : (
        groups.map(([category, items]) => (
          <section key={category} className="mb-6">
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-[var(--ctp-subtext)]">{category}</h2>
            <ul className="divide-y divide-[var(--ctp-surface0)] rounded border border-[var(--ctp-surface0)]">
              {items.map((e) => (
                <li key={e.id}>
                  <Link href={`/q/${e.id}/`} className="flex items-center justify-between px-3 py-2 hover:bg-[var(--ctp-surface0)]">
                    <span>{e.title}</span>
                    <span className="text-xs text-[var(--ctp-subtext)]">
                      {e.snippetCount} snippets · {e.conceptCount} concepts
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
