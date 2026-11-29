// Package store persists questions in SQLite (pure Go driver, no CGO).
package store

import (
	"bytes"
	"context"
	"database/sql"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

//go:embed migrations/*.sql
var migrationFS embed.FS

// ErrNotFound is returned when a question does not exist.
var ErrNotFound = errors.New("store: not found")

type Concept struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Question  string `json:"question"`
	Notes     string `json:"notes"`
	Reference string `json:"reference"`
	ReadFirst string `json:"readFirst,omitempty"`
}

type ThinkPrompt struct {
	Prompt string          `json:"prompt"`
	Hints  json.RawMessage `json:"hints"`
}

type JavaFile struct {
	Path   string `json:"path"`
	Source string `json:"source"`
}

type Snippet struct {
	ID        string `json:"id"`
	File      string `json:"file"`
	Label     string `json:"label"`
	Code      string `json:"code"`
	HTML      string `json:"html"`
	StartLine int    `json:"startLine"`
	EndLine   int    `json:"endLine"`
	Lines     int    `json:"lines"`
	Chars     int    `json:"chars"`
}

type Question struct {
	ID              string
	N               int
	Title           string
	Category        string
	PlaybookSection string
	Tagline         string
	Level           string
	Track           string
	Notes           string
	Hidden          bool
	Requirements    json.RawMessage
	Tradeoffs       json.RawMessage
	Design          json.RawMessage
	Concepts        []Concept
	Think           []ThinkPrompt
	JavaFiles       []JavaFile
	Snippets        []Snippet
	UpdatedAt       time.Time
}

type IndexEntry struct {
	ID           string `json:"id"`
	N            int    `json:"n"`
	Title        string `json:"title"`
	Category     string `json:"category"`
	Tagline      string `json:"tagline"`
	Level        string `json:"level"`
	Track        string `json:"track"`
	SnippetCount int    `json:"snippetCount"`
	ConceptCount int    `json:"conceptCount"`
	HasDesign    bool   `json:"hasDesign"`
}

type Store struct {
	db *sql.DB
	mu sync.Mutex // serializes writers; BEGIN IMMEDIATE + busy_timeout guard other processes
}

// Open opens (creating if needed) the database at path and applies pending migrations.
func Open(path string) (*Store, error) {
	const pragmas = "_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=synchronous(NORMAL)"
	inMemory := path == "" || path == ":memory:"
	var dsn string
	if inMemory {
		// Each in-memory connection is a separate database, so pin the pool to one connection.
		dsn = "file::memory:?" + pragmas
	} else {
		dsn = "file:" + (&url.URL{Path: path}).EscapedPath() + "?" + pragmas
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	if inMemory {
		db.SetMaxOpenConns(1)
		db.SetMaxIdleConns(1)
		db.SetConnMaxLifetime(0)
	}
	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) migrate() error {
	if _, err := s.db.Exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		return err
	}
	entries, err := migrationFS.ReadDir("migrations")
	if err != nil {
		return err
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		names = append(names, e.Name())
	}
	sort.Strings(names)
	for _, name := range names {
		var v int
		if _, err := fmt.Sscanf(name, "%d_", &v); err != nil {
			return fmt.Errorf("bad migration name %q", name)
		}
		body, err := migrationFS.ReadFile("migrations/" + name)
		if err != nil {
			return err
		}
		if err := s.applyMigration(v, string(body)); err != nil {
			return fmt.Errorf("migration %s: %w", name, err)
		}
	}
	return nil
}

func (s *Store) applyMigration(v int, body string) error {
	ctx := context.Background()
	return s.immediate(ctx, func(c *sql.Conn) error {
		var n int
		if err := c.QueryRowContext(ctx, `SELECT COUNT(*) FROM schema_migrations WHERE version = ?`, v).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return nil
		}
		if _, err := c.ExecContext(ctx, body); err != nil {
			return err
		}
		_, err := c.ExecContext(ctx, `INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, v, now())
		return err
	})
}

// immediate runs fn inside BEGIN IMMEDIATE ... COMMIT on a dedicated connection.
func (s *Store) immediate(ctx context.Context, fn func(*sql.Conn) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.db.Conn(ctx)
	if err != nil {
		return err
	}
	defer c.Close()
	if _, err := c.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return err
	}
	if err := fn(c); err != nil {
		c.ExecContext(context.Background(), "ROLLBACK")
		return err
	}
	if _, err := c.ExecContext(ctx, "COMMIT"); err != nil {
		c.ExecContext(context.Background(), "ROLLBACK")
		return err
	}
	return nil
}

func now() string { return time.Now().UTC().Format(time.RFC3339Nano) }

// normBlob trims a raw JSON blob. Empty or JSON null yields ok=false (caller applies
// the default: NULL for design, "[]" for requirements/tradeoffs/hints). Invalid JSON is an error.
func normBlob(name string, b json.RawMessage) (string, bool, error) {
	t := bytes.TrimSpace(b)
	if len(t) == 0 || bytes.Equal(t, []byte("null")) {
		return "", false, nil
	}
	if !json.Valid(t) {
		return "", false, fmt.Errorf("store: %s is not valid JSON", name)
	}
	return string(t), true, nil
}

func blobOr(name string, b json.RawMessage, def string) (string, error) {
	v, ok, err := normBlob(name, b)
	if err != nil {
		return "", err
	}
	if !ok {
		return def, nil
	}
	return v, nil
}

// PutQuestion upserts the question and replaces all of its child rows atomically.
//
// Blob handling: design that is empty/null is stored as SQL NULL (hasDesign=false);
// requirements, tradeoffs and think hints that are empty/null are stored as "[]".
// Any non-empty blob must be valid JSON, otherwise PutQuestion fails before writing.
func (s *Store) PutQuestion(ctx context.Context, q Question) error {
	var design any
	if v, ok, err := normBlob("design", q.Design); err != nil {
		return err
	} else if ok {
		design = v
	}
	req, err := blobOr("requirements", q.Requirements, "[]")
	if err != nil {
		return err
	}
	trade, err := blobOr("tradeoffs", q.Tradeoffs, "[]")
	if err != nil {
		return err
	}
	hints := make([]string, len(q.Think))
	for i, t := range q.Think {
		if hints[i], err = blobOr("think hints", t.Hints, "[]"); err != nil {
			return err
		}
	}
	return s.immediate(ctx, func(c *sql.Conn) error {
		hidden := 0
		if q.Hidden {
			hidden = 1
		}
		if _, err := c.ExecContext(ctx, `INSERT INTO questions
			(id, n, title, category, playbook_section, tagline, level, track, notes, hidden, requirements, tradeoffs, design, updated_at)
			VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
			ON CONFLICT(id) DO UPDATE SET n=excluded.n, title=excluded.title, category=excluded.category,
			  playbook_section=excluded.playbook_section, tagline=excluded.tagline, level=excluded.level, track=excluded.track,
			  notes=excluded.notes, hidden=excluded.hidden, requirements=excluded.requirements, tradeoffs=excluded.tradeoffs,
			  design=excluded.design, updated_at=excluded.updated_at`,
			q.ID, q.N, q.Title, q.Category, q.PlaybookSection, q.Tagline, q.Level, q.Track, q.Notes, hidden,
			req, trade, design, now()); err != nil {
			return err
		}
		for _, t := range []string{"concepts", "think_prompts", "java_files", "snippets"} {
			if _, err := c.ExecContext(ctx, "DELETE FROM "+t+" WHERE question_id = ?", q.ID); err != nil {
				return err
			}
		}
		for i, x := range q.Concepts {
			if _, err := c.ExecContext(ctx, `INSERT INTO concepts (question_id, id, ord, title, question, notes, reference, read_first) VALUES (?,?,?,?,?,?,?,?)`,
				q.ID, x.ID, i, x.Title, x.Question, x.Notes, x.Reference, x.ReadFirst); err != nil {
				return err
			}
		}
		for i, x := range q.Think {
			if _, err := c.ExecContext(ctx, `INSERT INTO think_prompts (question_id, ord, prompt, hints) VALUES (?,?,?,?)`,
				q.ID, i, x.Prompt, hints[i]); err != nil {
				return err
			}
		}
		for i, x := range q.JavaFiles {
			if _, err := c.ExecContext(ctx, `INSERT INTO java_files (question_id, path, ord, source) VALUES (?,?,?,?)`,
				q.ID, x.Path, i, x.Source); err != nil {
				return err
			}
		}
		for i, x := range q.Snippets {
			if _, err := c.ExecContext(ctx, `INSERT INTO snippets (question_id, id, ord, file, start_line, end_line, label, code, html, lines, chars) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
				q.ID, x.ID, i, x.File, x.StartLine, x.EndLine, x.Label, x.Code, x.HTML, x.Lines, x.Chars); err != nil {
				return err
			}
		}
		return nil
	})
}

// GetQuestion returns the full question or ErrNotFound.
func (s *Store) GetQuestion(ctx context.Context, id string) (Question, error) {
	// A single read transaction gives a consistent snapshot across tables.
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return Question{}, err
	}
	defer tx.Rollback()

	var q Question
	var hidden int
	var req, trade string
	var design sql.NullString
	var updated string
	err = tx.QueryRowContext(ctx, `SELECT id, n, title, category, playbook_section, tagline, level, track, notes, hidden, requirements, tradeoffs, design, updated_at
		FROM questions WHERE id = ?`, id).Scan(&q.ID, &q.N, &q.Title, &q.Category, &q.PlaybookSection, &q.Tagline, &q.Level, &q.Track, &q.Notes, &hidden, &req, &trade, &design, &updated)
	if errors.Is(err, sql.ErrNoRows) {
		return Question{}, ErrNotFound
	}
	if err != nil {
		return Question{}, err
	}
	q.Hidden = hidden == 1
	q.Requirements = json.RawMessage(req)
	q.Tradeoffs = json.RawMessage(trade)
	if design.Valid {
		q.Design = json.RawMessage(design.String)
	}
	q.UpdatedAt, _ = time.Parse(time.RFC3339Nano, updated)

	rows, err := tx.QueryContext(ctx, `SELECT id, title, question, notes, reference, read_first FROM concepts WHERE question_id = ? ORDER BY ord`, id)
	if err != nil {
		return Question{}, err
	}
	for rows.Next() {
		var x Concept
		if err := rows.Scan(&x.ID, &x.Title, &x.Question, &x.Notes, &x.Reference, &x.ReadFirst); err != nil {
			rows.Close()
			return Question{}, err
		}
		q.Concepts = append(q.Concepts, x)
	}
	if err := closeRows(rows); err != nil {
		return Question{}, err
	}

	rows, err = tx.QueryContext(ctx, `SELECT prompt, hints FROM think_prompts WHERE question_id = ? ORDER BY ord`, id)
	if err != nil {
		return Question{}, err
	}
	for rows.Next() {
		var x ThinkPrompt
		var h string
		if err := rows.Scan(&x.Prompt, &h); err != nil {
			rows.Close()
			return Question{}, err
		}
		x.Hints = json.RawMessage(h)
		q.Think = append(q.Think, x)
	}
	if err := closeRows(rows); err != nil {
		return Question{}, err
	}

	rows, err = tx.QueryContext(ctx, `SELECT path, source FROM java_files WHERE question_id = ? ORDER BY ord`, id)
	if err != nil {
		return Question{}, err
	}
	for rows.Next() {
		var x JavaFile
		if err := rows.Scan(&x.Path, &x.Source); err != nil {
			rows.Close()
			return Question{}, err
		}
		q.JavaFiles = append(q.JavaFiles, x)
	}
	if err := closeRows(rows); err != nil {
		return Question{}, err
	}

	rows, err = tx.QueryContext(ctx, `SELECT id, file, start_line, end_line, label, code, html, lines, chars FROM snippets WHERE question_id = ? ORDER BY ord`, id)
	if err != nil {
		return Question{}, err
	}
	for rows.Next() {
		var x Snippet
		if err := rows.Scan(&x.ID, &x.File, &x.StartLine, &x.EndLine, &x.Label, &x.Code, &x.HTML, &x.Lines, &x.Chars); err != nil {
			rows.Close()
			return Question{}, err
		}
		q.Snippets = append(q.Snippets, x)
	}
	if err := closeRows(rows); err != nil {
		return Question{}, err
	}
	return q, nil
}

func closeRows(r *sql.Rows) error {
	if err := r.Err(); err != nil {
		r.Close()
		return err
	}
	return r.Close()
}

// ListIndex lists questions ordered by n. q (optional) is a case-insensitive literal
// substring match over title, tagline and category.
func (s *Store) ListIndex(ctx context.Context, includeHidden bool, q string) ([]IndexEntry, error) {
	var where []string
	var args []any
	if !includeHidden {
		where = append(where, "hidden = 0")
	}
	if q = strings.TrimSpace(q); q != "" {
		where = append(where, "(instr(lower(title), lower(?)) > 0 OR instr(lower(tagline), lower(?)) > 0 OR instr(lower(category), lower(?)) > 0)")
		args = append(args, q, q, q)
	}
	query := `SELECT id, n, title, category, tagline, level, track,
		(SELECT COUNT(*) FROM snippets s WHERE s.question_id = questions.id),
		(SELECT COUNT(*) FROM concepts c WHERE c.question_id = questions.id),
		design IS NOT NULL FROM questions`
	if len(where) > 0 {
		query += " WHERE " + strings.Join(where, " AND ")
	}
	query += " ORDER BY n"
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []IndexEntry{}
	for rows.Next() {
		var e IndexEntry
		if err := rows.Scan(&e.ID, &e.N, &e.Title, &e.Category, &e.Tagline, &e.Level, &e.Track, &e.SnippetCount, &e.ConceptCount, &e.HasDesign); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// ConceptRef is a concept together with its owning question's identity.
type ConceptRef struct {
	ProblemID    string `json:"problemId"`
	ProblemTitle string `json:"problemTitle"`
	ProblemN     int    `json:"problemN"`
	Concept
}

// ListConcepts returns every concept ordered by question n, then concept order, in one query.
func (s *Store) ListConcepts(ctx context.Context, includeHidden bool) ([]ConceptRef, error) {
	query := `SELECT q.id, q.title, q.n, c.id, c.title, c.question, c.notes, c.reference, c.read_first
		FROM concepts c JOIN questions q ON q.id = c.question_id
		WHERE (? = 1 OR q.hidden = 0)
		ORDER BY q.n, q.id, c.ord`
	flag := 0
	if includeHidden {
		flag = 1
	}
	rows, err := s.db.QueryContext(ctx, query, flag)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ConceptRef{}
	for rows.Next() {
		var x ConceptRef
		if err := rows.Scan(&x.ProblemID, &x.ProblemTitle, &x.ProblemN, &x.ID, &x.Title, &x.Question, &x.Notes, &x.Reference, &x.ReadFirst); err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

// DeleteQuestion removes a question and (via cascade) all its child rows.
func (s *Store) DeleteQuestion(ctx context.Context, id string) error {
	return s.immediate(ctx, func(c *sql.Conn) error {
		res, err := c.ExecContext(ctx, `DELETE FROM questions WHERE id = ?`, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return ErrNotFound
		}
		return nil
	})
}

// IsEmpty reports whether no questions are stored.
func (s *Store) IsEmpty(ctx context.Context) (bool, error) {
	var n int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM questions`).Scan(&n); err != nil {
		return false, err
	}
	return n == 0, nil
}

// PutVerification upserts the verification result for a question.
func (s *Store) PutVerification(ctx context.Context, id string, ok bool, errs, sourceHash string) error {
	v := 0
	if ok {
		v = 1
	}
	return s.immediate(ctx, func(c *sql.Conn) error {
		_, err := c.ExecContext(ctx, `INSERT INTO verification (question_id, ok, errors, source_hash, verified_at) VALUES (?,?,?,?,?)
			ON CONFLICT(question_id) DO UPDATE SET ok=excluded.ok, errors=excluded.errors, source_hash=excluded.source_hash, verified_at=excluded.verified_at`,
			id, v, errs, sourceHash, now())
		return err
	})
}

// ExecScriptIfEmpty runs a multi-statement SQL script in one transaction, but
// only if no questions exist (checked inside the same write transaction, so
// concurrent starters cannot double-seed). Reports whether the script ran.
func (s *Store) ExecScriptIfEmpty(ctx context.Context, script string) (bool, error) {
	ran := false
	err := s.immediate(ctx, func(c *sql.Conn) error {
		var n int
		if err := c.QueryRowContext(ctx, `SELECT COUNT(*) FROM questions`).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return nil
		}
		if _, err := c.ExecContext(ctx, script); err != nil {
			return err
		}
		ran = true
		return nil
	})
	return ran, err
}
