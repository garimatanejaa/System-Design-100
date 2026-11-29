# Archetype: playful lesson UI and design-teaching content

Date: 2026-11-29. Status: draft, awaiting owner approval.
Builds on `2026-11-29-practice-site-design.md` (the static Next.js site, Q1 to Q10 authored).

## Intent and why
The site teaches by retyping Java, but the owner also needs to learn the design behind each
solution: the storage schema, the enums, the system architecture and which design patterns are used
and why. Today there is nowhere to see that, and the UI feels dull. The owner wants a Duolingo-style
experience (chunky, bouncy, rewarding) with typing stats (timer, WPM, accuracy) and confetti when a
snippet is typed correctly. Q1 to Q10 get the full treatment; the other 90 questions later only need
content added, no new UI work.

## Goals
- **Lesson path per question** (the owner picked this layout): a row of steps unlocked in order:
  Learn, Schema, Design, Type it, Recall. Big chunky CONTINUE button, progress bar, streak, XP.
- **New teaching content for Q1 to Q10**, authored as structured data (see Data model):
  - Schema step: tables (columns, types, keys, indexes), relations, and the enums with what each value means.
  - Design step: architecture diagram (boxes and arrows, animated flow), request flows, and a patterns list
    (pattern name, kind, the class where it appears, why it was chosen, and the alternative rejected).
- **Typing stats**: live timer, WPM, accuracy while typing; a result card at the end; best WPM per snippet remembered.
- **Playful feedback**: confetti on an exact snippet completion, a smaller celebration when a step or a
  question finishes, bouncy button presses, step-unlock animation, wrong-character shake.
- Smooth: transitions between steps, no layout jumps, 60fps animation using CSS transforms.
- Home page restyled in the same language (question cards with progress), still grouped and searchable.
- The Java content and typing/concept mechanics keep working as they do today.

## Non-goals
- No backend, accounts, leaderboards, sound, or analytics. Streak, XP and progress live in localStorage only.
- Not authoring Q11 to Q100 now.
- No in-browser Java execution.

## Anti-goals (would make this a failure even if it technically works)
- A pretty UI over shallow schema/design data (generic tables, "Singleton/Factory" labels copied without justification).
  The data must match the actual Java for each question.
- Animation that blocks use: it must respect `prefers-reduced-motion`, never trap keyboard focus, and
  confetti never covers the code being typed for long.
- Gamification that nags or gates content: unlocking is soft (a visible "skip" on every locked step).

## Constraints
- Static export on GitHub Pages (Next.js `output: 'export'`, basePath from env), Node 22, existing tests keep passing.
- Every localStorage read and write in try/catch; the app works without storage.
- Mobile-friendly (375px) and keyboard-usable.
- Content for Q11 and later must be addable by writing `meta.json` only; a question without a `design`
  block simply skips the Schema and Design steps.

## Approaches considered (how the Schema and Design steps are built)
1. **Structured data plus custom React components (chosen, owner picked it).** A new `design` block in each
   `meta.json`; components render tables as cards, enums as chips, the architecture as an animated node/edge
   diagram, patterns as flip cards. Fits the playful look, animates well, and the same shape scales to 100 questions.
   Costs authoring the data for Q1 to Q10.
2. Mermaid text diagrams: cheap to author but generic-looking and hard to animate or theme. Rejected.
3. Hand-drawn SVG per question: prettiest but slow and inconsistent at scale. Rejected.

## Data model (the new `design` block in `meta.json`)
`ProblemMeta` gains an optional `design`:
```
design?: {
  overview: string;                       // 2 to 4 sentences: how the system works end to end
  schema: {
    tables: { name: string; purpose: string;
              columns: { name: string; type: string; key?: "pk"|"fk"|"unique"|"index"; note?: string }[] }[];
    relations: { from: string; to: string; kind: "1-1"|"1-n"|"n-n"; label: string }[];  // table names
    enums: { name: string; usedBy: string;                       // usedBy = Java class or table.column
             values: { name: string; meaning: string }[] }[];
    storageNote?: string;                 // why this store (SQL vs KV etc.), partition/shard key
  };
  architecture: {
    nodes: { id: string; label: string; kind: "client"|"service"|"store"|"cache"|"queue"|"external"; note?: string }[];
    edges: { from: string; to: string; label?: string }[];
    flows: { name: string; steps: { from: string; to: string; text: string }[] }[];  // node ids; animated along that edge
  };
  patterns: { name: string; kind: "creational"|"structural"|"behavioral"|"concurrency"|"distributed";
              where: string;                           // class name(s) in the solution
              why: string; alternative?: string }[];
}
```
Integrity checks added to the verifier (so the design data cannot drift into fiction):
- every `enums[].name` that is a Java enum must exist as an `enum <Name>` in the question's `src/`
  (enums that exist only in the stored schema, e.g. a DB status column, are marked `usedBy: "table.column"` and exempt);
- every `patterns[].where` class must exist in `src/`;
- every relation endpoint must be a declared table; every edge endpoint a declared node;
- minimum content: at least 2 tables or an explicit `schema.tables: []` with `storageNote` for in-memory-only
  questions, at least 3 architecture nodes, at least 2 patterns, at least 1 flow.

## The lesson path (per question page)
Steps, in order (Schema and Design appear only when `design` exists):
1. **Learn**: requirements checklist, notes, tradeoffs (existing `meta.json` fields), as readable cards.
2. **Schema**: tables with key badges, relation lines, enum chips that expand to value meanings.
3. **Design**: architecture diagram, a flow picker that animates the chosen flow along the edges, then the pattern cards.
4. **Type it**: the existing typing pane (snippets, prev/next) wrapped in the new look, plus stats (below).
5. **Recall**: the existing concept cards and Recalled/Revisit self-check.
A step is complete when its action is done (Learn/Schema/Design: reached the end and pressed CONTINUE;
Type it: at least one snippet typed exactly; Recall: all concepts marked). The next step unlocks on completion;
a locked step shows a lock and a "skip" control. A finished question awards a bigger celebration.

## Typing stats
- Timer starts on the first keystroke of a run and stops on exact completion or Restart.
- WPM = (correctly matched characters / 5) / elapsed minutes. Accuracy = correct keystrokes / total keystrokes
  (a mistyped character counts even if later deleted). Shown live and on a result card with best-for-snippet.
- Pure logic in `web/lib/stats.ts` (unit tested): keystroke counting, WPM, accuracy, best-score storage.

## Gamification state (localStorage, versioned key)
- Step/question completion, XP (e.g. exact snippet gives XP scaled by accuracy, bonus for a new best, step and
  question completion), streak (consecutive days with any completed step), best WPM per snippet.
- XP numbers, levels and streak rules are the builder's call; keep them simple and documented.

## Look and feel
Duolingo-like: rounded chunky buttons with a bottom shadow that depresses on press, bright green primary,
blue secondary, pill stats (streak, XP), thick progress bar, friendly rounded font, generous spacing,
Catppuccin Mocha and Latte kept as the theme pair (light/dark toggle stays). The code area keeps the dark code
colours. Confetti via a small library (canvas-confetti, loaded client-side only).

## Calls made while writing this (builder-check answers; owner may override)
- **Type it completion**: per-snippet completion is stored. The step is complete when ALL snippets of the question are typed
  exactly at least once; the first completion of each snippet gives a small celebration, the step/question celebration fires once
  (first time only). Home progress % = completed steps / total steps (skipped steps do not count).
- **Existing localStorage data** (history, recalled marks, notes, theme) is kept untouched; new state uses new versioned keys.
  Concepts already marked "Recalled" count toward the Recall step (step complete when every concept has a Recalled/Revisit mark).
- **Tabs replaced by the path**: the lesson path replaces the Typing/Concepts tabs on the question page. Browse-concepts search,
  Prev/Next question and Read-first links move into the Recall step; Recent practice stays on the home page. Questions without
  `design` just show Learn, Type it, Recall.
- **Skip vs complete**: a step has three states: locked, skipped, done. Only done counts toward progress, XP and streak; a question
  is "finished" (big celebration) only when every available step is done. Skipping just opens the next step.
- **Verifier checks** live in `scripts/verify-content.ts` / `scripts/lib` and run in `npm run verify` (and thus CI). Enum rule: an enum
  whose `usedBy` names a Java class must exist as `enum <Name>` in `src/` (nested enums count); an enum whose `usedBy` is `table.column`
  is exempt and must reference a declared table. Pattern `where` is a comma-separated list of Java class/interface/record/enum names
  (nested allowed); each must exist in `src/`.
- **Schema meaning**: the schema is the *persisted production design* the in-memory Java models (a real tables/keys/indexes design,
  plus `storageNote` on the store choice and shard key), clearly labelled as such; it is not a description of the Java fields.
  For Q1 to Q10 every question gets at least 2 tables (even Q2 rate limiter: e.g. limit rules and a counters store).
- **Diagram**: flow steps reference node ids, so the animation walks real edges; undirected/bidirectional edges are allowed, cycles
  allowed (flows are sequences). Mobile: the diagram scrolls horizontally inside its card. `prefers-reduced-motion`: no motion, the
  flow shows as a static numbered list with the edges highlighted.
- **Dependencies**: `canvas-confetti` and a self-hosted/`next/font` rounded font (Nunito) are approved; nothing else new without need.

## Left to the builder
Exact colours, fonts, animation timings, XP numbers, diagram auto-layout algorithm (a simple layered layout is
fine), component file structure, and the home page card design within the style above.

## Open for owner
- Whether Q1 to Q10 authoring of `design` data should be reviewed per question by the owner (assumed: reviewed by
  an automated reviewer plus the owner skimming the site).
