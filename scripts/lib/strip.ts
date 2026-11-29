/**
 * Strip Java comments from a snippet so users never have to type them.
 * String, char and text-block literals are respected (comment markers inside
 * them are kept). Lines left blank are removed, trailing whitespace trimmed,
 * CRLF normalised to LF. Indentation of remaining lines is preserved.
 */
export function stripForTyping(source: string): string {
  const s = source.replace(/\r\n?/g, "\n");
  let out = "";
  let i = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    const c2 = s[i + 1];
    if (c === "/" && c2 === "/") {
      while (i < n && s[i] !== "\n") i++;
    } else if (c === "/" && c2 === "*") {
      const end = s.indexOf("*/", i + 2);
      if (end < 0) {
        i = n; // unterminated: drop the rest
      } else {
        // keep newlines out; a comment spanning lines collapses (blank lines dropped later)
        const body = s.slice(i, end + 2);
        i = end + 2;
        if (body.includes("\n")) out += "\n";
        else if (/[\w$]/.test(out[out.length - 1] ?? "") && /[\w$]/.test(s[i] ?? "")) out += " "; // don't glue tokens
      }
    } else if (c === '"' && s.startsWith('"""', i)) {
      const end = s.indexOf('"""', i + 3);
      const stop = end < 0 ? n : end + 3;
      out += s.slice(i, stop);
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && s[j] !== c && s[j] !== "\n") j += s[j] === "\\" ? 2 : 1;
      const stop = Math.min(s[j] === c ? j + 1 : j, n);
      out += s.slice(i, stop);
      i = stop;
    } else {
      out += c;
      i++;
    }
  }
  return out
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .filter((l) => l.length > 0)
    .join("\n");
}
