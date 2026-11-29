/** Metadata for a practice question (content/qNN-slug/meta.json). Line numbers are 1-based, inclusive. */
export interface SnippetRef {
  id: string;
  file: string;
  startLine: number;
  endLine: number;
  label: string;
}

export interface ConceptQ {
  id: string;
  title: string;
  question: string;
  notes: string;
  reference: string;
  readFirst?: string;
}

export const LEVELS = ["Beginner", "Intermediate", "Advanced"] as const;
export const TRACKS = ["Infrastructure", "Communication", "Commerce", "Collaboration"] as const;
export type Level = (typeof LEVELS)[number];
export type Track = (typeof TRACKS)[number];

export interface ProblemMeta {
  id: string;
  n: number;
  title: string;
  category: string;
  playbookSection: string;
  requirements: string[];
  notes: string;
  tradeoffs: string[];
  concepts: ConceptQ[];
  thinkItThrough: Record<string, string[]>;
  snippets: SnippetRef[];
  design?: Design;
  /** One-line pitch shown on the home library. */
  tagline?: string;
  level?: Level;
  track?: Track;
}

export type ColumnKey = "pk" | "fk" | "unique" | "index";
export type RelationKind = "1-1" | "1-n" | "n-n";
export type NodeKind = "client" | "service" | "store" | "cache" | "queue" | "external";
export type PatternKind = "creational" | "structural" | "behavioral" | "concurrency" | "distributed";

export interface DesignColumn {
  name: string;
  type: string;
  key?: ColumnKey;
  note?: string;
}
export interface DesignTable {
  name: string;
  purpose: string;
  columns: DesignColumn[];
}
export interface DesignRelation {
  from: string;
  to: string;
  kind: RelationKind;
  label: string;
}
export interface DesignEnum {
  name: string;
  /** Java class list (comma-separated) or a table.column reference. */
  usedBy: string;
  values: { name: string; meaning: string }[];
}
export interface ArchNode {
  id: string;
  label: string;
  kind: NodeKind;
  note?: string;
}
export interface ArchEdge {
  from: string;
  to: string;
  label?: string;
}
export interface ArchFlowStep {
  from: string;
  to: string;
  text: string;
}
export interface ArchFlow {
  name: string;
  steps: ArchFlowStep[];
}
export interface DesignPattern {
  name: string;
  kind: PatternKind;
  /** Comma-separated Java type names in the solution. */
  where: string;
  why: string;
  alternative?: string;
}
export interface Design {
  overview: string;
  schema: {
    tables: DesignTable[];
    relations: DesignRelation[];
    enums: DesignEnum[];
    storageNote?: string;
  };
  architecture: {
    nodes: ArchNode[];
    edges: ArchEdge[];
    flows: ArchFlow[];
  };
  patterns: DesignPattern[];
}
