"use client";
import { useId, useMemo, useState } from "react";
import type { Design, NodeKind } from "../../lib/data";
import { layoutArchitecture, routeBetween } from "../../lib/architecture";
import { prefersReducedMotion } from "../../lib/motion";
import { Button } from "../ui/Button";
import "./design.css";

const KIND_COLOR: Record<NodeKind, string> = {
  client: "var(--pd-blue-text)",
  service: "var(--pd-green-text)",
  store: "var(--pd-orange-text)",
  cache: "var(--pd-yellow-text)",
  queue: "var(--ctp-blue)",
  external: "var(--ctp-subtext)",
};

export function ArchitectureDiagram({ architecture }: { architecture: Design["architecture"] }) {
  const { nodes, edges, flows } = architecture;
  const layout = useMemo(() => layoutArchitecture(nodes, edges), [nodes, edges]);
  const [flowIdx, setFlowIdx] = useState<number | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const reduced = prefersReducedMotion();
  const uid = useId();
  const titleId = `${uid}-title`, descId = `${uid}-desc`, arrowId = `${uid}-arrow`;

  const flow = flowIdx === null ? null : flows[flowIdx];
  const step = flow ? flow.steps[Math.min(stepIdx, flow.steps.length - 1)] : null;
  const declared = step ? layout.edges.find((e) => e.from === step.from && e.to === step.to) : undefined;
  // A flow step may traverse a direction with no declared edge; draw it as an extra dashed, highlighted path.
  const extra = step && !declared ? routeBetween(layout, step.from, step.to) : null;
  const activeD = declared?.d ?? extra?.d ?? null;
  const isActive = (from: string, to: string) => !!step && step.from === from && step.to === to;

  const pick = (i: number) => { setFlowIdx(i); setStepIdx(0); };

  return (
    <div className="space-y-3">
      <div className="arch-scroll rounded-2xl border-2 border-[var(--ctp-surface1)] bg-[var(--pd-card)] p-2">
        <svg
          className="arch-svg"
          role="img"
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={{ width: "100%", maxWidth: layout.width, minWidth: Math.round(layout.width * 0.8), height: "auto" }}
          aria-labelledby={`${titleId} ${descId}`}
        >
          <title id={titleId}>Architecture diagram</title>
          <desc id={descId}>
            {nodes.length} components. {edges.map((e) => `${e.from} to ${e.to}${e.label ? ` (${e.label})` : ""}`).join("; ")}.
          </desc>
          <defs>
            <marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" className="arch-arrow" />
            </marker>
          </defs>
          {layout.edges.map((e) => (
            <path key={`p${e.index}`} className="arch-edge" data-active-edge={isActive(e.from, e.to)} markerEnd={`url(#${arrowId})`} d={e.d} />
          ))}
          {extra ? <path className="arch-edge" data-active-edge="true" markerEnd={`url(#${arrowId})`} strokeDasharray="6 4" d={extra.d} /> : null}
          {layout.edges.map((e) =>
            e.pill ? (
              <g key={`l${e.index}`} className="arch-pill">
                <title>{e.pill.full}</title>
                <rect x={e.pill.x} y={e.pill.y} width={e.pill.w} height={e.pill.h} rx={e.pill.h / 2} />
                <text className="arch-edge-label" x={e.pill.x + e.pill.w / 2} y={e.pill.y + e.pill.h / 2} textAnchor="middle" dominantBaseline="central">{e.pill.text}</text>
              </g>
            ) : null,
          )}
          {nodes.map((n) => {
            const p = layout.positions[n.id], size = layout.sizes[n.id];
            if (!p) return null;
            return (
              <g key={n.id} role="group" aria-label={`${n.label}, ${n.kind}${n.note ? `: ${n.note}` : ""}`}>
                {n.note ? <title>{n.note}</title> : null}
                <rect className="arch-node" x={p.x} y={p.y} width={size.w} height={size.h} rx={12} fill="var(--ctp-mantle)" stroke={KIND_COLOR[n.kind]} strokeWidth={3} />
                <text className="arch-node-label" x={p.x + size.w / 2} y={p.y + 22} textAnchor="middle">{n.label}</text>
                <text className="arch-kind-label" x={p.x + size.w / 2} y={p.y + 40} textAnchor="middle">{n.kind}</text>
              </g>
            );
          })}
          {activeD && !reduced ? (
            <circle key={`${flowIdx}-${stepIdx}`} className="flow-dot" r={7} cx={0} cy={0}>
              <animateMotion dur="1.1s" repeatCount="indefinite" path={activeD} />
              <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.9;1" dur="1.1s" repeatCount="indefinite" />
            </circle>
          ) : null}
        </svg>
      </div>

      {flows.length > 0 ? (
        <div className="space-y-3">
          <div role="group" aria-label="Request flows" className="flex flex-wrap gap-2">
            {flows.map((f, i) => (
              <Button key={f.name} variant={flowIdx === i ? "primary" : "secondary"} aria-pressed={flowIdx === i} onClick={() => pick(i)}>
                {f.name}
              </Button>
            ))}
          </div>
          {flow && step ? (
            reduced ? (
              <ol className="list-decimal space-y-1 pl-6">
                {flow.steps.map((s, i) => (
                  <li key={i} aria-current={i === stepIdx ? "step" : undefined} className={i === stepIdx ? "font-extrabold" : ""}>
                    {s.text}
                  </li>
                ))}
              </ol>
            ) : (
              <p role="status" className="rounded-xl border-2 border-[var(--ctp-surface1)] p-3">{step.text}</p>
            )
          ) : null}
          {flow && step ? (
            <div className="flex items-center gap-3">
              <Button variant="secondary" disabled={stepIdx === 0} onClick={() => setStepIdx((i) => Math.max(0, i - 1))}>Prev</Button>
              <span className="text-sm text-[var(--ctp-subtext)]">Step {stepIdx + 1} of {flow.steps.length}</span>
              <Button variant="secondary" disabled={stepIdx >= flow.steps.length - 1} onClick={() => setStepIdx((i) => Math.min(flow.steps.length - 1, i + 1))}>Next</Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
