import { afterEach, describe, expect, it, vi } from "vitest";
import { addHistory, clearHistory, readHistory, storage, type HistoryEntry } from "./storage";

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
const entry = (i: number): HistoryEntry => ({ at: i, kind: "typing", problemId: "p", refId: "r", result: "exact" });

afterEach(() => vi.unstubAllGlobals());

describe("storage", () => {
  it("round-trips", () => {
    vi.stubGlobal("localStorage", fake());
    expect(storage.set("k", { a: 1 })).toBe(true);
    expect(storage.get("k", null)).toEqual({ a: 1 });
  });
  it("get returns fallback when missing", () => {
    vi.stubGlobal("localStorage", fake());
    expect(storage.get("nope", 7)).toBe(7);
  });
  it("get returns fallback when localStorage throws", () => {
    vi.stubGlobal("localStorage", { getItem: throwing, setItem: throwing, removeItem: throwing });
    expect(storage.get("k", "fb")).toBe("fb");
  });
  it("get returns fallback on invalid JSON", () => {
    const s = fake();
    s.setItem("k", "{not json");
    vi.stubGlobal("localStorage", s);
    expect(storage.get("k", "fb")).toBe("fb");
  });
  it("set returns false when it throws", () => {
    vi.stubGlobal("localStorage", { getItem: throwing, setItem: throwing, removeItem: throwing });
    expect(storage.set("k", 1)).toBe(false);
  });
  it("works when localStorage access itself throws", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(storage.get("k", 1)).toBe(1);
    expect(storage.set("k", 1)).toBe(false);
  });
});

describe("history", () => {
  it("adds, reads, clears", () => {
    vi.stubGlobal("localStorage", fake());
    addHistory(entry(1));
    expect(readHistory()).toEqual([entry(1)]);
    clearHistory();
    expect(readHistory()).toEqual([]);
  });
  it("caps at 200, dropping oldest", () => {
    const s = fake();
    vi.stubGlobal("localStorage", s);
    for (let i = 0; i < 205; i++) addHistory(entry(i));
    const h = readHistory();
    expect(h).toHaveLength(200);
    expect(h[0].at).toBe(5);
    expect(h[199].at).toBe(204);
    expect(s.getItem("archetype:history:v1")).toBeTruthy();
  });
  it("ignores non-array stored data", () => {
    const s = fake();
    s.setItem("archetype:history:v1", '{"x":1}');
    vi.stubGlobal("localStorage", s);
    expect(readHistory()).toEqual([]);
  });
});
