import type { ColumnKey, NodeKind, PatternKind, RelationKind } from "./schema";

const COLUMN_KEYS: string[] = ["pk", "fk", "unique", "index"] satisfies ColumnKey[];
const REL_KINDS: string[] = ["1-1", "1-n", "n-n"] satisfies RelationKind[];
const NODE_KINDS: string[] = ["client", "service", "store", "cache", "queue", "external"] satisfies NodeKind[];
const PATTERN_KINDS: string[] = ["creational", "structural", "behavioral", "concurrency", "distributed"] satisfies PatternKind[];
const TABLE_COLUMN = /^[A-Za-z_]\w*\.[A-Za-z_]\w*$/;
const IDENT = /^[A-Za-z_$][\w$]*$/;

/** Blank out comments, string/char literals and text blocks (keeps newlines irrelevant; replaced by spaces). */
function stripJava(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const two = src.slice(i, i + 2);
    if (two === "//") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (two === "/*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? src.length : end + 2;
      out += " ";
    } else if (src.startsWith('"""', i)) {
      const end = src.indexOf('"""', i + 3);
      i = end < 0 ? src.length : end + 3;
      out += " ";
    } else if (c === '"' || c === "'") {
      i++;
      while (i < src.length && src[i] !== c && src[i] !== "\n") i += src[i] === "\\" ? 2 : 1;
      i++;
      out += " ";
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Names of all classes, interfaces, records and enums (including nested) declared in the sources. */
export function javaTypeNames(sources: Record<string, string>): Set<string> {
  const names = new Set<string>();
  const re = /(?<![.\w$])(?:class|interface|record|enum)\s+([A-Za-z_$][\w$]*)/g;
  for (const src of Object.values(sources)) {
    for (const m of stripJava(src).matchAll(re)) names.add(m[1]);
  }
  return names;
}

function enumNames(sources: Record<string, string>): Set<string> {
  const names = new Set<string>();
  const re = /(?<![.\w$])enum\s+([A-Za-z_$][\w$]*)/g;
  for (const src of Object.values(sources)) for (const m of stripJava(src).matchAll(re)) names.add(m[1]);
  return names;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Validate a meta.json `design` block against its shape and the question's Java sources. Empty array = valid. Never throws. */
export function validateDesign(design: unknown, sources: Record<string, string>): string[] {
  const errs: string[] = [];
  try {
    check(design, sources, errs);
  } catch (e) {
    errs.push(`unexpected validation failure: ${(e as Error).message}`);
  }
  return errs;
}

function check(design: unknown, sources: Record<string, string>, errs: string[]): void {
  if (!isObj(design)) {
    errs.push("design must be an object");
    return;
  }
  if (!isStr(design.overview)) errs.push("overview must be a non-empty string");

  const types = javaTypeNames(sources);
  const enums = enumNames(sources);

  // schema
  const tableCols = new Map<string, Set<string>>();
  const schema = design.schema;
  if (!isObj(schema)) errs.push("schema must be an object");
  else {
    if (!Array.isArray(schema.tables)) errs.push("schema.tables must be an array");
    const tables = arr(schema.tables);
    tables.forEach((t, i) => {
      if (!isObj(t) || !isStr(t.name)) return void errs.push(`schema.tables[${i}] needs a name`);
      if (tableCols.has(t.name)) errs.push(`schema.tables: duplicate table "${t.name}"`);
      if (!isStr(t.purpose)) errs.push(`table "${t.name}": purpose must be a non-empty string`);
      const cols = new Set<string>();
      if (!Array.isArray(t.columns) || t.columns.length === 0) errs.push(`table "${t.name}": columns must be a non-empty array`);
      arr(t.columns).forEach((c, j) => {
        if (!isObj(c) || !isStr(c.name) || !isStr(c.type)) return void errs.push(`table "${t.name}": columns[${j}] needs name and type`);
        cols.add(c.name);
        if (c.key !== undefined && !COLUMN_KEYS.includes(c.key as string)) errs.push(`table "${t.name}" column "${c.name}": unknown key kind "${String(c.key)}"`);
        if (c.note !== undefined && typeof c.note !== "string") errs.push(`table "${t.name}" column "${c.name}": note must be a string`);
      });
      tableCols.set(t.name, cols);
    });
    if (tableCols.size < 2) {
      const explicitEmpty = tables.length === 0 && isStr(schema.storageNote);
      if (!explicitEmpty) errs.push("schema.tables needs at least 2 tables (or an empty list with a storageNote)");
    }
    if (schema.storageNote !== undefined && typeof schema.storageNote !== "string") errs.push("schema.storageNote must be a string");

    if (!Array.isArray(schema.relations)) errs.push("schema.relations must be an array");
    arr(schema.relations).forEach((r, i) => {
      if (!isObj(r)) return void errs.push(`schema.relations[${i}] must be an object`);
      for (const end of ["from", "to"] as const) {
        if (!isStr(r[end]) || !tableCols.has(r[end] as string)) errs.push(`relation ${i}: ${end} "${String(r[end])}" is not a declared table`);
      }
      if (!REL_KINDS.includes(r.kind as string)) errs.push(`relation ${i}: unknown kind "${String(r.kind)}"`);
      if (!isStr(r.label)) errs.push(`relation ${i}: label must be a non-empty string`);
    });

    if (!Array.isArray(schema.enums)) errs.push("schema.enums must be an array");
    arr(schema.enums).forEach((e, i) => {
      if (!isObj(e) || !isStr(e.name)) return void errs.push(`schema.enums[${i}] needs a name`);
      const label = `enum "${e.name}"`;
      const values = e.values;
      if (!Array.isArray(values) || values.length === 0) errs.push(`${label}: values must be a non-empty array`);
      else if (!values.every((v) => isObj(v) && isStr(v.name) && isStr(v.meaning))) errs.push(`${label}: every value needs a name and meaning`);
      if (!isStr(e.usedBy)) return void errs.push(`${label}: usedBy must be a non-empty string`);
      const u = e.usedBy.trim();
      if (TABLE_COLUMN.test(u)) {
        const [t, c] = u.split(".");
        if (!tableCols.has(t)) errs.push(`${label}: usedBy table "${t}" is not declared`);
        else if (!tableCols.get(t)!.has(c)) errs.push(`${label}: usedBy column "${c}" is not declared on table "${t}"`);
      } else {
        const parts = u.split(",").map((s) => s.trim());
        const bad = parts.filter((p) => !IDENT.test(p));
        if (bad.length) errs.push(`${label}: usedBy "${u}" is neither table.column nor a Java class list`);
        else {
          for (const p of parts) if (!types.has(p)) errs.push(`${label}: usedBy class "${p}" does not exist in src/`);
          if (!enums.has(e.name)) errs.push(`${label}: no "enum ${e.name}" found in src/`);
        }
      }
    });
  }

  // architecture
  const arch = design.architecture;
  const nodeIds = new Set<string>();
  if (!isObj(arch)) errs.push("architecture must be an object");
  else {
    if (!Array.isArray(arch.nodes)) errs.push("architecture.nodes must be an array");
    arr(arch.nodes).forEach((n, i) => {
      if (!isObj(n) || !isStr(n.id) || !isStr(n.label)) return void errs.push(`architecture.nodes[${i}] needs id and label`);
      if (nodeIds.has(n.id)) errs.push(`architecture.nodes: duplicate id "${n.id}"`);
      nodeIds.add(n.id);
      if (!NODE_KINDS.includes(n.kind as string)) errs.push(`node "${n.id}": unknown kind "${String(n.kind)}"`);
    });
    if (nodeIds.size < 3) errs.push("architecture needs at least 3 nodes");
    if (!Array.isArray(arch.edges)) errs.push("architecture.edges must be an array");
    arr(arch.edges).forEach((e, i) => {
      if (!isObj(e)) return void errs.push(`architecture.edges[${i}] must be an object`);
      for (const end of ["from", "to"] as const) {
        if (!isStr(e[end]) || !nodeIds.has(e[end] as string)) errs.push(`edge ${i}: ${end} "${String(e[end])}" is not a declared node`);
      }
    });
    const flows = arr(arch.flows);
    if (flows.length < 1) errs.push("architecture needs at least 1 flow");
    flows.forEach((f, i) => {
      if (!isObj(f) || !isStr(f.name)) return void errs.push(`architecture.flows[${i}] needs a name`);
      const steps = arr(f.steps);
      if (steps.length < 1) errs.push(`flow "${f.name}": needs at least 1 steps entry`);
      steps.forEach((s, j) => {
        if (!isObj(s)) return void errs.push(`flow "${f.name}": steps[${j}] must be an object`);
        for (const end of ["from", "to"] as const) {
          if (!isStr(s[end]) || !nodeIds.has(s[end] as string)) errs.push(`flow "${f.name}" step ${j}: ${end} "${String(s[end])}" is not a node id`);
        }
        if (!isStr(s.text)) errs.push(`flow "${f.name}" step ${j}: text must be a non-empty string`);
      });
    });
  }

  // patterns
  const patterns = arr(design.patterns);
  if (!Array.isArray(design.patterns)) errs.push("patterns must be an array");
  if (patterns.length < 2) errs.push("design needs at least 2 patterns");
  patterns.forEach((p, i) => {
    if (!isObj(p) || !isStr(p.name)) return void errs.push(`patterns[${i}] needs a name`);
    if (!PATTERN_KINDS.includes(p.kind as string)) errs.push(`pattern "${p.name}": unknown kind "${String(p.kind)}"`);
    if (!isStr(p.why)) errs.push(`pattern "${p.name}": why must be a non-empty string`);
    if (p.alternative !== undefined && typeof p.alternative !== "string") errs.push(`pattern "${p.name}": alternative must be a string`);
    if (!isStr(p.where)) return void errs.push(`pattern "${p.name}": where must be a non-empty string`);
    for (const w of p.where.split(",").map((s) => s.trim())) {
      if (!IDENT.test(w) || !types.has(w)) errs.push(`pattern "${p.name}": where class "${w}" does not exist in src/`);
    }
  });
}
