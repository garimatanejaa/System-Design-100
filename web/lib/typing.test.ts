import { describe, expect, it } from "vitest";
import { matchProgress, normalize } from "./typing";

const T = { tabIndents: false };
const code = "function a() {\n    return \"x\";\n}\n";

describe("typing", () => {
  it("exact text completes", () => {
    const r = matchProgress(code, code, T);
    expect(r).toMatchObject({ typed: code.length, total: code.length, ok: true, firstMismatchLine: null, complete: true });
  });
  it("partial is ok but not complete", () => {
    const r = matchProgress(code, "func", T);
    expect(r).toMatchObject({ typed: 4, ok: true, complete: false, firstMismatchLine: null });
  });
  it("reports 1-based mismatch line", () => {
    const r = matchProgress("a\nb\nc\nd", "a\nb\nX", T);
    expect(r.ok).toBe(false);
    expect(r.firstMismatchLine).toBe(3);
    expect(r.complete).toBe(false);
  });
  it("clamps typing past the end", () => {
    const r = matchProgress("ab", "abcdef", T);
    expect(r.typed).toBeLessThanOrEqual(r.total);
    expect(r.typed).toBe(2);
    expect(r.complete).toBe(false);
    expect(r.ok).toBe(false);
  });
  it("tab is a mismatch when tabIndents is false", () => {
    const r = matchProgress("    x", "\tx", T);
    expect(r.ok).toBe(false);
    expect(r.firstMismatchLine).toBe(1);
  });
  it("tab consumes the whole indent unit when tabIndents is true", () => {
    const r = matchProgress("if (a) {\n  b();\n}", "if (a) {\n\tb();\n}", { tabIndents: true });
    expect(r).toMatchObject({ ok: true, complete: true });
  });
  it("tab uses default unit of 4 when target has no indentation", () => {
    expect(matchProgress("    x", "\tx", { tabIndents: true }).complete).toBe(true);
  });
  it("tab not at indentation is a mismatch", () => {
    expect(matchProgress("a    b", "a\tb", { tabIndents: true }).ok).toBe(false);
  });
  it("nested indent: two tabs = two units", () => {
    expect(matchProgress("a\n  b\n    c", "a\n\tb\n\t\tc", { tabIndents: true }).complete).toBe(true);
  });
  it("CRLF typed equals LF target", () => {
    expect(matchProgress("a\nb\n", "a\r\nb\r\n", T).complete).toBe(true);
    expect(normalize("a\r\nb")).toBe("a\nb");
  });
  it("unicode quote mismatches on correct line", () => {
    const r = matchProgress('a\nb\nsay("hi")', "a\nb\nsay(“hi", T);
    expect(r.ok).toBe(false);
    expect(r.firstMismatchLine).toBe(3);
  });
  it("correctly typed emoji matches and completes", () => {
    const r = matchProgress("a\n\u{1F600}b", "a\n\u{1F600}b", T);
    expect(r).toMatchObject({ ok: true, complete: true, firstMismatchLine: null });
  });
  it("wrong emoji mismatches on the right line", () => {
    const r = matchProgress("a\nb\n\u{1F600}", "a\nb\n\u{1F601}", T);
    expect(r.ok).toBe(false);
    expect(r.firstMismatchLine).toBe(3);
  });
});
