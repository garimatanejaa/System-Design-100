// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ConceptRef, Problem } from "../lib/data";
import { readHistory, addHistory } from "../lib/storage";

const mk = (id: string, title: string, concepts: object[]) =>
  ({ id, n: 1, title, category: "Cat", concepts, snippets: [] }) as unknown as Problem;
const c = (id: string, title: string, extra: object = {}) => ({
  id, title, question: `Q of ${title}`, notes: `Notes of ${title}`, reference: `REF ${title}`, ...extra,
});
const all = [
  mk("q01-a", "Alpha", [c("c1", "Caching basics"), c("c2", "Sharding")]),
  mk("q02-b", "Beta", [c("c3", "Consistent hashing")]),
];

const refs: ConceptRef[] = all.flatMap((p) =>
  (p.concepts as unknown as { id: string; title: string; question: string; notes: string; reference: string }[]).map((x) => ({
    ...x, problemId: p.id, problemTitle: p.title, problemN: p.n,
  })),
);
const fetchConcepts = vi.fn();
vi.mock("../lib/api", () => ({ fetchConcepts: () => fetchConcepts() }));
vi.mock("../lib/data", () => ({ loadIndex: () => Promise.resolve(all) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...r}>{children}</a>
  ),
}));

import { ConceptPane } from "./ConceptPane";
import { RecentPractice } from "./RecentPractice";

beforeEach(() => {
  localStorage.clear();
  fetchConcepts.mockReset();
  fetchConcepts.mockResolvedValue(refs);
});
afterEach(() => cleanup());

describe("ConceptPane", () => {
  it("hides reference until revealed", () => {
    render(<ConceptPane problem={all[0]} />);
    expect(screen.queryByText("REF Caching basics")).toBeNull();
    fireEvent.click(screen.getByText("Reveal reference"));
    expect(screen.getByText("REF Caching basics")).toBeTruthy();
  });

  it("Recalled records a recalled entry", () => {
    render(<ConceptPane problem={all[0]} />);
    fireEvent.click(screen.getByText("Reveal reference"));
    fireEvent.click(screen.getByText("Recalled"));
    expect(readHistory()[0]).toMatchObject({ kind: "concept", problemId: "q01-a", refId: "c1", result: "recalled" });
  });

  it("Prev/Next bounds and counter", () => {
    render(<ConceptPane problem={all[0]} />);
    expect(screen.getByText("Question 1 / 2")).toBeTruthy();
    expect((screen.getByText("Prev") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Next"));
    expect(screen.getByText("Question 2 / 2")).toBeTruthy();
    expect((screen.getByText("Next") as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows empty state with zero concepts", () => {
    render(<ConceptPane problem={mk("q03", "Gamma", [])} />);
    expect(screen.getByText("No concept questions for this question yet.")).toBeTruthy();
  });

  it("browse filters by title; other problems link, with the problem title", async () => {
    render(<ConceptPane problem={all[0]} />);
    fireEvent.change(screen.getByLabelText("Browse concepts"), { target: { value: "hashing" } });
    const link = await waitFor(() => screen.getByText("Consistent hashing"));
    expect(link.closest("a")?.getAttribute("href")).toBe("/q/?id=q02-b&c=c3");
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.queryByText("Sharding")).toBeNull();
    expect(fetchConcepts).toHaveBeenCalledTimes(1);
  });

  it("browse matches question text", async () => {
    render(<ConceptPane problem={all[0]} />);
    fireEvent.change(screen.getByLabelText("Browse concepts"), { target: { value: "q of shard" } });
    await waitFor(() => screen.getByText("Sharding"));
    expect(screen.queryByText("Consistent hashing")).toBeNull();
  });

  it("selecting a concept in the current problem selects in place", async () => {
    render(<ConceptPane problem={all[0]} />);
    fireEvent.change(screen.getByLabelText("Browse concepts"), { target: { value: "shard" } });
    const btn = await waitFor(() => screen.getByRole("button", { name: "Sharding" }));
    expect(btn.closest("a")).toBeNull();
    fireEvent.click(btn);
    expect(screen.getByText("Question 2 / 2")).toBeTruthy();
  });

  it("browse shows a no-match state", async () => {
    render(<ConceptPane problem={all[0]} />);
    fireEvent.change(screen.getByLabelText("Browse concepts"), { target: { value: "zzz" } });
    await waitFor(() => screen.getByText("No concepts match."));
  });

  it("browse shows an error message when loading fails", async () => {
    fetchConcepts.mockRejectedValue(new Error("boom"));
    render(<ConceptPane problem={all[0]} />);
    fireEvent.change(screen.getByLabelText("Browse concepts"), { target: { value: "a" } });
    await waitFor(() => screen.getByText("Could not load concepts."));
  });

  it("does not fetch until something is typed", () => {
    render(<ConceptPane problem={all[0]} />);
    expect(fetchConcepts).not.toHaveBeenCalled();
  });

  it("renders safe readFirst as link, javascript: not as link", () => {
    const ok = mk("q1", "P", [c("a", "A", { readFirst: "/q/?id=q02-b" })]);
    const { unmount } = render(<ConceptPane problem={ok} />);
    expect(screen.getByText("Read first →").closest("a")?.getAttribute("href")).toBe("/q/?id=q02-b");
    unmount();
    const bad = mk("q1", "P", [c("a", "A", { readFirst: "javascript:alert(1)" })]);
    const { container } = render(<ConceptPane problem={bad} />);
    expect(screen.queryByText("Read first →")).toBeNull();
    expect(container.querySelector('a[href^="javascript"]')).toBeNull();
  });

  it("renders when storage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("x");
    });
    render(<ConceptPane problem={all[0]} />);
    fireEvent.click(screen.getByText("Reveal reference"));
    fireEvent.click(screen.getByText("Revisit"));
    expect(screen.getByText("Caching basics")).toBeTruthy();
    vi.restoreAllMocks();
  });
});

describe("RecentPractice", () => {
  it("shows empty state, then entries with titles, and clears", async () => {
    const { unmount } = render(<RecentPractice />);
    expect(screen.getByText("Complete a function or check a concept to start your history.")).toBeTruthy();
    unmount();
    addHistory({ at: 1, kind: "concept", problemId: "q01-a", refId: "c1", result: "recalled" });
    addHistory({ at: 2, kind: "typing", problemId: "q02-b", refId: "s1", result: "exact" });
    render(<RecentPractice />);
    await waitFor(() => screen.getByText(/Beta/));
    const items = screen.getAllByRole("listitem");
    expect(items[0].textContent).toContain("Beta");
    fireEvent.click(screen.getByText("Clear history"));
    expect(readHistory()).toEqual([]);
    expect(screen.getByText("Complete a function or check a concept to start your history.")).toBeTruthy();
  });
});
