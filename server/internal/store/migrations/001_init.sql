CREATE TABLE questions (
  id               TEXT PRIMARY KEY,
  n                INTEGER NOT NULL UNIQUE,
  title            TEXT NOT NULL,
  category         TEXT NOT NULL DEFAULT '',
  playbook_section TEXT NOT NULL DEFAULT '',
  tagline          TEXT NOT NULL DEFAULT '',
  level            TEXT NOT NULL DEFAULT '' CHECK (level IN ('', 'Beginner', 'Intermediate', 'Advanced')),
  track            TEXT NOT NULL DEFAULT '' CHECK (track IN ('', 'Infrastructure', 'Communication', 'Commerce', 'Collaboration')),
  notes            TEXT NOT NULL DEFAULT '',
  hidden           INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  requirements     TEXT NOT NULL DEFAULT '[]',
  tradeoffs        TEXT NOT NULL DEFAULT '[]',
  design           TEXT,
  updated_at       TEXT NOT NULL
);

CREATE TABLE concepts (
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  id          TEXT NOT NULL,
  ord         INTEGER NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  question    TEXT NOT NULL DEFAULT '',
  notes       TEXT NOT NULL DEFAULT '',
  reference   TEXT NOT NULL DEFAULT '',
  read_first  TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (question_id, id)
);

CREATE TABLE think_prompts (
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  ord         INTEGER NOT NULL,
  prompt      TEXT NOT NULL,
  hints       TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (question_id, ord)
);

CREATE TABLE java_files (
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  path        TEXT NOT NULL,
  ord         INTEGER NOT NULL,
  source      TEXT NOT NULL,
  PRIMARY KEY (question_id, path)
);

CREATE TABLE snippets (
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  id          TEXT NOT NULL,
  ord         INTEGER NOT NULL,
  file        TEXT NOT NULL DEFAULT '',
  start_line  INTEGER NOT NULL DEFAULT 0,
  end_line    INTEGER NOT NULL DEFAULT 0,
  label       TEXT NOT NULL DEFAULT '',
  code        TEXT NOT NULL DEFAULT '',
  html        TEXT NOT NULL DEFAULT '',
  lines       INTEGER NOT NULL DEFAULT 0,
  chars       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (question_id, id)
);

CREATE TABLE verification (
  question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  ok          INTEGER CHECK (ok IN (0, 1)),
  errors      TEXT NOT NULL DEFAULT '',
  source_hash TEXT NOT NULL DEFAULT '',
  verified_at TEXT NOT NULL
);
