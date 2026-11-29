import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { verifyQuestion } from "./verify-content";

const roots: string[] = [];
function makeQuestion(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "verify-"));
  roots.push(root);
  const dir = join(root, "q99-tmp");
  mkdirSync(join(dir, "src"), { recursive: true });
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, "src", name), body);
  return dir;
}
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

const demo = (body: string) =>
  `package archetype.q99;\npublic class Demo { public static void main(String[] a) { ${body} } }\n`;

describe("verifyQuestion", () => {
  it("passes for the sample question", async () => {
    const r = await verifyQuestion(resolve("content/q00-sample"));
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("fails with javac error on a syntax error", async () => {
    const dir = makeQuestion({ "Demo.java": "package archetype.q99; public class Demo { int x = ; }" });
    const r = await verifyQuestion(dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("javac");
  });

  it("fails on TODO markers", async () => {
    const dir = makeQuestion({ "Demo.java": demo("// TODO finish") });
    const r = await verifyQuestion(dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("TODO");
  });

  it("fails when Demo exits non-zero (assertion)", async () => {
    const dir = makeQuestion({ "Demo.java": demo("assert 1 == 2 : \"boom\";") });
    const r = await verifyQuestion(dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("boom");
  });
});

describe("verifyQuestion meta validation", () => {
  it("fails when meta.json is missing", async () => {
    const dir = makeQuestion({ "Demo.java": demo("") });
    const r = await verifyQuestion(dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("meta.json");
  });
  it("fails when a snippet range exceeds the file", async () => {
    const dir = makeQuestion({ "Demo.java": demo("") });
    writeFileSync(join(dir, "meta.json"), JSON.stringify({
      id: "q99-tmp", n: 99, title: "t", category: "c", playbookSection: "s", requirements: [], notes: "n", tradeoffs: [],
      concepts: [], thinkItThrough: {}, snippets: [{ id: "x", file: "Demo.java", startLine: 1, endLine: 40, label: "l" }],
    }));
    const r = await verifyQuestion(dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("beyond");
  });
});

describe("verifyQuestion snippet start line", () => {
  it("fails when a snippet starts on a closing comment line", async () => {
    const src = demo("") + "/*\n * a\n */\n" + Array.from({ length: 30 }, (_, i) => `// c${i}`).join("\n") + "\n";
    const dir = makeQuestion({ "Demo.java": src });
    const snippets = [{ id: "x", file: "Demo.java", startLine: 5, endLine: 25, label: "l" }];
    const base = { id: "q99-tmp", n: 99, title: "t", category: "c", playbookSection: "s", requirements: [], notes: "n", tradeoffs: [], concepts: [], thinkItThrough: {} };
    writeFileSync(join(dir, "meta.json"), JSON.stringify({ ...base, snippets }));
    expect((await verifyQuestion(dir)).errors.join("\n")).toContain("mid-construct");
  });
});

describe("verifyQuestion design validation", () => {
  const base = { id: "q99-tmp", n: 99, title: "t", category: "c", playbookSection: "s", requirements: [], notes: "n", tradeoffs: [], concepts: [], thinkItThrough: {}, snippets: [] };
  it("passes the sample (which carries a design block)", async () => {
    const meta = JSON.parse(readFileSync(resolve("content/q00-sample/meta.json"), "utf8"));
    expect(meta.design).toBeTruthy();
    expect((await verifyQuestion(resolve("content/q00-sample"))).errors).toEqual([]);
  });
  it("fails on a bad design with a design: prefix", async () => {
    const dir = makeQuestion({ "Demo.java": demo("") });
    const meta = JSON.parse(readFileSync(resolve("content/q00-sample/meta.json"), "utf8"));
    meta.design.patterns[0].where = "NoSuchClass";
    writeFileSync(join(dir, "meta.json"), JSON.stringify({ ...base, design: meta.design }));
    const r = await verifyQuestion(dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toMatch(/design: .*NoSuchClass/);
  });
});
