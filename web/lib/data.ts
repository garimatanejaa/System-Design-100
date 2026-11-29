import type { Problem, IndexEntry } from "../../scripts/build-content";

import type { Design, DesignTable, DesignColumn, DesignRelation, DesignEnum, DesignPattern, ArchNode, ArchEdge, ArchFlow, ArchFlowStep, NodeKind } from "../../scripts/lib/schema";

import { fetchIndex } from "./api";

/** A concept plus the identity of the problem it belongs to (from `/api/concepts`). */
export interface ConceptRef {
  problemId: string;
  problemTitle: string;
  problemN: number;
  id: string;
  title: string;
  question: string;
  notes: string;
  reference: string;
  readFirst?: string;
}

export type { Problem, IndexEntry, Design, DesignTable, DesignColumn, DesignRelation, DesignEnum, DesignPattern, ArchNode, ArchEdge, ArchFlow, ArchFlowStep, NodeKind };

/**
 * The API already hides the fixture (n === 0); this stays as a harmless guard so a stray fixture
 * can never show up in the library or as a "next question".
 */
export const isFixture = (e: { n: number }): boolean => e.n === 0;
export const visibleEntries = <T extends { n: number }>(entries: T[]): T[] => entries.filter((e) => !isFixture(e));

/** Thin wrappers over the API client (cached). */
export const loadIndex = (): Promise<IndexEntry[]> => fetchIndex().then(visibleEntries);
