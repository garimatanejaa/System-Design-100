export type HistoryEntry = {
  at: number;
  kind: "typing" | "concept";
  problemId: string;
  refId: string;
  result: "exact" | "recalled" | "revisit";
};

export const HISTORY_KEY = "archetype:history:v1";
export const HISTORY_CAP = 200;

export const storage = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown): boolean {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  remove(key: string): boolean {
    try {
      localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  },
};

export function readHistory(): HistoryEntry[] {
  const v = storage.get<unknown>(HISTORY_KEY, []);
  return Array.isArray(v) ? (v as HistoryEntry[]) : [];
}

export function addHistory(entry: HistoryEntry): void {
  const next = [...readHistory(), entry].slice(-HISTORY_CAP);
  storage.set(HISTORY_KEY, next);
}

export function clearHistory(): void {
  storage.remove(HISTORY_KEY);
}
