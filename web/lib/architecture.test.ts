import { describe, expect, it } from "vitest";
import { NODE_H, NODE_W, layoutArchitecture } from "./architecture";
import type { ArchNode } from "../../scripts/lib/schema";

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
