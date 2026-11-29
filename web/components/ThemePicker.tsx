"use client";
import { useEffect, useState } from "react";
import { storage } from "../lib/storage";

export const THEME_KEY = "archetype:theme:v1";
export type Theme = "mocha" | "latte";

const LABEL: Record<Theme, string> = { mocha: "Mocha", latte: "Latte" };

function initialTheme(): Theme {
  const stored = storage.get<unknown>(THEME_KEY, null);
  if (stored === "mocha" || stored === "latte") return stored;
  try {
    if (typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches) return "mocha";
  } catch {
    /* fall through */
  }
  return "latte";
}

export function ThemePicker() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(initialTheme());
  }, []);

  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
  }, [theme]);

  const shown = theme ?? "mocha";
  const next: Theme = shown === "mocha" ? "latte" : "mocha";

  return (
    <button
      type="button"
      className="rounded border border-[var(--ctp-surface1)] px-2 py-1 text-sm hover:bg-[var(--ctp-surface0)]"
      aria-label={`Theme: ${LABEL[shown]}. Switch to ${LABEL[next]}`}
      onClick={() => {
        setTheme(next);
        storage.set(THEME_KEY, next);
      }}
    >
      {LABEL[shown]}
    </button>
  );
}
