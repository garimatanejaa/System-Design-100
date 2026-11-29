// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Header } from "./Header";
import { STREAK_KEY, XP_KEY } from "../lib/progress";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Header", () => {
  it("shows stored streak and xp", () => {
    localStorage.setItem(XP_KEY, "120");
    localStorage.setItem(STREAK_KEY, JSON.stringify({ count: 4, last: "2026-11-29" }));
    render(<Header />);
    expect(screen.getByText("120 XP")).toBeTruthy();
    expect(screen.getByText((_, el) => el?.textContent === "4 day streak" && el.children.length === 1)).toBeTruthy();
  });

  it("renders zeros when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    render(<Header />);
    expect(screen.getByText("0 XP")).toBeTruthy();
    expect(screen.getByText((_, el) => el?.textContent === "0 day streak" && el.children.length === 1)).toBeTruthy();
  });

  it("links Library to home and Study trail to the playbook", () => {
    render(<Header />);
    expect(screen.getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Library" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Study trail" }).getAttribute("href")).toContain("github.com");
  });
});
