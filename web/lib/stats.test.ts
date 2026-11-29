import { afterEach, describe, expect, it, vi } from "vitest";
import { accuracy, elapsedMs, getBest, newRun, recordKeystroke, saveBest, stopRun, wpm } from "./stats";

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
const throwing = () => { throw new Error("denied"); };
afterEach(() => vi.unstubAllGlobals());

describe("wpm", () => {
  it("computes", () => expect(wpm(50, 60000)).toBe(10));
  it("zero ms", () => expect(wpm(0, 0)).toBe(0));
  it("clamps", () => expect(wpm(1000, 1)).toBe(400));
});

describe("run", () => {
  it("sets startedAt once", () => {
    let r = recordKeystroke(newRun(), true, 100);
    r = recordKeystroke(r, true, 200);
    expect(r.startedAt).toBe(100);
    expect(r.keystrokes).toBe(2);
  });
  it("accuracy", () => {
    let r = newRun();
    for (let i = 0; i < 9; i++) r = recordKeystroke(r, true, i);
    r = recordKeystroke(r, false, 10);
    expect(accuracy(r)).toBe(90);
    expect(accuracy(newRun())).toBe(100);
  });
  it("elapsed and stop", () => {
    expect(elapsedMs(newRun(), 500)).toBe(0);
    const r = recordKeystroke(newRun(), true, 100);
    expect(elapsedMs(r, 400)).toBe(300);
    const s = stopRun(r, 600);
    expect(elapsedMs(s, 9999)).toBe(500);
  });
});

describe("best", () => {
  it("saves only when beaten", () => {
    vi.stubGlobal("localStorage", fake());
    expect(getBest("a")).toBeNull();
    expect(saveBest("a", { wpm: 30, accuracy: 90 })).toBe(true);
    expect(saveBest("a", { wpm: 20, accuracy: 100 })).toBe(false);
    expect(getBest("a")).toEqual({ wpm: 30, accuracy: 90 });
    expect(saveBest("a", { wpm: 40, accuracy: 95 })).toBe(true);
    expect(getBest("a")).toEqual({ wpm: 40, accuracy: 95 });
  });
  it("throwing storage", () => {
    vi.stubGlobal("localStorage", { getItem: throwing, setItem: throwing, removeItem: throwing });
    expect(getBest("a")).toBeNull();
    expect(() => saveBest("a", { wpm: 1, accuracy: 1 })).not.toThrow();
  });
  it("corrupt json", () => {
    const s = fake();
    s.setItem("archetype:best:v1", "{bad");
    vi.stubGlobal("localStorage", s);
    expect(getBest("a")).toBeNull();
    expect(saveBest("a", { wpm: 5, accuracy: 5 })).toBe(true);
  });
});

describe("typedChars", () => {
  it("excludes auto-filled leading indentation", async () => {
    const { typedChars } = await import("./stats");
    expect(typedChars("a {\n    b;\n\tc;\n}")).toBe("a {\nb;\nc;\n}".length);
  });
});
