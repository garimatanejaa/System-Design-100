import { describe, it, expect, beforeAll } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildContent } from "./build-content";
import { highlightJava } from "./lib/highlight";

const run = promisify(execFile);
const realContent = resolve("content");
const tmp = () => mkdtempSync(join(tmpdir(), "archetype-bc-"));

describe("build-content", () => {
  let out: string;
  beforeAll(async () => {
    out = tmp();
    await buildContent({ contentRoot: realContent, outDir: out });
  });

  it("emits an index entry for q00-sample", () => {
    const index = JSON.parse(readFileSync(join(out, "index.json"), "utf8"));
    const e = index.find((x: { id: string }) => x.id === "q00-sample");
    expect(e).toEqual({ id: "q00-sample", n: 0, title: "Sample: Greeter", category: "Sample", snippetCount: 2, conceptCount: 1, hasDesign: true });
  });

  it("adds tagline, level and track to index entries when authored", () => {
    const index = JSON.parse(readFileSync(join(out, "index.json"), "utf8"));
    const e = index.find((x: { id: string }) => x.id === "q01-url-shortener");
    expect(e.track).toBe("Infrastructure");
    expect(e.level).toBe("Intermediate");
    expect(e.tagline).toBe("Turn long links into fast, reliable redirects at global scale.");
    for (const x of index.filter((i: { n: number }) => i.n >= 1)) {
      expect(x.track && x.level && x.tagline).toBeTruthy();
    }
  });

  it("emits highlighted snippets in problems.json", () => {
    const problems = JSON.parse(readFileSync(join(out, "problems.json"), "utf8"));
    const p = problems.find((x: { id: string }) => x.id === "q00-sample");
    expect(p.snippets).toHaveLength(2);
    for (const s of p.snippets) {
      expect(s.html).toContain("<span");
      expect(s.chars).toBe(s.code.length);
      expect(s.code).not.toContain("\r");
      expect(s.lines).toBe(s.code.split("\n").length);
      expect(s.file).toMatch(/\.java$/);
    }
  });

  it("passes the design block through to problems.json", () => {
    const problems = JSON.parse(readFileSync(join(out, "problems.json"), "utf8"));
    const p = problems.find((x: { id: string }) => x.id === "q00-sample");
    const meta = JSON.parse(readFileSync(join(realContent, "q00-sample", "meta.json"), "utf8"));
    expect(p.design).toEqual(meta.design);
    expect(p.design.architecture.nodes.length).toBeGreaterThanOrEqual(3);
  });

  it("sets hasDesign false when the design block is absent", async () => {
    const root = tmp();
    cpSync(join(realContent, "q00-sample"), join(root, "q00-sample"), { recursive: true });
    const mp = join(root, "q00-sample", "meta.json");
    const meta = JSON.parse(readFileSync(mp, "utf8"));
    delete meta.design;
    writeFileSync(mp, JSON.stringify(meta));
    const o = tmp();
    await buildContent({ contentRoot: root, outDir: o });
    const index = JSON.parse(readFileSync(join(o, "index.json"), "utf8"));
    expect(index[0].hasDesign).toBe(false);
  });

  it("normalizes CRLF sources", async () => {
    const root = tmp();
    cpSync(join(realContent, "q00-sample"), join(root, "q00-sample"), { recursive: true });
    const src = join(root, "q00-sample", "src");
    for (const f of readdirSync(src)) writeFileSync(join(src, f), readFileSync(join(src, f), "utf8").replace(/\r?\n/g, "\r\n"));
    const o = tmp();
    await buildContent({ contentRoot: root, outDir: o });
    const p = JSON.parse(readFileSync(join(o, "problems.json"), "utf8"))[0];
    for (const s of p.snippets) {
      expect(s.code).not.toContain("\r");
      expect(s.chars).toBe(s.code.length);
    }
  });

  it("aborts with non-zero exit naming the failing question", async () => {
    const root = tmp();
    cpSync(join(realContent, "q00-sample"), join(root, "q99-broken"), { recursive: true });
    cpSync(join(realContent, "q00-sample", "src", "Greeter.java"), join(root, "q99-broken", "src", "Greeter.java"));
    const g = join(root, "q99-broken", "src", "Greeter.java");
    writeFileSync(g, readFileSync(g, "utf8") + "\n// TODO fix\n");
    const o = tmp();
    const r = await run("npx", ["tsx", "scripts/build-content.ts", "--content", root, "--out", o]).then(
      () => ({ code: 0, stderr: "" }),
      (e) => ({ code: e.code as number, stderr: String(e.stderr) }),
    );
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain("q99-broken");
  });
});

describe("highlightJava", () => {
  it("produces dual-theme html", async () => {
    const html = await highlightJava("class A {}");
    expect(html).toContain("<span");
    expect(html).toContain("--shiki-light");
  });
});
