import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateMeta } from "./lib/snippets";
import { validateDesign } from "./lib/design";

const run = promisify(execFile);

export interface VerifyResult {
  ok: boolean;
  dir: string;
  errors: string[];
}

const FORBIDDEN = [/\bTODO\b/, /\bFIXME\b/, /UnsupportedOperationException\(\s*"not implemented"/];

function errText(e: unknown): string {
  const x = e as { stderr?: string; stdout?: string; message?: string };
  return (x.stderr || x.stdout || x.message || String(e)).trim();
}

function checkMeta(dir: string, files: string[]): string[] {
  const metaPath = join(dir, "meta.json");
  if (!existsSync(metaPath)) return [`missing ${metaPath}`];
  let meta: unknown;
  try {
    meta = JSON.parse(readFileSync(metaPath, "utf8"));
  } catch (e) {
    return [`meta.json is not valid JSON: ${errText(e)}`];
  }
  const fileLines: Record<string, number> = {};
  const sources: Record<string, string> = {};
  for (const f of files) {
    sources[basename(f)] = readFileSync(f, "utf8");
    const n = sources[basename(f)].split("\n");
    if (n[n.length - 1] === "") n.pop();
    fileLines[basename(f)] = n.length;
  }
  const problems = validateMeta(meta, fileLines, sources).map((p) => `meta.json: ${p}`);
  const design = (meta as { design?: unknown } | null)?.design;
  if (design !== undefined) problems.push(...validateDesign(design, sources).map((p) => `design: ${p}`));
  return problems;
}

export async function verifyQuestion(dir: string): Promise<VerifyResult> {
  const abs = resolve(dir);
  const errors: string[] = [];
  const result = () => ({ ok: errors.length === 0, dir: abs, errors });

  const m = /^q(\d+)-/.exec(basename(abs));
  if (!m) {
    errors.push(`directory name must look like qNN-slug: ${basename(abs)}`);
    return result();
  }
  const pkg = `archetype.q${m[1]}`;

  const srcDir = join(abs, "src");
  const files = existsSync(srcDir)
    ? readdirSync(srcDir).filter((f) => f.endsWith(".java")).sort().map((f) => join(srcDir, f))
    : [];
  if (files.length === 0) {
    errors.push(`no Java files in ${srcDir}`);
    return result();
  }

  for (const f of files) {
    const lines = readFileSync(f, "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const re of FORBIDDEN) {
        if (re.test(line)) errors.push(`${basename(f)}:${i + 1}: forbidden marker ${re.source} (TODO/FIXME/not-implemented)`);
      }
    });
  }
  if (errors.length) return result();

  const out = mkdtempSync(join(tmpdir(), "archetype-build-"));
  try {
    try {
      await run("javac", ["-d", out, ...files]);
    } catch (e) {
      errors.push(`javac failed:\n${errText(e)}`);
      return result();
    }
    try {
      await run("java", ["-ea", "-cp", out, `${pkg}.Demo`], { timeout: 30000 });
    } catch (e) {
      errors.push(`java ${pkg}.Demo failed:\n${errText(e)}`);
    }
    if (errors.length === 0) errors.push(...checkMeta(abs, files));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  return result();
}

async function main() {
  const contentRoot = resolve("content");
  const arg = process.argv[2];
  const all = readdirSync(contentRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^q\d+-/.test(d.name))
    .map((d) => d.name)
    .sort();
  const names = arg ? all.filter((n) => n === arg || n.startsWith(`${arg}-`)) : all;
  if (names.length === 0) {
    console.error(`no matching questions${arg ? ` for ${arg}` : ""}`);
    process.exit(1);
  }
  let failed = 0;
  for (const n of names) {
    const r = await verifyQuestion(join(contentRoot, n));
    if (r.ok) console.log(`PASS ${n}`);
    else {
      failed++;
      console.error(`FAIL ${n}\n  ${r.errors.join("\n  ")}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main();
