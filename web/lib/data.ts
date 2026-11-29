import type { Problem, IndexEntry } from "../../scripts/build-content";

export type { Problem, IndexEntry };

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

let cache: Promise<Problem[]> | null = null;

/** Client-side fetch of the generated problems.json (served from public/data, honours basePath). */
export function loadProblems(): Promise<Problem[]> {
  cache ??= fetch(`${base}/data/problems.json`).then((r) => {
    if (!r.ok) throw new Error(`problems.json: HTTP ${r.status}`);
    return r.json() as Promise<Problem[]>;
  }).catch((e) => {
    cache = null;
    throw e;
  });
  return cache;
}
