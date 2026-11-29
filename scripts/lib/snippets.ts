import type { SnippetRef } from "./schema";

export const MIN_SNIPPET_LINES = 20;
export const MAX_SNIPPET_LINES = 80;

/** Cut an inclusive 1-based line range out of source. Throws if the range is invalid. */
export function cutSnippet(source: string, ref: SnippetRef): { code: string; lines: number } {
  const all = source.split("\n");
  if (all.length && all[all.length - 1] === "") all.pop();
  const { startLine: s, endLine: e } = ref;
  if (!Number.isInteger(s) || !Number.isInteger(e) || s < 1 || e < s || e > all.length) {
    throw new Error(`snippet ${ref.id}: range ${s}-${e} invalid for ${ref.file} (${all.length} lines)`);
  }
  const slice = all.slice(s - 1, e);
  return { code: slice.join("\n"), lines: slice.length };
}

/** Per-line brace delta ignoring strings, chars and comments. */
function braceDeltas(lines: string[]): { open: number[]; close: number[] } {
  const open: number[] = [];
  const close: number[] = [];
  let inBlock = false;
  for (const line of lines) {
    let o = 0, c = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inBlock) {
        if (ch === "*" && line[i + 1] === "/") { inBlock = false; i++; }
        continue;
      }
      if (ch === "/" && line[i + 1] === "/") break;
      if (ch === "/" && line[i + 1] === "*") { inBlock = true; i++; continue; }
      if (ch === '"' || ch === "'") {
        const q = ch;
        for (i++; i < line.length && line[i] !== q; i++) if (line[i] === "\\") i++;
        continue;
      }
      if (ch === "{") o++;
      else if (ch === "}") c++;
    }
    open.push(o);
    close.push(c);
  }
  return { open, close };
}

const TYPE_DECL = /\b(class|interface|enum|record)\s+\w+/;
const LEADING = /^\s*(@\w+|\/\*\*?|\*|\/\/)/;

interface Unit { start: number; end: number; label: string } // 1-based inclusive

/** Split a Java file into 20-80 line chunks that start at a declaration and end at its closing brace. */
export function autoSnippets(file: string, source: string): SnippetRef[] {
  const lines = source.split("\n");
  const { open, close } = braceDeltas(lines);

  // Find declarations opening at depth 0 (types) and depth 1 (members).
  type Decl = { start: number; end: number; depth: number; isType: boolean };
  const decls: Decl[] = [];
  const stack: { idx: number; depth: number; isType: boolean }[] = [];
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    if (open[i] > 0 && depth <= 1 && !/^\s*(\/\/|\*|\/\*)/.test(text)) {
      const isType = TYPE_DECL.test(text);
      if (depth === 0 ? isType : true) stack.push({ idx: i, depth, isType });
    }
    for (let k = 0; k < open[i]; k++) depth++;
    for (let k = 0; k < close[i]; k++) {
      depth--;
      const top = stack[stack.length - 1];
      if (top && depth === top.depth) {
        stack.pop();
        decls.push({ start: top.idx, end: i, depth: top.depth, isType: top.isType });
      }
    }
  }
  decls.sort((a, b) => a.start - b.start);

  const extendUp = (idx: number): number => {
    let s = idx;
    while (s > 0 && LEADING.test(lines[s - 1])) s--;
    return s;
  };
  const labelOf = (idx: number) => lines[idx].trim().replace(/\s*\{.*$/, "");

  // Flatten to units: whole top-level types that fit, otherwise their depth-1 members.
  const units: Unit[] = [];
  for (const t of decls.filter((d) => d.depth === 0)) {
    const s = extendUp(t.start);
    if (t.end - s + 1 <= MAX_SNIPPET_LINES) {
      units.push({ start: s + 1, end: t.end + 1, label: labelOf(t.start) });
    } else {
      for (const m of decls.filter((d) => d.depth === 1 && d.start > t.start && d.end < t.end)) {
        const ms = extendUp(m.start);
        if (m.end - ms + 1 <= MAX_SNIPPET_LINES) units.push({ start: ms + 1, end: m.end + 1, label: labelOf(m.start) });
      }
    }
  }

  // Greedy pack consecutive units into chunks of at most MAX lines.
  const chunks: { start: number; end: number; label: string }[] = [];
  let cur: { start: number; end: number; label: string } | null = null;
  for (const u of units) {
    if (cur && u.end - cur.start + 1 <= MAX_SNIPPET_LINES) {
      cur.end = u.end;
    } else {
      if (cur) chunks.push(cur);
      cur = { start: u.start, end: u.end, label: u.label };
    }
  }
  if (cur) chunks.push(cur);

  // Drop chunks that are too small (they cannot be extended without breaking boundaries).
  const base = file.replace(/^.*[\\/]/, "").replace(/\.java$/, "");
  return chunks
    .filter((c) => c.end - c.start + 1 >= MIN_SNIPPET_LINES)
    .map((c, i) => ({ id: `${base}-${i + 1}`, file, startLine: c.start, endLine: c.end, label: c.label }));
}

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/**
 * Validate parsed meta.json. `fileLines` (optional) maps source file name -> line count,
 * enabling snippet file/range checks against the real sources.
 */
export function validateMeta(meta: unknown, fileLines?: Record<string, number>): string[] {
  const p: string[] = [];
  if (typeof meta !== "object" || meta === null || Array.isArray(meta)) return ["meta must be an object"];
  const m = meta as Record<string, unknown>;

  for (const k of ["id", "title", "category", "playbookSection", "notes"]) if (!isStr(m[k])) p.push(`${k} must be a non-empty string`);
  if (!Number.isInteger(m.n)) p.push("n must be an integer");
  for (const k of ["requirements", "tradeoffs"]) if (!isStrArr(m[k])) p.push(`${k} must be an array of strings`);

  if (!Array.isArray(m.concepts)) p.push("concepts must be an array");
  else {
    const ids = new Set<string>();
    m.concepts.forEach((c, i) => {
      const o = (c ?? {}) as Record<string, unknown>;
      for (const k of ["id", "title", "question", "notes", "reference"]) if (!isStr(o[k])) p.push(`concepts[${i}].${k} must be a non-empty string`);
      if (o.readFirst !== undefined && typeof o.readFirst !== "string") p.push(`concepts[${i}].readFirst must be a string`);
      if (typeof o.id === "string") {
        if (ids.has(o.id)) p.push(`duplicate concept id ${o.id}`);
        ids.add(o.id);
      }
    });
  }

  const t = m.thinkItThrough;
  if (typeof t !== "object" || t === null || Array.isArray(t)) p.push("thinkItThrough must be an object of string arrays");
  else for (const [k, v] of Object.entries(t)) if (!isStrArr(v)) p.push(`thinkItThrough.${k} must be an array of strings`);

  if (!Array.isArray(m.snippets)) p.push("snippets must be an array");
  else {
    const ids = new Set<string>();
    m.snippets.forEach((s, i) => {
      const o = (s ?? {}) as Record<string, unknown>;
      const tag = `snippets[${i}]`;
      for (const k of ["id", "file", "label"]) if (!isStr(o[k])) p.push(`${tag}.${k} must be a non-empty string`);
      if (typeof o.id === "string") {
        if (ids.has(o.id)) p.push(`duplicate snippet id ${o.id}`);
        ids.add(o.id);
      }
      const { startLine: a, endLine: b } = o;
      if (!Number.isInteger(a) || !Number.isInteger(b) || (a as number) < 1 || (b as number) < (a as number)) {
        p.push(`${tag} has invalid line range ${String(a)}-${String(b)}`);
        return;
      }
      const n = (b as number) - (a as number) + 1;
      if (n < MIN_SNIPPET_LINES) p.push(`${tag} (${String(o.id)}) is ${n} lines; minimum is ${MIN_SNIPPET_LINES}`);
      if (n > MAX_SNIPPET_LINES) p.push(`${tag} (${String(o.id)}) is ${n} lines; maximum is ${MAX_SNIPPET_LINES}`);
      if (fileLines && typeof o.file === "string") {
        const len = fileLines[o.file];
        if (len === undefined) p.push(`${tag} references unknown file ${o.file}`);
        else if ((b as number) > len) p.push(`${tag} (${String(o.id)}) ends at line ${b}, beyond ${o.file} length ${len}`);
      }
    });
  }
  return p;
}
