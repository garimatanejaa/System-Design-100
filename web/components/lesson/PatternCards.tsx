"use client";
import { useId, useState, type KeyboardEvent } from "react";
import type { DesignPattern } from "../../lib/data";
import "./design.css";

function Card({ p, id }: { p: DesignPattern; id: string }) {
  const [flipped, setFlipped] = useState(false);
  const toggle = () => setFlipped((f) => !f);
  // Enter and Space toggle on keydown and suppress the synthesized click so it never double-toggles.
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
  };
  const regionId = `${id}-back`;
  return (
    <li className="flip-card" data-flipped={flipped}>
      <div className="flip-inner">
        <button
          type="button"
          aria-expanded={flipped}
          aria-controls={regionId}
          onClick={toggle}
          onKeyDown={onKeyDown}
          inert={flipped}
          className="flip-face flex flex-col gap-2 rounded-2xl border-2 border-[var(--ctp-surface1)] bg-[var(--pd-card)] p-4 text-left"
        >
          <span className="text-lg font-extrabold">{p.name}</span>
          <span className="w-fit rounded-full border-2 border-[var(--pd-blue-text)] px-2 text-xs font-extrabold uppercase text-[var(--pd-blue-text)]">{p.kind}</span>
          <span className="font-mono text-sm text-[var(--ctp-subtext)]">{p.where}</span>
        </button>
        <div
          id={regionId}
          role="region"
          aria-label={`${p.name} details`}
          aria-hidden={!flipped}
          inert={!flipped}
          className="flip-face flip-back flex flex-col gap-2 rounded-2xl border-2 border-[var(--pd-blue-text)] bg-[var(--pd-card)] p-4"
        >
          <span className="text-sm font-extrabold uppercase text-[var(--ctp-subtext)]">Why</span>
          <span>{p.why}</span>
          {p.alternative ? (
            <span className="text-sm"><strong className="text-[var(--pd-orange-text)]">Rejected: </strong>{p.alternative}</span>
          ) : null}
          <button type="button" onClick={toggle} className="mt-1 w-fit rounded-lg border-2 border-[var(--ctp-surface1)] px-3 py-1 text-sm font-bold">
            Back to {p.name}
          </button>
        </div>
      </div>
    </li>
  );
}

export function PatternCards({ patterns }: { patterns: DesignPattern[] }) {
  const base = useId();
  if (patterns.length === 0) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {patterns.map((p, i) => <Card key={p.name} p={p} id={`${base}-${i}`} />)}
    </ul>
  );
}
