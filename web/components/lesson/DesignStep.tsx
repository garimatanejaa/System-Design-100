"use client";
import type { Design } from "../../lib/data";
import { ArchitectureDiagram } from "./ArchitectureDiagram";
import { PatternCards } from "./PatternCards";

export function DesignStep({ design }: { design: Design }) {
  return (
    <div className="space-y-5">
      <p>{design.overview}</p>
      <ArchitectureDiagram architecture={design.architecture} />
      {design.patterns.length > 0 ? (
        <div>
          <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[var(--ctp-subtext)]">Patterns</h3>
          <PatternCards patterns={design.patterns} />
        </div>
      ) : null}
    </div>
  );
}
