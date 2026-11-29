import type { ArchEdge, ArchNode } from "../../scripts/lib/schema";

export const NODE_W = 150;
export const NODE_H = 52;
const GAP_X = 90;
const GAP_Y = 28;
const PAD = 16;

export type Layout = { positions: Record<string, { x: number; y: number }>; width: number; height: number };

/**
 * Layered left-to-right layout. layer = longest path from a source, ignoring edges that DFS
 * marks as back edges, so cycles and self-loops cannot make it loop. Deterministic.
 */
export function layoutArchitecture(nodes: ArchNode[], edges: ArchEdge[]): Layout {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const n of nodes) if (!seen.has(n.id)) { seen.add(n.id); ids.push(n.id); }

  const out = new Map<string, string[]>(ids.map((i) => [i, []]));
  for (const e of edges) if (seen.has(e.from) && seen.has(e.to) && e.from !== e.to) out.get(e.from)!.push(e.to);

  // Iterative DFS (white/grey/black) to find back edges; also yields a topological order.
  const state = new Map<string, 0 | 1 | 2>(ids.map((i) => [i, 0]));
  const back = new Set<string>();
  const post: string[] = [];
  for (const root of ids) {
    if (state.get(root) !== 0) continue;
    const stack: { id: string; i: number }[] = [{ id: root, i: 0 }];
    state.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const kids = out.get(top.id)!;
      if (top.i < kids.length) {
        const k = kids[top.i++];
        const s = state.get(k);
        if (s === 0) { state.set(k, 1); stack.push({ id: k, i: 0 }); }
        else if (s === 1) back.add(`${top.id}\u0000${k}`);
      } else {
        state.set(top.id, 2);
        post.push(top.id);
        stack.pop();
      }
    }
  }

  const layer = new Map<string, number>(ids.map((i) => [i, 0]));
  for (let p = post.length - 1; p >= 0; p--) {
    const id = post[p];
    for (const k of out.get(id)!) {
      if (back.has(`${id}\u0000${k}`)) continue;
      layer.set(k, Math.max(layer.get(k)!, layer.get(id)! + 1));
    }
  }

  const columns: string[][] = [];
  for (const id of ids) {
    const l = layer.get(id)!;
    (columns[l] ??= []).push(id);
  }
  const rows = Math.max(1, ...columns.map((c) => (c ? c.length : 0)));
  const height = PAD * 2 + rows * NODE_H + (rows - 1) * GAP_Y;
  const positions: Layout["positions"] = {};
  columns.forEach((col, l) => {
    if (!col) return;
    const colH = col.length * NODE_H + (col.length - 1) * GAP_Y;
    const y0 = (height - colH) / 2;
    col.forEach((id, r) => {
      positions[id] = { x: PAD + l * (NODE_W + GAP_X), y: y0 + r * (NODE_H + GAP_Y) };
    });
  });
  const cols = Math.max(1, columns.length);
  return { positions, width: PAD * 2 + cols * NODE_W + (cols - 1) * GAP_X, height };
}
