import type { IndexEntry, Problem } from "../../scripts/build-content";

export const API_TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ApiError";
  }
}

/** API origin from NEXT_PUBLIC_API_URL without a trailing slash. Empty string means same-origin `/api`. */
export function apiBase(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? "").trim().replace(/\/+$/, "");
}

let indexCache: Promise<IndexEntry[]> | null = null;
const problemCache = new Map<string, Promise<Problem>>();

/** Drop all cached results (tests, and the Retry buttons rely on failures never being cached). */
export function clearApiCache(): void {
  indexCache = null;
  problemCache.clear();
}

async function getJson(path: string): Promise<{ status: number; body: unknown }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), API_TIMEOUT_MS);
  try {
    const res = await fetch(`${apiBase()}${path}`, { signal: ctl.signal, headers: { Accept: "application/json" } });
    if (res.status === 404) {
      // A 404 with the API's JSON body is "not found"; anything else is just a broken endpoint.
      try {
        await res.json();
      } catch {
        throw new ApiError("Unexpected non-JSON 404", 404);
      }
      return { status: 404, body: null };
    }
    if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
    try {
      return { status: res.status, body: await res.json() };
    } catch {
      throw new ApiError("Response was not valid JSON", res.status);
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const aborted = e instanceof Error && e.name === "AbortError";
    throw new ApiError(aborted ? "Request timed out" : "Network error");
  } finally {
    clearTimeout(timer);
  }
}

export function fetchIndex(): Promise<IndexEntry[]> {
  if (!indexCache) {
    const p = getJson("/api/questions").then(({ body }) => {
      if (!Array.isArray(body)) throw new ApiError("Unexpected index shape");
      return body as IndexEntry[];
    });
    indexCache = p;
    p.catch(() => {
      if (indexCache === p) indexCache = null;
    });
  }
  return indexCache;
}

/** The problem, or null when the API says 404. */
export async function fetchProblem(id: string): Promise<Problem | null> {
  let p = problemCache.get(id);
  if (!p) {
    const q: Promise<Problem> = getJson(`/api/questions/${encodeURIComponent(id)}`).then(({ status, body }) => {
      if (status === 404) throw new NotFound();
      if (!body || typeof body !== "object") throw new ApiError("Unexpected problem shape");
      return body as Problem;
    });
    p = q;
    problemCache.set(id, q);
    q.catch((e) => {
      if (problemCache.get(id) === q) problemCache.delete(id);
      void e;
    });
  }
  try {
    return await p;
  } catch (e) {
    if (e instanceof NotFound) return null;
    throw e;
  }
}

class NotFound extends Error {}

/** Every visible problem, in index order (used by concept browse). Built from cached per-id fetches. */
export async function fetchAllProblems(): Promise<Problem[]> {
  const idx = await fetchIndex();
  const ps = await Promise.all(idx.map((e) => fetchProblem(e.id)));
  return ps.filter((p): p is Problem => p !== null);
}
