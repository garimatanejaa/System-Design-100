// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Problem } from "../../lib/data";
import { LessonView } from "./LessonView";
import { PROGRESS_KEY, XP_KEY, XP_STEP, XP_QUESTION } from "../../lib/progress";

const confettiFn = vi.fn();
vi.mock("canvas-confetti", () => ({ default: (...a: unknown[]) => confettiFn(...a) }));

const base = {
  id: "q1-x", n: 1, title: "Thing", category: "Cat",
  requirements: ["Req one", "Req two"], notes: "Some notes", tradeoffs: ["Trade A"],
  concepts: [{ id: "c1", title: "C1", question: "Q", notes: "N", reference: "R" }],
  snippets: [],
};
const plain = base as unknown as Problem;
const rich = { ...base, design: { schema: [], components: [] } } as unknown as Problem;

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const nodes = () => screen.getAllByRole("button", { name: /^Step \d/ });
const prog = () => JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "{}");

describe("LessonView", () => {
  it("shows 3 nodes without design and 5 with", () => {
    render(<LessonView problem={plain} />);
    expect(nodes()).toHaveLength(3);
    cleanup();
    render(<LessonView problem={rich} />);
    expect(nodes()).toHaveLength(5);
  });

  it("only step 1 is available initially", () => {
    render(<LessonView problem={plain} />);
    const n = nodes();
    expect(n[0].getAttribute("aria-current")).toBe("step");
    expect(n[1].getAttribute("aria-label")).toMatch(/locked/);
    expect(n[2].getAttribute("aria-label")).toMatch(/locked/);
    expect(screen.getByText("Req one")).toBeTruthy();
    expect(screen.getByText("Some notes")).toBeTruthy();
    expect(screen.getByText("Trade A")).toBeTruthy();
  });

  it("CONTINUE on Learn marks done, advances, persists, grants XP", () => {
    render(<LessonView problem={plain} />);
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(prog()["q1-x"].done).toEqual(["learn"]);
    expect(Number(localStorage.getItem(XP_KEY))).toBe(XP_STEP);
    expect(nodes()[1].getAttribute("aria-current")).toBe("step");
    expect(nodes()[0].getAttribute("aria-label")).toMatch(/done/);
  });

  it("locked step has no Continue; Skip skips all earlier unresolved steps and keeps the step", () => {
    render(<LessonView problem={rich} />);
    fireEvent.click(nodes()[3]);
    expect(screen.queryByRole("button", { name: /continue/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^skip/i }));
    expect(localStorage.getItem(XP_KEY)).toBeNull();
    expect(prog()["q1-x"].skipped).toEqual(["learn", "schema", "design"]);
    expect(nodes()[3].getAttribute("aria-current")).toBe("step");
    expect(nodes()[3].getAttribute("aria-label")).toMatch(/available/);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
  });

  it("deep link recall + Skip stays on recall", () => {
    render(<LessonView problem={plain} initialStep="recall" initialConceptId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: /^skip/i }));
    expect(nodes()[2].getAttribute("aria-current")).toBe("step");
    expect(prog()["q1-x"].skipped).toEqual(["learn", "type"]);
  });

  it("re-completion with storage throwing awards no extra XP", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("no"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("no"); });
    render(<LessonView problem={plain} />);
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(screen.getByText("10 XP")).toBeTruthy();
    fireEvent.click(nodes()[0]);
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(screen.getByText("10 XP")).toBeTruthy();
  });

  it("fires finished banner once when last step completes", () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ "q1-x": { done: ["learn", "type"], skipped: [], snippets: [] } }));
    render(<LessonView problem={plain} initialStep="recall" next={{ id: "q2", title: "Next Q" }} />);
    expect(screen.queryByText(/question complete/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /reveal reference/i }));
    fireEvent.click(screen.getByRole("button", { name: "Recalled" }));
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(screen.getAllByText(/question complete/i)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(screen.getAllByText(/question complete/i)).toHaveLength(1);
    expect(Number(localStorage.getItem(XP_KEY))).toBe(XP_STEP + XP_QUESTION);
    expect(screen.getByRole("link", { name: /next q/i })).toBeTruthy();
  });

  it("deep link starts on recall even when earlier steps are locked", () => {
    render(<LessonView problem={plain} initialStep="recall" initialConceptId="c1" />);
    expect(nodes()[2].getAttribute("aria-current")).toBe("step");
    expect(screen.getAllByText(/C1/).length).toBeGreaterThan(0);
  });

  it("renders when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("no"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("no"); });
    render(<LessonView problem={plain} />);
    expect(nodes()).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(nodes()[1].getAttribute("aria-current")).toBe("step");
  });

  it("type step: no Continue until all snippets typed; enabled when pre-typed", () => {
    const mkS = (id: string, code: string) => ({ id, label: id, code, lines: 1, chars: code.length, file: "A.java",
      html: `<pre class="shiki"><code><span class="line"><span>${code}</span></span></code></pre>` });
    const p = { ...base, snippets: [mkS("s1", "ab")] } as unknown as Problem;
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ "q1-x": { done: ["learn"], skipped: [], snippets: [] } }));
    render(<LessonView problem={p} />);
    expect(screen.queryByRole("button", { name: /^continue$/i })).toBeNull();
    const ta = screen.getByLabelText("Type the snippet here");
    fireEvent.change(ta, { target: { value: "a" } });
    fireEvent.change(ta, { target: { value: "ab" } });
    expect(screen.getAllByRole("button", { name: /^continue$/i }).length).toBeGreaterThan(0);
    cleanup();
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ "q1-x": { done: ["learn"], skipped: [], snippets: ["s1"] } }));
    render(<LessonView problem={p} />);
    expect(screen.getAllByRole("button", { name: /^continue$/i }).length).toBeGreaterThan(0);
  });

  it("frames the question: back link, eyebrow with number and track, tagline, level, step eyebrow", () => {
    render(<LessonView problem={{ ...plain, n: 3, track: "Commerce", tagline: "Pitch line", level: "Advanced" } as Problem} />);
    expect(screen.getByRole("link", { name: /back to all problems/i }).textContent).toContain("Library");
    expect(screen.getByText("Question 03")).toBeTruthy();
    expect(screen.getByText("Commerce").className).toContain("tag-commerce");
    expect(screen.getByText("Pitch line")).toBeTruthy();
    expect(screen.getByText("Advanced")).toBeTruthy();
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
  });

  it("marks stepper states for styling: current, done, locked, skipped", () => {
    render(<LessonView problem={plain} />);
    const items = () => nodes().map((b) => b.closest("li")!);
    expect(items()[0].getAttribute("data-current")).toBe("true");
    expect(items()[1].getAttribute("data-state")).toBe("locked");
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(items()[0].getAttribute("data-state")).toBe("done");
    expect(items()[1].getAttribute("data-current")).toBe("true");
  });
});
