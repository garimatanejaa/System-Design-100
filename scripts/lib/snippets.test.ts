import { describe, it, expect } from "vitest";
import { cutSnippet, autoSnippets, validateMeta } from "./snippets";

const numbered = (n: number) => Array.from({ length: n }, (_, i) => `line${i + 1}`).join("\n");
const ref = (o: Partial<{ id: string; file: string; startLine: number; endLine: number; label: string }> = {}) => ({
  id: "s1", file: "A.java", startLine: 1, endLine: 20, label: "A", ...o,
});

describe("cutSnippet", () => {
  it("returns the exact inclusive range", () => {
    const r = cutSnippet(numbered(10), ref({ startLine: 3, endLine: 5 }));
    expect(r.code).toBe("line3\nline4\nline5");
    expect(r.lines).toBe(3);
  });
  it("throws when out of range", () => {
    expect(() => cutSnippet(numbered(10), ref({ startLine: 5, endLine: 11 }))).toThrow();
    expect(() => cutSnippet(numbered(10), ref({ startLine: 0, endLine: 3 }))).toThrow();
    expect(() => cutSnippet(numbered(10), ref({ startLine: 6, endLine: 5 }))).toThrow();
  });
});

function method(name: string, body: number): string {
  const lines = [`    public int ${name}(int x) {`];
  for (let i = 0; i < body; i++) lines.push(`        x += ${i};`);
  lines.push("        return x;", "    }");
  return lines.join("\n");
}
const sample = [
  "package p;", "",
  "public class Big {",
  method("a", 14), "", method("b", 14), "", method("c", 14), "", method("d", 14), "", method("e", 14),
  "}", "",
  "interface Tiny {",
  "    void run();",
  "}", "",
  "class Other {", method("f", 20), "}",
].join("\n");

describe("autoSnippets", () => {
  const src = sample;
  const total = src.split("\n").length;
  const refs = autoSnippets("Big.java", src);
  const lines = src.split("\n");
  it("sample is ~150 lines", () => expect(total).toBeGreaterThan(90));
  it("yields at least one chunk, all 20-80 lines, unique ids, in range", () => {
    expect(refs.length).toBeGreaterThan(1);
    for (const r of refs) {
      const n = r.endLine - r.startLine + 1;
      expect(n).toBeGreaterThanOrEqual(20);
      expect(n).toBeLessThanOrEqual(80);
      expect(r.endLine).toBeLessThanOrEqual(total);
      expect(r.file).toBe("Big.java");
    }
    expect(new Set(refs.map((r) => r.id)).size).toBe(refs.length);
  });
  it("each chunk starts at a declaration line", () => {
    for (const r of refs) {
      expect(lines[r.startLine - 1]).toMatch(/^\s*(public |private |protected |static |final |abstract )*(class|interface|enum|record|[\w<>\[\], ]+\s+\w+\s*\()/);
    }
  });
  it("never splits inside a method (chunk ends at brace depth consistent with a boundary)", () => {
    for (const r of refs) {
      const last = lines[r.endLine - 1].trim();
      expect(last).toBe("}");
    }
  });
});

const goodMeta = () => ({
  id: "q01-x", n: 1, title: "T", category: "c", playbookSection: "s",
  requirements: ["r"], notes: "n", tradeoffs: ["t"],
  concepts: [{ id: "c1", title: "t", question: "q", notes: "n", reference: "r" }],
  thinkItThrough: { q: ["a"] },
  snippets: [ref({ endLine: 25 })],
});

describe("validateMeta", () => {
  const files = { "A.java": 100 };
  it("accepts a valid meta", () => expect(validateMeta(goodMeta(), files)).toEqual([]));
  it("rejects non-objects", () => expect(validateMeta(null).length).toBeGreaterThan(0));
  it("accepts valid tagline, level and track", () => {
    const m: any = { ...goodMeta(), tagline: "Short and sweet.", level: "Advanced", track: "Commerce" };
    expect(validateMeta(m, files)).toEqual([]);
  });
  it("rejects an invalid level or track", () => {
    expect(validateMeta({ ...goodMeta(), level: "Expert" }, files).join("\n")).toContain("level");
    expect(validateMeta({ ...goodMeta(), track: "Misc" }, files).join("\n")).toContain("track");
  });
  it("rejects an empty or over-long tagline", () => {
    expect(validateMeta({ ...goodMeta(), tagline: "  " }, files).join("\n")).toContain("tagline");
    expect(validateMeta({ ...goodMeta(), tagline: "x".repeat(101) }, files).join("\n")).toContain("tagline");
    expect(validateMeta({ ...goodMeta(), tagline: "x".repeat(100) }, files)).toEqual([]);
    expect(validateMeta({ ...goodMeta(), tagline: 5 }, files).join("\n")).toContain("tagline");
  });
  it("rejects missing concepts", () => {
    const m: any = goodMeta(); delete m.concepts;
    expect(validateMeta(m, files).join("\n")).toContain("concepts");
  });
  it("rejects duplicate snippet ids", () => {
    const m = goodMeta(); m.snippets = [ref({ endLine: 25 }), ref({ startLine: 30, endLine: 55 })];
    expect(validateMeta(m, files).join("\n")).toContain("duplicate");
  });
  it("rejects range beyond file length", () => {
    const m = goodMeta(); m.snippets = [ref({ startLine: 90, endLine: 110 })];
    expect(validateMeta(m, { "A.java": 100 }).join("\n")).toContain("beyond");
  });
  it("rejects under 20 and over 80 lines", () => {
    const a = goodMeta(); a.snippets = [ref({ endLine: 19 })];
    expect(validateMeta(a, files).join("\n")).toContain("20");
    const b = goodMeta(); b.snippets = [ref({ endLine: 81 })];
    expect(validateMeta(b, files).join("\n")).toContain("80");
  });
  it("rejects unknown snippet file when files given", () => {
    const m = goodMeta(); m.snippets = [ref({ file: "Nope.java", endLine: 25 })];
    expect(validateMeta(m, files).join("\n")).toContain("Nope.java");
  });
});

import { autoSnippetsWithSkipped } from "./snippets";

const body = (n: number, indent = "        ") => Array.from({ length: n }, (_, i) => `${indent}x += ${i};`);

describe("autoSnippets signature handling", () => {
  it("starts at the first line of a wrapped signature", () => {
    const src = ["class W {", "    public int a(", "            int p,", "            int q) {", ...body(22), "        return p;", "    }", "}"].join("\n");
    const r = autoSnippets("W.java", src);
    expect(r.length).toBe(1);
    expect(src.split("\n")[r[0].startLine - 1]).toContain("class W");
    const big = ["class W {", ...Array(5).fill("    int f;"), "    public int a(", "            int p,", "            int q) {", ...body(72), "    }", "}"].join("\n");
    const r2 = autoSnippets("W.java", big);
    expect(r2.length).toBeGreaterThan(0);
    for (const s of r2) expect(big.split("\n")[s.startLine - 1]).not.toMatch(/^\s*int q\) \{/);
    expect(big.split("\n")[r2[0].startLine - 1]).toContain("public int a(");
  });
  it("handles Allman braces", () => {
    const src = ["class A", "{", "    int f;", "    public int a(int p)", "    {", ...body(80), "    }", "    public int b(int p)", "    {", ...body(20), "    }", "}"].join("\n");
    const lines = src.split("\n");
    const r = autoSnippets("A.java", src);
    expect(r.length).toBeGreaterThan(0);
    for (const s of r) expect(lines[s.startLine - 1].trim()).not.toBe("{");
    expect(lines[r[0].startLine - 1]).toContain("public int");
  });
});

describe("autoSnippetsWithSkipped", () => {
  it("reports an oversize method", () => {
    const src = ["class B {", "    public int huge(int x) {", ...body(88), "        return x;", "    }", method("ok", 20), "}"].join("\n");
    const r = autoSnippetsWithSkipped("B.java", src);
    expect(r.skipped.some((s) => s.reason === "oversize" && s.label.includes("huge"))).toBe(true);
    expect(r.snippets.length).toBe(1);
  });
  it("reports a tiny class", () => {
    const r = autoSnippetsWithSkipped("T.java", "class T {\n    void x() {}\n}\n");
    expect(r.snippets).toEqual([]);
    expect(r.skipped).toEqual([expect.objectContaining({ reason: "undersize", startLine: 1, endLine: 3 })]);
  });
  it("drops nothing on the well-formed sample and covers every method", () => {
    const r = autoSnippetsWithSkipped("Big.java", sample);
    expect(r.skipped).toEqual([]);
    const lines = sample.split("\n");
    lines.forEach((l, i) => {
      if (/public int \w+\(/.test(l)) expect(r.snippets.some((s) => s.startLine <= i + 1 && i + 1 <= s.endLine)).toBe(true);
    });
  });
});

describe("validateMeta start-line sanity", () => {
  it("rejects a snippet starting at a comment tail, brace or blank line", () => {
    const src = ["/**", " * doc", " */", "class A {", "}", "", ...Array(30).fill("int x;")].map((l, i) => (i === 20 ? "}" : l)).join("\n");
    const n = src.split("\n").length;
    for (const start of [3, 5, 6]) {
      const m = goodMeta(); m.snippets = [ref({ startLine: start, endLine: start + 20 })];
      expect(validateMeta(m, { "A.java": n }, { "A.java": src }).join("\n")).toContain("mid-construct");
    }
    const ok = goodMeta(); ok.snippets = [ref({ startLine: 1, endLine: 21 })];
    expect(validateMeta(ok, { "A.java": n }, { "A.java": src })).toEqual([]);
  });
});

describe("CRLF sources", () => {
  const crlf = Array.from({ length: 25 }, (_, i) => `line ${i + 1}`).join("\r\n") + "\r\n";
  it("autoSnippets ignores carriage returns", () => {
    const body = ["class A {", ...Array.from({ length: 22 }, (_, i) => `  int f${i};`), "}"];
    const a = autoSnippets("A.java", body.join("\r\n") + "\r\n");
    const b = autoSnippets("A.java", body.join("\n") + "\n");
    expect(a).toEqual(b);
    expect(a.length).toBe(1);
  });
  it("cutSnippet strips carriage returns", () => {
    const r = cutSnippet(crlf, { id: "x", file: "A.java", startLine: 2, endLine: 4, label: "x" });
    expect(r.code).toBe("line 2\nline 3\nline 4");
    expect(r.code).not.toContain("\r");
  });
});

describe("validateMeta declaration boundaries", () => {
  const mk = (lines: string[], start: number, end: number) => {
    const src = lines.join("\n");
    const m = goodMeta(); m.snippets = [ref({ startLine: start, endLine: end })];
    return validateMeta(m, { "A.java": lines.length }, { "A.java": src }).join("\n");
  };
  const pad = (first: string, n = 22) => [first, ...Array(n - 2).fill("    int y = 0;"), "}"];
  it("accepts valid declaration starts", () => {
    const starts = [
      "public class A {", "final class A<T> extends B<T> {", "public sealed interface A permits B {", "enum A {", "record A(int x) {",
      "@FunctionalInterface", "/**", "/*", "// note", "    @Override", "    public static <T extends Comparable<T>> List<T> f(int x) {",
      "    private final Map<String, List<Integer>> m = new HashMap<>();", "    A(int x) {", "    public A(int x) {", "    abstract void f();",
      "    int[] arr = new int[3];", "    synchronized void f() {", "    default void f() {",
    ];
    for (const s of starts) expect(mk(pad(s), 1, 22), s).toBe("");
  });
  it("rejects statement starts", () => {
    for (const s of ["        this.x = y;", "        return x;", "        foo(x);", "        x = 1;", "        if (x) {", "        else {", "        throw e;", "        } else {", " * cont", "", "    )"]) {
      expect(mk(pad(s), 1, 22), JSON.stringify(s)).toContain("starts");
    }
  });
  it("rejects a last line that is not a closing brace", () => {
    const l = pad("public class A {"); l[21] = "    int z = 1;";
    const out = mk(l, 1, 22);
    expect(out).toContain("s1");
    expect(out).toContain("A.java:22");
    expect(out).toContain("closing brace");
    const b = pad("public class A {"); b[21] = "";
    expect(mk(b, 1, 22)).toContain("closing brace");
    expect(mk(pad("public class A {"), 1, 22)).toBe("");
  });
});
