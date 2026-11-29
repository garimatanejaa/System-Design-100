# Archetype: questions in SQLite behind a Go API

Date: 2026-11-30. Status: draft, awaiting owner approval.
Builds on `2026-11-29-practice-site-design.md` and `2026-11-29-archetype-ui-lessons-design.md`.
This supersedes the earlier non-goal "no backend" and the "content lives in `content/qNN-*/`" rule.

## Intent and why
Every question is currently a folder (`content/qNN-slug/` with several `.java` files and a `meta.json`); at 100
questions that is hundreds of files. The owner wants all question content in one SQLite database, served by a Go
API that the site fetches at runtime, so content can be added or edited without rebuilding or redeploying the site.

## Goals
- One SQLite database holds every question: metadata, requirements/notes/tradeoffs, concepts, think-it-through
  prompts, the `design` block, the Java source files, and the typing snippets.
- A Go HTTP service (`server/`) exposes a read API for the site and a token-protected write API for editing.
- The static site (still on GitHub Pages) fetches from the API at runtime; adding a question needs no site rebuild.
- All existing behavior stays: lesson path, typing (comments stripped, indent auto-filled), stats, XP/streak
  (localStorage), design steps, the verifier's integrity guarantees (every question compiled and its `Demo` run,
  snippet boundaries, design data matching the Java).
- Migration is lossless: importing the current `content/` yields data byte-equivalent (JSON-wise) to today's
  `problems.json` for all 11 questions; this is pinned by a golden test.
- Deploy artifacts for a Go host with a persistent disk (Dockerfile, `fly.toml`, docs); CI builds, tests and verifies.

## Non-goals
- No user accounts or server-side user data (progress, XP, notes stay in localStorage).
- No running of user-supplied or arbitrary Java on the server. Java is compiled and run only by a CLI in dev/CI.
- No admin web UI in this iteration (editing is via the write API / CLI).
- No automatic production deploy (owner creates the host account and secrets; see Open for owner).

## Anti-goals
- Silent data loss or drift during migration (any diff between old and new data is a failure).
- A write API that accepts content the verifier would reject (invalid snippet ranges, design data that does not
  match the Java), or a path to remote code execution through the API.
- A site that is blank when the API is unreachable: it must show a clear error with a retry.

## Constraints
- Frontend remains a static export on GitHub Pages (`output: 'export'`, basePath from `BASE_PATH`); it reads the API
  base URL from `NEXT_PUBLIC_API_URL` at build time.
- Go 1.22+ standard library `net/http` routing; pure-Go SQLite driver (`modernc.org/sqlite`, no CGO) so the Docker image
  is a small static binary; migrations embedded in the binary.
- SQLite in WAL mode; the DB file lives on a persistent volume; single writer is fine (read-heavy, tiny writes).
- Every localStorage use stays through the existing safe wrapper; no new frontend dependencies beyond what is needed.
- JDK is required only for the verify CLI (CI and the owner's machine), not for the server image.
- Commit locally per task, never push.

## Approaches considered
1. **Go `net/http` + `modernc.org/sqlite`, REST/JSON (chosen).** Smallest moving parts, static binary, easy Docker/Fly.
2. Go + `mattn/go-sqlite3`: needs CGO and a C toolchain in CI/Docker; rejected as complexity for no benefit here.
3. Keep Node and add API routes: not Go, and breaks the static-export hosting. Rejected.
4. GraphQL/gRPC: heavier than needed for a read-mostly content API. Rejected.

## Architecture
```
server/
  cmd/archetype-server     the HTTP service
  cmd/archetypectl         CLI: import (content/ -> db), export (db -> json), verify (db -> javac+run), seed
  internal/store           SQLite access + embedded migrations
  internal/content         validation: meta, snippets (cut/strip/boundaries), design (validateDesign), java type names
  internal/highlight       Java syntax highlighting to HTML (chroma), Catppuccin mocha/latte via CSS classes
  internal/api             handlers, CORS, auth middleware, limits
  seed/seed.sql            one-file text dump of all questions (replaces content/qNN-*/), applied on empty DB
```
Data flow: `archetypectl import` (or the write API) validates content, strips comments for typing, highlights, and stores
the finished `Snippet {id,label,code,html,lines,chars,file}` rows. The read API returns the same JSON shape the site consumes
today (`Problem`, `IndexEntry`), so most frontend components are unchanged.

### Database schema (tables, simplified)
- `questions(id TEXT PK, n INTEGER UNIQUE, title, category, playbook_section, tagline, level, track, notes, hidden INTEGER, requirements JSON, tradeoffs JSON, design JSON NULL, updated_at)`
- `concepts(question_id FK, id, ord, title, question, notes, reference, read_first, PK(question_id,id))`
- `think_prompts(question_id FK, ord, prompt, hints JSON)`
- `java_files(question_id FK, path, ord, source, PK(question_id,path))`
- `snippets(question_id FK, id, ord, file, start_line, end_line, label, code, html, lines, chars, PK(question_id,id))`
- `verification(question_id PK FK, ok INTEGER, errors TEXT, source_hash TEXT, verified_at)`
Enums (`level`, `track`, `design` kinds) are validated in Go and constrained with SQLite CHECKs where simple.

### API
- `GET /api/health`; `GET /api/questions` -> `IndexEntry[]` (hidden questions excluded unless `?hidden=1`);
  `GET /api/questions/{id}` -> `Problem` (404 JSON if missing); `GET /api/questions?q=...` optional text search.
- Admin (header `Authorization: Bearer $ADMIN_TOKEN`, constant-time compare; 401 without): `PUT /api/admin/questions/{id}`
  (upsert, validated; stores `verification.ok = null/unverified` until the CLI verifies), `DELETE /api/admin/questions/{id}`,
  `POST /api/admin/import` (bulk). Request body limited to 2 MB; JSON only.
- CORS: allow the configured `ALLOWED_ORIGINS` (the Pages origin and localhost dev); read endpoints send `Cache-Control: public, max-age=60` and an `ETag`.
- No endpoint executes Java.

### Frontend changes
- `web/lib/data.ts` fetches `${NEXT_PUBLIC_API_URL}/api/...` with timeout, error state with Retry, and an in-memory cache.
- Because new questions must appear without a rebuild, the question page cannot rely on `generateStaticParams`: the route becomes
  `/q/?id=<questionId>` (a single static page that reads `id` client-side). Old `/q/<id>/` URLs keep working via a tiny redirect
  page for the known ids at build time. The `?c=<conceptId>` deep link keeps working (`/q/?id=...&c=...`).
- Highlighting moves server-side (chroma). The ghost-text builder must work with chroma's `<span class="...">` markup (it already splits
  text nodes per character) and the theme colors come from CSS classes defined for latte/mocha.
- Progress is keyed by question id, unchanged.

### Verification and CI
- `archetypectl verify [id...]`: materializes a question's Java files to a temp dir, runs `javac`, runs `java -ea <pkg>.Demo`,
  runs the forbidden-marker scan (TODO, FIXME, "not implemented"), re-validates snippet boundaries and the design block, and writes
  `verification`. Same rules as today's `scripts/verify-content.ts`, ported to Go; the TS scripts are removed after parity is proven.
- CI: `go vet`, `go test ./...`, `archetypectl verify` against the seed, web tests/build with `NEXT_PUBLIC_API_URL`, deploy site to Pages.
  A separate optional job deploys the server if `FLY_API_TOKEN` is set.

## Migration
1. `archetypectl import ./content` loads the current folders. 2. `archetypectl export` produces JSON; golden test compares it to
the pre-migration `problems.json`/`index.json` (snapshotted from the current build). 3. `seed.sql` is generated and committed;
`content/qNN-*/` folders and the TS content scripts are deleted only after the golden test and `verify` pass.

## Left to the builder
Router layout, migration tooling (embedded SQL files with a version table is fine), chroma style details, error JSON shape,
exact limits, Dockerfile base images, local dev wiring (`make dev` or an npm script that starts both).

## Calls made while writing this (owner may override)
- Syntax highlighting is done server-side with chroma at write time and stored; the browser does not run Shiki.
- The question route moves to `/q/?id=` so new content needs no rebuild.
- A single `seed.sql` text file replaces the per-question folders (diffable, one file).
- Hosting target in the docs and `fly.toml` is Fly.io (persistent volume); any Docker host with a disk works.
- Editing in this iteration is via the admin API and CLI only.

## Calls made after the builder check (owner may override)
- **Golden test**: compares imported/exported data to the pre-migration `problems.json`/`index.json` as *semantic JSON*, ignoring key order
  and ignoring each snippet's `html`; `html` is checked only by (a) stripping tags and unescaping entities gives back `code` exactly and
  (b) it contains per-token `<span` markup. After migration the chroma output becomes the new snapshot. "Lossless" means everything except highlighting markup.
- **Highlight theming**: class-based chroma markup with Catppuccin latte/mocha colors generated from chroma's `catppuccin-*` styles into CSS scoped by
  `[data-theme]`; the ghost-text builder and typing tests are updated to the new markup (it already splits text nodes per character).
- **Routes**: `/q/[id]` is deleted; the single page `/q/?id=` reads the id client-side. No old-URL redirects (nothing has been published). The site
  build never calls the API (only `NEXT_PUBLIC_API_URL` is baked in); web tests use mocked fetch fixtures.
- **JSON blobs** (`design`, `requirements`, `tradeoffs`, think-it-through hints, concept lists) are stored as raw JSON text and passed through verbatim;
  the exporter emits top-level fields in the existing `meta.json` order. The table list is derived from `scripts/lib/schema.ts` (all fields, incl. `tagline`, `level`, `track`, `hidden`).
- **seed.sql** is generated by `archetypectl export-sql` and applied by the server only to an empty DB; after deploy the production DB is the source of truth.
  CI applies `seed.sql` to a temp DB and runs `verify` on it. The `verification` table is informational for dev/CI and is not exposed by the public API.
- **Authoring workflow**: Java must be edited as real files, so `archetypectl pull <id> <dir>` (DB to a gitignored working folder), `push <dir>` (validate + upsert),
  `new <n> <slug> <dir>` (scaffold, replaces `scripts/new-question.ts`), and `verify <dir|id>` exist. Folders are only a transient authoring format; `seed.sql` is the committed source.
- **Verify port** is line-for-line from `scripts/verify-content.ts`, `scripts/lib/{snippets,design,strip}.ts`, using the existing TS tests as the oracle for the Go tests; the write API runs the static subset (snippet boundaries, design vs Java type names, forbidden markers) without javac.
- **Config** via env: `ADDR`, `DB_PATH`, `ADMIN_TOKEN`, `ALLOWED_ORIGINS`; `?q=` searches title, tagline and category.

## Open for owner
- The owner creates the host account/app, a volume, and sets secrets (`ADMIN_TOKEN`, `ALLOWED_ORIGINS`); the repo provides the files and a step-by-step guide.
- Whether to keep a `content/` folder export format for authoring convenience (assumed: no, the DB/seed is the only source).
