import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NODE_H, NODE_W, estimateTextWidth, layoutArchitecture, routeBetween } from "./architecture";
import type { ArchNode } from "./types";

const n = (id: string): ArchNode => ({ id, label: id, kind: "service" });
const finite = (p: { x: number; y: number }) => Number.isFinite(p.x) && Number.isFinite(p.y);

describe("layoutArchitecture", () => {
  it("places a chain with strictly increasing x", () => {
    const l = layoutArchitecture([n("a"), n("b"), n("c")], [{ from: "a", to: "b" }, { from: "b", to: "c" }]);
    expect(l.positions.a.x).toBeLessThan(l.positions.b.x);
    expect(l.positions.b.x).toBeLessThan(l.positions.c.x);
  });
  it("handles a 3-cycle", () => {
    const l = layoutArchitecture([n("a"), n("b"), n("c")], [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }]);
    for (const id of ["a", "b", "c"]) expect(finite(l.positions[id])).toBe(true);
    expect(Number.isFinite(l.width) && Number.isFinite(l.height)).toBe(true);
  });
  it("handles empty edges, self-loops, disconnected nodes and empty input", () => {
    expect(Object.keys(layoutArchitecture([n("a"), n("b")], []).positions).sort()).toEqual(["a", "b"]);
    expect(finite(layoutArchitecture([n("a")], [{ from: "a", to: "a" }]).positions.a)).toBe(true);
    const l = layoutArchitecture([n("a"), n("b"), n("z")], [{ from: "a", to: "b" }]);
    expect(finite(l.positions.z)).toBe(true);
    expect(layoutArchitecture([], []).positions).toEqual({});
  });
  it("ignores edges to unknown nodes and is deterministic", () => {
    const e = [{ from: "a", to: "ghost" }, { from: "a", to: "b" }];
    expect(layoutArchitecture([n("a"), n("b")], e)).toEqual(layoutArchitecture([n("a"), n("b")], e));
  });
  it("stacks same-layer nodes vertically", () => {
    const l = layoutArchitecture([n("a"), n("b"), n("c")], [{ from: "a", to: "b" }, { from: "a", to: "c" }]);
    expect(l.positions.b.x).toBe(l.positions.c.x);
    expect(l.positions.b.y).not.toBe(l.positions.c.y);
  });
  it("orders a 3-cycle along its DFS-forward edges", () => {
    const l = layoutArchitecture([n("a"), n("b"), n("c")], [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }]);
    expect(l.positions.a.x).toBeLessThan(l.positions.b.x);
    expect(l.positions.b.x).toBeLessThan(l.positions.c.x);
  });
  it("uses the longest path (diamond with shortcut)", () => {
    const l = layoutArchitecture([n("a"), n("b"), n("d")], [{ from: "a", to: "b" }, { from: "b", to: "d" }, { from: "a", to: "d" }]);
    const step = l.positions.b.x - l.positions.a.x;
    expect(l.positions.d.x - l.positions.a.x).toBe(2 * step);
  });
  it("never overlaps nodes in a 12-node graph", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `n${i}`);
    const edges = ids.slice(1).map((id, i) => ({ from: ids[Math.floor(i / 2)], to: id }));
    edges.push({ from: "n11", to: "n0" }, { from: "n5", to: "n5" });
    const l = layoutArchitecture(ids.map(n), edges);
    const ps = ids.map((id) => l.positions[id]);
    expect(ps.every((p) => p && Number.isFinite(p.x + p.y))).toBe(true);
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const sepX = Math.abs(ps[i].x - ps[j].x) >= NODE_W, sepY = Math.abs(ps[i].y - ps[j].y) >= NODE_H;
      expect(sepX || sepY).toBe(true);
    }
    for (const p of ps) expect(p.y + NODE_H).toBeLessThanOrEqual(l.height);
  });
});

type Box = { x: number; y: number; w: number; h: number };
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("layoutArchitecture sizing", () => {
  it("gives wider labels wider nodes", () => {
    const l = layoutArchitecture(
      [{ id: "a", label: "A", kind: "service" }, { id: "b", label: "CounterCodeGenerator", kind: "service" }],
      [{ from: "a", to: "b" }],
    );
    expect(l.sizes.b.w).toBeGreaterThan(l.sizes.a.w);
    expect(l.sizes.b.w).toBeGreaterThanOrEqual(estimateTextWidth("CounterCodeGenerator", 14, true));
  });
  it("draws opposite edges between one pair as two separate paths with their own pills", () => {
    const l = layoutArchitecture([n("a"), n("b")], [{ from: "a", to: "b", label: "req" }, { from: "b", to: "a", label: "resp" }]);
    expect(l.edges).toHaveLength(2);
    expect(l.edges[0].d).not.toBe(l.edges[1].d);
    expect(overlap(l.edges[0].pill!, l.edges[1].pill!)).toBe(false);
  });
  it("truncates long labels and keeps the full text", () => {
    const full = "x".repeat(60);
    const l = layoutArchitecture([n("a"), n("b")], [{ from: "a", to: "b", label: full }]);
    expect(l.edges[0].pill!.text.endsWith("\u2026")).toBe(true);
    expect(l.edges[0].pill!.full).toBe(full);
  });
  it("routes undeclared hops", () => {
    const l = layoutArchitecture([n("a"), n("b")], [{ from: "a", to: "b" }]);
    expect(routeBetween(l, "b", "a")!.d).toMatch(/^M/);
    expect(routeBetween(l, "a", "ghost")).toBeNull();
  });
});

// The golden snapshot of the served problems (server/testdata/golden) carries every real architecture.
const golden = JSON.parse(readFileSync(join(__dirname, "../../server/testdata/golden/problems.json"), "utf8")) as { id: string; design?: { architecture: { nodes: ArchNode[]; edges: { from: string; to: string; label?: string }[] } } }[];

describe.each(golden.map((q) => q.id))("real architecture %s", (id) => {
  const arch = golden.find((q) => q.id === id)!.design?.architecture;
  it("fits every node and label pill inside width/height without overlaps", () => {
    if (!arch) return;
    const l = layoutArchitecture(arch.nodes, arch.edges);
    const boxes: Box[] = arch.nodes.map((nd: ArchNode) => ({ ...l.positions[nd.id], w: l.sizes[nd.id].w, h: l.sizes[nd.id].h }));
    for (const b of boxes) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(l.width);
      expect(b.y + b.h).toBeLessThanOrEqual(l.height);
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i], boxes[j])).toBe(false);
    for (const nd of arch.nodes as ArchNode[]) expect(l.sizes[nd.id].w).toBeGreaterThanOrEqual(estimateTextWidth(nd.label, 14, true));
    for (const nd of arch.nodes as ArchNode[]) expect(l.sizes[nd.id].w).toBeLessThanOrEqual(Math.max(NODE_W, estimateTextWidth(nd.label, 14, true) + 40));
    expect(l.edges.length).toBe(arch.edges.length);
    const pills = l.edges.map((e) => e.pill).filter(Boolean) as Box[];
    for (const p of pills) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x + p.w).toBeLessThanOrEqual(l.width);
      expect(p.y + p.h).toBeLessThanOrEqual(l.height);
      for (const b of boxes) expect(overlap(p, b)).toBe(false);
    }
    for (let i = 0; i < pills.length; i++) for (let j = i + 1; j < pills.length; j++) expect(overlap(pills[i], pills[j])).toBe(false);
  });
});
