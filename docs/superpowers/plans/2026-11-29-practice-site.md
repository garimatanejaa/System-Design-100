# System Design Practice Site Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A static github.io practice site (working name **Archetype**, see Naming) with a Typing tab and a Concepts tab for 100 system design questions, backed by real, compiled and tested Java LLD solutions.

**Architecture:** Java solutions and `meta.json` live in `content/`. A Node/TypeScript build script validates them (javac + run each `Demo`), cuts typing snippets, highlights with Shiki and emits `web/public/data/problems.json`. A Next.js static-export app reads that JSON; all user state is in localStorage.

**Tech Stack:** Next.js (`output: 'export'`), TypeScript, Tailwind, Shiki, Catppuccin, Vitest, Node 20, JDK 17+ (verification only), GitHub Actions + Pages.

**Spec:** `docs/superpowers/specs/2026-11-29-practice-site-design.md`

## Global Constraints

- No backend, no accounts, no analytics, no runtime AI calls. Static files only.
- Java is never executed in the browser; it is compiled and run only by the content verifier (local + CI).
- All 100 questions get a full multi-class Java solution with a `Demo` main and requirement-mapped assertions. No pseudocode, stubs, `TODO`, or empty method bodies.
- Typing snippets are 20 to 80 lines, cut on class or method boundaries.
- Every localStorage read/write is wrapped in try/catch and the page renders without it.
- Next.js `basePath`/`assetPrefix` set from env `BASE_PATH` (repo name on Pages).
- Playbook file stays the untouched source of truth for question titles and sections.
- Commits only when the owner asks. Steps below say "Checkpoint"; do not run `git commit` unless told.

## Review Focus

- A snippet with tabs, CRLF, or trailing whitespace: typing match must normalize line endings and honor the "Tab indents" toggle.
- Typing past the end of the snippet or pasting: input beyond length is ignored; paste is blocked or treated as no-op.
- Empty / missing localStorage, or storage throwing (private window): app still works, no crash.
- A question with no Java block or no concept questions: its tab shows a clear empty state, not a blank page.
- Deep link to `#/q/NN` or a bad id: shows "not found" with a link back to the list.
- Very long snippet line or non-ASCII character in typed text (e.g. unicode quotes): mismatch reporting stays correct.

---

## Naming

Candidates: **Archetype** (draw-then-build, fits design), **Rehearse** (interview recall), **Whiteboard Dojo**, **Archetype**. Working name used below: `archetype`. Rename is a one-line change in `web/lib/site.ts` and `package.json`; confirm with owner.

## File Structure

```
content/qNN-slug/src/*.java        Java solution (package archetype.qNN)
content/qNN-slug/meta.json         ProblemMeta (see Task 2)
scripts/verify-content.ts          javac + run Demo for each question
scripts/build-content.ts           meta + java -> web/public/data/problems.json
scripts/lib/{snippets,highlight,schema}.ts
web/app/...                        Next.js routes (typing, concepts, list)
web/lib/{typing,storage,site}.ts   pure logic: matcher, safe storage, constants
web/components/*                   TypingPane, ConceptPane, ThinkItThrough, Header...
.github/workflows/pages.yml        verify + build + deploy
```

---

### Task 1: Workspace, tooling, and the content verifier

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `scripts/verify-content.ts`, `scripts/lib/schema.ts`, `content/q00-sample/src/{Greeter.java,Demo.java}`, `content/q00-sample/meta.json`, `scripts/verify-content.test.ts`

**Interfaces:**
- Produces: `verifyQuestion(dir: string): Promise<VerifyResult>` where `VerifyResult = { ok: boolean; dir: string; errors: string[] }`; CLI `npm run verify` (all) and `npm run verify -- qNN` (one). `ProblemMeta` type in `scripts/lib/schema.ts` (Task 2 fills fields).

- [ ] **Step 1: Write failing tests** in `scripts/verify-content.test.ts`: `verifyQuestion` returns `ok:true` for `content/q00-sample`; returns `ok:false` with an error mentioning `javac` for a temp dir containing a Java file with a syntax error; returns `ok:false` mentioning `TODO` for a file containing `// TODO`; returns `ok:false` when `Demo` exits non-zero (failed assertion).
- [ ] **Step 2: Run** `npx vitest run scripts/verify-content.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement `verifyQuestion`** in `scripts/verify-content.ts`: scan `src/*.java` for forbidden markers (`TODO`, `FIXME`, `UnsupportedOperationException("not implemented")`), run `javac -d <tmp> src/*.java` then `java -ea -cp <tmp> archetype.<pkg>.Demo` via `child_process`, collect stderr into `errors`. Use `-ea` so Java `assert` and explicit `throw` both fail the check.
- [ ] **Step 4: Add the sample question** (`Greeter` + `Demo` with two assertions) and package.json scripts `verify`, `test`.
- [ ] **Step 5: Run** `npm test` and `npm run verify` → all PASS.
- [ ] **Step 6: Checkpoint** (no commit unless asked).

### Task 2: Meta schema and snippet cutter

**Files:**
- Modify: `scripts/lib/schema.ts`
- Create: `scripts/lib/snippets.ts`, `scripts/lib/snippets.test.ts`

**Interfaces:**
- Produces:
  - `ProblemMeta = { id: string; n: number; title: string; category: string; playbookSection: string; requirements: string[]; notes: string; tradeoffs: string[]; concepts: ConceptQ[]; thinkItThrough: Record<string, string[]>; snippets: SnippetRef[] }`
  - `ConceptQ = { id: string; title: string; question: string; notes: string; reference: string; readFirst?: string }`
  - `SnippetRef = { id: string; file: string; startLine: number; endLine: number; label: string }` (1-based, inclusive)
  - `cutSnippet(source: string, ref: SnippetRef): { code: string; lines: number }`
  - `autoSnippets(file: string, source: string): SnippetRef[]` (splits a file on top-level class/interface/enum/record and method boundaries to 20 to 80 lines)
  - `validateMeta(meta: unknown): string[]` (list of problems; empty = valid)

- [ ] **Step 1: Write failing tests**: `cutSnippet` returns exactly the inclusive line range; throws on out-of-range; `autoSnippets` on a 150-line sample yields chunks each 20 to 80 lines that start at a declaration line; `validateMeta` rejects missing `concepts`, duplicate snippet ids, snippet range beyond file length, and a snippet under 20 or over 80 lines.
- [ ] **Step 2: Run** `npx vitest run scripts/lib/snippets.test.ts` → FAIL.
- [ ] **Step 3: Implement** the types, `cutSnippet`, `autoSnippets` (brace-depth scan; never split inside a method), `validateMeta`.
- [ ] **Step 4: Run** tests → PASS. Update `q00-sample/meta.json` to a valid `ProblemMeta` and extend `verify-content` to call `validateMeta`.
- [ ] **Step 5: Checkpoint.**

### Task 3: Content build (Java + meta → problems.json with Shiki)

**Files:**
- Create: `scripts/build-content.ts`, `scripts/lib/highlight.ts`, `scripts/build-content.test.ts`
- Output: `web/public/data/problems.json`, `web/public/data/index.json`

**Interfaces:**
- Consumes: `validateMeta`, `cutSnippet` (Task 2), `verifyQuestion` (Task 1).
- Produces: `Problem = ProblemMeta & { snippets: Snippet[] }` with `Snippet = { id; label; code: string; html: string; lines: number; chars: number; file: string }`; `index.json` = `{ id; n; title; category; snippetCount; conceptCount }[]`; `highlightJava(code: string): Promise<string>` using Shiki theme `catppuccin-mocha` + `catppuccin-latte` dual output.

- [ ] **Step 1: Write failing tests**: building `content/` yields an `index.json` entry for `q00-sample`; each snippet's `html` contains `<span` and its `chars` equals `code.length` after CRLF normalization (`\r\n` → `\n`); a question that fails verification aborts the build with a non-zero exit and names the question.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the build (verify first, then cut, highlight, write JSON). **Step 4: Run** → PASS; run `npm run build:content` and confirm JSON exists.
- [ ] **Step 5: Checkpoint.**

### Task 4: Typing matcher and safe storage (pure logic)

**Files:**
- Create: `web/lib/typing.ts`, `web/lib/typing.test.ts`, `web/lib/storage.ts`, `web/lib/storage.test.ts`, `web/lib/site.ts`

**Interfaces:**
- Produces:
  - `matchProgress(target: string, typed: string, opts: { tabIndents: boolean }): { typed: number; total: number; ok: boolean; firstMismatchLine: number | null; complete: boolean }` (`firstMismatchLine` 1-based; `complete` only when every char matches and `typed === total`)
  - `normalize(text: string): string` (CRLF → LF)
  - `storage.get<T>(key: string, fallback: T): T`, `storage.set(key: string, value: unknown): boolean` (never throws; returns false on failure)
  - history API: `addHistory(entry: HistoryEntry)`, `readHistory(): HistoryEntry[]`, `clearHistory()` with key `archetype:history:v1`; `HistoryEntry = { at: number; kind: 'typing' | 'concept'; problemId: string; refId: string; result: 'exact' | 'recalled' | 'revisit' }`
  - `SITE = { name: 'Archetype', repo: 'System-Design-100' }` in `site.ts`.

- [ ] **Step 1: Write failing tests**: exact typed text → `complete:true, ok:true`; mismatch on line 3 → `firstMismatchLine:3`; typing past `total` is clamped (`typed <= total`); with `tabIndents:false`, a Tab char counts as a mismatch, with `true` it inserts two spaces' worth as the target's indent unit; CRLF in `typed` equals LF target; unicode quote `”` vs `"` is a mismatch on the right line; `storage.get` returns fallback when `localStorage` throws or holds invalid JSON; `storage.set` returns false when it throws; history caps at 200 entries (oldest dropped).
- [ ] **Step 2: Run** `npx vitest run web/lib` → FAIL. **Step 3: Implement. Step 4: Run** → PASS.
- [ ] **Step 5: Checkpoint.**

### Task 5: App shell, theme, and list/route skeleton

**Files:**
- Create: `web/` Next.js app (`app/layout.tsx`, `app/page.tsx`, `app/q/[id]/page.tsx`, `components/Header.tsx`, `components/ThemePicker.tsx`), `web/next.config.mjs`, Tailwind config, Catppuccin CSS variables
- Test: `web/components/ThemePicker.test.tsx`

**Interfaces:**
- Consumes: `index.json`, `Problem` JSON (Task 3), `storage` (Task 4).
- Produces: routes `/` (browse/search list, grouped by category), `/q/[id]` (problem with Typing and Concepts tabs; `generateStaticParams` from `index.json`); `next.config.mjs` with `output: 'export'`, `basePath: process.env.BASE_PATH ?? ''`, `images.unoptimized: true`; themes Mocha/Latte with a light/dark toggle, persisted via `storage`, default from `prefers-color-scheme`.

- [ ] **Step 1: Write failing test**: `ThemePicker` toggles `data-theme` on `<html>` and persists to storage; renders with storage throwing.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** shell, header (title "Practice", theme name, "Study trail →" linking to the playbook), list page with search filter on title/category.
- [ ] **Step 4: Run** tests PASS; `npm run build -w web` produces `web/out/` with `q/q00-sample/index.html`; unknown id route shows "not found" with a link home.
- [ ] **Step 5: Checkpoint.**

### Task 6: Typing tab

**Files:**
- Create: `web/components/TypingPane.tsx`, `web/components/ThinkItThrough.tsx`, `web/components/TypingPane.test.tsx`

**Interfaces:**
- Consumes: `Snippet`, `matchProgress`, `addHistory`, `storage`.
- Produces: `<TypingPane problem snippetIndex />` showing the highlighted ghost code, a hidden textarea focused on click ("Click the code to type"), per-char colouring (matched/ pending/ wrong), footer `typed / total — match|mismatch (line N)`, Restart, "Tab indents" checkbox (persisted), Esc to leave, prev/next snippet; on `complete` records history `exact`. `<ThinkItThrough prompts storageKey />` collapsible, textarea placeholder "Explain it, or sketch the change…", drafts saved on device with "Notes saved on this device."; Source footer "Source: Playbook Q{n} · {section}".

- [ ] **Step 1: Write failing tests** (Testing Library): typing the full snippet shows `exact` and writes a history entry; a wrong char shows `mismatch` and the right line number; paste event is ignored; Restart clears input; notes persist across remount and the pane renders when storage throws.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement. Step 4: Run** → PASS; then open `npm run dev -w web` and confirm visually against the reference screenshots.
- [ ] **Step 5: Checkpoint.**

### Task 7: Concepts tab and history panel

**Files:**
- Create: `web/components/ConceptPane.tsx`, `web/components/RecentPractice.tsx`, `web/components/ConceptPane.test.tsx`

**Interfaces:**
- Consumes: `ConceptQ`, `addHistory`, `readHistory`, `clearHistory`.
- Produces: `<ConceptPane problem />`: category tag, title, question, collapsible Notes, "Reveal reference" (shows `reference`, then Recalled / Revisit buttons recording history), "Read first →" link when `readFirst` set, Prev/Next with "Question i / N", Browse-concepts search across all problems. `<RecentPractice />` lists recent entries or "Complete a function or check a concept to start your history." with Clear history.

- [ ] **Step 1: Write failing tests**: reference hidden until revealed; clicking Recalled records a `recalled` entry; Next at last question is disabled; empty state text shown when a problem has zero concepts; search filters by title.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement. Step 4: Run** → PASS.
- [ ] **Step 5: Checkpoint.**

### Task 8: CI, Pages deploy, and the content-authoring harness

**Files:**
- Create: `.github/workflows/pages.yml`, `content/README.md` (authoring contract), `scripts/new-question.ts`

**Interfaces:**
- Produces: workflow on push to `main`: `actions/setup-java` (17) + `actions/setup-node` (20) → `npm ci` → `npm test` → `npm run verify` → `npm run build:content` → build web with `BASE_PATH=/System-Design-100` → `actions/upload-pages-artifact` + `actions/deploy-pages`. `npm run new-question -- 3 splitwise` scaffolds `content/q03-splitwise/` with `src/Demo.java` skeleton that fails until filled (so scaffolds cannot ship).

- [ ] **Step 1: Write failing test** for `new-question` scaffold: generated `Demo` fails `verifyQuestion` until real code replaces the placeholder marker.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** scaffold + workflow; document the authoring contract (requirements → assertions, patterns only where justified, thread safety stated, snippet refs).
- [ ] **Step 4: Run** `npm test && npm run verify && npm run build:content && npm run build -w web` → PASS locally.
- [ ] **Step 5: Checkpoint.** Owner enables Pages (source: GitHub Actions) in repo settings.

### Task 9: Content batch 1: Q1 to Q10

**Files:** `content/q01-*` … `content/q10-*` (src + meta.json each).

- [ ] **Step 1: For each question** write requirements and Demo assertions first (the failing check), then the full multi-class solution to pass them, scaffolded with `npm run new-question`.
- [ ] **Step 2: Author** `meta.json`: concepts (≥4 each), thinkItThrough prompts (1 to 2 per snippet), snippet refs via `autoSnippets` then hand-tuned.
- [ ] **Step 3: Run** `npm run verify -- qNN` per question → PASS; then `npm run build:content`.
- [ ] **Step 4: Review** batch in the running site; owner spot-checks typing flow on 2 questions.
- [ ] **Step 5: Checkpoint.**

### Task 10: Content batch 2: Q11 to Q20 (same steps as Task 9)

### Task 11: Content batch 3: Q21 to Q50 (infrastructure and building-block components: ring, ID generator, lock manager, scheduler, pub/sub core). Authored in sub-batches of 10; verify each.

### Task 12: Content batch 4: Q51 to Q80 (sub-batches of 10; verify each).

### Task 13: Content batch 5: Q81 to Q100 (LLD classics: parking lot, rate limiter, pub/sub, notification, ride-sharing, food ordering, task scheduler, wallet, and the rest of section I).

### Task 14: Final polish and full verification

- [ ] **Step 1:** Run the whole suite: `npm test && npm run verify && npm run build:content && npm run build -w web`; confirm all 100 questions present in `index.json`, each with ≥1 snippet and ≥3 concepts.
- [ ] **Step 2:** Mobile pass at 375px width; keyboard-only pass (Tab, Esc, focus ring); light and dark themes.
- [ ] **Step 3:** Deploy to Pages and open the live URL; confirm deep links under the base path load.
- [ ] **Step 4: Checkpoint.**

---

## Self-Review

- **Spec coverage:** Typing tab (Task 6), Concepts tab (7), history/themes/storage (4, 5, 7), real Java for all 100 with verify gate (1, 9 to 13), snippet cutting rules (2), github.io deploy (8), non-goals respected (no backend/runtime). Gap check: "Browse concepts search" is in Task 7; "Study trail" link in Task 5.
- **Type consistency:** `ProblemMeta`/`ConceptQ`/`SnippetRef` defined in Task 2, `Snippet`/`Problem` in Task 3, consumed unchanged in 5 to 7; `matchProgress` and `HistoryEntry` defined in Task 4, used in 6 and 7.
- **Proportion:** Tasks 9 to 13 are content batches and intentionally describe process, not code; the actual Java is authored per question under the verify gate.
- **Risk:** content volume (100 verified multi-class solutions) dominates effort; batches 3 to 5 are best split further across parallel agents, each owning disjoint `content/` folders.
