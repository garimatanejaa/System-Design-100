package content

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"archetype/server/internal/store"
)

var questionDirRe = regexp.MustCompile(`^q\d+-`)

// ImportDir reads every qNN-*/ directory under dir (meta.json plus src/*.java),
// validates it and builds its snippets. Questions are returned ordered by N.
// All problems are collected and reported together, grouped per question.
// The question with n == 0 (the fixture) is marked Hidden.
func ImportDir(dir string) ([]store.Question, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var out []store.Question
	var failures []string
	for _, e := range entries {
		if !e.IsDir() || !questionDirRe.MatchString(e.Name()) {
			continue
		}
		q, problems := importQuestion(filepath.Join(dir, e.Name()))
		if len(problems) > 0 {
			failures = append(failures, e.Name()+":\n  "+strings.Join(problems, "\n  "))
			continue
		}
		out = append(out, q)
	}
	if len(failures) > 0 {
		return nil, fmt.Errorf("content validation failed for %d question(s):\n%s", len(failures), strings.Join(failures, "\n"))
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].N < out[j].N })
	return out, nil
}

type rawMeta struct {
	ID              string           `json:"id"`
	N               int              `json:"n"`
	Title           string           `json:"title"`
	Category        string           `json:"category"`
	PlaybookSection string           `json:"playbookSection"`
	Tagline         string           `json:"tagline"`
	Level           string           `json:"level"`
	Track           string           `json:"track"`
	Notes           string           `json:"notes"`
	Requirements    json.RawMessage  `json:"requirements"`
	Tradeoffs       json.RawMessage  `json:"tradeoffs"`
	Design          json.RawMessage  `json:"design"`
	Concepts        []store.Concept  `json:"concepts"`
	Think           json.RawMessage  `json:"thinkItThrough"`
	Snippets        []store.Snippet  `json:"snippets"`
	JavaFiles       []store.JavaFile `json:"javaFiles"`
}

func importQuestion(dir string) (store.Question, []string) {
	b, err := os.ReadFile(filepath.Join(dir, "meta.json"))
	if err != nil {
		return store.Question{}, []string{"meta.json: " + err.Error()}
	}
	q, err := ParseMeta(b, false)
	if err != nil {
		return store.Question{}, []string{err.Error()}
	}

	srcDir := filepath.Join(dir, "src")
	files, err := filepath.Glob(filepath.Join(srcDir, "*.java"))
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

// ParseMeta decodes meta.json-shaped bytes (plus an optional javaFiles array)
// into a Question, preserving think-prompt order and raw blobs. With strict
// set, unknown fields and trailing data are rejected.
func ParseMeta(b []byte, strict bool) (store.Question, error) {
	var m rawMeta
	dec := json.NewDecoder(bytes.NewReader(b))
	if strict {
		dec.DisallowUnknownFields()
	}
	if err := dec.Decode(&m); err != nil {
		return store.Question{}, fmt.Errorf("meta.json: %w", err)
	}
	if strict {
		if _, err := dec.Token(); err != io.EOF {
			return store.Question{}, fmt.Errorf("meta.json: unexpected data after JSON object")
		}
	}
	think, err := parseThink(m.Think)
	if err != nil {
		return store.Question{}, fmt.Errorf("thinkItThrough: %w", err)
	}
	q := store.Question{
		ID: m.ID, N: m.N, Title: m.Title, Category: m.Category, PlaybookSection: m.PlaybookSection,
		Tagline: m.Tagline, Level: m.Level, Track: m.Track, Notes: m.Notes, Hidden: m.N == 0,
		Requirements: m.Requirements, Tradeoffs: m.Tradeoffs, Concepts: m.Concepts, Think: think, Snippets: m.Snippets,
		JavaFiles: m.JavaFiles,
	}
	if t := bytes.TrimSpace(m.Design); len(t) > 0 && !bytes.Equal(t, []byte("null")) {
		q.Design = m.Design
	}
	return q, nil
}

// ValidateAndBuild validates q against its JavaFiles (statically; Java is never
// executed) and fills in the built snippets. All problems are returned together.
func ValidateAndBuild(q store.Question) (store.Question, []string) {
	sources := map[string]string{}
	for _, f := range q.JavaFiles {
		sources[f.Path] = f.Source
	}
	problems := ValidateMeta(q, sources)
	if len(q.Design) > 0 {
		problems = append(problems, ValidateDesign(q.Design, sources)...)
	}
	if len(problems) > 0 {
		return q, problems
	}
	snips, err := BuildSnippets(q)
	if err != nil {
		return q, []string{err.Error()}
	}
	q.Snippets = snips
	return q, nil
}

// parseThink decodes the thinkItThrough object preserving key order.
func parseThink(raw json.RawMessage) ([]store.ThinkPrompt, error) {
	t := bytes.TrimSpace(raw)
	if len(t) == 0 || bytes.Equal(t, []byte("null")) {
		return nil, nil
	}
	dec := json.NewDecoder(bytes.NewReader(t))
	tok, err := dec.Token()
	if err != nil {
		return nil, err
	}
	if d, ok := tok.(json.Delim); !ok || d != '{' {
		return nil, fmt.Errorf("must be an object keyed by prompt")
	}
	var out []store.ThinkPrompt
	for dec.More() {
		kt, err := dec.Token()
		if err != nil {
			return nil, err
		}
		var hints json.RawMessage
		if err := dec.Decode(&hints); err != nil {
			return nil, err
		}
		out = append(out, store.ThinkPrompt{Prompt: kt.(string), Hints: hints})
	}
	if _, err := dec.Token(); err != nil && err != io.EOF {
		return nil, err
	}
	return out, nil
}
