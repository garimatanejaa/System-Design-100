"use client";
import { useId, useMemo, useState } from "react";
import type { Design, NodeKind } from "../../lib/data";
import { NODE_H, NODE_W, layoutArchitecture } from "../../lib/architecture";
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

type Pt = { x: number; y: number };

/** Point where the ray from rect centre c towards p leaves a NODE_W x NODE_H rect. */
function clip(c: Pt, p: Pt): Pt {
  const dx = p.x - c.x, dy = p.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const t = Math.min(dx !== 0 ? NODE_W / 2 / Math.abs(dx) : Infinity, dy !== 0 ? NODE_H / 2 / Math.abs(dy) : Infinity);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

export function ArchitectureDiagram({ architecture }: { architecture: Design["architecture"] }) {
  const { nodes, edges, flows } = architecture;
  const layout = useMemo(() => layoutArchitecture(nodes, edges), [nodes, edges]);
  const [flowIdx, setFlowIdx] = useState<number | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const reduced = prefersReducedMotion();
  const uid = useId();
  const titleId = `${uid}-title`, descId = `${uid}-desc`, arrowId = `${uid}-arrow`;

  const centre = (id: string): Pt | null => {
    const p = layout.positions[id];
    return p ? { x: p.x + NODE_W / 2, y: p.y + NODE_H / 2 } : null;
  };
  const segment = (from: string, to: string): { a: Pt; b: Pt } | null => {
    const c1 = centre(from), c2 = centre(to);
    if (!c1 || !c2 || from === to) return null;
    return { a: clip(c1, c2), b: clip(c2, c1) };
  };

  const flow = flowIdx === null ? null : flows[flowIdx];
  const step = flow ? flow.steps[Math.min(stepIdx, flow.steps.length - 1)] : null;
  const activeSeg = step ? segment(step.from, step.to) : null;
  const isActive = (from: string, to: string) => !!step && step.from === from && step.to === to;
  // A flow step may traverse a direction with no declared edge; draw it as an extra highlighted line.
  const stepHasEdge = !!step && edges.some((e) => e.from === step.from && e.to === step.to);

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
          {edges.map((e, i) => {
            const s = segment(e.from, e.to);
            const c = centre(e.from);
            const active = isActive(e.from, e.to);
            if (!s) {
              if (!c || e.from !== e.to) return null;
              const { x, y } = layout.positions[e.from];
              return (
                <path key={i} className="arch-edge" data-active-edge={active} markerEnd={`url(#${arrowId})`}
                  d={`M${x + NODE_W - 24} ${y} C${x + NODE_W - 24} ${y - 22} ${x + 24} ${y - 22} ${x + 24} ${y}`} />
              );
            }
            return (
              <g key={i}>
                <line className="arch-edge" data-active-edge={active} markerEnd={`url(#${arrowId})`} x1={s.a.x} y1={s.a.y} x2={s.b.x} y2={s.b.y} />
                {e.label ? <text className="arch-edge-label" textAnchor="middle" x={(s.a.x + s.b.x) / 2} y={(s.a.y + s.b.y) / 2 - 6}>{e.label}</text> : null}
              </g>
            );
          })}
          {step && activeSeg && !stepHasEdge ? (
            <line className="arch-edge" data-active-edge="true" markerEnd={`url(#${arrowId})`} strokeDasharray="6 4"
              x1={activeSeg.a.x} y1={activeSeg.a.y + 8} x2={activeSeg.b.x} y2={activeSeg.b.y + 8} />
          ) : null}
          {nodes.map((n) => {
            const p = layout.positions[n.id];
            if (!p) return null;
            return (
              <g key={n.id} role="group" aria-label={`${n.label}, ${n.kind}${n.note ? `: ${n.note}` : ""}`}>
                <rect x={p.x} y={p.y} width={NODE_W} height={NODE_H} rx={12} fill="var(--ctp-mantle)" stroke={KIND_COLOR[n.kind]} strokeWidth={3} />
                <text className="arch-node-label" x={p.x + NODE_W / 2} y={p.y + NODE_H / 2 - 2} textAnchor="middle">{n.label}</text>
                <text className="arch-edge-label" style={{ stroke: "none" }} x={p.x + NODE_W / 2} y={p.y + NODE_H / 2 + 14} textAnchor="middle">{n.kind}</text>
              </g>
            );
          })}
          {step && activeSeg && !reduced ? (
            <circle
              key={`${flowIdx}-${stepIdx}`}
              className="flow-dot"
              r={7}
              cx={0}
              cy={0}
              style={{
                "--x0": `${activeSeg.a.x}px`, "--y0": `${activeSeg.a.y}px`,
                "--x1": `${activeSeg.b.x}px`, "--y1": `${activeSeg.b.y}px`,
              } as React.CSSProperties}
            />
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
