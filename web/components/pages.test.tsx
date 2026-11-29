// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { clearApiCache } from "../lib/api";

let search = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a>,
}));

import QPage from "../app/q/page";
import Home from "../app/page";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const entries = [
  { id: "q01-a", n: 1, title: "Alpha", category: "C", snippetCount: 1, conceptCount: 2, hasDesign: false },
  { id: "q02-b", n: 2, title: "Beta", category: "C", snippetCount: 1, conceptCount: 1, hasDesign: false },
];
const problem = {
  id: "q01-a", n: 1, title: "Alpha Lesson", category: "C", requirements: ["R"], notes: "N", tradeoffs: ["T"],
  concepts: [
    { id: "c1", title: "First concept", question: "Q1", notes: "N1", reference: "R1" },
    { id: "c2", title: "Second concept", question: "Q2", notes: "N2", reference: "R2" },
  ],
  snippets: [],
};

type Route = (url: string) => Response | Promise<Response>;
function route(fn: Route) {
  const m = vi.fn((u: string) => Promise.resolve(fn(u)));
  globalThis.fetch = m as unknown as typeof fetch;
  return m;
}
const standard: Route = (u) => {
  if (u.endsWith("/api/questions")) return json(entries);
  if (u.endsWith("/api/questions/q01-a")) return json(problem);
  return json({ error: "not found" }, 404);
};

beforeEach(() => {
  clearApiCache();
  localStorage.clear();
  search = "";
});
afterEach(() => cleanup());

describe("/q/ page", () => {
  it("shows not found with a home link when id is missing", async () => {
    const f = route(standard);
    render(<QPage />);
    expect(await screen.findByText("Problem not found")).toBeTruthy();
    expect(screen.getByText("Back to all problems").getAttribute("href")).toBe("/");
    expect(f).not.toHaveBeenCalled();
  });

  it("shows not found for an unknown id", async () => {
    route(standard);
    search = "id=nope";
    render(<QPage />);
    expect(await screen.findByText("Problem not found")).toBeTruthy();
  });

  it("shows a loading skeleton, then the lesson title", async () => {
    route(standard);
    search = "id=q01-a";
    render(<QPage />);
    expect(screen.getByLabelText("Loading problem")).toBeTruthy();
    expect(await screen.findByText("Alpha Lesson")).toBeTruthy();
  });

  it("shows an error with Retry that refetches and then succeeds", async () => {
    let fail = true;
    const f = route((u) => (fail && u.endsWith("/q01-a") ? json({ error: "boom" }, 500) : standard(u)));
    search = "id=q01-a";
    render(<QPage />);
    expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Alpha Lesson")).toBeTruthy();
    expect(f.mock.calls.filter(([u]) => String(u).endsWith("/q01-a")).length).toBe(2);
  });

  it("opens the requested concept, and falls back to the first for an unknown ?c=", async () => {
    route(standard);
    search = "id=q01-a&c=c2";
    const { unmount } = render(<QPage />);
    expect(await screen.findByText("Q2")).toBeTruthy();
    unmount();
    search = "id=q01-a&c=zzz";
    render(<QPage />);
    expect(await screen.findByText("Q1")).toBeTruthy();
    expect(screen.queryByText("Q2")).toBeNull();
  });
});

describe("/q/ id change", () => {
  it("shows the skeleton, not the old problem, after the id changes", async () => {
    let release: (r: Response) => void = () => {};
    route((u) => (u.endsWith("/q02-b") ? new Promise<Response>((r) => (release = r)) as unknown as Response : standard(u)));
    search = "id=q01-a";
    const { rerender } = render(<QPage />);
    expect(await screen.findByText("Alpha Lesson")).toBeTruthy();
    search = "id=q02-b";
    rerender(<QPage />);
    expect(screen.queryByText("Alpha Lesson")).toBeNull();
    expect(screen.getByLabelText("Loading problem")).toBeTruthy();
    release(json({ ...problem, id: "q02-b", title: "Beta Lesson" }));
    expect(await screen.findByText("Beta Lesson")).toBeTruthy();
  });
});

describe("home page", () => {
  it("shows a skeleton, then the list with /q/?id= links", async () => {
    route(standard);
    render(<Home />);
    expect(screen.getByLabelText("Loading questions")).toBeTruthy();
    const title = await screen.findByText("Alpha");
    expect(title.closest("a")?.getAttribute("href")).toBe("/q/?id=q01-a");
    expect(screen.getByText("2 questions")).toBeTruthy();
  });

  it("shows an error with Retry that refetches", async () => {
    let fail = true;
    route((u) => (fail ? json({ error: "boom" }, 500) : standard(u)));
    render(<Home />);
    const retry = await screen.findByRole("button", { name: "Retry" });
    fail = false;
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Retry" })).toBeNull());
    expect(await screen.findByText("Alpha")).toBeTruthy();
  });
});
