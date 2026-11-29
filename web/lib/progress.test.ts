import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addXp, isFinished, markSnippetTyped, markStepDone, questionFraction, readProgress, readStreak, readXp,
  skipStep, stepsFor, stepState, touchStreak, xpForSnippet, ACTIVITY_KEY, ACTIVITY_CAP, readActivity, recordActivity, weekActivity, type QuestionProgress,
} from "./progress";
import { prefersReducedMotion } from "./motion";

function fake(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() { return m.size; },
  } as Storage;
}
const S3 = stepsFor({});
const S5 = stepsFor({ design: {} });
const throwing = () => { throw new Error("denied"); };
afterEach(() => vi.unstubAllGlobals());

describe("steps", () => {
  it("stepsFor", () => {
    expect(stepsFor({})).toEqual(["learn", "type", "recall"]);
    expect(stepsFor({ design: {} })).toEqual(["learn", "schema", "design", "type", "recall"]);
  });
  it("stepState chain", () => {
    const steps = stepsFor({});
    expect(stepState(undefined, "learn", steps)).toBe("available");
    expect(stepState(undefined, "type", steps)).toBe("locked");
    const q: QuestionProgress = { done: ["learn"], skipped: [], snippets: [] };
    expect(stepState(q, "learn", steps)).toBe("done");
    expect(stepState(q, "type", steps)).toBe("available");
    expect(stepState(q, "recall", steps)).toBe("locked");
    const q2: QuestionProgress = { done: ["learn"], skipped: ["type"], snippets: [] };
    expect(stepState(q2, "type", steps)).toBe("skipped");
    expect(stepState(q2, "recall", steps)).toBe("available");
  });
});

describe("progress storage", () => {
  it("markStepDone / finish", () => {
    vi.stubGlobal("localStorage", fake());
    expect(markStepDone("q1", "learn", S3)).toEqual({ newlyDone: true, questionFinished: false });
    expect(markStepDone("q1", "learn", S3).newlyDone).toBe(false);
    markStepDone("q1", "type", S3);
    expect(markStepDone("q1", "recall", S3)).toEqual({ newlyDone: true, questionFinished: true });
  });
  it("not finished when a step skipped", () => {
    vi.stubGlobal("localStorage", fake());
    markStepDone("q1", "learn", S3);
    skipStep("q1", "type");
    expect(markStepDone("q1", "recall", S3).questionFinished).toBe(false);
    const q = readProgress().q1;
    expect(isFinished(q, stepsFor({}))).toBe(false);
    expect(questionFraction(q, stepsFor({}))).toBeCloseTo(2 / 3);
  });
  it("done removes skipped", () => {
    vi.stubGlobal("localStorage", fake());
    skipStep("q1", "type");
    markStepDone("q1", "type", S3);
    expect(readProgress().q1.skipped).toEqual([]);
  });
  it("snippets", () => {
    vi.stubGlobal("localStorage", fake());
    expect(markSnippetTyped("q1", "s1")).toBe(true);
    expect(markSnippetTyped("q1", "s1")).toBe(false);
  });
  it("fraction of undefined", () => expect(questionFraction(undefined, ["learn"])).toBe(0));
});

describe("markStepDone regressions", () => {
  it("design question with only learn/type/recall is not finished", () => {
    vi.stubGlobal("localStorage", fake());
    markStepDone("q", "learn", S5);
    markStepDone("q", "type", S5);
    expect(markStepDone("q", "recall", S5).questionFinished).toBe(false);
  });
  it("out of order finishes exactly once", () => {
    vi.stubGlobal("localStorage", fake());
    const res = (["recall", "learn", "type", "schema", "design"] as const).map((s) => markStepDone("q", s, S5).questionFinished);
    expect(res).toEqual([false, false, false, false, true]);
    expect(markStepDone("q", "design", S5)).toEqual({ newlyDone: false, questionFinished: false });
  });
  it("addXp/xpForSnippet guards", () => {
    vi.stubGlobal("localStorage", fake());
    addXp(10);
    expect(addXp(NaN)).toBe(10);
    expect(addXp(-5)).toBe(10);
    expect(addXp(0)).toBe(10);
    expect(xpForSnippet(NaN, false)).toBe(10);
    expect(xpForSnippet(500, false)).toBe(20);
    expect(xpForSnippet(-5, false)).toBe(10);
  });
});

describe("xp", () => {
  it("formula", () => {
    expect(xpForSnippet(97, true)).toBe(25);
    expect(xpForSnippet(100, false)).toBe(20);
  });
  it("adds", () => {
    vi.stubGlobal("localStorage", fake());
    expect(readXp()).toBe(0);
    expect(addXp(10)).toBe(10);
    expect(addXp(5)).toBe(15);
    expect(readXp()).toBe(15);
  });
});

describe("streak", () => {
  it("cases", () => {
    vi.stubGlobal("localStorage", fake());
    expect(readStreak()).toEqual({ count: 0, last: null });
    expect(touchStreak(new Date(2026, 10, 29, 10))).toEqual({ count: 1, last: "2026-11-29" });
    expect(touchStreak(new Date(2026, 10, 29, 23))).toEqual({ count: 1, last: "2026-11-29" });
    expect(touchStreak(new Date(2026, 10, 30, 1))).toEqual({ count: 2, last: "2026-11-30" });
    expect(touchStreak(new Date(2026, 11, 3, 1))).toEqual({ count: 1, last: "2026-12-03" });
    expect(readStreak()).toEqual({ count: 1, last: "2026-12-03" });
  });
  it("month rollover", () => {
    vi.stubGlobal("localStorage", fake());
    touchStreak(new Date(2026, 10, 30));
    expect(touchStreak(new Date(2026, 11, 1)).count).toBe(2);
  });
});

describe("resilience", () => {
  it("throwing storage", () => {
    vi.stubGlobal("localStorage", { getItem: throwing, setItem: throwing, removeItem: throwing });
    expect(readProgress()).toEqual({});
    expect(() => markStepDone("q", "learn", S3)).not.toThrow();
    expect(() => skipStep("q", "learn")).not.toThrow();
    expect(() => markSnippetTyped("q", "s")).not.toThrow();
    expect(readXp()).toBe(0);
    expect(() => addXp(5)).not.toThrow();
    expect(readStreak()).toEqual({ count: 0, last: null });
    expect(() => touchStreak(new Date())).not.toThrow();
  });
  it("corrupt json", () => {
    const s = fake();
    for (const k of ["progress", "xp", "streak"]) s.setItem(`archetype:${k}:v1`, "{bad");
    vi.stubGlobal("localStorage", s);
    expect(readProgress()).toEqual({});
    expect(readXp()).toBe(0);
    expect(readStreak()).toEqual({ count: 0, last: null });
  });
  it("wrong-shaped json", () => {
    const s = fake();
    s.setItem("archetype:progress:v1", "[1]");
    s.setItem("archetype:xp:v1", '"x"');
    s.setItem("archetype:streak:v1", "5");
    vi.stubGlobal("localStorage", s);
    expect(readProgress()).toEqual({});
    expect(readXp()).toBe(0);
    expect(readStreak()).toEqual({ count: 0, last: null });
  });
});

describe("motion", () => {
  it("false without matchMedia", () => expect(prefersReducedMotion()).toBe(false));
  it("reads matchMedia", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    expect(prefersReducedMotion()).toBe(true);
  });
});

describe("activity log", () => {
  it("records de-duplicated local dates and reads them back", () => {
    vi.stubGlobal("localStorage", fake());
    expect(readActivity()).toEqual([]);
    recordActivity(new Date(2026, 10, 29, 9));
    recordActivity(new Date(2026, 10, 29, 22));
    recordActivity(new Date(2026, 10, 30, 1));
    expect(readActivity()).toEqual(["2026-11-29", "2026-11-30"]);
  });
  it("touchStreak also records activity, even when the streak is unchanged", () => {
    vi.stubGlobal("localStorage", fake());
    touchStreak(new Date(2026, 10, 29, 10));
    touchStreak(new Date(2026, 10, 29, 11));
    expect(readActivity()).toEqual(["2026-11-29"]);
  });
  it("caps at 60 entries, keeping the newest", () => {
    vi.stubGlobal("localStorage", fake());
    for (let i = 0; i < ACTIVITY_CAP + 5; i++) recordActivity(new Date(2026, 0, 1 + i));
    const log = readActivity();
    expect(log).toHaveLength(ACTIVITY_CAP);
    expect(log[log.length - 1]).toBe("2026-03-06");
    expect(log[0]).toBe("2026-01-06");
  });
  it("ignores corrupt stored values", () => {
    const s = fake();
    s.setItem(ACTIVITY_KEY, JSON.stringify(["2026-11-29", 5, null, "nope"]));
    vi.stubGlobal("localStorage", s);
    expect(readActivity()).toEqual(["2026-11-29"]);
    s.setItem(ACTIVITY_KEY, "{bad");
    expect(readActivity()).toEqual([]);
  });
  it("weekActivity marks Mon..Sun of the week containing now", () => {
    const s = fake();
    s.setItem(ACTIVITY_KEY, JSON.stringify(["2026-11-22", "2026-11-23", "2026-11-25", "2026-11-29", "2026-11-30"]));
    vi.stubGlobal("localStorage", s);
    // Wed 2026-11-25: week is Mon 23 .. Sun 29
    expect(weekActivity(new Date(2026, 10, 25))).toEqual([true, false, true, false, false, false, true]);
  });
  it("treats Sunday as the last day of its week and Monday as the first of the next", () => {
    const s = fake();
    s.setItem(ACTIVITY_KEY, JSON.stringify(["2026-11-29", "2026-11-30"]));
    vi.stubGlobal("localStorage", s);
    expect(new Date(2026, 10, 29).getDay()).toBe(0);
    expect(weekActivity(new Date(2026, 10, 29, 23))).toEqual([false, false, false, false, false, false, true]);
    expect(weekActivity(new Date(2026, 10, 30))).toEqual([true, false, false, false, false, false, false]);
  });
  it("handles month boundaries inside a week", () => {
    const s = fake();
    s.setItem(ACTIVITY_KEY, JSON.stringify(["2026-12-01"]));
    vi.stubGlobal("localStorage", s);
    // Thu 2026-12-03: week is Mon Nov 30 .. Sun Dec 6
    expect(weekActivity(new Date(2026, 11, 3))).toEqual([false, true, false, false, false, false, false]);
  });
  it("does not throw when storage throws", () => {
    vi.stubGlobal("localStorage", { getItem: throwing, setItem: throwing, removeItem: throwing });
    expect(readActivity()).toEqual([]);
    expect(() => recordActivity(new Date())).not.toThrow();
    expect(weekActivity(new Date())).toEqual([false, false, false, false, false, false, false]);
  });
});
