// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Problem } from "../../lib/data";
import { RecallStep } from "./RecallStep";
import { HISTORY_KEY } from "../../lib/storage";

const c = (id: string) => ({ id, title: `Title ${id}`, question: `Question ${id}`, notes: "", reference: `Ref ${id}` });
const problem = { id: "q1-x", n: 1, title: "T", category: "Cat", concepts: [c("a"), c("b")], snippets: [] } as unknown as Problem;
const none = { ...problem, concepts: [] } as unknown as Problem;

const hist = (problemId: string, refId: string, result: string) => ({ at: 1, kind: "concept", problemId, refId, result });
const cont = () => screen.getByRole("button", { name: /continue/i }) as HTMLButtonElement;
const mark = (name: "Recalled" | "Revisit") => {
  fireEvent.click(screen.getByRole("button", { name: /reveal reference/i }));
  fireEvent.click(screen.getByRole("button", { name: name }));
};

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("RecallStep", () => {
  it("counts pre-existing history marks toward completion", () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify([hist("q1-x", "a", "recalled"), hist("q1-x", "b", "revisit"), hist("other", "a", "recalled")]));
    render(<RecallStep problem={problem} onComplete={() => {}} />);
    expect(screen.getByText("2 / 2 marked")).toBeTruthy();
    expect(cont().disabled).toBe(false);
  });

  it("ignores marks from other problems and typing entries", () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify([hist("other", "a", "recalled"), hist("q1-x", "a", "exact")]));
    render(<RecallStep problem={problem} onComplete={() => {}} />);
    expect(screen.getByText("0 / 2 marked")).toBeTruthy();
    expect(cont().disabled).toBe(true);
  });

  it("marking the last concept enables Continue; Revisit counts", () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify([hist("q1-x", "a", "recalled")]));
    render(<RecallStep problem={problem} initialConceptId="b" onComplete={() => {}} />);
    expect(cont().disabled).toBe(true);
    mark("Revisit");
    expect(screen.getByText("2 / 2 marked")).toBeTruthy();
    expect(cont().disabled).toBe(false);
  });

  it("initialConceptId opens that concept; unknown falls back to first", () => {
    render(<RecallStep problem={problem} initialConceptId="b" />);
    expect(screen.getByText("Question b")).toBeTruthy();
    cleanup();
    render(<RecallStep problem={problem} initialConceptId="nope" />);
    expect(screen.getByText("Question a")).toBeTruthy();
    expect(screen.getByText("Question 1 / 2")).toBeTruthy();
  });

  it("empty concepts shows the empty state and an enabled Continue", () => {
    const done = vi.fn();
    render(<RecallStep problem={none} onComplete={done} />);
    expect(screen.getByText("No concept questions for this question yet.")).toBeTruthy();
    expect(cont().disabled).toBe(false);
    fireEvent.click(cont());
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("works with storage throwing", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("no"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("no"); });
    render(<RecallStep problem={problem} onComplete={() => {}} />);
    mark("Recalled");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    mark("Recalled");
    expect(screen.getByText("2 / 2 marked")).toBeTruthy();
    expect(cont().disabled).toBe(false);
  });

  it("Continue fires once even on double click", () => {
    const done = vi.fn();
    localStorage.setItem(HISTORY_KEY, JSON.stringify([hist("q1-x", "a", "recalled"), hist("q1-x", "b", "recalled")]));
    render(<RecallStep problem={problem} onComplete={done} />);
    fireEvent.click(cont());
    fireEvent.click(cont());
    expect(done).toHaveBeenCalledTimes(1);
  });
});
