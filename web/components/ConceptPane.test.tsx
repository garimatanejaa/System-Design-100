// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Problem } from "../lib/data";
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

vi.mock("../lib/data", () => ({ loadProblems: () => Promise.resolve(all), loadIndex: () => Promise.resolve(all) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...r}>{children}</a>
  ),
}));

import { ConceptPane } from "./ConceptPane";
import { RecentPractice } from "./RecentPractice";

beforeEach(() => localStorage.clear());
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

  it("search filters by title across problems", async () => {
    render(<ConceptPane problem={all[0]} />);
    fireEvent.change(screen.getByLabelText("Browse concepts"), { target: { value: "hashing" } });
    const link = await waitFor(() => screen.getByText("Consistent hashing"));
    expect(link.closest("a")?.getAttribute("href")).toBe("/q/?id=q02-b&c=c3");
    expect(screen.queryByText("Sharding")).toBeNull();
  });

  it("renders safe readFirst as link, javascript: not as link", () => {
    const ok = mk("q1", "P", [c("a", "A", { readFirst: "/q/q02-b/" })]);
    const { unmount } = render(<ConceptPane problem={ok} />);
    expect(screen.getByText("Read first →").closest("a")?.getAttribute("href")).toBe("/q/q02-b/");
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
