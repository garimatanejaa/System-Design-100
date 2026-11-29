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
  { id: "q01-a", n: 1, title: "Parking Lot", category: "Design", snippetCount: 3, conceptCount: 2, hasDesign: true },
  { id: "q02-b", n: 2, title: "Elevator", category: "Design", snippetCount: 2, conceptCount: 1, hasDesign: false },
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
    expect(screen.getAllByText("Start").length).toBe(3);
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

  it("puts recent practice after search and before the list for a returning user", () => {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify([{ at: 1, kind: "typing", problemId: "q01-a", refId: "s1", result: "exact" }]),
    );
    render(<ProblemList entries={entries} />);
    const search = screen.getByLabelText("Search problems");
    const recent = screen.getByLabelText("Recent practice");
    const list = screen.getByText("Elevator");
    expect(search.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(recent.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
