// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ThemePicker, THEME_KEY } from "./ThemePicker";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ThemePicker", () => {
  it("defaults to latte when nothing stored and no dark preference", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    render(<ThemePicker />);
    expect(document.documentElement.dataset.theme).toBe("latte");
  });

  it("defaults from prefers-color-scheme: dark", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    render(<ThemePicker />);
    expect(document.documentElement.dataset.theme).toBe("mocha");
  });

  it("toggles data-theme and persists to storage", () => {
    localStorage.setItem(THEME_KEY, JSON.stringify("mocha"));
    render(<ThemePicker />);
    expect(document.documentElement.dataset.theme).toBe("mocha");
    fireEvent.click(screen.getByRole("button"));
    expect(document.documentElement.dataset.theme).toBe("latte");
    expect(JSON.parse(localStorage.getItem(THEME_KEY)!)).toBe("latte");
    expect(screen.getByRole("button").textContent).toContain("Latte");
  });

  it("restores a stored theme", () => {
    localStorage.setItem(THEME_KEY, JSON.stringify("latte"));
    render(<ThemePicker />);
    expect(document.documentElement.dataset.theme).toBe("latte");
  });

  it("still renders and toggles when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    render(<ThemePicker />);
    expect(document.documentElement.dataset.theme).toBe("mocha");
    fireEvent.click(screen.getByRole("button"));
    expect(document.documentElement.dataset.theme).toBe("latte");
  });
});
