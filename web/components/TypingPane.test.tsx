// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TypingPane } from "./TypingPane";
import { readHistory } from "../lib/storage";
import type { Problem } from "../lib/data";

const code = "int a = 1;\nint b = 2;";
const html =
  '<pre class="shiki"><code><span class="line"><span style="--shiki-dark:#f00">int</span><span> a = 1;</span></span>\n<span class="line"><span>int b = 2;</span></span></code></pre>';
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
    fireEvent.change(box(), { target: { value: code + "x" } });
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

describe("buildGhost with real Shiki output", () => {
  it("keeps one span per char aligned with code", async () => {
    const { readFileSync } = await import("node:fs");
    const { buildGhost } = await import("./TypingPane");
    const ps = JSON.parse(readFileSync("web/public/data/problems.json", "utf8")) as Problem[];
    const s = ps[0].snippets[0];
    const doc = new DOMParser().parseFromString(buildGhost(s.code, s.html), "text/html");
    const spans = [...doc.querySelectorAll("span[data-s]")];
    expect(spans.map((x) => x.textContent).join("")).toBe(s.code);
    expect(doc.querySelector(".shiki")).toBeTruthy();
  });
});
