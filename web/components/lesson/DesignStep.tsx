"use client";
import type { Design } from "../../lib/data";
import { ArchitectureDiagram } from "./ArchitectureDiagram";
import { PatternCards } from "./PatternCards";

export function DesignStep({ design }: { design: Design }) {
  return (
    <div className="space-y-6">
      <p className="lede">{design.overview}</p>
      <ArchitectureDiagram architecture={design.architecture} />
      {design.patterns.length > 0 ? (
        <div>
          <h3 className="sec-label">Patterns</h3>
          <PatternCards patterns={design.patterns} />
        </div>
      ) : null}
    </div>
  );
}
