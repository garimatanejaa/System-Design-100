import { createHighlighter, type Highlighter } from "shiki";

let highlighter: Promise<Highlighter> | undefined;

function get(): Promise<Highlighter> {
  highlighter ??= createHighlighter({ themes: ["catppuccin-mocha", "catppuccin-latte"], langs: ["java"] });
  return highlighter;
}

/** Highlight Java as HTML with dual themes (light = latte, dark = mocha) via CSS variables. */
export async function highlightJava(code: string): Promise<string> {
  const h = await get();
  return h.codeToHtml(code, { lang: "java", themes: { light: "catppuccin-latte", dark: "catppuccin-mocha" }, defaultColor: false });
}
