"use client";
import type { Problem } from "../../lib/data";

export function LearnStep({ problem }: { problem: Problem }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[var(--ctp-subtext)]">Requirements</h3>
        <ul className="space-y-2">
          {problem.requirements.map((r, i) => (
            <li key={i} className="flex items-start gap-3 rounded-xl border-2 border-[var(--ctp-surface1)] bg-[var(--ctp-surface0)] p-3">
              <span aria-hidden="true" className="font-extrabold text-[var(--pd-green)]">✓</span>
              <span>{r}</span>
            </li>
          ))}
        </ul>
      </div>
      {problem.notes ? (
        <div className="rounded-xl border-2 border-[var(--ctp-surface1)] p-3">
          <h3 className="mb-1 text-sm font-extrabold uppercase tracking-wide text-[var(--ctp-subtext)]">Notes</h3>
          <p className="whitespace-pre-wrap">{problem.notes}</p>
        </div>
      ) : null}
      {problem.tradeoffs.length > 0 ? (
        <div>
          <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[var(--ctp-subtext)]">Tradeoffs</h3>
          <ul className="list-disc space-y-1 pl-5">
            {problem.tradeoffs.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
