// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Problem } from "../../lib/data";
import { TypeStep } from "./TypeStep";
import { StatsHud } from "./StatsHud";
import { newRun, recordKeystroke } from "../../lib/stats";
import { XP_KEY, PROGRESS_KEY } from "../../lib/progress";

const confettiFn = vi.fn();
vi.mock("canvas-confetti", () => ({ default: (...a: unknown[]) => confettiFn(...a) }));

const mk = (id: string, code: string) => ({
  id, label: id, code, lines: 1, chars: code.length, file: "A.java",
  html: `<pre class="shiki"><code><span class="line"><span>${code}</span></span></code></pre>`,
});
const problem = {
  id: "q1-x", n: 1, title: "T", category: "c", playbookSection: "S", requirements: [], notes: "", tradeoffs: [],
  concepts: [], thinkItThrough: {}, snippets: [mk("s1", "abcdefgh"), mk("s2", "xyz")],
} as unknown as Problem;
const one = { ...problem, snippets: [problem.snippets[0]] } as Problem;

const box = () => screen.getByLabelText("Type the snippet here") as HTMLTextAreaElement;
const typeAll = (code: string) => { for (let n = 1; n <= code.length; n++) fireEvent.change(box(), { target: { value: code.slice(0, n) } }); };
const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };

beforeEach(() => { localStorage.clear(); confettiFn.mockClear(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-05T10:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("TypeStep", () => {
  it("zero keystrokes: 00:00, WPM 0, accuracy 100", () => {
    render(<TypeStep problem={one} />);
    expect(screen.getByTestId("hud-time").textContent).toBe("00:00");
    expect(screen.getByTestId("hud-wpm").textContent).toBe("0");
    expect(screen.getByTestId("hud-acc").textContent).toBe("100%");
  });

  it("timer starts at first keystroke, not on mount", () => {
    render(<TypeStep problem={one} />);
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(screen.getByTestId("hud-time").textContent).toBe("00:00");
    fireEvent.change(box(), { target: { value: "a" } });
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(screen.getByTestId("hud-time").textContent).toBe("00:03");
  });

  it("mistake then Backspace still lowers accuracy; completes with WPM > 0", () => {
    render(<TypeStep problem={one} />);
    fireEvent.change(box(), { target: { value: "a" } });
    fireEvent.change(box(), { target: { value: "aX" } });
    fireEvent.change(box(), { target: { value: "a" } });
    act(() => { vi.advanceTimersByTime(30_000); });
    for (let n = 2; n <= 8; n++) fireEvent.change(box(), { target: { value: "abcdefgh".slice(0, n) } });
    const acc = Number(screen.getByTestId("res-acc").textContent!.replace("%", ""));
    expect(acc).toBeLessThan(100);
    expect(Number(screen.getByTestId("res-wpm").textContent)).toBeGreaterThan(0);
    expect(screen.getByTestId("res-time").textContent).toBe("00:30");
  });

  it("tiny elapsed time clamps WPM at 400", () => {
    render(<TypeStep problem={{ ...one, snippets: [mk("s1", "a".repeat(200))] } as Problem} />);
    fireEvent.change(box(), { target: { value: "a" } });
    act(() => { vi.advanceTimersByTime(100); });
    for (let n = 2; n <= 200; n++) fireEvent.change(box(), { target: { value: "a".repeat(n) } });
    expect(Number(screen.getByTestId("res-wpm").textContent)).toBe(400);
  });

  it("Restart resets timer and accuracy", () => {
    render(<TypeStep problem={one} />);
    fireEvent.change(box(), { target: { value: "Q" } });
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(screen.getByTestId("hud-acc").textContent).toBe("0%");
    fireEvent.click(screen.getByText("Restart"));
    expect(screen.getByTestId("hud-time").textContent).toBe("00:00");
    expect(screen.getByTestId("hud-acc").textContent).toBe("100%");
  });

  it("first completion grants XP + confetti; second completion of the same snippet does not", async () => {
    render(<TypeStep problem={one} />);
    typeAll("abcdefgh");
    await flush();
    const xp1 = Number(localStorage.getItem(XP_KEY));
    expect(xp1).toBeGreaterThan(0);
    expect(confettiFn).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Retry"));
    typeAll("abcdefgh");
    await flush();
    expect(Number(localStorage.getItem(XP_KEY))).toBe(xp1);
    expect(confettiFn).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("res-xp").textContent).toBe("+0 XP");
    expect(JSON.parse(localStorage.getItem(PROGRESS_KEY)!)["q1-x"].snippets).toEqual(["s1"]);
  });

  it("step completes only after all snippets typed, exactly once", () => {
    const done = vi.fn();
    render(<TypeStep problem={problem} onComplete={done} />);
    typeAll("abcdefgh");
    fireEvent.click(screen.getByText("Next snippet"));
    expect(done).not.toHaveBeenCalled();
    typeAll("xyz");
    fireEvent.click(screen.getByText("Continue"));
    expect(done).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Continue"));
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("works with storage throwing, and no double XP in memory", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("no"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("no"); });
    const done = vi.fn();
    render(<TypeStep problem={one} onComplete={done} />);
    typeAll("abcdefgh");
    fireEvent.click(screen.getByText("Retry"));
    typeAll("abcdefgh");
    expect(screen.getByTestId("res-xp").textContent).toBe("+0 XP");
    fireEvent.click(screen.getByText("Continue"));
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe("shake", () => {
  const area = () => screen.getByTestId("code-area");
  it("applies on wrong char", () => {
    render(<TypeStep problem={one} />);
    fireEvent.change(box(), { target: { value: "Z" } });
    expect(area().className).toContain("shake");
  });
  it("absent under reduced motion", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }));
    render(<TypeStep problem={one} />);
    fireEvent.change(box(), { target: { value: "Z" } });
    expect(area().className).not.toContain("shake");
    vi.unstubAllGlobals();
  });
});

describe("StatsHud", () => {
  it("ticks about every 200ms while active", () => {
    const run = recordKeystroke(newRun(), true, Date.now());
    render(<StatsHud run={run} />);
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(screen.getByTestId("hud-time").textContent).toBe("00:02");
  });
});

describe("TypeStep extras", () => {
  it("keystrokes after completion do not change the stopped run", () => {
    render(<TypeStep problem={one} />);
    typeAll("abcdefgh");
    const acc = screen.getByTestId("hud-acc").textContent;
    fireEvent.change(box(), { target: { value: "abcdefg" } });
    fireEvent.change(box(), { target: { value: "abcdefgX" } });
    expect(screen.getByTestId("hud-acc").textContent).toBe(acc);
  });
  it("switching snippets via dots resets the run", () => {
    render(<TypeStep problem={problem} />);
    fireEvent.change(box(), { target: { value: "Q" } });
    expect(screen.getByTestId("hud-acc").textContent).toBe("0%");
    fireEvent.click(screen.getByLabelText(/^Snippet 2/));
    expect(screen.getByTestId("hud-acc").textContent).toBe("100%");
    expect(screen.getByTestId("hud-time").textContent).toBe("00:00");
  });
  it("Tab indent is auto-filled and not counted as a keystroke", () => {
    const tab = { ...one, snippets: [mk("s1", "\tab")] } as Problem;
    render(<TypeStep problem={tab} />);
    fireEvent.keyDown(box(), { key: "Tab" });
    fireEvent.change(box(), { target: { value: "\ta" } });
    // The Tab press only auto-fills the indent (not a keystroke); "a" is the one real, correct keystroke.
    expect(screen.getByTestId("hud-acc").textContent).toBe("100%");
    fireEvent.change(box(), { target: { value: "\taX" } });
    expect(screen.getByTestId("hud-acc").textContent).toBe("50%");
  });
});
