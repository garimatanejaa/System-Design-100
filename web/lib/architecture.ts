import type { ArchEdge, ArchNode } from "../../scripts/lib/schema";

/** Minimum node width and the fixed node height (label line + kind line). */
export const NODE_W = 120;
export const NODE_H = 52;
const GAP_MIN = 90;
const GAP_Y = 40;
const PAD = 16;
const NODE_PAD_X = 28;
const PILL_H = 18;
const PILL_PAD_X = 12;
const LABEL_MAX = 22;
const LANE_STEP = 22;
const PORT_OFF = 11;

type Pt = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };
/** Cubic bezier segment: [x0,y0,x1,y1,x2,y2,x3,y3]. */
type Seg = [number, number, number, number, number, number, number, number];

export type LabelPill = Box & { text: string; full: string; truncated: boolean };
export type RoutedEdge = { from: string; to: string; index: number; d: string; pill: LabelPill | null };
export type Layout = {
  positions: Record<string, Pt>;
  sizes: Record<string, { w: number; h: number }>;
  layers: Record<string, number>;
  edges: RoutedEdge[];
  width: number;
  height: number;
};

/** Average glyph width estimate (sans-serif; bold runs wider). */
export function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  return Math.ceil(text.length * fontSize * (bold ? 0.64 : 0.6));
}

export function truncateLabel(label: string): { text: string; truncated: boolean } {
  return label.length > LABEL_MAX ? { text: `${label.slice(0, LABEL_MAX - 1)}\u2026`, truncated: true } : { text: label, truncated: false };
}

const line = (a: Pt, b: Pt): Seg => [a.x, a.y, a.x + (b.x - a.x) / 3, a.y + (b.y - a.y) / 3, a.x + (2 * (b.x - a.x)) / 3, a.y + (2 * (b.y - a.y)) / 3, b.x, b.y];
/** Horizontal-tangent S curve from a to b. */
const sCurve = (a: Pt, b: Pt): Seg => {
  const k = (b.x - a.x) / 2;
  return [a.x, a.y, a.x + k, a.y, b.x - k, b.y, b.x, b.y];
};
const dOf = (segs: Seg[]) => `M${segs[0][0]} ${segs[0][1]}${segs.map((s) => ` C${s[2]} ${s[3]} ${s[4]} ${s[5]} ${s[6]} ${s[7]}`).join("")}`;
const bez = (s: Seg, t: number): Pt => {
  const u = 1 - t;
  return {
    x: u * u * u * s[0] + 3 * u * u * t * s[2] + 3 * u * t * t * s[4] + t * t * t * s[6],
    y: u * u * u * s[1] + 3 * u * u * t * s[3] + 3 * u * t * t * s[5] + t * t * t * s[7],
  };
};
const STEPS = 24;
const FRACTIONS = Array.from({ length: 17 }, (_, i) => 0.1 + i * 0.05).sort((a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5));
const sample = (segs: Seg[]): Pt[] => segs.flatMap((s, i) => Array.from({ length: STEPS + (i === segs.length - 1 ? 1 : 0) }, (_, k) => bez(s, k / STEPS)));
/** Point at fraction f of the polyline's arc length. */
function atFraction(pts: Pt[], f: number): Pt {
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const target = lens[lens.length - 1] * f;
  for (let i = 1; i < pts.length; i++) {
    if (lens[i] >= target) {
      const span = lens[i] - lens[i - 1] || 1;
      const r = (target - lens[i - 1]) / span;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * r, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * r };
    }
  }
  return pts[pts.length - 1];
}
const hit = (a: Box, b: Box, m = 0) => a.x - m < b.x + b.w && b.x - m < a.x + a.w && a.y - m < b.y + b.h && b.y - m < a.y + a.h;

type Ctx = {
  positions: Record<string, Pt>;
  sizes: Record<string, { w: number; h: number }>;
  layers: Record<string, number>;
  colLeft: number[];
  colRight: number[];
  members: string[][];
  declared: Set<string>;
  lanes: { side: "up" | "down"; lo: number; hi: number; level: number }[];
};
const key = (a: string, b: string) => `${a}\u0000${b}`;

function takeLane(ctx: Ctx, side: "up" | "down", lo: number, hi: number): number {
  let level = 0;
  while (ctx.lanes.some((l) => l.side === side && l.level === level && l.lo <= hi && lo <= l.hi)) level++;
  ctx.lanes.push({ side, lo, hi, level });
  return level;
}

/** Cubic path for one edge: parallel pair, skip-layer detour, back-edge arch, or self loop. */
function routeSegs(ctx: Ctx, from: string, to: string): Seg[] | null {
  // Zero-length segments leave the arrowhead without a direction, so drop them.
  return rawRoute(ctx, from, to)?.filter((s) => Math.hypot(s[6] - s[0], s[7] - s[1]) > 0.01) ?? null;
}

function rawRoute(ctx: Ctx, from: string, to: string): Seg[] | null {
  const pa = ctx.positions[from], pb = ctx.positions[to];
  if (!pa || !pb) return null;
  const sa = ctx.sizes[from], sb = ctx.sizes[to];
  const la = ctx.layers[from], lb = ctx.layers[to];
  const cya = pa.y + sa.h / 2, cyb = pb.y + sb.h / 2;
  const colTop = (lo: number, hi: number) => Math.min(...ctx.members.slice(lo, hi + 1).flat().map((id) => ctx.positions[id].y));
  const colBottom = (lo: number, hi: number) => Math.max(...ctx.members.slice(lo, hi + 1).flat().map((id) => ctx.positions[id].y + ctx.sizes[id].h));

  if (from === to) {
    const cx = pa.x + sa.w / 2, top = pa.y;
    return [[cx - 16, top, cx - 16, top - 34, cx + 16, top - 34, cx + 16, top]];
  }
  const partner = ctx.declared.has(key(to, from)) && Math.abs(la - lb) === 1;
  if (lb > la) {
    const off = partner ? -PORT_OFF : 0;
    const s0 = { x: pa.x + sa.w, y: cya + off }, s1 = { x: ctx.colRight[la], y: cya + off };
    const e0 = { x: ctx.colLeft[lb], y: cyb + off }, e1 = { x: pb.x, y: cyb + off };
    if (lb === la + 1) return [line(s0, s1), sCurve(s1, e0), line(e0, e1)];
    // Skip layer: detour above or below the columns in between.
    const lo = la + 1, hi = lb - 1;
    const top = colTop(lo, hi), bottom = colBottom(lo, hi);
    const costUp = Math.abs(cya - (top - LANE_STEP)) + Math.abs(cyb - (top - LANE_STEP));
    const costDown = Math.abs(cya - (bottom + LANE_STEP)) + Math.abs(cyb - (bottom + LANE_STEP));
    const side = costUp <= costDown ? "up" : "down";
    const level = takeLane(ctx, side, la, lb);
    const y = side === "up" ? top - LANE_STEP - level * LANE_STEP : bottom + LANE_STEP + level * LANE_STEP;
    const gapA = ctx.colLeft[la + 1] - ctx.colRight[la], gapB = ctx.colLeft[lb] - ctx.colRight[lb - 1];
    const m0 = { x: s1.x + gapA / 2, y }, m1 = { x: e0.x - gapB / 2, y };
    return [line(s0, s1), sCurve(s1, m0), line(m0, m1), sCurve(m1, e0), line(e0, e1)];
  }
  if (partner && lb === la - 1) {
    // Reverse of an adjacent forward edge: parallel line on the other side of the pair.
    const s0 = { x: pa.x, y: cya + PORT_OFF }, s1 = { x: ctx.colLeft[la], y: cya + PORT_OFF };
    const e0 = { x: ctx.colRight[lb], y: cyb + PORT_OFF }, e1 = { x: pb.x + sb.w, y: cyb + PORT_OFF };
    return [line(s0, s1), sCurve(s1, e0), line(e0, e1)];
  }
  // Back edge or same-layer edge: arch over the top of every column it spans.
  const lo = Math.min(la, lb), hi = Math.max(la, lb);
  const level = takeLane(ctx, "up", lo, hi);
  const y = colTop(lo, hi) - LANE_STEP - level * LANE_STEP;
  const sh = ctx.declared.has(key(to, from)) ? 12 : 0;
  const a = { x: pa.x + sa.w / 2 + sh, y: pa.y }, b = { x: pb.x + sb.w / 2 + sh, y: pb.y };
  const mx = (a.x + b.x) / 2, k = Math.max(20, Math.abs(b.x - a.x) / 4);
  const dir = b.x >= a.x ? 1 : -1;
  return [
    [a.x, a.y, a.x, y, mx - dir * k, y, mx, y],
    [mx, y, mx + dir * k, y, b.x, y, b.x, b.y],
  ];
}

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

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const sizes: Layout["sizes"] = {};
  for (const id of ids) sizes[id] = { w: Math.max(NODE_W, estimateTextWidth(byId.get(id)!.label, 14, true) + NODE_PAD_X), h: NODE_H };

  const columns: string[][] = [];
  for (const id of ids) (columns[layer.get(id)!] ??= []).push(id);
  for (let l = 0; l < columns.length; l++) columns[l] ??= [];
  const cols = Math.max(1, columns.length);

  const declared = new Set<string>();
  const real = edges.map((e, index) => ({ e, index })).filter(({ e }) => seen.has(e.from) && seen.has(e.to));
  for (const { e } of real) declared.add(key(e.from, e.to));

  // Gap between layers l and l+1 must fit the widest label pill of an edge that runs in it.
  const gaps = Array.from({ length: Math.max(0, cols - 1) }, () => GAP_MIN);
  for (const { e } of real) {
    const a = layer.get(e.from)!, b = layer.get(e.to)!;
    if (!e.label || Math.abs(a - b) !== 1) continue;
    const g = Math.min(a, b);
    gaps[g] = Math.max(gaps[g], estimateTextWidth(truncateLabel(e.label).text, 11, true) + PILL_PAD_X + 40);
  }

  const colW = columns.map((c) => Math.max(0, ...c.map((id) => sizes[id].w)));
  const colLeft: number[] = [], colRight: number[] = [];
  let x = 0;
  for (let l = 0; l < cols; l++) {
    colLeft[l] = x;
    colRight[l] = x + colW[l];
    x += colW[l] + (gaps[l] ?? 0);
  }
  const colH = columns.map((c) => c.reduce((s, id) => s + sizes[id].h, 0) + Math.max(0, c.length - 1) * GAP_Y);
  const tall = Math.max(NODE_H, ...colH);
  const positions: Layout["positions"] = {};
  const layers: Layout["layers"] = {};
  columns.forEach((col, l) => {
    let y = (tall - colH[l]) / 2;
    for (const id of col) {
      positions[id] = { x: colLeft[l] + (colW[l] - sizes[id].w) / 2, y };
      layers[id] = l;
      y += sizes[id].h + GAP_Y;
    }
  });

  const ctx: Ctx = { positions, sizes, layers, colLeft, colRight, members: columns, declared, lanes: [] };
  const routed = real.map(({ e, index }) => ({ e, index, segs: routeSegs(ctx, e.from, e.to)! }));

  // Greedy label placement: first candidate along the path clear of nodes and earlier pills.
  const nodeBoxes: Box[] = ids.map((id) => ({ ...positions[id], w: sizes[id].w, h: sizes[id].h }));
  const placed: Box[] = [];
  const pills: (LabelPill | null)[] = routed.map(({ e, segs }) => {
    if (!e.label) return null;
    const { text, truncated } = truncateLabel(e.label);
    const w = estimateTextWidth(text, 11, true) + PILL_PAD_X, h = PILL_H;
    const pts = sample(segs);
    let best: LabelPill | null = null, bestScore = Infinity;
    search: for (const nudge of [0, -(h + 3), h + 3]) {
      for (const f of FRACTIONS) {
        const c = atFraction(pts, f);
        const cand: LabelPill = { x: c.x - w / 2, y: c.y - h / 2 + nudge, w, h, text, full: e.label, truncated };
        const score = nodeBoxes.filter((b) => hit(cand, b, 2)).length * 10 + placed.filter((b) => hit(cand, b, 2)).length;
        if (score < bestScore) { best = cand; bestScore = score; }
        if (score === 0) break search;
      }
    }
    placed.push(best!);
    return best;
  });

  // Normalise so the true bounding box (nodes, curves, pills) starts at PAD.
  const pts = routed.flatMap((r) => sample(r.segs));
  const xs = [...nodeBoxes.flatMap((b) => [b.x, b.x + b.w]), ...pts.map((p) => p.x), ...pills.flatMap((p) => (p ? [p.x, p.x + p.w] : []))];
  const ys = [...nodeBoxes.flatMap((b) => [b.y, b.y + b.h]), ...pts.map((p) => p.y), ...pills.flatMap((p) => (p ? [p.y, p.y + p.h] : []))];
  const minX = xs.length ? Math.min(...xs) : 0, minY = ys.length ? Math.min(...ys) : 0;
  const dx = PAD - minX, dy = PAD - minY;
  for (const id of ids) positions[id] = { x: positions[id].x + dx, y: positions[id].y + dy };
  for (const r of routed) for (const s of r.segs) for (let i = 0; i < 8; i += 2) { s[i] += dx; s[i + 1] += dy; }
  for (const p of pills) if (p) { p.x += dx; p.y += dy; }
  const width = (xs.length ? Math.max(...xs) : 0) + dx + PAD;
  const height = (ys.length ? Math.max(...ys) : 0) + dy + PAD;

  return {
    positions, sizes, layers,
    edges: routed.map((r, i) => ({ from: r.e.from, to: r.e.to, index: r.index, d: dOf(r.segs), pill: pills[i] })),
    width: Math.max(width, PAD * 2), height: Math.max(height, PAD * 2),
  };
}

/** Route a hop that has no declared edge (used for dashed flow hops). Null when a node is unknown. */
export function routeBetween(layout: Layout, from: string, to: string): { d: string } | null {
  const members: string[][] = [];
  for (const id of Object.keys(layout.positions)) (members[layout.layers[id]] ??= []).push(id);
  for (let l = 0; l < members.length; l++) members[l] ??= [];
  const colLeft = members.map((m) => (m.length ? Math.min(...m.map((id) => layout.positions[id].x)) : 0));
  const colRight = members.map((m) => (m.length ? Math.max(...m.map((id) => layout.positions[id].x + layout.sizes[id].w)) : 0));
  const ctx: Ctx = { positions: layout.positions, sizes: layout.sizes, layers: layout.layers, colLeft, colRight, members, declared: new Set(), lanes: [] };
  const segs = routeSegs(ctx, from, to);
  return segs ? { d: dOf(segs) } : null;
}
