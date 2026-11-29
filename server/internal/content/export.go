package content

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"

	"archetype/server/internal/store"
)

// SnippetJSON is a built snippet as served to the web app.
type SnippetJSON struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Code  string `json:"code"`
	HTML  string `json:"html"`
	Lines int    `json:"lines"`
	Chars int    `json:"chars"`
	File  string `json:"file"`
}

// ThinkJSON marshals think prompts as a JSON object, keeping their order.
type ThinkJSON []store.ThinkPrompt

func (t ThinkJSON) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, p := range t {
		if i > 0 {
			b.WriteByte(',')
		}
		k, err := marshalNoEscape(p.Prompt)
		if err != nil {
			return nil, err
		}
		b.Write(k)
		b.WriteByte(':')
		h := bytes.TrimSpace(p.Hints)
		if len(h) == 0 || bytes.Equal(h, []byte("null")) {
			h = []byte("[]")
		}
		b.Write(h)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// ProblemJSON mirrors the TypeScript Problem (field order of meta.json).
type ProblemJSON struct {
	ID              string          `json:"id"`
	N               int             `json:"n"`
	Tagline         string          `json:"tagline,omitempty"`
	Level           string          `json:"level,omitempty"`
	Track           string          `json:"track,omitempty"`
	Title           string          `json:"title"`
	Category        string          `json:"category"`
	PlaybookSection string          `json:"playbookSection"`
	Requirements    json.RawMessage `json:"requirements"`
	Notes           string          `json:"notes"`
	Tradeoffs       json.RawMessage `json:"tradeoffs"`
	Concepts        []store.Concept `json:"concepts"`
	ThinkItThrough  ThinkJSON       `json:"thinkItThrough"`
	Design          json.RawMessage `json:"design,omitempty"`
	Snippets        []SnippetJSON   `json:"snippets"`
}

// IndexEntryJSON mirrors the TypeScript IndexEntry.
type IndexEntryJSON struct {
	ID           string `json:"id"`
	N            int    `json:"n"`
	Title        string `json:"title"`
	Category     string `json:"category"`
	SnippetCount int    `json:"snippetCount"`
	ConceptCount int    `json:"conceptCount"`
	HasDesign    bool   `json:"hasDesign"`
	Tagline      string `json:"tagline,omitempty"`
	Level        string `json:"level,omitempty"`
	Track        string `json:"track,omitempty"`
}

func orArray(b json.RawMessage) json.RawMessage {
	t := bytes.TrimSpace(b)
	if len(t) == 0 || bytes.Equal(t, []byte("null")) {
		return json.RawMessage("[]")
	}
	return t
}

func hasDesign(q store.Question) bool {
	t := bytes.TrimSpace(q.Design)
	return len(t) > 0 && !bytes.Equal(t, []byte("null"))
}

// ToProblem converts a stored question to the web Problem shape.
func ToProblem(q store.Question) ProblemJSON {
	p := ProblemJSON{
		ID: q.ID, N: q.N, Tagline: q.Tagline, Level: q.Level, Track: q.Track, Title: q.Title,
		Category: q.Category, PlaybookSection: q.PlaybookSection, Requirements: orArray(q.Requirements),
		Notes: q.Notes, Tradeoffs: orArray(q.Tradeoffs), Concepts: q.Concepts, ThinkItThrough: ThinkJSON(q.Think),
		Snippets: make([]SnippetJSON, 0, len(q.Snippets)),
	}
	if p.Concepts == nil {
		p.Concepts = []store.Concept{}
	}
	if hasDesign(q) {
		p.Design = bytes.TrimSpace(q.Design)
	}
	for _, s := range q.Snippets {
		p.Snippets = append(p.Snippets, SnippetJSON{ID: s.ID, Label: s.Label, Code: s.Code, HTML: s.HTML, Lines: s.Lines, Chars: s.Chars, File: s.File})
	}
	return p
}

// ToIndex converts a stored question to the web IndexEntry shape.
func ToIndex(q store.Question) IndexEntryJSON {
	return IndexEntryJSON{
		ID: q.ID, N: q.N, Title: q.Title, Category: q.Category, SnippetCount: len(q.Snippets),
		ConceptCount: len(q.Concepts), HasDesign: hasDesign(q), Tagline: q.Tagline, Level: q.Level, Track: q.Track,
	}
}

// IndexFromEntry converts a store index row to the web IndexEntry shape.
func IndexFromEntry(e store.IndexEntry) IndexEntryJSON {
	return IndexEntryJSON{ID: e.ID, N: e.N, Title: e.Title, Category: e.Category, SnippetCount: e.SnippetCount,
		ConceptCount: e.ConceptCount, HasDesign: e.HasDesign, Tagline: e.Tagline, Level: e.Level, Track: e.Track}
}

func marshalNoEscape(v any) ([]byte, error) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(b.Bytes(), "\n"), nil
}

// ExportJSON writes problems.json and index.json into outDir. Hidden questions
// are included unless publicOnly is set. Returns the number of questions written.
func ExportJSON(ctx context.Context, st *store.Store, outDir string, publicOnly bool) (int, error) {
	idx, err := st.ListIndex(ctx, !publicOnly, "")
	if err != nil {
		return 0, err
	}
	problems := make([]ProblemJSON, 0, len(idx))
	index := make([]IndexEntryJSON, 0, len(idx))
	for _, e := range idx {
		q, err := st.GetQuestion(ctx, e.ID)
		if err != nil {
			return 0, err
		}
		problems = append(problems, ToProblem(q))
		index = append(index, ToIndex(q))
	}
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return 0, err
	}
	pb, err := marshalNoEscape(problems)
	if err != nil {
		return 0, err
	}
	ib, err := json.MarshalIndent(index, "", "  ")
	if err != nil {
		return 0, err
	}
	if err := os.WriteFile(filepath.Join(outDir, "problems.json"), pb, 0o644); err != nil {
		return 0, err
	}
	if err := os.WriteFile(filepath.Join(outDir, "index.json"), ib, 0o644); err != nil {
		return 0, err
	}
	return len(index), nil
}
