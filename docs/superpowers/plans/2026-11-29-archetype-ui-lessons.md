# Archetype Lesson UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the dull tabbed question page with a Duolingo-style lesson path (Learn, Schema, Design, Type it, Recall) with typing stats, confetti, XP and streak, and author the new schema/design/pattern content for Q1 to Q10.

**Architecture:** An optional `design` block in each `meta.json` (validated against the Java sources by the verifier, passed through the content build) feeds new React components. Pure logic modules (`stats.ts`, `progress.ts`, architecture layout) hold all behavior and are unit tested; components are thin. Progress/XP/streak live in versioned localStorage keys via the existing safe `storage` wrapper.

**Tech Stack:** Next.js 16 static export, React 19, Tailwind 4, Vitest + Testing Library (jsdom), Shiki (build-time), `canvas-confetti`, `next/font` (Nunito), Node 22.

**Spec:** `docs/superpowers/specs/2026-11-29-archetype-ui-lessons-design.md` (includes the "Calls made" section, binding). Builds on `docs/superpowers/specs/2026-11-29-practice-site-design.md`.

## Global Constraints

- No backend, accounts, analytics, leaderboards or sound. All state in localStorage; every read and write goes through `web/lib/storage.ts` (try/catch); the app works without storage.
- Static export; `basePath` from env `BASE_PATH`; links via `next/link`; Node 22; existing 93 tests keep passing; `npm test`, `npm run verify`, `npm run build:content` and `npm run build -w web` must pass at the end of every task.
- Respect `prefers-reduced-motion` (no motion; diagram flows become a static numbered list); keyboard usable (visible focus ring, no focus traps); layout works at 375px width.
- Soft unlocking: every locked step has a visible "Skip". A step has states `locked | available | skipped | done`; only `done` counts toward progress, XP and streak.
- Confetti: `canvas-confetti` loaded client-side only, never blocks input, ends within ~2s.
- Existing localStorage keys (`archetype:history:v1`, notes, recalled marks, theme, tab-indents) stay untouched; new keys: `archetype:progress:v1`, `archetype:xp:v1`, `archetype:streak:v1`, `archetype:best:v1`.
- No literal `TODO`/`FIXME` anywhere in `content/` (verifier rejects). Playbook file untouched.
- Commit locally per task, never push; commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Questions without `design` show Learn, Type it, Recall only (no empty Schema/Design steps).

## Review Focus

- Typing run: Backspace after a mistake still counts the mistake in accuracy; pausing/Restart resets the timer; zero keystrokes gives accuracy 100 and WPM 0, never NaN or Infinity.
- Elapsed under ~1s for a tiny snippet must not produce absurd WPM (cap or clamp to a sane maximum, e.g. 400).
- localStorage unavailable or holding corrupt/old-shaped progress JSON: lesson page still renders and works in-memory.
- A question with `design` whose diagram has a cycle, a node with no edges, or a flow step referencing a missing node: validator rejects at verify time; the renderer never crashes or hangs on cycles.
- Deep link `/q/<id>/?c=<conceptId>` opens the Recall step on that concept even if earlier steps are locked/not done.
- Reduced-motion users get no confetti animation loop and no moving diagram dots.

---

## File Structure

```
scripts/lib/schema.ts            + Design types, ProblemMeta.design?
scripts/lib/design.ts            validateDesign, javaTypeNames
scripts/verify-content.ts        call validateDesign when meta.design present
scripts/build-content.ts         pass design through to Problem JSON
web/lib/stats.ts                 keystroke stats, WPM, accuracy, best-score store
web/lib/progress.ts              steps, step states, XP, streak, per-snippet completion
web/lib/motion.ts                prefersReducedMotion()
web/lib/confetti.ts              burst(kind) wrapper over canvas-confetti
web/lib/architecture.ts          layoutArchitecture (pure layered layout)
web/components/ui/               Button, Pill, ProgressBar (chunky Duolingo primitives)
web/components/lesson/           LessonView, LessonPath, StepFrame, LearnStep, SchemaStep, DesignStep,
                                 ArchitectureDiagram, PatternCards, TypeStep, StatsHud, ResultCard, RecallStep
web/components/Header.tsx, ProblemList.tsx   restyled (home cards, XP/streak pills)
content/qNN-*/meta.json          + design block for Q1 to Q10
```

---

### Task 1: `design` data model, validator, and pass-through

**Files:**
- Modify: `scripts/lib/schema.ts`, `scripts/verify-content.ts`, `scripts/build-content.ts`, `content/README.md`
- Create: `scripts/lib/design.ts`, `scripts/lib/design.test.ts`
- Modify (tests): `scripts/verify-content.test.ts`, `scripts/build-content.test.ts`; Modify `content/q00-sample/meta.json` (add a valid `design` block so the pipeline is exercised)

**Interfaces:**
- Produces (exact types in `scripts/lib/schema.ts`, matching the spec's Data model): `Design`, `DesignTable`, `DesignColumn`, `DesignRelation`, `DesignEnum`, `ArchNode`, `ArchEdge`, `ArchFlowStep = { from: string; to: string; text: string }`, `ArchFlow`, `DesignPattern`; `ProblemMeta.design?: Design`. `Problem` (build output) carries `design?: Design` unchanged.
- Produces: `javaTypeNames(sources: Record<string, string>): Set<string>` (class, interface, record, enum names incl. nested; strips comments/strings) and `validateDesign(design: unknown, sources: Record<string, string>): string[]` (empty = valid).
- Consumes: existing `verifyQuestion` (reads `src/*.java` and `meta.json`) and `buildContent`.

- [ ] **Step 1: Write failing tests** in `design.test.ts` for `validateDesign`: valid sample passes; rejects (each its own test, message names the offender): enum with `usedBy` naming a Java class where `enum <Name>` is missing from sources; enum with `usedBy: "orders.status"` where table `orders` or column `status` is undeclared; pattern `where` (comma-separated list) naming a class absent from sources; a nested class counts as present; relation endpoint not a declared table; edge endpoint not a declared node; flow step `from`/`to` not a node id; fewer than 2 tables, 3 nodes, 2 patterns, or 0 flows/steps; wrong enum value shape; unknown `kind` values. `javaTypeNames` test: finds nested enum, record, interface and ignores names in comments/strings.
- [ ] **Step 2: Run** `npx vitest run scripts/lib/design.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `design.ts` and the schema types; wire `validateDesign` into `verifyQuestion` (after existing meta checks, only when `meta.design` exists; errors prefixed `design:`) and pass `design` through in `build-content.ts`. Add tests: `verifyQuestion` fails on a bad design and passes on the sample; built `problems.json` contains the sample's `design`.
- [ ] **Step 4: Add a valid `design` block to `content/q00-sample/meta.json`** (2 tables, an enum from `Greeter`'s Java if one exists else a table.column enum, 3 nodes, 2 patterns with `where` classes that exist, 1 flow). Document the `design` block and these rules in `content/README.md`.
- [ ] **Step 5: Run** `npm test && npm run verify && npm run build:content` → all PASS.
- [ ] **Step 6: Commit** `feat: design block schema, validator and build pass-through`.

### Task 2: Typing stats and progress logic (pure)

**Files:**
- Create: `web/lib/stats.ts`, `web/lib/stats.test.ts`, `web/lib/progress.ts`, `web/lib/progress.test.ts`, `web/lib/motion.ts`

**Interfaces:**
- Consumes: `storage` from `web/lib/storage.ts`; `Problem`/`IndexEntry` from `web/lib/data.ts`.
- Produces `stats.ts`:
  - `type Run = { startedAt: number | null; stoppedAt: number | null; keystrokes: number; errors: number }`
  - `newRun(): Run`; `recordKeystroke(run: Run, correct: boolean, now: number): Run` (starts the clock on first call); `stopRun(run: Run, now: number): Run`
  - `elapsedMs(run: Run, now: number): number`; `wpm(correctChars: number, ms: number): number` (integer; `(chars/5)/minutes`; 0 when `ms<=0`; clamped to max 400); `accuracy(run: Run): number` (integer 0..100; 100 when no keystrokes)
  - `type Best = { wpm: number; accuracy: number }`; `getBest(key: string): Best | null`; `saveBest(key: string, r: Best): boolean` (true when it beat the stored best by wpm; key `archetype:best:v1` holds a map).
- Produces `progress.ts`:
  - `type StepId = "learn" | "schema" | "design" | "type" | "recall"`; `type StepState = "locked" | "available" | "skipped" | "done"`
  - `stepsFor(p: { design?: unknown }): StepId[]` (schema, design only when `design`)
  - `type QuestionProgress = { done: StepId[]; skipped: StepId[]; snippets: string[] }`; `readProgress(): Record<string, QuestionProgress>`
  - `stepState(q: QuestionProgress | undefined, step: StepId, steps: StepId[]): StepState` (a step is `available` when every earlier step is done or skipped)
  - `markStepDone(qid, step): { newlyDone: boolean; questionFinished: boolean }`, `skipStep(qid, step): void`, `markSnippetTyped(qid, snippetId): boolean` (true only the first time), `questionFraction(q, steps): number` (done steps / total), `isFinished(q, steps): boolean` (every step done, none skipped)
  - XP: `readXp(): number`, `addXp(n: number): number`, `xpForSnippet(accuracy: number, isNewBest: boolean): number` (= `10 + Math.round(accuracy/10) + (isNewBest ? 5 : 0)`), constants `XP_STEP = 10`, `XP_QUESTION = 50`
  - Streak: `readStreak(): { count: number; last: string | null }`, `touchStreak(now: Date): { count: number; last: string }` (ISO local date `YYYY-MM-DD`; same day unchanged, next day +1, gap resets to 1).
- Produces `motion.ts`: `prefersReducedMotion(): boolean` (false when `matchMedia` is unavailable).

- [ ] **Step 1: Write failing tests** pinning: `wpm(50, 60000) === 10`, `wpm(0, 0) === 0`, `wpm(1000, 1) === 400`; `accuracy` after 9 correct + 1 error keystroke (even if later deleted) is 90 and is 100 with none; `recordKeystroke` sets `startedAt` once; `stepsFor` with/without design; `stepState` unlock chain incl. skipped-opens-next; `markStepDone` on the last step returns `questionFinished` only when every step is done and none skipped; `markSnippetTyped` returns true then false; `xpForSnippet(97, true) === 25`; `touchStreak` same-day/next-day/gap cases using fixed `Date`s; every function with `localStorage` throwing (stub) returns defaults without throwing; corrupt JSON in each key falls back to defaults.
- [ ] **Step 2: Run** `npx vitest run web/lib/stats.test.ts web/lib/progress.test.ts` → FAIL.
- [ ] **Step 3: Implement** the modules to those signatures.
- [ ] **Step 4: Run** the two test files + `npx vitest run` → PASS.
- [ ] **Step 5: Commit** `feat: typing stats and lesson progress logic`.

### Task 3: Playful design system (tokens, primitives, confetti, font)

**Files:**
- Modify: `web/app/layout.tsx`, `web/app/globals.css`, `web/package.json` (add `canvas-confetti`, `@types/canvas-confetti`)
- Create: `web/components/ui/Button.tsx`, `web/components/ui/Pill.tsx`, `web/components/ui/ProgressBar.tsx`, `web/lib/confetti.ts`, `web/components/ui/ui.test.tsx`

**Interfaces:**
- Consumes: `prefersReducedMotion` (Task 2).
- Produces:
  - `<Button variant="primary"|"secondary"|"ghost" size?="md"|"lg" ...buttonProps>`: chunky rounded button, bottom-shadow that depresses on `:active`, visible `:focus-visible` ring, disabled style.
  - `<Pill icon label tone?="neutral"|"fire"|"xp">`; `<ProgressBar value={0..1} label />` (animated fill via CSS transition, `role="progressbar"` with `aria-valuenow`).
  - `burst(kind: "snippet" | "step" | "question"): void` in `web/lib/confetti.ts`: dynamic-imports `canvas-confetti`; no-op when reduced motion, `document` is undefined, or the import fails; particle counts small/medium/large by kind.
  - CSS: Duolingo palette tokens (green `#58cc02`/shadow `#46a302`, blue `#1cb0f6`/`#1899d6`, red, yellow) as CSS variables layered on the existing Catppuccin theme variables with dark and light variants; keyframes `pop-in`, `shake`, `bounce-soft`; `@media (prefers-reduced-motion: reduce)` disables them; Nunito via `next/font/google` applied in `layout.tsx` (static export compatible).

- [ ] **Step 1: Write failing tests** (`ui.test.tsx`, jsdom): `Button` renders a button with the variant class and fires `onClick`, disabled doesn't; `ProgressBar value={0.5}` exposes `aria-valuenow=50`; `burst` resolves without throwing when `canvas-confetti` import is mocked to reject and when `matchMedia('(prefers-reduced-motion: reduce)')` matches (confetti fn not called).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** primitives, tokens, keyframes, font, `burst`. Restyle `Header.tsx` minimally to the new tokens (full header restyle is Task 8).
- [ ] **Step 4: Run** `npx vitest run && npm run build:content && npm run build -w web` → PASS.
- [ ] **Step 5: Commit** `feat: playful design tokens, primitives and confetti`.

### Task 4: Lesson shell (path, step frame, Learn step) replacing the tabs

**Files:**
- Create: `web/components/lesson/LessonView.tsx`, `LessonPath.tsx`, `StepFrame.tsx`, `LearnStep.tsx`, `web/components/lesson/lesson.test.tsx`
- Modify: `web/components/ProblemView.tsx` (renders `LessonView`; keep exported `NotFound` and the load/error states), `web/app/q/[id]/page.tsx` if needed

**Interfaces:**
- Consumes: `Problem` (with `design?`), `stepsFor`, `readProgress`, `stepState`, `markStepDone`, `skipStep`, `questionFraction`, `readXp/addXp`, `touchStreak/readStreak`, `burst`, `Button/Pill/ProgressBar`.
- Produces:
  - `<LessonView problem={Problem} initialStep?={StepId} initialConceptId?={string | null} />`: top bar (back link, streak pill, XP pill, ProgressBar of `questionFraction`), `<LessonPath>`, and the current step inside `<StepFrame>`; owns `current: StepId`; on step done: `markStepDone`, `addXp(XP_STEP)`, `touchStreak`, `burst("step")`, advance to next step; on question finished: `addXp(XP_QUESTION)`, `burst("question")`, show a "Question complete" banner with a link home and to the next question.
  - `<LessonPath steps states current onSelect />`: row of round nodes (done = green check, current = blue with ring, locked = grey lock, skipped = dashed); clicking a locked node shows the step's Skip control; nodes are buttons with `aria-current="step"` and labels.
  - `<StepFrame title onContinue? onSkip? continueLabel? canContinue?>{children}</StepFrame>`: pop-in animation on mount, chunky CONTINUE button, "Skip" text button shown when the step is `locked`.
  - `<LearnStep problem />`: requirements as a checklist of cards, notes card, tradeoffs list; CONTINUE completes the step.
  - Deep link `/q/<id>/?c=<conceptId>`: `ProblemView` reads `c` and mounts `LessonView` with `initialStep="recall"` and `initialConceptId` (works even if earlier steps are locked/not done); placeholders for the other steps (`schema`, `design`, `type`, `recall`) render "Coming in the next task" ONLY until Tasks 5 to 7 replace them.

- [ ] **Step 1: Write failing tests**: path shows 3 nodes without `design` and 5 with; only step 1 is available initially; CONTINUE on Learn marks it done, advances, writes progress to storage and grants `XP_STEP`; clicking a locked node reveals Skip and skipping opens the next step without granting XP; question with all steps done fires finished banner once; `?c=` deep link starts on recall; renders with `localStorage` throwing.
- [ ] **Step 2: Run** `npx vitest run web/components/lesson` → FAIL. **Step 3: Implement.** **Step 4: Run** full tests + `npm run build -w web` → PASS (old `ConceptPane`/`TypingPane` stay in the repo for Tasks 6 and 7 to reuse).
- [ ] **Step 5: Commit** `feat: lesson path shell replaces tabs`.

### Task 5: Schema and Design steps (tables, enums, diagram, patterns)

**Files:**
- Create: `web/lib/architecture.ts`, `web/lib/architecture.test.ts`, `web/components/lesson/SchemaStep.tsx`, `DesignStep.tsx`, `ArchitectureDiagram.tsx`, `PatternCards.tsx`, `web/components/lesson/design.test.tsx`
- Modify: `web/components/lesson/LessonView.tsx` (mount the two steps)

**Interfaces:**
- Consumes: `Design` types (Task 1), `StepFrame`, `prefersReducedMotion`.
- Produces:
  - `layoutArchitecture(nodes: ArchNode[], edges: ArchEdge[]): { positions: Record<string, { x: number; y: number }>; width: number; height: number }`: layered left-to-right layout (layer = longest path from sources, computed cycle-safe by ignoring back edges found in DFS); nodes in a layer stacked vertically; deterministic; never throws or loops on cycles, self-loops, disconnected nodes, or an empty edge list.
  - `<SchemaStep design />`: one card per table (name, purpose, columns with key badges PK/FK/UQ/IDX and notes), relation chips ("orders 1-n order_items: label"), enum chips that expand to value/meaning lists, `storageNote` callout; CONTINUE completes the step.
  - `<ArchitectureDiagram design.architecture />`: SVG with nodes coloured by `kind`, edges with arrowheads and labels, horizontally scrollable on narrow screens; a flow picker (buttons per flow); selecting a flow animates a moving dot step by step along the referenced edges with the step `text` shown as a caption (Next/Prev controls too); under reduced motion the flow renders as a static numbered list and the edges of the current step are highlighted.
  - `<PatternCards patterns />`: flip cards (button toggles; front = name + kind badge + class; back = why + rejected alternative); keyboard-operable.
  - `<DesignStep design />`: overview paragraph, `ArchitectureDiagram`, then `PatternCards`; CONTINUE completes the step.

- [ ] **Step 1: Write failing tests**: `layoutArchitecture` on a chain places x strictly increasing by layer; on a 3-cycle returns finite positions for all nodes; empty edges, self-loop, and a disconnected node all return a position for every node. Component tests: SchemaStep renders every table name, a key badge, and expands an enum to show a value meaning; PatternCards flips on click and via keyboard Enter; ArchitectureDiagram selecting a flow shows the first step caption, Next advances, and with `matchMedia` reduced-motion mocked it renders the static numbered list.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement. Step 4: Run** `npx vitest run && npm run build -w web` → PASS; use the q00-sample `design` block from Task 1 as the fixture.
- [ ] **Step 5: Commit** `feat: schema and design steps with animated architecture diagram`.

### Task 6: Type it step: stats HUD, result card, confetti, per-snippet XP

**Files:**
- Create: `web/components/lesson/TypeStep.tsx`, `StatsHud.tsx`, `ResultCard.tsx`, `web/components/lesson/type.test.tsx`
- Modify: `web/components/TypingPane.tsx` (add stats hooks, shake class on error; keep existing behavior and tests), `web/components/TypingPane.test.tsx` (extend), `web/components/lesson/LessonView.tsx`

**Interfaces:**
- Consumes: `Run` helpers and `getBest/saveBest` (Task 2), `markSnippetTyped`, `xpForSnippet`, `addXp`, `touchStreak`, `burst`, existing `TypingPane` props (`problem`, `snippetIndex`) and `matchProgress`.
- Produces:
  - `TypingPane` gains optional props `onKeystroke?(correct: boolean): void` (called for every typed character, including ones later deleted) and `onComplete?(): void` (once per completion; existing history behavior unchanged) and applies a short `shake` class to the box on an incorrect keystroke (no shake under reduced motion).
  - `<StatsHud run now />`: live TIME (mm:ss), WPM, ACCURACY tiles, updating about every 200ms while a run is active.
  - `<ResultCard result={{ wpm; accuracy; ms; isNewBest; xp }} onNext onRetry />`: bouncing entrance, shows best-so-far, buttons "Retry" and "Next snippet"/"Continue".
  - `<TypeStep problem />`: snippet selector (dots), `TypingPane` + `StatsHud`; on `onComplete`: stop run, compute `wpm(correctChars, ms)` and `accuracy`, `saveBest(snippetKey = problem.id + ":" + snippet.id, ...)`, `markSnippetTyped` (first time: `addXp(xpForSnippet(...))`, `burst("snippet")`), show `ResultCard`; the step completes (calls `onComplete` to `LessonView`) when every snippet of the problem has been typed exactly once; Restart/Retry resets the run.

- [ ] **Step 1: Write failing tests**: typing a full snippet with one mistake and Backspace shows accuracy below 100 on the result card and still completes; WPM > 0 on completion (fake timers advancing 30s); restart resets timer to 00:00 and accuracy to 100; second completion of the same snippet grants no extra first-time XP/confetti; step completes only after all snippets are typed; shake class applied on wrong char and absent under reduced motion; renders with storage throwing.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement. Step 4: Run** `npx vitest run && npm run build -w web` → PASS (all existing TypingPane tests still pass).
- [ ] **Step 5: Commit** `feat: type-it step with timer, WPM, accuracy, confetti and XP`.

### Task 7: Recall step

**Files:**
- Create: `web/components/lesson/RecallStep.tsx`, `web/components/lesson/recall.test.tsx`
- Modify: `web/components/ConceptPane.tsx` (accept a controlled `conceptId` and report marks; keep Browse search, Prev/Next, Read-first, reveal flow), `web/components/lesson/LessonView.tsx`

**Interfaces:**
- Consumes: `ConceptPane`, `readHistory` (existing `HistoryEntry` with `kind: "concept"`), `markStepDone`.
- Produces: `<RecallStep problem initialConceptId />` wrapping `ConceptPane` in the new look (chunky Recalled/Revisit buttons with a small pop animation); the step is done when every concept of the problem has a Recalled or Revisit mark in history (including marks made before this feature, matched by `problemId` and `refId`); shows "n / N marked"; when complete the step CONTINUE finishes the question. Concepts-less problem shows the existing empty state and CONTINUE.

- [ ] **Step 1: Write failing tests**: pre-existing history marks count toward completion; marking the last concept enables CONTINUE; `initialConceptId` opens that concept; unknown `initialConceptId` falls back to the first; empty-concepts empty state still shows; works with storage throwing.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement. Step 4: Run** `npx vitest run && npm run build -w web` → PASS. **Step 5: Commit** `feat: recall step`.

### Task 8: Home page and header restyle

**Files:**
- Modify: `web/components/Header.tsx`, `web/components/ProblemList.tsx`, `web/components/RecentPractice.tsx` (styling only), `web/app/page.tsx`, `web/app/globals.css`
- Test: `web/components/ProblemList.test.tsx`

**Interfaces:**
- Consumes: `readProgress`, `stepsFor` (needs per-question step list: add `hasDesign: boolean` to `IndexEntry` in `scripts/build-content.ts` and `index.json` so the home page can compute progress without loading `problems.json`; update its test), `questionFraction`, `readXp`, `readStreak`, `Pill`, `ProgressBar`.
- Produces: header with brand, streak pill, XP pill, theme picker, "Study trail →"; home shows a hero line, search box, category groups of question cards (number badge, title, snippet/concept counts, ProgressBar from progress, a "Continue" or "Start" button, a green check when finished); cards lift on hover and press like the buttons; progress read client-side after mount (no hydration mismatch).

- [ ] **Step 1: Write failing tests**: a card shows 0% for a fresh user and 40% when 2 of 5 steps are done in stored progress; shows a finished check when finished; search still filters; empty-match state still shows; renders with storage throwing.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement. Step 4: Run** `npm test && npm run verify && npm run build:content && npm run build -w web` → PASS. **Step 5: Commit** `feat: playful home and header`.

### Task 9: `design` content, Q1 to Q5

**Files:** `content/q01-*/meta.json` … `content/q05-*/meta.json` (add `design`); no Java changes unless a pattern/enum the data needs does not exist (then fix the data, not the Java).

**Interfaces:** consumes the `Design` type and `validateDesign` rules (Task 1); read each question's Java `src/` and the playbook section for it (grep `^## Q<N>\.` in `System Design Interview Playbook 100 Questions (HLD + LLD).md`; never edit it).

- [ ] **Step 1: For each question author `design`** per the spec: `overview`; `schema` = the real production storage design the in-memory Java stands in for (at least 2 tables with realistic types, keys and indexes; relations; enums that really exist in the Java as `usedBy` class names, plus any stored status columns as `table.column`; `storageNote` naming the store choice and shard/partition key); `architecture` (at least 3 nodes; edges; at least 2 flows covering the main read and write paths, steps as `{from,to,text}`); `patterns` (at least 2; `where` = real class names from the solution; `why` tied to this problem's requirement; `alternative` rejected and why). Content must be specific to the solution (e.g. URL shortener: ID block leasing, putIfAbsent store), never generic.
- [ ] **Step 2: Run** `rtk proxy npx tsx scripts/verify-content.ts qNN` for each → PASS (validator enforces the integrity rules).
- [ ] **Step 3: Run** `npm test && npm run build:content`; open the built data and confirm each Problem has `design`.
- [ ] **Step 4: Commit** `content: design data for Q1 to Q5`.

### Task 10: `design` content, Q6 to Q10 (same steps as Task 9)

**Files:** `content/q06-*/meta.json` … `content/q10-*/meta.json`. Same rules and checks as Task 9 (ride hailing: geo grid + trip state machine enum; file sync: chunk store, refcounts, version conflicts; Google Docs: OT sequencer, op types as enum).

### Task 11: Final verification

- [ ] **Step 1:** `npm test && npm run verify && npm run build:content && BASE_PATH=/System-Design-100 npm run build -w web` → all PASS; `web/out/q/q01-url-shortener/index.html` exists.
- [ ] **Step 2:** Confirm every Q1 to Q10 entry in `index.json` has `hasDesign: true`, and each question's Problem has ≥2 tables, ≥3 nodes, ≥2 patterns.
- [ ] **Step 3:** Update the README "what you'll see" section (lesson path, stats, XP/streak stored locally) and the `content/README.md` authoring contract for `design`.
- [ ] **Step 4: Commit** `docs: lesson UI notes`. Owner pushes; CI runs the same commands.

---

## Self-Review

- **Spec coverage:** path with 5 steps and soft unlock (T4), Schema/Design/Patterns content and UI (T1, T5, T9, T10), typing stats and result card (T2, T6), confetti and animations (T3, T6), XP/streak/progress (T2, T4, T8), home restyle (T8), Recall integration and existing marks (T7), verifier integrity checks (T1), reduced motion (T3, T5, T6), deep link (T4), questions without `design` (T4 `stepsFor`).
- **Type consistency:** `Design*` types defined in T1 and consumed unchanged in T5, T9, T10; `StepId`, `stepsFor`, `markStepDone` from T2 used in T4, T7, T8; `Run`/`wpm`/`accuracy` from T2 used in T6; `burst` from T3 used in T4, T6; `IndexEntry.hasDesign` added in T8 and its test.
- **Proportion:** UI tasks list signatures and test names only; no component bodies.
