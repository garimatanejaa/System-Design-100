"use client";
import { Check } from "lucide-react";
import type { Problem } from "../../lib/data";

export function LearnStep({ problem }: { problem: Problem }) {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="sec-label">Requirements</h3>
        <ul className="space-y-2">
          {problem.requirements.map((r, i) => (
            <li key={i} className="req-row">
              <span aria-hidden="true" className="req-check"><Check size={14} strokeWidth={3} /></span>
              <span>{r}</span>
            </li>
          ))}
        </ul>
      </div>
      {problem.notes ? (
        <div className="note-card">
          <h3 className="sec-label">Notes</h3>
          <p className="whitespace-pre-wrap">{problem.notes}</p>
        </div>
      ) : null}
      {problem.tradeoffs.length > 0 ? (
        <div>
          <h3 className="sec-label">Tradeoffs</h3>
          <ul className="space-y-2">
            {problem.tradeoffs.map((t, i) => (
              <li key={i} className="tradeoff-row">
                <span aria-hidden="true" className="tradeoff-dot" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
