import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Design, Level, ProblemMeta, Track } from "./lib/schema";
import { cutSnippet } from "./lib/snippets";
import { highlightJava } from "./lib/highlight";
import { stripForTyping } from "./lib/strip";
import { verifyQuestion } from "./verify-content";

export interface Snippet {
  id: string;
  label: string;
  code: string;
  html: string;
  lines: number;
  chars: number;
  file: string;
}
export type Problem = Omit<ProblemMeta, "snippets"> & { snippets: Snippet[]; design?: Design };
export interface IndexEntry {
  id: string;
  n: number;
  title: string;
  category: string;
  snippetCount: number;
  conceptCount: number;
  hasDesign: boolean;
  tagline?: string;
  level?: Level;
  track?: Track;
}

export interface BuildOptions {
  contentRoot: string;
  outDir: string;
}

/** Verify every question, then cut + highlight snippets and write problems.json and index.json. Throws naming failing questions. */
export async function buildContent({ contentRoot, outDir }: BuildOptions): Promise<{ problems: Problem[]; index: IndexEntry[] }> {
  const names = readdirSync(contentRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^q\d+-/.test(d.name))
    .map((d) => d.name)
    .sort();

  const failures: string[] = [];
  for (const n of names) {
    const r = await verifyQuestion(join(contentRoot, n));
    if (!r.ok) failures.push(`${n}:\n  ${r.errors.join("\n  ")}`);
  }
  if (failures.length) throw new Error(`content verification failed for ${failures.length} question(s):\n${failures.join("\n")}`);

  const problems: Problem[] = [];
  for (const n of names) {
    const dir = join(contentRoot, n);
    const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as ProblemMeta;
    const snippets: Snippet[] = [];
    for (const ref of meta.snippets) {
      const source = readFileSync(join(dir, "src", ref.file), "utf8");
      const { code: raw } = cutSnippet(source, ref);
      // Comments and blank lines are never typed; strip before highlighting so html/code/chars/lines agree.
      const code = stripForTyping(raw);
      snippets.push({ id: ref.id, label: ref.label, code, html: await highlightJava(code), lines: code.split("\n").length, chars: code.length, file: ref.file });
    }
    problems.push({ ...meta, snippets });
  }
  problems.sort((a, b) => a.n - b.n);
  const index: IndexEntry[] = problems.map((p) => ({
    id: p.id, n: p.n, title: p.title, category: p.category, snippetCount: p.snippets.length, conceptCount: p.concepts.length, hasDesign: Boolean(p.design),
    ...(p.tagline ? { tagline: p.tagline } : {}), ...(p.level ? { level: p.level } : {}), ...(p.track ? { track: p.track } : {}),
  }));

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "problems.json"), JSON.stringify(problems));
  writeFileSync(join(outDir, "index.json"), JSON.stringify(index, null, 2));
  return { problems, index };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const contentRoot = resolve(arg("content") ?? "content");
  const outDir = resolve(arg("out") ?? "web/public/data");
  try {
    const { index } = await buildContent({ contentRoot, outDir });
    console.log(`built ${index.length} question(s) -> ${outDir}`);
  } catch (e) {
    console.error(`build-content failed (${basename(contentRoot)}):\n${(e as Error).message}`);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main();
