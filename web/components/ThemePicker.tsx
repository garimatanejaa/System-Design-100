"use client";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { storage } from "../lib/storage";

export const THEME_KEY = "archetype:theme:v1";
export type Theme = "mocha" | "latte";

const LABEL: Record<Theme, string> = { mocha: "Dark", latte: "Light" };

/** Light is the default; only an explicit saved choice switches to dark. */
function initialTheme(): Theme {
  const stored = storage.get<unknown>(THEME_KEY, null);
  return stored === "mocha" ? "mocha" : "latte";
}

export function ThemePicker() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(initialTheme());
  }, []);

  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
  }, [theme]);

  const shown = theme ?? "latte";
  const next: Theme = shown === "mocha" ? "latte" : "mocha";

  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={`Theme: ${LABEL[shown]}. Switch to ${LABEL[next]}`}
      onClick={() => {
        setTheme(next);
        storage.set(THEME_KEY, next);
      }}
    >
      {shown === "mocha" ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
    </button>
  );
}
