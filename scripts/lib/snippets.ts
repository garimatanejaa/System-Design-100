import { LEVELS, TRACKS, type SnippetRef } from "./schema";

export const MIN_SNIPPET_LINES = 20;
export const MAX_SNIPPET_LINES = 80;

/** Cut an inclusive 1-based line range out of source. Throws if the range is invalid. */
export function cutSnippet(source: string, ref: SnippetRef): { code: string; lines: number } {
  const all = source.split(/\r?\n/);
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

export interface SkippedRange {
  startLine: number;
  endLine: number;
  reason: "oversize" | "undersize";
  label: string;
}

/** Split a Java file into 20-80 line chunks that start at a declaration and end at its closing brace. */
export function autoSnippets(file: string, source: string): SnippetRef[] {
  return autoSnippetsWithSkipped(file, source).snippets;
}

/** Like autoSnippets, but also reports code that could not be placed in any 20-80 line chunk. */
export function autoSnippetsWithSkipped(file: string, source: string): { snippets: SnippetRef[]; skipped: SkippedRange[] } {
  const lines = source.split(/\r?\n/);
  const { open, close } = braceDeltas(lines);
  const skipped: SkippedRange[] = [];

  // Walk up from a header line to the real start of the declaration: through wrapped
  // signature lines, and through contiguous comment/annotation lines.
  const extendUp = (idx: number): number => {
    let s = idx;
    while (s > 0) {
      const prev = lines[s - 1].trim();
      if (prev === "") break;
      if (LEADING.test(prev)) { s--; continue; }
      if (/[;{}]$/.test(prev)) break;
      s--; // continuation of a wrapped signature
    }
    return s;
  };
  const labelOf = (start: number, end: number) => {
    let i = start;
    while (i < end && LEADING.test(lines[i].trim())) i++;
    const first = lines[i].trim().replace(/\s*\{.*$/, "");
    return first === "" ? lines[end].trim() : first;
  };

  type Decl = { start: number; end: number; depth: number; isType: boolean };
  const decls: Decl[] = [];
  const stack: { start: number; depth: number; isType: boolean }[] = [];
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    if (open[i] > 0 && depth <= 1 && !/^\s*(\/\/|\*|\/\*)/.test(text)) {
      // Allman style: a bare "{" belongs to the header on the previous line(s).
      const hdr = text.trim().startsWith("{") && i > 0 ? i - 1 : i;
      const start = extendUp(hdr);
      const header = lines.slice(start, i + 1).filter((l) => !LEADING.test(l.trim())).join(" ");
      const isType = TYPE_DECL.test(header);
      if (depth === 0 ? isType : true) stack.push({ start, depth, isType });
    }
    for (let k = 0; k < open[i]; k++) depth++;
    for (let k = 0; k < close[i]; k++) {
      depth--;
      const top = stack[stack.length - 1];
      if (top && depth === top.depth) {
        stack.pop();
        decls.push({ start: top.start, end: i, depth: top.depth, isType: top.isType });
      }
    }
  }
  decls.sort((a, b) => a.start - b.start);

  // Flatten to units: whole top-level types that fit, otherwise their depth-1 members.
  const units: Unit[] = [];
  for (const t of decls.filter((d) => d.depth === 0)) {
    if (t.end - t.start + 1 <= MAX_SNIPPET_LINES) {
      units.push({ start: t.start + 1, end: t.end + 1, label: labelOf(t.start, t.end) });
    } else {
      for (const m of decls.filter((d) => d.depth === 1 && d.start > t.start && d.end < t.end)) {
        const u = { start: m.start + 1, end: m.end + 1, label: labelOf(m.start, m.end) };
        if (m.end - m.start + 1 <= MAX_SNIPPET_LINES) units.push(u);
        else skipped.push({ startLine: u.start, endLine: u.end, reason: "oversize", label: u.label });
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

  const base = file.replace(/^.*[\\/]/, "").replace(/\.java$/, "");
  const kept = chunks.filter((c) => {
    if (c.end - c.start + 1 >= MIN_SNIPPET_LINES) return true;
    skipped.push({ startLine: c.start, endLine: c.end, reason: "undersize", label: c.label });
    return false;
  });
  skipped.sort((x, y) => x.startLine - y.startLine);
  return {
    snippets: kept.map((c, i) => ({ id: `${base}-${i + 1}`, file, startLine: c.start, endLine: c.end, label: c.label })),
    skipped,
  };
}

const MODS = "(?:(?:public|private|protected|static|final|abstract|synchronized|native|default|sealed|non-sealed|transient|volatile|strictfp)\\s+)*";
const NOT_TYPE = "(?!(?:return|throw|new|else|break|continue|case|yield|assert|if|for|while|do|switch|try|catch|finally)\\b)";
const DECL = new RegExp(`^${MODS}(?:<[^()]*?>\\s+)?${NOT_TYPE}[\\w.$?]+(?:<[^()]*)?(?:\\[\\])*\\s+\\w+\\s*(?:[(=;{<,]|$|(?:extends|implements|permits|throws)\\b)`);
const CTOR = new RegExp(`^(?:(?:public|private|protected)\\s+)?[A-Z]\\w*\\s*\\(`);

/** True when a source line plausibly starts a class/member declaration, annotation, or comment. */
export function isDeclarationStart(line: string): boolean {
  const t = line.trim();
  if (t === "") return false;
  if (t.startsWith("@") || t.startsWith("/*") || t.startsWith("//")) return true;
  if (/^(package|import)\s/.test(t)) return true;
  return DECL.test(t) || CTOR.test(t);
}

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/**
 * Validate parsed meta.json. `fileLines` (optional) maps source file name -> line count,
 * enabling snippet file/range checks against the real sources.
 */
export function validateMeta(meta: unknown, fileLines?: Record<string, number>, sources?: Record<string, string>): string[] {
  const p: string[] = [];
  if (typeof meta !== "object" || meta === null || Array.isArray(meta)) return ["meta must be an object"];
  const m = meta as Record<string, unknown>;

  for (const k of ["id", "title", "category", "playbookSection", "notes"]) if (!isStr(m[k])) p.push(`${k} must be a non-empty string`);
  if (!Number.isInteger(m.n)) p.push("n must be an integer");
  if (m.tagline !== undefined && (typeof m.tagline !== "string" || m.tagline.trim() === "" || m.tagline.length > 100)) p.push("tagline must be a non-empty string of at most 100 characters");
  if (m.level !== undefined && !(LEVELS as readonly unknown[]).includes(m.level)) p.push(`level must be one of ${LEVELS.join(", ")}`);
  if (m.track !== undefined && !(TRACKS as readonly unknown[]).includes(m.track)) p.push(`track must be one of ${TRACKS.join(", ")}`);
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
        else if (sources && typeof sources[o.file] === "string") {
          const srcLines = sources[o.file].split(/\r?\n/);
          const first = srcLines[(a as number) - 1] ?? "";
          const last = (srcLines[(b as number) - 1] ?? "").trim();
          if (!isDeclarationStart(first)) p.push(`${tag} (${String(o.id)}) starts mid-construct at ${o.file}:${a} ("${first.trim()}"); must start at a declaration, annotation or comment start`);
          if (last !== "}") p.push(`${tag} (${String(o.id)}) must end on a closing brace at ${o.file}:${b} (found "${last}")`);
        }
      }
    });
  }
  return p;
}
