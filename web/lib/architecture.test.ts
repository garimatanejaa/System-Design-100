import { describe, expect, it } from "vitest";
import { layoutArchitecture } from "./architecture";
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
});
