// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TypingPane } from "./TypingPane";
import { readHistory } from "../lib/storage";
import type { Problem } from "../lib/data";

const code = "int a = 1;\nint b = 2;";
const html =
  '<pre class="hl"><code><span class="kt">int</span><span class="w"> </span><span class="n">a</span><span class="w"> </span><span class="o">=</span><span class="w"> </span><span class="mi">1</span><span class="p">;</span><span class="w">\n</span><span class="kt">int</span><span class="w"> </span><span class="n">b</span><span class="w"> </span><span class="o">=</span><span class="w"> </span><span class="mi">2</span><span class="p">;</span></code></pre>';
const problem = {
  id: "q01-x", n: 1, title: "T", category: "c", playbookSection: "Sec A", requirements: [], notes: "", tradeoffs: [],
  concepts: [], thinkItThrough: { "Why?": ["a"] },
  snippets: [{ id: "s1", label: "One", code, html, lines: 2, chars: code.length, file: "A.java" }],
} as unknown as Problem;

const box = () => screen.getByLabelText("Type the snippet here") as HTMLTextAreaElement;

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TypingPane", () => {
  it("typing the full snippet shows exact and records history once", () => {
    render(<TypingPane problem={problem} />);
    fireEvent.change(box(), { target: { value: code } });
    expect(screen.getByRole("status").textContent).toContain("exact");
    // Backspace then retype the last char without Restart: same completion, no new entry.
    fireEvent.change(box(), { target: { value: code.slice(0, -1) } });
    fireEvent.change(box(), { target: { value: code } });
    const h = readHistory();
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ kind: "typing", problemId: "q01-x", refId: "s1", result: "exact" });
  });

  it("wrong char shows mismatch with the right line", () => {
    render(<TypingPane problem={problem} />);
    fireEvent.change(box(), { target: { value: "int a = 1;\nint X" } });
    expect(screen.getByRole("status").textContent).toContain("mismatch (line 2)");
    expect(document.querySelectorAll(".tp-w").length).toBe(1);
  });

  it("ignores paste and over-length input", () => {
    render(<TypingPane problem={problem} />);
    const ev = new Event("paste", { bubbles: true, cancelable: true });
    box().dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    fireEvent.change(box(), { target: { value: code } });
    fireEvent.change(box(), { target: { value: code + "zz" } });
    expect(box().value).toBe(code);
  });

  it("Restart clears input", () => {
    render(<TypingPane problem={problem} />);
    fireEvent.change(box(), { target: { value: "int" } });
    fireEvent.click(screen.getByText("Restart"));
    expect(box().value).toBe("");
    expect(screen.getByRole("status").textContent).toContain("0 / 21");
  });

  it("notes persist across remount and Source footer shows", () => {
    const { unmount } = render(<TypingPane problem={problem} />);
    fireEvent.change(screen.getByPlaceholderText("Explain it, or sketch the change…"), { target: { value: "my note" } });
    unmount();
    render(<TypingPane problem={problem} />);
    expect((screen.getByPlaceholderText("Explain it, or sketch the change…") as HTMLTextAreaElement).value).toBe("my note");
    expect(screen.getByText("Source: Playbook Q1 · Sec A")).toBeTruthy();
  });

  it("renders and types when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("x"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("x"); });
    render(<TypingPane problem={problem} />);
    fireEvent.change(box(), { target: { value: "i" } });
    fireEvent.change(screen.getByPlaceholderText("Explain it, or sketch the change…"), { target: { value: "n" } });
    expect(screen.getByRole("status").textContent).toContain("1 / 21");
  });

  it("shows empty state with no snippets", () => {
    render(<TypingPane problem={{ ...problem, snippets: [] }} />);
    expect(screen.getByText("No Java snippets for this question yet.")).toBeTruthy();
  });
});

const indented = "a {\n    b;\n}";
const problem2 = {
  ...problem,
  snippets: [
    { id: "s1", label: "One", code: indented, html: "<pre><code>" + indented + "</code></pre>", lines: 3, chars: indented.length, file: "A.java" },
    { id: "s2", label: "Two", code, html, lines: 2, chars: code.length, file: "B.java" },
  ],
} as unknown as Problem;

describe("TypingPane extras", () => {
  it("Restart then re-complete records a second entry", () => {
    render(<TypingPane problem={problem} />);
    fireEvent.change(box(), { target: { value: code } });
    fireEvent.click(screen.getByText("Restart"));
    fireEvent.change(box(), { target: { value: code } });
    expect(readHistory()).toHaveLength(2);
  });

  // Replaced behaviour: the "Tab indents" toggle is gone (indent is auto-filled), and Tab is never
  // intercepted so keyboard users can move focus out of the typing box.
  it("Tab is not intercepted and does not touch the value; no Tab indents checkbox", () => {
    render(<TypingPane problem={problem2} />);
    fireEvent.change(box(), { target: { value: "a {\n" } });
    expect(box().value).toBe("a {\n    ");
    expect(fireEvent.keyDown(box(), { key: "Tab" })).toBe(true);
    expect(box().value).toBe("a {\n    ");
    expect(screen.queryByLabelText("Tab indents")).toBeNull();
  });

  it("Escape still leaves the box", () => {
    render(<TypingPane problem={problem2} />);
    box().focus();
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(document.activeElement).not.toBe(box());
  });

  it("Prev/Next switch snippets", () => {
    render(<TypingPane problem={problem2} />);
    expect(screen.getByText("One")).toBeTruthy();
    expect((screen.getByText("Prev") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Next"));
    expect(screen.getByText("Two")).toBeTruthy();
    expect((screen.getByText("Next") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Prev"));
    expect(screen.getByText("One")).toBeTruthy();
  });

  it("arrow keys are blocked and selection is forced to the end", () => {
    render(<TypingPane problem={problem} />);
    fireEvent.change(box(), { target: { value: "int" } });
    expect(fireEvent.keyDown(box(), { key: "ArrowLeft" })).toBe(false);
    box().setSelectionRange(0, 1);
    fireEvent.select(box());
    expect(box().selectionStart).toBe(3);
  });
});

describe("buildGhost with chroma output", () => {
  const spansOf = (h: string) => [...new DOMParser().parseFromString(h, "text/html").querySelectorAll("span[data-s]")];

  it("emits one span per code point with UTF-16 offsets, keeping token classes", async () => {
    const { buildGhost } = await import("./TypingPane");
    // Shaped like the Go API's chroma output: entities for < > & and a double quote, a tab, `w` whitespace spans, an astral char.
    const code = 'if (a < b && c > "x\u{1F600}") {\n\treturn;\n}';
    const html =
      '<pre class="hl"><code><span class="k">if</span><span class="w"> </span><span class="p">(</span><span class="n">a</span><span class="w"> </span>' +
      '<span class="o">&lt;</span><span class="w"> </span><span class="n">b</span><span class="w"> </span><span class="o">&amp;&amp;</span><span class="w"> </span>' +
      '<span class="n">c</span><span class="w"> </span><span class="o">&gt;</span><span class="w"> </span><span class="s">&#34;x\u{1F600}&#34;</span><span class="p">)</span><span class="w"> </span><span class="p">{</span><span class="w">\n\t</span>' +
      '<span class="k">return</span><span class="p">;</span><span class="w">\n</span><span class="p">}</span></code></pre>';
    const out = buildGhost(code, html);
    const doc = new DOMParser().parseFromString(out, "text/html");
    const spans = spansOf(out);
    const cps = [...code];
    expect(spans.length).toBe(cps.length);
    let off = 0;
    spans.forEach((sp, i) => {
      expect(sp.textContent).toBe(cps[i]);
      expect(Number(sp.getAttribute("data-s"))).toBe(off);
      expect(code.slice(off, off + cps[i].length)).toBe(cps[i]);
      off += cps[i].length;
    });
    expect(spans.map((x) => x.textContent).join("")).toBe(code);
    expect(doc.querySelector("pre.hl > code")).toBeTruthy();
    expect(doc.querySelector("span.k > span[data-s]")?.textContent).toBe("i");
    expect(doc.querySelector("span.s > span[data-s]")?.textContent).toBe('"');
    expect(spans.some((x) => x.textContent === "\t")).toBe(true);
    expect(spans.some((x) => x.textContent === "\u{1F600}")).toBe(true);
  });

  it("falls back to plain per-char spans when the html text differs from the code", async () => {
    const { buildGhost } = await import("./TypingPane");
    const out = buildGhost("a<b", '<pre class="hl"><code><span class="k">zzz</span></code></pre>');
    const spans = spansOf(out);
    expect(spans.map((x) => x.textContent).join("")).toBe("a<b");
    expect(spans.map((x) => x.getAttribute("data-s"))).toEqual(["0", "1", "2"]);
    expect(out).toContain('<pre class="hl">');
    expect(out).not.toContain("k");
  });
});

describe("TypingPane callbacks", () => {
  it("onKeystroke fires per typed char (incl. later deleted); onComplete once; hideNav", () => {
    const ks: boolean[] = [];
    const done = vi.fn();
    render(<TypingPane problem={problem} hideNav onKeystroke={(c) => ks.push(c)} onComplete={done} />);
    fireEvent.change(box(), { target: { value: "i" } });
    fireEvent.change(box(), { target: { value: "iX" } });
    fireEvent.change(box(), { target: { value: "i" } });
    expect(ks).toEqual([true, false]);
    fireEvent.change(box(), { target: { value: code } });
    fireEvent.change(box(), { target: { value: code.slice(0, -1) } });
    fireEvent.change(box(), { target: { value: code } });
    expect(done).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Prev")).toBeNull();
  });
});

describe("whitespace leniency", () => {
  // Intentionally replaces the old "type the indentation yourself" behaviour: indent is auto-filled.
  const src = "a {\n    b;\n    c;\n}";
  const p = {
    ...problem,
    snippets: [{ id: "s1", label: "One", code: src, html: "<pre><code>" + src + "</code></pre>", lines: 4, chars: src.length, file: "A.java" }],
  } as unknown as Problem;
  const type = (...keys: string[]) => {
    for (const k of keys) fireEvent.change(box(), { target: { value: box().value + k } });
  };

  it("Enter auto-fills the next line's indent", () => {
    render(<TypingPane problem={p} />);
    type("a", " ", "{", "\n");
    expect(box().value).toBe("a {\n    ");
  });

  it("Space and Tab at the start of line content are ignored and not counted", () => {
    const ks: boolean[] = [];
    render(<TypingPane problem={p} onKeystroke={(c) => ks.push(c)} />);
    type("a", " ", "{", "\n");
    const before = ks.length;
    type(" ", " ");
    fireEvent.keyDown(box(), { key: "Tab" });
    expect(box().value).toBe("a {\n    ");
    expect(ks.length).toBe(before);
    expect(screen.getByRole("status").textContent).toContain("match");
  });

  it("typing the snippet without any indentation completes", () => {
    const done = vi.fn();
    render(<TypingPane problem={p} onComplete={done} />);
    type(..."a {\nb;\nc;\n}");
    expect(box().value).toBe(src);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("auto-filled indent is not counted as keystrokes", () => {
    const ks: boolean[] = [];
    render(<TypingPane problem={p} onKeystroke={(c) => ks.push(c)} />);
    type(..."a {\nb;\nc;\n}");
    expect(ks.length).toBe("a {\nb;\nc;\n}".length);
    expect(ks.every(Boolean)).toBe(true);
  });

  it("first line indent is auto-filled too", () => {
    const ind = "    x;\n    y;";
    const q = { ...p, snippets: [{ ...p.snippets[0], code: ind, html: "<pre><code>" + ind + "</code></pre>" }] } as unknown as Problem;
    render(<TypingPane problem={q} />);
    type("x");
    expect(box().value).toBe("    x");
  });

  it("Backspace over an auto-filled indent removes the whole run and the newline", () => {
    render(<TypingPane problem={p} />);
    type("a", " ", "{", "\n");
    fireEvent.change(box(), { target: { value: box().value.slice(0, -1) } });
    expect(box().value).toBe("a {");
  });

  it("a mistyped Enter does not auto-fill", () => {
    render(<TypingPane problem={p} />);
    type("a", "X", "\n");
    expect(box().value).toBe("aX\n");
  });

  it("multi-char deletion landing right after a newline refills the indent", () => {
    render(<TypingPane problem={p} />);
    type(..."a {\nb;");
    expect(box().value).toBe("a {\n    b;");
    fireEvent.change(box(), { target: { value: "a {\n" } }); // Ctrl+Backspace / selection delete
    expect(box().value).toBe("a {\n    ");
  });

  it("deleting back into the middle of a line adds nothing", () => {
    render(<TypingPane problem={p} />);
    type(..."a {\nb;");
    fireEvent.change(box(), { target: { value: "a {\n    " } }); // wipes "b;" only
    fireEvent.change(box(), { target: { value: "a" } });
    expect(box().value).toBe("a");
  });
});
