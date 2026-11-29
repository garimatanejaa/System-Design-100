import { storage } from "./storage";

export type StepId = "learn" | "schema" | "design" | "type" | "recall";
export type StepState = "locked" | "available" | "skipped" | "done";
export type QuestionProgress = { done: StepId[]; skipped: StepId[]; snippets: string[] };

export const PROGRESS_KEY = "archetype:progress:v1";
export const XP_KEY = "archetype:xp:v1";
export const STREAK_KEY = "archetype:streak:v1";
export const XP_STEP = 10;
export const XP_QUESTION = 50;

export function stepsFor(p: { design?: unknown }): StepId[] {
  return p.design ? ["learn", "schema", "design", "type", "recall"] : ["learn", "type", "recall"];
}

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export function readProgress(): Record<string, QuestionProgress> {
  const v = storage.get<unknown>(PROGRESS_KEY, {});
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, QuestionProgress> = {};
  for (const [k, q] of Object.entries(v as Record<string, Partial<QuestionProgress>>)) {
    if (!q || typeof q !== "object") continue;
    out[k] = { done: arr(q.done), skipped: arr(q.skipped), snippets: arr(q.snippets) };
  }
  return out;
}

const empty = (): QuestionProgress => ({ done: [], skipped: [], snippets: [] });

export function stepState(q: QuestionProgress | undefined, step: StepId, steps: StepId[]): StepState {
  if (q?.done.includes(step)) return "done";
  if (q?.skipped.includes(step)) return "skipped";
  const i = steps.indexOf(step);
  for (let j = 0; j < i; j++) {
    if (!q || !(q.done.includes(steps[j]) || q.skipped.includes(steps[j]))) return "locked";
  }
  return "available";
}

export function questionFraction(q: QuestionProgress | undefined, steps: StepId[]): number {
  if (!q || steps.length === 0) return 0;
  return steps.filter((s) => q.done.includes(s)).length / steps.length;
}

export function isFinished(q: QuestionProgress | undefined, steps: StepId[]): boolean {
  if (!q || steps.length === 0) return false;
  return steps.every((s) => q.done.includes(s)) && q.skipped.length === 0;
}

const ALL: StepId[] = ["learn", "schema", "design", "type", "recall"];

export function markStepDone(qid: string, step: StepId): { newlyDone: boolean; questionFinished: boolean } {
  const all = readProgress();
  const q = all[qid] ?? empty();
  const newlyDone = !q.done.includes(step);
  if (newlyDone) q.done = [...q.done, step];
  q.skipped = q.skipped.filter((s) => s !== step);
  all[qid] = q;
  storage.set(PROGRESS_KEY, all);
  // Finished means every step of this question is done; with no step list available here,
  // infer: the design steps count only if they appear in done/skipped history.
  const steps = ALL.filter(
    (s) => s === "learn" || s === "type" || s === "recall" || q.done.includes(s) || q.skipped.includes(s),
  );
  return { newlyDone, questionFinished: newlyDone && isFinished(q, steps) };
}

export function skipStep(qid: string, step: StepId): void {
  const all = readProgress();
  const q = all[qid] ?? empty();
  if (q.done.includes(step) || q.skipped.includes(step)) return;
  q.skipped = [...q.skipped, step];
  all[qid] = q;
  storage.set(PROGRESS_KEY, all);
}

export function markSnippetTyped(qid: string, snippetId: string): boolean {
  const all = readProgress();
  const q = all[qid] ?? empty();
  if (q.snippets.includes(snippetId)) return false;
  q.snippets = [...q.snippets, snippetId];
  all[qid] = q;
  storage.set(PROGRESS_KEY, all);
  return true;
}

export function readXp(): number {
  const v = storage.get<unknown>(XP_KEY, 0);
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

export function addXp(n: number): number {
  const next = readXp() + n;
  storage.set(XP_KEY, next);
  return next;
}

export function xpForSnippet(accuracy: number, isNewBest: boolean): number {
  return 10 + Math.round(accuracy / 10) + (isNewBest ? 5 : 0);
}

export function readStreak(): { count: number; last: string | null } {
  const v = storage.get<unknown>(STREAK_KEY, null) as { count?: unknown; last?: unknown } | null;
  if (v && typeof v === "object" && typeof v.count === "number" && typeof v.last === "string") {
    return { count: v.count, last: v.last };
  }
  return { count: 0, last: null };
}

function isoLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function touchStreak(now: Date): { count: number; last: string } {
  const today = isoLocal(now);
  const cur = readStreak();
  if (cur.last === today) return { count: cur.count, last: today };
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const count = cur.last === isoLocal(y) ? cur.count + 1 : 1;
  const next = { count, last: today };
  storage.set(STREAK_KEY, next);
  return next;
}
