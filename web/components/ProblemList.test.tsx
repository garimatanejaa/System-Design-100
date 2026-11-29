// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ProblemList } from "./ProblemList";
import { PROGRESS_KEY } from "../lib/progress";
import { HISTORY_KEY } from "../lib/storage";
import type { IndexEntry } from "../lib/data";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

vi.mock("../lib/data", () => ({ loadProblems: () => Promise.resolve([]) }));

const entries: IndexEntry[] = [
  { id: "q01-a", n: 1, title: "Parking Lot", category: "Design", snippetCount: 3, conceptCount: 2, hasDesign: true, tagline: "Park cars.", level: "Intermediate", track: "Infrastructure" },
  { id: "q02-b", n: 2, title: "Elevator", category: "Design", snippetCount: 2, conceptCount: 1, hasDesign: false, tagline: "Move people.", level: "Advanced", track: "Commerce" },
  { id: "q03-c", n: 3, title: "Cache", category: "Systems", snippetCount: 1, conceptCount: 1, hasDesign: false },
];

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const bar = (title: string) => screen.getByRole("progressbar", { name: `${title} progress` });

describe("ProblemList", () => {
  it("shows 0% for a fresh user with a Start button", () => {
    render(<ProblemList entries={entries} />);
    expect(bar("Parking Lot").getAttribute("aria-valuenow")).toBe("0");
    expect(screen.getAllByText("View path").length).toBe(3);
  });

  it("shows 40% when 2 of 5 steps are done", () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ "q01-a": { done: ["learn", "schema"], skipped: [], snippets: [] } }));
    render(<ProblemList entries={entries} />);
    expect(bar("Parking Lot").getAttribute("aria-valuenow")).toBe("40");
    expect(screen.getByText("Continue")).toBeTruthy();
  });

  it("shows a finished check for a finished question", () => {
    localStorage.setItem(
      PROGRESS_KEY,
      JSON.stringify({ "q02-b": { done: ["learn", "type", "recall"], skipped: [], snippets: [] } }),
    );
    render(<ProblemList entries={entries} />);
    expect(screen.getAllByLabelText("Finished").length).toBe(1);
    expect(bar("Elevator").getAttribute("aria-valuenow")).toBe("100");
  });

  it("filters by search", () => {
    render(<ProblemList entries={entries} />);
    fireEvent.change(screen.getByLabelText("Search problems"), { target: { value: "cache" } });
    expect(screen.queryByText("Parking Lot")).toBeNull();
    expect(screen.getByText("Cache")).toBeTruthy();
  });

  it("shows the empty-match state", () => {
    render(<ProblemList entries={entries} />);
    fireEvent.change(screen.getByLabelText("Search problems"), { target: { value: "zzz" } });
    expect(screen.getByText(/No problems match/)).toBeTruthy();
  });

  it("renders with storage throwing", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    render(<ProblemList entries={entries} />);
    expect(bar("Parking Lot").getAttribute("aria-valuenow")).toBe("0");
  });

  it("labels Continue and Review", () => {
    localStorage.setItem(
      PROGRESS_KEY,
      JSON.stringify({
        "q01-a": { done: ["learn"], skipped: [], snippets: [] },
        "q02-b": { done: ["learn", "type", "recall"], skipped: [], snippets: [] },
      }),
    );
    render(<ProblemList entries={entries} />);
    expect(screen.getByText("Continue")).toBeTruthy();
    expect(screen.getByText("Review")).toBeTruthy();
    expect(screen.getByText("20% complete")).toBeTruthy();
  });

  it("caps a no-design question with a schema step at 100%", () => {
    localStorage.setItem(
      PROGRESS_KEY,
      JSON.stringify({ "q03-c": { done: ["learn", "schema", "type", "recall"], skipped: [], snippets: [] } }),
    );
    render(<ProblemList entries={entries} />);
    expect(Number(bar("Cache").getAttribute("aria-valuenow"))).toBeLessThanOrEqual(100);
  });

  it("hides recent practice for a first-time user", () => {
    render(<ProblemList entries={entries} />);
    expect(screen.queryByLabelText("Recent practice")).toBeNull();
    expect(screen.queryByText(/start your history/)).toBeNull();
  });

  it("shows the hero, trail count and meta line", () => {
    render(<ProblemList entries={entries} />);
    expect(screen.getByText("Your practice desk")).toBeTruthy();
    expect(screen.getByText("0 of 3 complete")).toBeTruthy();
    expect(screen.getByText("3 questions")).toBeTruthy();
    expect(screen.getByText("Intermediate")).toBeTruthy();
    expect(screen.getByText("3 Java snippets")).toBeTruthy();
    expect(screen.getByText("Park cars.")).toBeTruthy();
    expect(screen.getByText("01")).toBeTruthy();
  });

  it("counts finished questions in the trail and links it to the first unfinished one", () => {
    localStorage.setItem(
      PROGRESS_KEY,
      JSON.stringify({ "q01-a": { done: ["learn", "schema", "design", "type", "recall"], skipped: [], snippets: [] } }),
    );
    render(<ProblemList entries={entries} />);
    expect(screen.getByText("1 of 3 complete")).toBeTruthy();
    const trail = screen.getByText("Your study trail").closest("a")!;
    expect(trail.getAttribute("href")).toBe("/q/q02-b/");
    expect(screen.getByText("1 of 3 questions complete")).toBeTruthy();
  });

  it("filters by track chip (single-select) and combines with search", () => {
    render(<ProblemList entries={entries} />);
    fireEvent.click(screen.getByRole("button", { name: "Commerce" }));
    expect(screen.getByRole("button", { name: "Commerce" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText("Parking Lot")).toBeNull();
    expect(screen.getByText("Elevator")).toBeTruthy();
    expect(screen.queryByText("Cache")).toBeNull();
    fireEvent.change(screen.getByLabelText("Search problems"), { target: { value: "park" } });
    expect(screen.getByText(/No problems match/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByText("Parking Lot")).toBeTruthy();
  });

  it("shows the empty state for a track filter with no questions", () => {
    render(<ProblemList entries={entries} />);
    fireEvent.click(screen.getByRole("button", { name: "Collaboration" }));
    expect(screen.getByText(/No problems match this filter/)).toBeTruthy();
  });

  it("shows week activity and streak copy in the practice pulse", () => {
    const d = new Date();
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    localStorage.setItem("archetype:activity:v1", JSON.stringify([iso]));
    localStorage.setItem("archetype:streak:v1", JSON.stringify({ count: 3, last: iso }));
    localStorage.setItem("archetype:xp:v1", "70");
    render(<ProblemList entries={entries} />);
    expect(screen.getByText("Keep it going.")).toBeTruthy();
    expect(screen.getAllByRole("img", { name: /practised$/ }).length).toBe(1);
    expect(screen.getAllByRole("img", { name: /no activity$/ }).length).toBe(6);
    expect(screen.getByText("earned so far").previousSibling?.textContent).toBe("70XP");
  });

  it("shows the fresh-start pulse for a first-time user", () => {
    render(<ProblemList entries={entries} />);
    expect(screen.getByText("A fresh start.")).toBeTruthy();
  });

  it("puts recent practice after the library for a returning user", () => {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify([{ at: 1, kind: "typing", problemId: "q01-a", refId: "s1", result: "exact" }]),
    );
    render(<ProblemList entries={entries} />);
    const search = screen.getByLabelText("Search problems");
    const recent = screen.getByLabelText("Recent practice");
    const list = screen.getByText("Elevator");
    expect(search.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(list.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
