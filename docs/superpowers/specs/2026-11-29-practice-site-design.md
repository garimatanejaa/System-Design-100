# System Design Practice site: design

Date: 2026-11-29. Status: draft, awaiting owner approval.

## Intent and why
A static practice site, hosted on github.io, modelled on teamleaderleo.com/practice, for the 100 questions in
`System Design Interview Playbook 100 Questions (HLD + LLD).md`. The owner wants to (a) retype
real Java LLD code from memory until it sticks and (b) understand the design reasoning behind it.
Modelled behaviour: a recall and typing trainer, not a code runner.

## Goals
- **Typing tab:** highlighted Java snippet, click to type, live `typed / total - match`, first-mismatch line,
  exact-pass detection, Restart, "Tab indents" toggle, "Think it through" prompts with a notes box, Source footer.
- **Concepts tab:** category tag, title, question, collapsible Notes, Reveal reference, Read first link,
  Prev/Next ("Question n / N"), Browse concepts search, Recalled / Revisit self-check.
- Recent practice history, Catppuccin Mocha/Latte themes, light/dark switch.
- **Real LLD for all 100 questions** (see Content). No pseudocode, no stubs, no "TODO".
- Everything persists in localStorage; no backend.

## Non-goals
- No in-browser or server Java execution. No accounts. No analytics. No AI calls at runtime.

## Anti-goals
- Thin or lazy LLD (empty interfaces, missing edge cases, hand-waved concurrency) that only looks complete.
- Snippets that do not compile, or that the owner would not defend in an interview.

## Constraints
- GitHub Pages: static files only. Next.js `output: 'export'`, basePath for the repo name.
- Java runtime is available locally (javac) and in GitHub Actions; used for verification only, never in the browser.

## Approaches considered
1. **Static site plus content JSON built from authored Java files (chosen).** Java sources live as real `.java` files;
   a build script turns them into `problems.json`. Cheapest, matches github.io, content is verifiable.
2. Browser JVM (CheerpJ) to run the code: heavy, unneeded since compare-to-reference was chosen.
3. Remote runner (Judge0/Piston): needs hosting; breaks the github.io-only goal.
Owner picked option 1 by choosing "write it, then compare to the reference".

## Content: how "proper LLD for all 100" works
- Each question gets a folder `content/qNN-slug/` containing:
  - `src/*.java`: a complete multi-class solution (interfaces, domain model, services, patterns where they
    earn their place, thread-safety where the problem needs it), in a package, with a `Demo.java` main.
  - `meta.json`: title, category, source section, requirement list, design notes, trade-offs, concept questions,
    "Think it through" prompts, and which files/regions are typing snippets and in what order.
- HLD-heavy questions (e.g. consistent hashing, Kafka) get the LLD of their core component (the ring, the
  broker/partition log, the lock manager), not a box diagram.
- **Verification gate (the anti-laziness check):** CI and the local build run `javac` on every question, run its
  `Demo`/assertion main, and fail the build on any compile error, failing assertion or file marked incomplete.
  A question is not "done" until it compiles, runs and has requirement-mapped assertions.
- Typing snippets are class-sized chunks (target 20 to 80 lines) cut at class/method boundaries, so no snippet
  is a wall of code. Long solutions become several ordered snippets.
- Prompts and concept questions are authored once into `meta.json` (editable by the owner), not generated per build.
- Source attribution points back to the playbook question the problem came from.

## Architecture
- `content/` (Java + meta.json) -> `scripts/build-content` (Node, TypeScript) -> `app/public/data/problems.json`
  (Shiki highlights Java at build time) -> Next.js static export -> `out/` -> GitHub Actions -> Pages.
- Frontend: Next.js, TypeScript, Tailwind, Shiki, Catppuccin. No other runtime dependencies expected.
- State: localStorage keys for typing history, concept self-checks, notes drafts, theme. All reads/writes in try/catch.

## Delivery order
1. Site shell + build pipeline + Java verification harness, proven end to end with the first questions.
2. Content batches in playbook order: Q1 to Q20 (deep dives), then B to I sections, verified per batch.
3. Polish: search, history, themes, mobile layout, Pages deploy.
Content authoring is the bulk of the work (100 real solutions); it will be done in verified batches, and the site is
usable after batch 1.

## Left to the builder
Exact snippet-splitting rules per problem, file/package naming, test style (plain assertions vs. a tiny harness),
visual polish details beyond the three reference screenshots.

## Open for owner
- Same repo `System-Design-100` for app and content (assumed).
- Accept that "all 100, proper" is a large authoring effort delivered in batches.
