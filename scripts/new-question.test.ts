import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scaffoldQuestion, PLACEHOLDER_MARKER } from "./new-question";
import { verifyQuestion } from "./verify-content";

const roots: string[] = [];
const tmpRoot = () => {
  const r = mkdtempSync(join(tmpdir(), "newq-"));
  roots.push(r);
  return r;
};
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

describe("scaffoldQuestion", () => {
  it("creates qNN-slug with Demo skeleton and meta.json", () => {
    const root = tmpRoot();
    const dir = scaffoldQuestion(3, "Split Wise!", root);
    expect(dir).toBe(join(root, "q03-split-wise"));
    const demo = readFileSync(join(dir, "src", "Demo.java"), "utf8");
    expect(demo).toContain("package archetype.q03;");
    expect(existsSync(join(dir, "meta.json"))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")).id).toBe("q03-split-wise");
  });

  it("scaffold fails verification mentioning the marker", async () => {
    const root = tmpRoot();
    const dir = scaffoldQuestion(3, "splitwise", root);
    const r = await verifyQuestion(dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain(PLACEHOLDER_MARKER);
  });

  it("refuses to overwrite an existing directory", () => {
    const root = tmpRoot();
    scaffoldQuestion(4, "cache", root);
    expect(() => scaffoldQuestion(4, "cache", root)).toThrow(/exists/);
  });

  it("scaffolds q100 with package archetype.q100", () => {
    const root = tmpRoot();
    const dir = scaffoldQuestion(100, "x", root);
    expect(dir).toBe(join(root, "q100-x"));
    expect(readFileSync(join(dir, "src", "Demo.java"), "utf8")).toContain("package archetype.q100;");
  });

  it("rejects bad numbers and empty slugs", () => {
    const root = tmpRoot();
    expect(() => scaffoldQuestion(-1, "x", root)).toThrow();
    expect(() => scaffoldQuestion(1.5, "x", root)).toThrow();
    expect(() => scaffoldQuestion(1000, "x", root)).toThrow();
    expect(() => scaffoldQuestion(5, "!!!", root)).toThrow();
  });
});
