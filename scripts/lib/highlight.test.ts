import { describe, it, expect } from "vitest";
import { highlightJava } from "./highlight";

const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

describe("highlightJava round trip", () => {
  it("html text content equals the input code", async () => {
    const code = [
      "class A<T extends Comparable<T>> {",
      "\tboolean f(Map<String, List<Integer>> m, int a, int b) {",
      '\t\tif (a < b && b > 0 || "x&y".equals(\'"\')) return a >= b;',
      '\t\tString s = "say \\"hi\\" <b>";',
      "\t\treturn false;",
      "\t}",
      "}",
    ].join("\n");
    const html = await highlightJava(code);
    expect(textOf(html)).toBe(code);
  });
});
