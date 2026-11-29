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
}
