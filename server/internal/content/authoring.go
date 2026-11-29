package content

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"archetype/server/internal/store"
)

// snippetRef is a snippet as written in meta.json (no built code/html).
type snippetRef struct {
	ID        string `json:"id"`
	File      string `json:"file"`
	StartLine int    `json:"startLine"`
	EndLine   int    `json:"endLine"`
	Label     string `json:"label"`
}

// metaOut is meta.json in the key order the original content folders used.
type metaOut struct {
	ID              string           `json:"id"`
	N               int              `json:"n"`
	Tagline         string           `json:"tagline,omitempty"`
	Level           string           `json:"level,omitempty"`
	Track           string           `json:"track,omitempty"`
	Title           string           `json:"title"`
	Category        string           `json:"category"`
	PlaybookSection string           `json:"playbookSection"`
	Requirements    json.RawMessage  `json:"requirements"`
	Notes           string           `json:"notes"`
	Tradeoffs       json.RawMessage  `json:"tradeoffs"`
	Concepts        any              `json:"concepts"`
	ThinkItThrough  any              `json:"thinkItThrough"`
	Design          json.RawMessage  `json:"design,omitempty"`
	Snippets        []snippetRef     `json:"snippets"`
	JavaFiles       []store.JavaFile `json:"javaFiles,omitempty"`
}

func marshalMeta(m metaOut) ([]byte, error) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(m); err != nil {
		return nil, err
	}
	return b.Bytes(), nil
}

// buildMeta maps a stored question onto the editable meta.json shape (no javaFiles).
func buildMeta(q store.Question) metaOut {
	concepts := q.Concepts
	if concepts == nil {
		concepts = []store.Concept{}
	}
	m := metaOut{
		ID: q.ID, N: q.N, Tagline: q.Tagline, Level: q.Level, Track: q.Track, Title: q.Title, Category: q.Category,
		PlaybookSection: q.PlaybookSection, Requirements: orArray(q.Requirements), Notes: q.Notes,
		Tradeoffs: orArray(q.Tradeoffs), Concepts: concepts, ThinkItThrough: ThinkJSON(q.Think),
		Snippets: make([]snippetRef, 0, len(q.Snippets)),
	}
	if hasDesign(q) {
		m.Design = bytes.TrimSpace(q.Design)
	}
	for _, s := range q.Snippets {
		m.Snippets = append(m.Snippets, snippetRef{ID: s.ID, File: s.File, StartLine: s.StartLine, EndLine: s.EndLine, Label: s.Label})
	}
	return m
}

// EditableJSON renders q as the JSON the admin PUT accepts: meta.json plus
// javaFiles. It shares buildMeta with PullQuestion, so GET -> PUT round-trips.
func EditableJSON(q store.Question) ([]byte, error) {
	m := buildMeta(q)
	m.JavaFiles = append([]store.JavaFile{}, q.JavaFiles...)
	return marshalMeta(m)
}

// PullQuestion writes the question as <dir>/<id>/{meta.json,src/*.java}. The id
// must be a valid question id, so the target can never escape dir. An existing
// non-empty target is refused unless force is set (then it is replaced).
func PullQuestion(q store.Question, dir string, force bool) (string, error) {
	if !idRe.MatchString(q.ID) {
		return "", fmt.Errorf("invalid question id %q", q.ID)
	}
	for _, f := range q.JavaFiles {
		if !plainJavaName(f.Path) {
			return "", fmt.Errorf("invalid java file name %q", f.Path)
		}
	}
	root, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	target := filepath.Join(root, q.ID)
	if ents, err := os.ReadDir(target); err == nil && len(ents) > 0 {
		if !force {
			return "", fmt.Errorf("%s exists and is not empty; use --force to replace it", target)
		}
		if err := os.RemoveAll(target); err != nil {
			return "", err
		}
	}
	if err := os.MkdirAll(filepath.Join(target, "src"), 0o755); err != nil {
		return "", err
	}
	m := buildMeta(q)
	mb, err := marshalMeta(m)
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(target, "meta.json"), mb, 0o644); err != nil {
		return "", err
	}
	for _, f := range q.JavaFiles {
		if err := os.WriteFile(filepath.Join(target, "src", f.Path), []byte(f.Source), 0o644); err != nil {
			return "", err
		}
	}
	return target, nil
}

// ReadQuestionDir reads ONE authoring folder (meta.json plus src/*.java),
// validates it and builds its snippets. Problems are returned together.
func ReadQuestionDir(dir string) (store.Question, []string) {
	b, err := os.ReadFile(filepath.Join(dir, "meta.json"))
	if err != nil {
		return store.Question{}, []string{"meta.json: " + err.Error()}
	}
	q, err := ParseMeta(b, false)
	if err != nil {
		return store.Question{}, []string{err.Error()}
	}
	if !idRe.MatchString(q.ID) {
		return q, []string{fmt.Sprintf("id must match ^q\\d{2,3}-[a-z0-9-]+$, got %q", q.ID)}
	}
	q.JavaFiles = nil // sources come from src/ only
	files, err := filepath.Glob(filepath.Join(dir, "src", "*.java"))
	if err != nil {
		return q, []string{err.Error()}
	}
	sort.Strings(files)
	for _, f := range files {
		src, err := os.ReadFile(f)
		if err != nil {
			return q, []string{err.Error()}
		}
		q.JavaFiles = append(q.JavaFiles, store.JavaFile{Path: filepath.Base(f), Source: string(src)})
	}
	return ValidateAndBuild(q)
}

// ExportSQL renders every question (hidden included) as a deterministic SQL
// script: INSERT statements in fixed table order, per question ordered by n.
// The verification table is excluded. The script carries no BEGIN/COMMIT
// because SeedFromSQL already runs it inside one transaction.
func ExportSQL(ctx context.Context, st *store.Store) (string, error) {
	idx, err := st.ListIndex(ctx, true, "")
	if err != nil {
		return "", err
	}
	var b strings.Builder
	b.WriteString("-- generated by archetypectl export-sql; do not edit by hand\n")
	for _, e := range idx {
		q, err := st.GetQuestion(ctx, e.ID)
		if err != nil {
			return "", err
		}
		design := "NULL"
		if hasDesign(q) {
			design = sqlStr(string(bytes.TrimSpace(q.Design)))
		}
		hidden := 0
		if q.Hidden {
			hidden = 1
		}
		fmt.Fprintf(&b, "INSERT INTO questions (id, n, title, category, playbook_section, tagline, level, track, notes, hidden, requirements, tradeoffs, design, updated_at) VALUES (%s, %d, %s, %s, %s, %s, %s, %s, %s, %d, %s, %s, %s, %s);\n",
			sqlStr(q.ID), q.N, sqlStr(q.Title), sqlStr(q.Category), sqlStr(q.PlaybookSection), sqlStr(q.Tagline), sqlStr(q.Level),
			sqlStr(q.Track), sqlStr(q.Notes), hidden, sqlStr(string(orArray(q.Requirements))), sqlStr(string(orArray(q.Tradeoffs))),
			design, sqlStr(q.UpdatedAt.UTC().Format("2006-01-02T15:04:05.999999999Z07:00")))
		for i, c := range q.Concepts {
			fmt.Fprintf(&b, "INSERT INTO concepts (question_id, id, ord, title, question, notes, reference, read_first) VALUES (%s, %s, %d, %s, %s, %s, %s, %s);\n",
				sqlStr(q.ID), sqlStr(c.ID), i, sqlStr(c.Title), sqlStr(c.Question), sqlStr(c.Notes), sqlStr(c.Reference), sqlStr(c.ReadFirst))
		}
		for i, t := range q.Think {
			fmt.Fprintf(&b, "INSERT INTO think_prompts (question_id, ord, prompt, hints) VALUES (%s, %d, %s, %s);\n",
				sqlStr(q.ID), i, sqlStr(t.Prompt), sqlStr(string(orArray(t.Hints))))
		}
		for i, f := range q.JavaFiles {
			fmt.Fprintf(&b, "INSERT INTO java_files (question_id, path, ord, source) VALUES (%s, %s, %d, %s);\n",
				sqlStr(q.ID), sqlStr(f.Path), i, sqlStr(f.Source))
		}
		for i, s := range q.Snippets {
			fmt.Fprintf(&b, "INSERT INTO snippets (question_id, id, ord, file, start_line, end_line, label, code, html, lines, chars) VALUES (%s, %s, %d, %s, %d, %d, %s, %s, %s, %d, %d);\n",
				sqlStr(q.ID), sqlStr(s.ID), i, sqlStr(s.File), s.StartLine, s.EndLine, sqlStr(s.Label), sqlStr(s.Code), sqlStr(s.HTML), s.Lines, s.Chars)
		}
	}
	return b.String(), nil
}

// sqlStr quotes s as a SQL string literal (single quotes doubled). A string
// with a line break is emitted as one CAST(X'hex' AS TEXT) term: a single
// expression node (no || chain, so SQLite's expression depth limit never
// applies to large sources) and no raw newline, so no dump line can look like a
// transaction statement to SeedFromSQL's guard.
func sqlStr(s string) string {
	if strings.ContainsAny(s, "\r\n") {
		return "CAST(X'" + strings.ToUpper(hex.EncodeToString([]byte(s))) + "' AS TEXT)"
	}
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}
