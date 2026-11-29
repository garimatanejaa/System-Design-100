# Go API + SQLite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move all question content from `content/qNN-*/` folders into one SQLite database served by a Go API (deployed on Railway), with the static Pages site fetching it at runtime.

**Architecture:** `server/` Go module (stdlib `net/http`, `modernc.org/sqlite`, `alecthomas/chroma`) with packages `store`, `content` (validation ported from the TS scripts), `highlight`, `api`, and commands `archetype-server` and `archetypectl`. The site's data layer becomes an API client; the question route becomes `/q/?id=`.

**Tech Stack:** Go 1.22+ (toolchain here: 1.26), SQLite (pure Go), chroma v2, Next.js static export, Vitest, Railway (Docker + volume).

**Spec:** `docs/superpowers/specs/2026-11-30-go-api-sqlite-design.md` (binding, incl. both "Calls made" sections). Hosting target is **Railway** (not Fly): Dockerfile + `railway.json`, `PORT` env, volume mounted at `/data`, `DB_PATH=/data/archetype.db`, health check `/api/health`.

## Global Constraints

- Server never executes Java; only `archetypectl verify` runs `javac`/`java -ea` (dev/CI).
- Pure-Go SQLite driver (no CGO); migrations embedded; WAL mode; single writer OK.
- Public read API; admin routes need `Authorization: Bearer $ADMIN_TOKEN` (constant-time compare, 401 otherwise); request bodies <= 2 MB, JSON only; CORS from `ALLOWED_ORIGINS`; reads send `ETag` + `Cache-Control: public, max-age=60`.
- Env config: `ADDR` (default `:8080`, `PORT` honored for Railway), `DB_PATH`, `ADMIN_TOKEN`, `ALLOWED_ORIGINS`.
- JSON blobs (`design`, `requirements`, `tradeoffs`, hints, concepts) stored as raw JSON text, passed through verbatim.
- Migration must be lossless: golden test compares exported data to the pre-migration `problems.json`/`index.json` as semantic JSON, ignoring each snippet's `html` (checked separately: tags stripped + entities unescaped == `code`, and contains `<span`).
- Go validation is a line-for-line port of `scripts/lib/{snippets,design,strip}.ts` and `scripts/verify-content.ts`; the existing TS tests are the oracle for the Go tests.
- The site build never calls the API; `NEXT_PUBLIC_API_URL` is baked at build time; web tests use mocked fetch.
- No literal `TODO`/`FIXME` in question content (verifier rejects); playbook untouched; commit locally per task, never push; commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Existing web behavior stays: lesson path, typing (comments stripped, indentation auto-filled), stats, XP/streak, design steps, restyled mint UI, deep link `?c=<conceptId>`.

## Review Focus

- SQL injection via search `?q=` or ids (parameterized queries only); path/`../` in ids on pull/push; oversized bodies; invalid UTF-8.
- API down / slow / non-JSON response: the site shows an error with Retry, never a blank page or crash; unknown id shows "not found" with a link home.
- Two concurrent admin writes to the same question: last write wins atomically (transaction), no half-written question (child rows replaced in one tx).
- `/q/?id=` with a missing/garbage id or `c` that matches no concept.
- Server restart on an existing DB does not re-seed or overwrite edits; empty DB seeds exactly once.

---

## File Structure

```
server/go.mod, server/Dockerfile, server/railway.json
server/cmd/archetype-server/main.go    HTTP service
server/cmd/archetypectl/main.go        CLI: import, export-json, export-sql, verify, pull, push, new
server/internal/store/                 migrations/*.sql, store.go (models + CRUD), store_test.go
server/internal/content/               strip.go, javatypes.go, snippets.go, meta.go, design.go, verify.go (+ _test.go)
server/internal/highlight/             highlight.go (chroma -> html), css.go (latte/mocha CSS)
server/internal/api/                   server.go, handlers.go, middleware.go (+ tests)
server/seed/seed.sql                   generated
server/testdata/golden/{problems,index}.json   pre-migration snapshot
web/lib/api.ts, web/lib/data.ts        API client / data layer
web/app/q/page.tsx                     `/q/?id=` page (replaces web/app/q/[id])
```

---

### Task 1: Go module, store, and migrations

**Files:** Create `server/go.mod`, `server/internal/store/{migrations/001_init.sql,store.go,store_test.go}`.

**Interfaces:**
- Produces (package `store`): `type Question struct { ID string; N int; Title, Category, PlaybookSection, Tagline, Level, Track, Notes string; Hidden bool; Requirements, Tradeoffs, Design json.RawMessage; Concepts []Concept; Think []ThinkPrompt; JavaFiles []JavaFile; Snippets []Snippet; UpdatedAt time.Time }`; `Concept{ID,Title,Question,Notes,Reference,ReadFirst string}`; `ThinkPrompt{Prompt string; Hints json.RawMessage}`; `JavaFile{Path,Source string}`; `Snippet{ID,File,Label,Code,HTML string; StartLine,EndLine,Lines,Chars int}`; `type IndexEntry struct{...}` (id,n,title,category,tagline,level,track,snippetCount,conceptCount,hasDesign); `Open(path string) (*Store, error)` (WAL, foreign keys, runs embedded migrations); `(*Store) Close() error`; `PutQuestion(ctx, Question) error` (one transaction replacing all child rows); `GetQuestion(ctx, id) (Question, error)` (`store.ErrNotFound`); `ListIndex(ctx, includeHidden bool, q string) ([]IndexEntry, error)`; `DeleteQuestion(ctx, id) error`; `IsEmpty(ctx) (bool, error)`; `PutVerification(ctx, id string, ok bool, errs, sourceHash string)`.
- Tables per the spec (questions, concepts, think_prompts, java_files, snippets, verification); child tables keep `ord`.

- [ ] **Step 1: Write failing tests**: open a temp DB; Put then Get round-trips every field incl. raw JSON blobs verbatim (key order preserved) and child ordering; second Put with fewer children removes the old children; Get unknown -> `ErrNotFound`; `ListIndex` excludes hidden unless asked and filters `q` by title/tagline/category case-insensitively with SQL metacharacters (`'`, `%`, `;--`) treated literally; two concurrent `PutQuestion` on the same id leave a consistent question; reopening an existing DB does not re-run migrations destructively.
- [ ] **Step 2: Run** `cd server && go test ./internal/store/...` → FAIL. **Step 3: Implement** with `modernc.org/sqlite`. **Step 4: Run** → PASS; `go vet ./...` clean.
- [ ] **Step 5: Commit** `feat(server): sqlite store with migrations`.

### Task 2: Content validation port (strip, java types, snippets, meta, design)

**Files:** Create `server/internal/content/{strip.go,javatypes.go,snippets.go,meta.go,design.go}` + `_test.go` for each.

**Interfaces:**
- Produces (package `content`): `StripForTyping(src string) string` (port of `scripts/lib/strip.ts`); `JavaTypeNames(sources map[string]string) map[string]bool`; `CutSnippet(source string, start, end int) (code string, lines int, err error)`; `IsDeclarationStart(line string) bool`; `ValidateMeta(m store.Question, sources map[string]string) []string` (ports `validateMeta`: required fields, duplicate snippet ids, range within file, 20-80 raw lines, start-on-declaration, last line is `}`, concept/think shapes, optional `tagline<=100`, `level` and `track` enums); `ValidateDesign(design json.RawMessage, sources map[string]string) []string` (ports `design.ts`: enum `usedBy` rules, pattern `where`, relation/edge/flow endpoints, minimums, kinds, never panics on garbage).
- Consumes: `store.Question`.

- [ ] **Step 1: Port the TS tests** (`scripts/lib/{strip,snippets,design}.test.ts`) to Go table tests, same inputs and expected messages/behaviors, including: `http://x` in a string kept, inline `int/**/x` -> `int x`, unterminated comment, CRLF, javadoc-starting snippet; `class Foo<T>`, `sealed interface ... permits`, text block containing `enum Fake`, `record` as identifier, `@interface`; design cases (orphan enum, undeclared table/node, `where` list, minimums, unknown kinds, garbage input).
- [ ] **Step 2: Run** `go test ./internal/content/...` → FAIL. **Step 3: Implement** the ports (algorithms follow the TS files; do not redesign). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(server): port content validation to Go`.

### Task 3: Highlighting (chroma) and snippet building

**Files:** Create `server/internal/highlight/{highlight.go,css.go,highlight_test.go}`; Modify `server/internal/content/snippets.go` (add `BuildSnippets`).

**Interfaces:**
- Produces: `highlight.Java(code string) (html string, err error)` (chroma Java lexer, classes-based HTML: `<pre class="hl"><code>…<span class="k">…`); `highlight.CSS() string` (rules for latte and mocha from chroma's `catppuccin-latte`/`catppuccin-mocha` styles, scoped as `[data-theme="latte"] .hl .k{…}` and `[data-theme="mocha"] …`, plus the code surface background); `content.BuildSnippets(q store.Question) ([]store.Snippet, error)` (for each snippet ref: cut raw range from its Java file, `StripForTyping`, highlight the stripped code, fill `Code, HTML, Lines (stripped line count), Chars (len of code)`; CRLF normalized to LF).
- Consumes: Task 2 functions.

- [ ] **Step 1: Write failing tests**: text of HTML (strip tags, unescape) equals `code` exactly for a snippet with `<`, `>`, `&&`, quotes, tab; HTML contains `<span class=`; `CSS()` contains both theme selectors and is deterministic; `BuildSnippets` output for the q00-sample fixture matches expected `code`/`lines`/`chars` (comments removed, blank lines removed); CRLF input yields no `\r`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement. Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(server): chroma highlighting and snippet builder`.

### Task 4: Importer, exporter, golden migration test

**Files:** Create `server/internal/content/import.go`, `export.go`, `server/internal/content/import_test.go`, `server/testdata/golden/{problems.json,index.json}` (copy of the current `web/public/data/` output after `npm run build:content`; commit them), `server/cmd/archetypectl/main.go` (subcommands `import <contentDir> <db>`, `export-json <db> <outDir>`).

**Interfaces:**
- Produces: `content.ImportDir(dir string) ([]store.Question, error)` (reads each `qNN-*/meta.json` + `src/*.java`, validates with Task 2, builds snippets with Task 3, preserves JSON blobs raw); `content.ToProblem(q store.Question) ProblemJSON` and `content.ToIndex(q) IndexEntryJSON` producing exactly the JSON shape of today's `Problem`/`IndexEntry` (field names and meta.json key order; `hidden` handled as the web's `isFixture` today: question `n == 0` is the fixture — store it with `Hidden=true`).
- Consumes: Tasks 1 to 3.

- [ ] **Step 1: Write failing golden test**: import `../../content` (repo `content/`), export, and compare to `testdata/golden/*.json` as semantic JSON (decode into `any`, compare deep-equal) ignoring each snippet's `html` field and sorting by `n`; separately assert each exported snippet's html round-trips to `code` and contains `<span`; also assert verbatim blob preservation by comparing `design` subtrees deep-equal.
- [ ] **Step 2: Run** `go test ./internal/content -run Golden` → FAIL. **Step 3: Implement. Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(server): importer, exporter and golden migration test`.

### Task 5: HTTP API server

**Files:** Create `server/internal/api/{server.go,handlers.go,middleware.go,api_test.go}`, `server/cmd/archetype-server/main.go`.

**Interfaces:**
- Produces: `api.New(cfg Config, st *store.Store) http.Handler` with `Config{AdminToken string; AllowedOrigins []string; MaxBody int64}`; routes: `GET /api/health` -> `{"ok":true}`; `GET /api/questions[?q=&hidden=1]` -> `[]IndexEntry` JSON; `GET /api/questions/{id}` -> `Problem` JSON (404 `{"error":"not found"}`); `GET /api/highlight.css` -> `text/css` from `highlight.CSS()` (cacheable); admin (Bearer): `PUT /api/admin/questions/{id}` (body = the question JSON in meta.json shape plus `javaFiles`; validated via `content.ValidateMeta/ValidateDesign` + `BuildSnippets`; 400 with `{"errors":[...]}` on invalid; 413 over limit; id in body must equal path id), `DELETE /api/admin/questions/{id}`; middleware: CORS (exact-origin allowlist, preflight), ETag/If-None-Match on GETs, body limit, JSON content-type check, panic recovery, request logging. `main.go`: read env (`PORT` beats `ADDR`), open DB, seed from `seed/seed.sql` only when `IsEmpty`, graceful shutdown.
- Consumes: Tasks 1 to 4.

- [ ] **Step 1: Write failing tests** (httptest, temp DB): health; list/get shapes equal the golden JSON for the imported fixtures; 404; ETag round trip returns 304; CORS allowed vs disallowed origin; admin without/with wrong token 401, correct token 200; PUT with invalid snippet range -> 400 listing errors and DB unchanged; PUT body over limit -> 413; PUT then GET reflects the change; DELETE then GET 404; `?q=` with `' OR 1=1 --` returns empty not error; hidden fixture excluded by default; restart on non-empty DB does not re-seed (test the seed-on-empty helper).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement. Step 4: Run** `go test ./...` → PASS; `go vet ./...` clean.
- [ ] **Step 5: Commit** `feat(server): http api with admin writes`.

### Task 6: archetypectl verify, pull, push, new, export-sql

**Files:** Create `server/internal/content/verify.go`, `server/internal/content/verify_test.go`; Modify `server/cmd/archetypectl/main.go`; Create `server/internal/content/sqlexport.go`.

**Interfaces:**
- Produces: `content.VerifyQuestion(q store.Question) (ok bool, errs []string)` (port of `scripts/verify-content.ts`: write Java files to a temp dir, forbidden-marker scan (`TODO`, `FIXME`, `UnsupportedOperationException("not implemented"`), `javac -d`, `java -ea -cp <tmp> archetype.<qNN>.Demo` (package derived from the id, 30 s timeout, errors from stderr), then `ValidateMeta` + `ValidateDesign`); CLI: `archetypectl verify <db> [id...]` (prints PASS/FAIL per question, nonzero exit on any FAIL, records `PutVerification`), `pull <db> <id> <dir>` (writes `meta.json` + `src/*.java`), `push <db> <dir>` (validate + upsert), `new <n> <slug> <dir>` (scaffold identical in spirit to `scripts/new-question.ts`: a Demo that fails verification until real code replaces the marker), `export-sql <db> <file>` (deterministic SQL dump `INSERT`s with fixed ordering to `seed.sql`), `seed <db> <seed.sql>`.
- Ids/paths are validated (`^q\d{2,3}-[a-z0-9-]+$`); no `..` or absolute paths on pull/push.

- [ ] **Step 1: Write failing tests** (mirror `scripts/verify-content.test.ts`): sample passes; javac syntax error mentions `javac`; Demo assertion failure fails with its message; TODO marker fails naming `TODO`; missing/invalid meta fails; `new` scaffold fails verify until replaced; `pull` then `push` round-trips a question unchanged; path traversal id rejected; `export-sql` then `seed` into a fresh DB yields identical `export-json` output.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement. Step 4: Run** `go test ./...` → PASS (needs JDK locally).
- [ ] **Step 5: Commit** `feat(server): archetypectl verify, pull, push, new and sql export`.

### Task 7: Frontend data layer and `/q/?id=` route

**Files:** Create `web/lib/api.ts`, `web/app/q/page.tsx`; Modify `web/lib/data.ts`, `web/app/page.tsx`, `web/components/ProblemList.tsx`, `web/components/ProblemView.tsx`, `web/components/lesson/*` (only where they build question links), `web/next.config.mjs` (expose `NEXT_PUBLIC_API_URL`); Delete `web/app/q/[id]/`; Tests: `web/lib/api.test.ts` and updates.

**Interfaces:**
- Produces: `apiBase(): string` (from `NEXT_PUBLIC_API_URL`, trailing slash trimmed; empty string means same-origin `/api` for local dev behind a proxy); `fetchIndex(): Promise<IndexEntry[]>`, `fetchProblem(id: string): Promise<Problem | null>` (null on 404; throws `ApiError` on network/non-JSON/5xx; 10 s timeout via `AbortController`; in-memory cache; the existing `loadProblems()` usages are replaced); question links become `/q/?id=<id>` (with `&c=<conceptId>` for deep links); `/q/` page is a client component reading `id` and `c` from `useSearchParams` (wrapped in `Suspense`, as required by static export); the home page loads the index client-side with a skeleton and an error state with a Retry button; hidden/fixture filtering is now done by the API (`isFixture` removed or kept only as a harmless guard).
- Consumes: the Task 5 API shapes (`Problem`, `IndexEntry` unchanged).

- [ ] **Step 1: Write failing tests** (mock `fetch`): `fetchIndex` returns entries; 404 -> `fetchProblem` null and the page shows "Problem not found" with a home link; network error / invalid JSON / 500 -> error state with Retry that refetches; timeout aborts; cache avoids a second fetch; `/q/` without `id` shows not-found; `?c=<unknown>` falls back to the first concept; question card links use `/q/?id=`.
- [ ] **Step 2: Run** `rtk proxy npx vitest run web` → FAIL. **Step 3: Implement. Step 4: Run** full vitest and `NEXT_PUBLIC_API_URL=http://localhost:8080 rtk proxy npm run build -w web` → PASS (`web/out/q/index.html` exists, no `[id]` route).
- [ ] **Step 5: Commit** `feat(web): fetch questions from the Go API; /q/?id= route`.

### Task 8: Frontend highlighting from the API (chroma classes) and Shiki removal

**Files:** Modify `web/components/TypingPane.tsx` (ghost builder), `web/app/globals.css` and/or a new `web/app/highlight.css` (generated from `GET /api/highlight.css` at design time, committed as a static file `web/app/highlight.css` produced by `archetypectl css` — add that subcommand), `web/components/TypingPane.test.tsx`, `web/components/lesson/type.test.tsx`; Modify `package.json` (remove `shiki`, `build:content` usage); Delete `scripts/lib/highlight.ts`+test.

**Interfaces:**
- Produces: `archetypectl css <file>` writes `highlight.CSS()`; `buildGhost(code, html)` works with chroma markup (`<pre class="hl"><code>` with `<span class="k">` tokens): per-character spans still carry `data-s` offsets and the text equals `code`; code surface and token colors follow `[data-theme]` latte/mocha; the earlier Shiki `--shiki-*` variable mapping is removed.
- Consumes: Task 3 CSS.

- [ ] **Step 1: Update/write failing tests**: `buildGhost` on a chroma-shaped fixture string yields one span per code point with correct offsets and text equal to `code`; fallback path (html text != code) still works; a snapshot-free check that the generated CSS file contains both theme selectors.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (generate and commit `web/app/highlight.css`; import in `layout.tsx`). **Step 4: Run** full vitest + web build → PASS.
- [ ] **Step 5: Commit** `feat(web): chroma-class highlighting, drop shiki`.

### Task 9: Cutover, deployment files, CI, docs

**Files:** Create `server/Dockerfile`, `server/railway.json`, `server/seed/seed.sql` (generated), `docs/deploy-railway.md`; Modify `.github/workflows/pages.yml`, `README.md`, `content/README.md` (rewrite as the authoring guide for `archetypectl`), root `package.json` (drop `verify`, `build:content`, `new-question` scripts and `tsx`/`shiki` if unused), `.gitignore` (`work/`, `*.db`); Delete `content/qNN-*/` (all folders incl. `q00-sample`? **No**: keep the fixture as `server/testdata/content/q00-sample/` for tests) and the superseded TS content scripts (`scripts/build-content*`, `scripts/verify-content*`, `scripts/new-question*`, `scripts/lib/*`) after parity is proven; move any still-needed web test fixtures.

**Interfaces:**
- Dockerfile: multi-stage (golang build `CGO_ENABLED=0` -> distroless/alpine runtime), copies `seed/seed.sql`, `EXPOSE 8080`, `CMD ["/archetype-server"]`; `railway.json`: Dockerfile builder, `healthcheckPath: "/api/health"`, restart policy on failure. Doc `docs/deploy-railway.md`: create a Railway service from this repo with root directory `server/`, add a Volume mounted at `/data`, variables `DB_PATH=/data/archetype.db`, `ADMIN_TOKEN=<random>`, `ALLOWED_ORIGINS=https://<owner>.github.io`, deploy, set the Pages repo variable `NEXT_PUBLIC_API_URL=https://<service>.up.railway.app`, and how to edit content (`pull`/`push` with `ARCHETYPE_URL` + `ADMIN_TOKEN` against the live API — add `push --remote <url>` and `pull --remote <url>` support to `archetypectl` using the admin API; seeded DB is only the bootstrap).
- CI: job `server` (setup-go, setup-java 17, `go vet`, `go test ./...`, `archetypectl verify` on a temp DB seeded from `seed.sql`); job `build` (setup-node 22, `npm ci`, `npm test`, `npm run build -w web` with `BASE_PATH`, `NEXT_PUBLIC_API_URL: ${{ vars.NEXT_PUBLIC_API_URL }}`, `NEXT_PUBLIC_REPO_OWNER`); Pages deploy as before.

- [ ] **Step 1:** generate `server/seed/seed.sql` from the imported `content/` (`archetypectl import` then `export-sql`); run the golden test one last time against the original folders; then delete the folders and TS scripts.
- [ ] **Step 2:** add remote mode to `pull`/`push` with tests (httptest server); write the Dockerfile, `railway.json`, docs, CI, README.
- [ ] **Step 3: Run** `cd server && go vet ./... && go test ./...`; `docker build` if Docker is available locally (else state it was not run); `rtk proxy npx vitest run`; web build with an API URL; start `archetype-server` with a temp DB and `curl` health, list, one question, and an admin PUT/GET round trip.
- [ ] **Step 4: Commit** `feat: cut over to Go API; Railway deployment files; CI`.

### Task 10: Final verification

- [ ] **Step 1:** From a clean tree: `cd server && go vet ./... && go test ./...`; `rtk proxy npx vitest run`; web build with `BASE_PATH=/System-Design-100 NEXT_PUBLIC_API_URL=https://example.invalid`; start the server locally with the seed and confirm in a headless-Chrome screenshot of the built site served against the local API (set `NEXT_PUBLIC_API_URL=http://localhost:<port>` for that build and `ALLOWED_ORIGINS=http://localhost:4173`) that the home list shows 10 questions, a question page loads, and the typing screen renders highlighted code.
- [ ] **Step 2:** `git ls-files | wc -l` is far below the previous count; no `content/q*` folders remain; `.superpowers/` untracked.
- [ ] **Step 3: Commit** `docs: Go API notes` if anything changed. Owner pushes, creates the Railway service per `docs/deploy-railway.md`.

---

## Self-Review

- **Spec coverage:** SQLite store (T1), validation port (T2), chroma + snippet building (T3), migration/golden (T4), API + admin + CORS + limits (T5), CLI verify/pull/push/new/export-sql (T6, T9 remote), frontend API client + `/q/?id=` (T7), highlighting/CSS (T8), Railway files/CI/seed/cutover (T9), verification (T10). Open items: owner creates Railway service (docs).
- **Type consistency:** `store.Question/Snippet/IndexEntry` from T1 used in T2 to T6; `content.ToProblem/ToIndex` (T4) define the JSON the API (T5) serves and the web consumes (T7); `highlight.CSS` (T3) used by the API route (T5) and `archetypectl css` (T8).
- **Proportion:** signatures, test names and acceptance only; algorithms live in the TS files being ported.
