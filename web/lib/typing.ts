export type MatchResult = {
  typed: number;
  total: number;
  ok: boolean;
  firstMismatchLine: number | null;
  complete: boolean;
};

/** CRLF (and lone CR) -> LF. */
export function normalize(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/**
 * Indent unit detected from the target: the smallest non-zero run of leading
 * spaces on any line; defaults to 4 spaces when no line is space-indented.
 */
function indentUnit(target: string): number {
  let min = Infinity;
  for (const line of target.split("\n")) {
    const n = /^ +/.exec(line)?.[0].length ?? 0;
    if (n > 0 && n < min) min = n;
  }
  return Number.isFinite(min) ? min : 4;
}

/**
 * Compare typed text against the target.
 *
 * tabIndents semantics: when true, a typed "\t" is accepted as ONE indent unit
 * (see indentUnit) provided it is typed inside the leading whitespace of a
 * target line and the target there holds a full unit of spaces; it then
 * advances the target by the whole unit. Anywhere else, or when false, "\t"
 * is an ordinary (mismatching) character.
 *
 * `typed` is the number of target characters covered, clamped to `total`.
 * Characters typed beyond the end of the target are a mismatch (ok=false,
 * reported on the last line). After the first mismatch ok stays false.
 */
export function matchProgress(
  target: string,
  typedRaw: string,
  opts: { tabIndents: boolean },
): MatchResult {
  const tgt = normalize(target);
  const typed = normalize(typedRaw);
  const total = tgt.length;
  const unit = opts.tabIndents ? indentUnit(tgt) : 0;
  const spaces = " ".repeat(unit);

  let pos = 0; // position in target
  let mismatchAt: number | null = null;

  for (const c of typed) {
    if (mismatchAt === null) {
      if (c === "\t" && opts.tabIndents && inLeadingWs(tgt, pos) && tgt.startsWith(spaces, pos)) {
        pos += unit;
        continue;
      }
      if (tgt.startsWith(c, pos)) {
        pos += c.length;
        continue;
      }
      mismatchAt = pos;
    }
    pos += c.length;
  }

  const lineAt = (i: number) => {
    const end = Math.min(i, total);
    let line = 1;
    for (let k = 0; k < end; k++) if (tgt[k] === "\n") line++;
    return line;
  };
  const ok = mismatchAt === null;
  const covered = Math.min(pos, total);
  return {
    typed: covered,
    total,
    ok,
    firstMismatchLine: ok ? null : lineAt(mismatchAt!),
    complete: ok && covered === total,
  };
}

function inLeadingWs(tgt: string, pos: number): boolean {
  for (let k = pos - 1; k >= 0 && tgt[k] !== "\n"; k--) {
    if (tgt[k] !== " ") return false;
  }
  return true;
}
