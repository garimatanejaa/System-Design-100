"use client";
import { useState, type KeyboardEvent } from "react";
import type { DesignPattern } from "../../lib/data";
import "./design.css";

function Card({ p }: { p: DesignPattern }) {
  const [flipped, setFlipped] = useState(false);
  const toggle = () => setFlipped((f) => !f);
  // Enter toggles on keydown and suppresses the synthesized click so it never double-toggles.
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter") { e.preventDefault(); toggle(); }
  };
  return (
    <li className="flip-card" data-flipped={flipped}>
      <button
        type="button"
        aria-pressed={flipped}
        aria-label={`${p.name} pattern, ${p.kind}. ${flipped ? "Show front" : "Show why"}`}
        onClick={toggle}
        onKeyDown={onKeyDown}
        className="block w-full rounded-2xl text-left"
      >
        <span className="flip-inner">
          <span className="flip-face flex flex-col gap-2 rounded-2xl border-2 border-[var(--ctp-surface1)] bg-[var(--pd-card)] p-4" aria-hidden={flipped}>
            <span className="text-lg font-extrabold">{p.name}</span>
            <span className="w-fit rounded-full border-2 border-[var(--pd-blue-text)] px-2 text-xs font-extrabold uppercase text-[var(--pd-blue-text)]">{p.kind}</span>
            <span className="font-mono text-sm text-[var(--ctp-subtext)]">{p.where}</span>
          </span>
          <span className="flip-face flip-back flex flex-col gap-2 rounded-2xl border-2 border-[var(--pd-blue-text)] bg-[var(--pd-card)] p-4" aria-hidden={!flipped}>
            <span className="text-sm font-extrabold uppercase text-[var(--ctp-subtext)]">Why</span>
            <span>{flipped ? p.why : ""}</span>
            {p.alternative ? (
              <span className="text-sm"><strong className="text-[var(--pd-orange-text)]">Rejected: </strong>{flipped ? p.alternative : ""}</span>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  );
}

export function PatternCards({ patterns }: { patterns: DesignPattern[] }) {
  if (patterns.length === 0) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {patterns.map((p) => <Card key={p.name} p={p} />)}
    </ul>
  );
}
