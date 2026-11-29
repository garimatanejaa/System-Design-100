import { storage } from "./storage";

export type Run = { startedAt: number | null; stoppedAt: number | null; keystrokes: number; errors: number };

export const BEST_KEY = "archetype:best:v1";
const WPM_MAX = 400;

export function newRun(): Run {
  return { startedAt: null, stoppedAt: null, keystrokes: 0, errors: 0 };
}

export function recordKeystroke(run: Run, correct: boolean, now: number): Run {
  return {
    ...run,
    startedAt: run.startedAt ?? now,
    keystrokes: run.keystrokes + 1,
    errors: run.errors + (correct ? 0 : 1),
  };
}

export function stopRun(run: Run, now: number): Run {
  return run.stoppedAt === null && run.startedAt !== null ? { ...run, stoppedAt: now } : run;
}

export function elapsedMs(run: Run, now: number): number {
  if (run.startedAt === null) return 0;
  return Math.max(0, (run.stoppedAt ?? now) - run.startedAt);
}

export function wpm(correctChars: number, ms: number): number {
  if (!(ms > 0) || !(correctChars > 0)) return 0;
  const v = Math.round(correctChars / 5 / (ms / 60000));
  return Math.min(WPM_MAX, v);
}

export function accuracy(run: Run): number {
  if (run.keystrokes <= 0) return 100;
  return Math.round(((run.keystrokes - run.errors) / run.keystrokes) * 100);
}

export type Best = { wpm: number; accuracy: number };

function readMap(): Record<string, Best> {
  const v = storage.get<unknown>(BEST_KEY, {});
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Best>) : {};
}

export function getBest(key: string): Best | null {
  const b = readMap()[key];
  return b && typeof b.wpm === "number" && typeof b.accuracy === "number" ? b : null;
}

export function saveBest(key: string, r: Best): boolean {
  const prev = getBest(key);
  if (prev && r.wpm <= prev.wpm) return false;
  storage.set(BEST_KEY, { ...readMap(), [key]: { wpm: r.wpm, accuracy: r.accuracy } });
  return true;
}

/**
 * Characters a user actually types for a snippet: leading indentation is auto-filled
 * (see TypingPane), so it is excluded from the WPM numerator.
 */
export function typedChars(code: string): number {
  return code.replace(/^[ \t]+/gm, "").length;
}
