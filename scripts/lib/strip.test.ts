import { describe, expect, it } from "vitest";
import { stripForTyping as s } from "./strip";

describe("stripForTyping", () => {
  it("drops full-line // comments and the blank line they leave", () => {
    expect(s("int a;\n// note\nint b;")).toBe("int a;\nint b;");
  });
  it("removes trailing // comment and trailing whitespace", () => {
    expect(s("int a = 1; // one\nint b;")).toBe("int a = 1;\nint b;");
  });
  it("removes a block comment mid-line", () => {
    expect(s("int /* x */ a = 1;")).toBe("int  a = 1;");
  });
  it("removes multi-line javadoc and keeps indentation of code", () => {
    const src = "class A {\n    /**\n     * Doc.\n     * @param x y\n     */\n    void f() {}\n}";
    expect(s(src)).toBe("class A {\n    void f() {}\n}");
  });
  it("snippet starting with a javadoc starts at the first code line", () => {
    expect(s("/**\n * Hi\n */\npublic class A {}\n")).toBe("public class A {}");
  });
  it("block comment after code on same line, closing on a later line", () => {
    expect(s("int a; /* start\n still comment */ int b;")).toBe("int a;\n int b;");
  });
  it("a comment between two tokens does not glue them", () => {
    expect(s("int/**/x;")).toBe("int x;");
    expect(s("a /**/ b")).toBe("a  b");
    expect(s("f(/**/x)")).toBe("f(x)");
  });
  it("leaves comment markers inside strings alone", () => {
    expect(s('String u = "http://x"; // c')).toBe('String u = "http://x";');
    expect(s('String u = "/* not */";')).toBe('String u = "/* not */";');
    expect(s('String u = "a\\"//b";')).toBe('String u = "a\\"//b";');
  });
  it("leaves markers inside char literals alone", () => {
    expect(s("char c = '/'; char d = '\\''; // x")).toBe("char c = '/'; char d = '\\'';");
  });
  it("leaves markers inside text blocks alone", () => {
    const src = 'String t = """\n    // keep\n    /* keep */\n    """; // gone';
    expect(s(src)).toBe('String t = """\n    // keep\n    /* keep */\n    """;');
  });
  it("does not mistake division or multiplication for comments", () => {
    expect(s("int a = b / c * d;\nint e = f /g;")).toBe("int a = b / c * d;\nint e = f /g;");
  });
  it("removes blank lines entirely and trims trailing whitespace", () => {
    expect(s("a;   \n\n\n   \nb;\t\n")).toBe("a;\nb;");
  });
  it("handles CRLF input", () => {
    expect(s("a; // x\r\n\r\n/* y */\r\nb;\r\n")).toBe("a;\nb;");
  });
  it("unterminated block comment does not hang or throw", () => {
    expect(s("a;\n/* never closed\nb;")).toBe("a;");
  });
  it("unterminated string ends at the line end", () => {
    expect(s('a = "oops; // c\nb;')).toBe('a = "oops; // c\nb;');
  });
  it("empty input", () => {
    expect(s("")).toBe("");
  });
});
