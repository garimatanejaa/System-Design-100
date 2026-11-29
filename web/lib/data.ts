import type { Problem, IndexEntry } from "../../scripts/build-content";

import type { Design, DesignTable, DesignColumn, DesignRelation, DesignEnum, DesignPattern, ArchNode, ArchEdge, ArchFlow, ArchFlowStep, NodeKind } from "../../scripts/lib/schema";

export type { Problem, IndexEntry, Design, DesignTable, DesignColumn, DesignRelation, DesignEnum, DesignPattern, ArchNode, ArchEdge, ArchFlow, ArchFlowStep, NodeKind };

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/**
 * q00-sample is a pipeline test fixture (n === 0). It stays in index.json/problems.json so tests and
 * its lesson page keep working, but the library UI hides it: home list, counts and "next question".
 */
export const isFixture = (e: { n: number }): boolean => e.n === 0;
export const visibleEntries = <T extends { n: number }>(entries: T[]): T[] => entries.filter((e) => !isFixture(e));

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
