# Archetype server and authoring guide

`server/` holds the Go API (`cmd/archetype-server`) and the authoring CLI
(`cmd/archetypectl`). Questions live in a SQLite database; the committed
bootstrap catalogue is `server/seed/seed.sql` (generated, embedded into the
server binary, applied only when the database has no questions).

## Data model

A question has: `id` (`qNN-slug`), `n`, `title`, `category`, `playbookSection`,
optional `tagline`/`level`/`track`, `requirements`, `notes`, `tradeoffs`,
`concepts`, `thinkItThrough` (ordered prompt -> hint bullets), an optional
`design` JSON block, and Java `snippets` cut from source files. `q00-sample` is a
hidden fixture (`n = 0`): it is served only to admin calls and is excluded from
public exports.

## Authoring commands

Run from `server/` (`go run ./cmd/archetypectl <cmd>`). Authoring edits a
question as a folder, then pushes it into a database.

```
archetypectl new <n> <slug> <dir>        # scaffold <dir>/qNN-slug/{meta.json,src/Demo.java}
archetypectl pull [--force] <db> <id> <dir>   # database -> <dir>/<id>/ (meta.json + src/*.java)
archetypectl push <db> <dir>             # folder -> database (parses, highlights, validates)
archetypectl check <dir>                 # verify ONE question folder offline (javac + Demo + static rules)
archetypectl pull [--force] --remote [<url>] <id> <dir>   # live server -> <dir>/<id>/ (admin API)
archetypectl push --remote [<url>] <dir> # folder -> live server (validates locally first)
archetypectl verify <db> [id...]         # compile and run every solution, validate metadata
archetypectl import <contentDir> <db>    # bulk push of many question folders
archetypectl export-json [--public] <db> <outDir>   # problems.json + index.json
archetypectl export-sql <db> <file>      # regenerate seed/seed.sql
archetypectl seed <db> <file>            # apply a seed script to an empty database
```

## Remote authoring (the live server)

The deployed API is the source of truth, so edit it directly. Set the server
and the admin token once per shell (the token is read from the environment,
never from a flag, and is never printed):

```
export ARCHETYPE_URL=https://<your-service>.up.railway.app
export ADMIN_TOKEN=<the server's ADMIN_TOKEN>

archetypectl new 31 my-question ./work     # scaffold ./work/q31-my-question
# edit meta.json and src/*.java
archetypectl check ./work/q31-my-question  # javac + Demo + static validation, offline
archetypectl push --remote ./work/q31-my-question   # validate locally, then PUT to the server

archetypectl pull --remote q07-rate-limiter ./work  # fetch an existing question to edit
```

`--remote <url>` overrides `ARCHETYPE_URL`; flags may appear anywhere. Plain
`http://` is accepted only for localhost; redirects are not followed; requests
time out after 30 s. When the server rejects a push (HTTP 400) its list of
problems is printed. The admin read route is `GET /api/admin/questions/{id}`
(bearer auth, `Cache-Control: no-store`); it returns exactly the JSON the admin
`PUT` accepts, so GET then PUT leaves a question unchanged. Deployment steps
are in `docs/deploy-railway.md`.

Typical local edit: `pull`, change files, `push`, `verify`. To refresh the committed
seed, make the change in a database and run
`archetypectl export-sql <db> server/seed/seed.sql`; `go test ./...` compares the
seed against `testdata/golden/` and CI re-verifies every question in it.

## Folder format (pull / push / new)

```
q03-splitwise/
  meta.json
  src/*.java        # package archetype.q03; one file per top-level class; Demo.java has main
```

The scaffold deliberately fails verification: `src/Demo.java` contains a
placeholder marker that the verifier rejects. Replace the scaffold with real
code, remove the marker, and fill in `meta.json`. Existing folders are never
overwritten.

### meta.json

```json
{
  "id": "q03-splitwise",
  "n": 3,
  "title": "Splitwise",
  "category": "LLD",
  "playbookSection": "Section reference in the playbook",
  "requirements": ["..."],
  "notes": "Short design narrative, including thread-safety statement.",
  "tradeoffs": ["..."],
  "concepts": [
    { "id": "kebab-id", "title": "...", "question": "...", "notes": "...", "reference": "..." }
  ],
  "thinkItThrough": { "A prompt question?": ["hint bullet", "hint bullet"] },
  "snippets": [
    { "id": "ledger-core", "file": "Ledger.java", "startLine": 7, "endLine": 52, "label": "Ledger class" }
  ]
}
```

- `concepts`: at least 4. Each has `id`, `title`, `question`, `notes`, `reference` (optional `readFirst`).
- `thinkItThrough`: an object mapping each prompt question to an array of hint bullets; key order is preserved.
- `tagline`, `level` (Beginner, Intermediate, Advanced) and `track` (Infrastructure,
  Communication, Commerce, Collaboration) are optional.

## Rules

1. **Requirements become assertions.** Every line in `requirements` is exercised by
   an `assert` in `Demo.main` (run with `java -ea`). If a requirement has no assertion, delete
   it or write the assertion.
2. **Patterns only where justified.** Use a design pattern only when the requirements
   demand it, and say why in `notes` or a concept.
3. **State thread safety.** The code and `notes` must say whether the design is thread-safe, and how
   (locks, concurrent collections, immutability) or that it is single-threaded by contract.
   If it claims thread safety, `Demo` should exercise it with concurrent threads.
4. **No unfinished code.** Forbidden markers: the words `TODO` and `FIXME`, and
   `UnsupportedOperationException("not implemented")` stubs. The verifier rejects them.
5. **Everything compiles and runs.** `javac` on all of `src/*.java`, then `java -ea
   archetype.qNN.Demo` must exit 0 (a JDK is required for `verify`).

### Snippets

Snippets are line ranges into `src/*.java` (1-based, inclusive). Each range must be
**20-80 raw lines** and start and end on class/method boundaries (a declaration
through its closing brace). The first line must be a type/method/field declaration,
an annotation (`@`), or a comment start (`/**`, `/*`, `//`), never a statement, a
`*` continuation, `}` or a blank line. The last line, trimmed, must be exactly `}`.
Re-check ranges after editing the source. Highlighting and the typing text are
generated at push time.

### Optional `design` block

`meta.json` may carry a `design` object that powers the Schema and Design lesson
steps. The schema is the persisted production design behind the in-memory Java
models (tables, keys, indexes), not a description of the Java fields.

```json
"design": {
  "overview": "2-4 sentences: how the system works end to end",
  "schema": {
    "tables": [{ "name": "orders", "purpose": "...",
      "columns": [{ "name": "id", "type": "bigint", "key": "pk", "note": "optional" }] }],
    "relations": [{ "from": "orders", "to": "items", "kind": "1-n", "label": "has" }],
    "enums": [{ "name": "OrderStatus", "usedBy": "orders.status",
      "values": [{ "name": "NEW", "meaning": "..." }] }],
    "storageNote": "why this store, shard key (optional)"
  },
  "architecture": {
    "nodes": [{ "id": "api", "label": "API", "kind": "service", "note": "optional" }],
    "edges": [{ "from": "client", "to": "api", "label": "optional" }],
    "flows": [{ "name": "Place order", "steps": [{ "from": "client", "to": "api", "text": "..." }] }]
  },
  "patterns": [{ "name": "Strategy", "kind": "behavioral", "where": "ClassA, ClassB",
    "why": "...", "alternative": "optional" }]
}
```

Rules enforced by `push` and `verify` (errors are prefixed `design:`):

- Kinds: column `key` is `pk|fk|unique|index`; relation `kind` is `1-1|1-n|n-n`; node `kind` is
  `client|service|store|cache|queue|external`; pattern `kind` is
  `creational|structural|behavioral|concurrency|distributed`. Unknown values fail.
- `enums[].usedBy` is either a `table.column` reference (both must be declared in `schema.tables`)
  or a comma-separated Java class list. In the latter case `enum <enums[].name>` must exist in
  `src/` (nested enums count; comments and strings are ignored). Enums that live only in the stored
  schema use `table.column` and are exempt from the Java check.
- `patterns[].where` is a comma-separated list of Java type names; each must exist as a
  class, interface, record or enum in `src/` (nested allowed).
- Relation direction convention: for `1-n`, `from` is the one/parent side and `to` is the
  many/child side (parent -> child).
- Relation endpoints must be declared tables; edge endpoints and flow step `from`/`to` must be node ids.
- Minimum content: at least 2 tables (or `tables: []` plus a `storageNote` for in-memory-only
  questions), at least 3 nodes, at least 2 patterns, at least 1 flow with at least 1 step.

## Verification gate

```
go run ./cmd/archetypectl verify <db>          # every question
go run ./cmd/archetypectl verify <db> q03-splitwise
```

Verification fails on forbidden markers, compile errors, a failing `Demo`
(assertion or exception), or invalid metadata (shape, concept count, snippet
ranges, design rules). CI runs `go vet`, `go test -race ./...`, and verifies a
database seeded from `seed/seed.sql`, so nothing unverified ships.
