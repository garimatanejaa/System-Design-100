# Authoring contract for practice questions

Each question lives in `content/qNN-slug/` (two-digit number, lowercase slug):

```
content/q03-splitwise/
  meta.json
  src/*.java        # package archetype.q03; one file per top-level class; Demo.java has main
```

Scaffold one with `npm run new-question -- 3 splitwise`. The scaffold deliberately
fails verification: `src/Demo.java` contains a `FIXME` marker, which the verifier
rejects. Replace the scaffold with real code, remove the marker, and fill in
`meta.json`. Existing directories are never overwritten.

## Rules

1. **Requirements become assertions.** Every line in `requirements` is exercised by
   an `assert` in `Demo.main` (run with `java -ea`). If a requirement has no assertion, delete
   it or write the assertion.
2. **Patterns only where justified.** Use a design pattern only when the requirements
   demand it, and say why in `notes` or a concept. No pattern-for-pattern's-sake.
3. **State thread safety.** The code and `notes` must say whether the design is thread-safe, and how
   (locks, concurrent collections, immutability) or that it is single-threaded by contract.
   If it claims thread safety, `Demo` should exercise it with concurrent threads.
4. **No unfinished code.** No `TODO`/`FIXME` markers and no
   `UnsupportedOperationException("not implemented")` stubs. The verifier rejects them.
5. **Everything compiles and runs.** `javac` on all of `src/*.java`, then `java -ea
   archetype.qNN.Demo` must exit 0.

## meta.json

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
- `thinkItThrough`: an object mapping each prompt question to an array of hint bullets.
- `snippets`: refs into `src/*.java` (1-based, inclusive). Each range must be **20-80 lines** and
  start and end on class/method boundaries (a declaration through its closing brace).
  The verifier enforces this: the first line must be a type/method/field declaration, an annotation
  (`@`), or a comment start (`/**`, `/*`, `//`) - never a statement, a `*` continuation, `}` or a blank
  line - and the last line, trimmed, must be exactly `}`. Re-check ranges after editing the source.
  `autoSnippets` in `scripts/lib/snippets.ts` proposes boundary-aligned ranges.

### Optional `design` block

`meta.json` may carry a `design` object that powers the Schema and Design lesson steps. The schema
is the *persisted production design* behind the in-memory Java models (tables, keys, indexes), not a
description of the Java fields.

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

Rules enforced by `npm run verify` (errors are prefixed `design:`):

- Kinds: column `key` is `pk|fk|unique|index`; relation `kind` is `1-1|1-n|n-n`; node `kind` is
  `client|service|store|cache|queue|external`; pattern `kind` is
  `creational|structural|behavioral|concurrency|distributed`. Unknown values fail.
- `enums[].usedBy` is either a `table.column` reference (both must be declared in `schema.tables`)
  or a comma-separated Java class list. In the latter case `enum <enums[].name>` must exist in
  `src/` (nested enums count; comments and strings are ignored). Enums that live only in the stored
  schema use `table.column` and are exempt from the Java check.
- `patterns[].where` is a comma-separated list of Java type names; each must exist as a
  class, interface, record or enum in `src/` (nested allowed).
- Relation direction: for `1-n`, `from` is the one/parent side and `to` is the many/child side.
- Relation endpoints must be declared tables; edge endpoints and flow step `from`/`to` must be node ids.
- Minimum content: at least 2 tables (or `tables: []` plus a `storageNote` for in-memory-only
  questions), at least 3 nodes, at least 2 patterns, at least 1 flow with at least 1 step.

## Verification gate

```
npm run verify            # every question
npm run verify -- q03     # one question (matches qNN or full dir name)
```

Verification fails on forbidden markers, compile errors, a failing `Demo` (assertion or
exception), or an invalid `meta.json` (shape, concept count, snippet ranges). CI runs
`npm test`, `npm run verify` and `npm run build:content` before deploying, so
nothing unverified ships.
