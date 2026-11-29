import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The verifier (scripts/verify-content.ts) rejects any line matching /\bFIXME\b/.
 * The scaffolded Demo.java carries this marker, so an unedited scaffold can never
 * pass `npm run verify` (and therefore never ships through CI).
 */
export const PLACEHOLDER_MARKER = "FIXME";

export function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function demoSkeleton(pkg: string): string {
  return `package ${pkg};

public class Demo {
    public static void main(String[] args) {
        // ${PLACEHOLDER_MARKER}: replace this scaffold with the real solution and runnable assertions.
        // Delete this comment once done; verification rejects the marker on purpose.
        System.out.println("OK");
    }
}
`;
}

function metaSkeleton(id: string, n: number): string {
  const meta = {
    id,
    n,
    title: "Placeholder title",
    category: "Placeholder category",
    playbookSection: "Placeholder section",
    requirements: ["Placeholder requirement"],
    notes: "Placeholder notes.",
    tradeoffs: ["Placeholder tradeoff"],
    concepts: [1, 2, 3, 4].map((i) => ({
      id: `placeholder-concept-${i}`,
      title: `Placeholder concept ${i}`,
      question: "Placeholder question?",
      notes: "Placeholder notes.",
      reference: "Placeholder reference.",
    })),
    thinkItThrough: { "Placeholder prompt?": ["Placeholder hint"] },
    snippets: [{ id: "demo-main", file: "Demo.java", startLine: 1, endLine: 10, label: "Demo main" }],
  };
  return JSON.stringify(meta, null, 2) + "\n";
}

/** Creates <contentRoot>/qNN-slug/{src/Demo.java,meta.json}. Returns the new directory. */
export function scaffoldQuestion(n: number, slugRaw: string, contentRoot = "content"): string {
  if (!Number.isInteger(n) || n < 0 || n > 999) throw new Error(`question number must be an integer 0-999, got ${n}`);
  const slug = slugify(slugRaw);
  if (!slug) throw new Error(`slug "${slugRaw}" has no usable characters`);
  const nn = String(n).padStart(2, "0");
  const id = `q${nn}-${slug}`;
  const dir = join(resolve(contentRoot), id);
  if (existsSync(dir)) throw new Error(`${dir} already exists; refusing to overwrite`);
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src", "Demo.java"), demoSkeleton(`archetype.q${nn}`));
  writeFileSync(join(dir, "meta.json"), metaSkeleton(id, n));
  return dir;
}

function main() {
  const [nArg, slug] = process.argv.slice(2);
  if (nArg === undefined || !slug) {
    console.error("usage: npm run new-question -- <number> <slug>");
    process.exit(2);
  }
  try {
    const dir = scaffoldQuestion(Number(nArg), slug, process.env.CONTENT_ROOT ?? "content");
    console.log(`created ${dir}\nreplace the ${PLACEHOLDER_MARKER} placeholder in src/Demo.java, then: npm run verify -- ${basename(dir).split("-")[0]}`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
