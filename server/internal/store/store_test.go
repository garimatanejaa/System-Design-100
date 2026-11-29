package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"sync"
	"testing"
)

func openTemp(t *testing.T) (*Store, string) {
	t.Helper()
	p := filepath.Join(t.TempDir(), "t.db")
	s, err := Open(p)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	t.Cleanup(func() { s.Close() })
	return s, p
}

func sample(id string, n int) Question {
	return Question{
		ID: id, N: n, Title: "Rate Limiter", Category: "Infrastructure", PlaybookSection: "Sec 1",
		Tagline: "Throttle requests", Level: "Beginner", Track: "Infrastructure", Notes: "some notes",
		Requirements: json.RawMessage(`["z first","a second"]`),
		Tradeoffs:    json.RawMessage(`[ "t1" ]`),
		Design:       json.RawMessage(`{"overview":"o","schema":{"tables":[]},"a":1}`),
		Concepts: []Concept{
			{ID: "c2", Title: "B", Question: "qb", Notes: "nb", Reference: "rb", ReadFirst: "rf"},
			{ID: "c1", Title: "A", Question: "qa", Notes: "na", Reference: "ra"},
		},
		Think: []ThinkPrompt{
			{Prompt: "p2", Hints: json.RawMessage(`["h1","h2"]`)},
			{Prompt: "p1", Hints: json.RawMessage(`["h3"]`)},
		},
		JavaFiles: []JavaFile{{Path: "b/B.java", Source: "class B{}"}, {Path: "a/A.java", Source: "class A{}"}},
		Snippets: []Snippet{
			{ID: "s2", File: "b/B.java", Label: "L2", Code: "x", HTML: "<span>x</span>", StartLine: 3, EndLine: 4, Lines: 2, Chars: 1},
			{ID: "s1", File: "a/A.java", Label: "L1", Code: "y", HTML: "<span>y</span>", StartLine: 1, EndLine: 2, Lines: 2, Chars: 1},
		},
	}
}

func TestRoundTrip(t *testing.T) {
	s, _ := openTemp(t)
	ctx := context.Background()
	q := sample("q01", 1)
	if err := s.PutQuestion(ctx, q); err != nil {
		t.Fatal(err)
	}
	got, err := s.GetQuestion(ctx, "q01")
	if err != nil {
		t.Fatal(err)
	}
	if got.UpdatedAt.IsZero() {
		t.Error("UpdatedAt not set")
	}
	got.UpdatedAt = q.UpdatedAt
	if !reflect.DeepEqual(got, q) {
		t.Fatalf("mismatch:\n got %+v\nwant %+v", got, q)
	}
	if string(got.Requirements) != `["z first","a second"]` || string(got.Design) != `{"overview":"o","schema":{"tables":[]},"a":1}` || string(got.Tradeoffs) != `[ "t1" ]` {
		t.Error("raw blobs not verbatim")
	}
}

func TestNilDesignAndHidden(t *testing.T) {
	s, _ := openTemp(t)
	ctx := context.Background()
	q := sample("q02", 2)
	q.Design = nil
	q.Hidden = true
	if err := s.PutQuestion(ctx, q); err != nil {
		t.Fatal(err)
	}
	got, _ := s.GetQuestion(ctx, "q02")
	if got.Design != nil || !got.Hidden {
		t.Fatalf("design=%v hidden=%v", got.Design, got.Hidden)
	}
}

func TestChildReplace(t *testing.T) {
	s, _ := openTemp(t)
	ctx := context.Background()
	s.PutQuestion(ctx, sample("q01", 1))
	q := sample("q01", 1)
	q.Concepts = q.Concepts[:1]
	q.Think = nil
	q.JavaFiles = q.JavaFiles[:1]
	q.Snippets = q.Snippets[1:]
	if err := s.PutQuestion(ctx, q); err != nil {
		t.Fatal(err)
	}
	got, _ := s.GetQuestion(ctx, "q01")
	if len(got.Concepts) != 1 || len(got.Think) != 0 || len(got.JavaFiles) != 1 || len(got.Snippets) != 1 || got.Snippets[0].ID != "s1" {
		t.Fatalf("children not replaced: %+v", got)
	}
}

func TestNotFound(t *testing.T) {
	s, _ := openTemp(t)
	if _, err := s.GetQuestion(context.Background(), "nope"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("err=%v", err)
	}
	if err := s.DeleteQuestion(context.Background(), "nope"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("delete err=%v", err)
	}
}

func TestListIndexFilterAndSearch(t *testing.T) {
	s, _ := openTemp(t)
	ctx := context.Background()
	a := sample("a", 1)
	a.Title, a.Tagline, a.Category = "Rate Limiter", "Throttle", "Infra"
	b := sample("b", 2)
	b.Title, b.Tagline, b.Category = "O'Brien 100% cache_x", "Fast;--drop", "Data"
	b.Design = nil
	c := sample("c", 3)
	c.Title, c.Hidden = "Hidden thing", true
	for _, q := range []Question{c, b, a} {
		if err := s.PutQuestion(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	ids := func(hidden bool, q string) []string {
		l, err := s.ListIndex(ctx, hidden, q)
		if err != nil {
			t.Fatal(err)
		}
		var r []string
		for _, e := range l {
			r = append(r, e.ID)
		}
		return r
	}
	chk := func(got []string, want ...string) {
		t.Helper()
		if len(got) == 0 && len(want) == 0 {
			return
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got %v want %v", got, want)
		}
	}
	chk(ids(false, ""), "a", "b")
	chk(ids(true, ""), "a", "b", "c")
	chk(ids(false, "RATE"), "a")
	chk(ids(false, "throt"), "a")
	chk(ids(false, "infra"), "a")
	chk(ids(false, "'"), "b")
	chk(ids(false, "%"), "b")
	chk(ids(false, "_"), "b")
	chk(ids(false, "100%"), "b")
	chk(ids(false, "e_x"), "b")
	chk(ids(false, "r%t"))
	chk(ids(false, "a_e"))
	chk(ids(false, ";--"), "b")
	chk(ids(false, "x' OR '1'='1"))
	chk(ids(true, "hidden"), "c")
	l, _ := s.ListIndex(ctx, false, "")
	if l[0].SnippetCount != 2 || l[0].ConceptCount != 2 || !l[0].HasDesign || l[1].HasDesign {
		t.Errorf("counts: %+v", l)
	}
	raw, _ := json.Marshal(l[0])
	var m map[string]any
	json.Unmarshal(raw, &m)
	for _, k := range []string{"id", "n", "title", "category", "tagline", "level", "track", "snippetCount", "conceptCount", "hasDesign"} {
		if _, ok := m[k]; !ok {
			t.Errorf("missing json key %s", k)
		}
	}
}

func TestConcurrentPut(t *testing.T) {
	s, _ := openTemp(t)
	ctx := context.Background()
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			q := sample("q01", 1)
			q.Title = fmt.Sprintf("T%d", i)
			q.Concepts = nil
			for k := 0; k <= i; k++ {
				q.Concepts = append(q.Concepts, Concept{ID: fmt.Sprintf("w%d-c%d", i, k), Title: q.Title})
				q.Snippets = append(q.Snippets, Snippet{ID: fmt.Sprintf("w%d-s%d", i, k), File: "a/A.java"})
			}
			q.Snippets = q.Snippets[2:]
			if err := s.PutQuestion(ctx, q); err != nil {
				t.Errorf("put %d: %v", i, err)
			}
		}(i)
	}
	wg.Wait()
	got, err := s.GetQuestion(ctx, "q01")
	if err != nil {
		t.Fatal(err)
	}
	var w int
	fmt.Sscanf(got.Title, "T%d", &w)
	if len(got.Concepts) != w+1 || len(got.Snippets) != w+1 {
		t.Fatalf("inconsistent: title %s concepts %d snippets %d", got.Title, len(got.Concepts), len(got.Snippets))
	}
	for _, c := range got.Concepts {
		if c.Title != got.Title {
			t.Fatalf("mixed concept %+v", c)
		}
	}
}

func TestReopenKeepsData(t *testing.T) {
	s, p := openTemp(t)
	ctx := context.Background()
	if e, _ := s.IsEmpty(ctx); !e {
		t.Error("new db should be empty")
	}
	s.PutQuestion(ctx, sample("q01", 1))
	if e, _ := s.IsEmpty(ctx); e {
		t.Error("should not be empty")
	}
	s.Close()
	s2, err := Open(p)
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()
	got, err := s2.GetQuestion(ctx, "q01")
	if err != nil || len(got.Snippets) != 2 {
		t.Fatalf("data lost: %v %+v", err, got)
	}
	if e, _ := s2.IsEmpty(ctx); e {
		t.Error("reopened should not be empty")
	}
}

func TestDeleteCascades(t *testing.T) {
	s, _ := openTemp(t)
	ctx := context.Background()
	s.PutQuestion(ctx, sample("q01", 1))
	s.PutVerification(ctx, "q01", true, "", "h")
	if err := s.DeleteQuestion(ctx, "q01"); err != nil {
		t.Fatal(err)
	}
	for _, tb := range []string{"questions", "concepts", "think_prompts", "java_files", "snippets", "verification"} {
		var n int
		if err := s.db.QueryRow("SELECT COUNT(*) FROM " + tb).Scan(&n); err != nil || n != 0 {
			t.Errorf("%s: n=%d err=%v", tb, n, err)
		}
	}
}

func TestPutVerificationUpsert(t *testing.T) {
	s, _ := openTemp(t)
	ctx := context.Background()
	s.PutQuestion(ctx, sample("q01", 1))
	if err := s.PutVerification(ctx, "q01", false, "boom", "h1"); err != nil {
		t.Fatal(err)
	}
	if err := s.PutVerification(ctx, "q01", true, "", "h2"); err != nil {
		t.Fatal(err)
	}
	var ok int
	var h string
	var n int
	s.db.QueryRow("SELECT COUNT(*) FROM verification").Scan(&n)
	s.db.QueryRow("SELECT ok, source_hash FROM verification WHERE question_id='q01'").Scan(&ok, &h)
	if n != 1 || ok != 1 || h != "h2" {
		t.Fatalf("n=%d ok=%d h=%s", n, ok, h)
	}
	if err := s.PutVerification(ctx, "missing", true, "", "h"); err == nil {
		t.Error("expected FK error for unknown question")
	}
}

func TestBlobNormalization(t *testing.T) {
	s, _ := openTemp(t)
	ctx := context.Background()
	q := sample("q01", 1)
	q.Design = json.RawMessage(" null ")
	q.Requirements = json.RawMessage("null")
	q.Tradeoffs = json.RawMessage("  ")
	q.Think = []ThinkPrompt{{Prompt: "p", Hints: json.RawMessage("null")}}
	if err := s.PutQuestion(ctx, q); err != nil {
		t.Fatal(err)
	}
	got, _ := s.GetQuestion(ctx, "q01")
	if got.Design != nil || string(got.Requirements) != "[]" || string(got.Tradeoffs) != "[]" || string(got.Think[0].Hints) != "[]" {
		t.Fatalf("normalization: %+v", got)
	}
	l, _ := s.ListIndex(ctx, false, "")
	if l[0].HasDesign {
		t.Error("null design must give hasDesign=false")
	}
	// whitespace around valid JSON is trimmed
	q.Requirements = json.RawMessage(" [\"a\"] ")
	s.PutQuestion(ctx, q)
	got, _ = s.GetQuestion(ctx, "q01")
	if string(got.Requirements) != `["a"]` {
		t.Errorf("got %s", got.Requirements)
	}
}

func TestInvalidJSONRejected(t *testing.T) {
	s, _ := openTemp(t)
	ctx := context.Background()
	s.PutQuestion(ctx, sample("q01", 1))
	for name, mut := range map[string]func(*Question){
		"design":       func(q *Question) { q.Design = json.RawMessage(`{bad`) },
		"requirements": func(q *Question) { q.Requirements = json.RawMessage(`[1,`) },
		"tradeoffs":    func(q *Question) { q.Tradeoffs = json.RawMessage(`nope`) },
		"hints":        func(q *Question) { q.Think[0].Hints = json.RawMessage(`[`) },
	} {
		q := sample("q01", 1)
		q.Title = "changed"
		mut(&q)
		err := s.PutQuestion(ctx, q)
		if err == nil {
			t.Errorf("%s: expected error", name)
		}
	}
	got, _ := s.GetQuestion(ctx, "q01")
	if got.Title == "changed" {
		t.Error("rejected write must not change data")
	}
}

func TestMemoryDB(t *testing.T) {
	for _, p := range []string{":memory:", ""} {
		s, err := Open(p)
		if err != nil {
			t.Fatal(err)
		}
		ctx := context.Background()
		var wg sync.WaitGroup
		for i := 0; i < 4; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if err := s.PutQuestion(ctx, sample("q01", 1)); err != nil {
					t.Error(err)
				}
				if _, err := s.GetQuestion(ctx, "q01"); err != nil {
					t.Error(err)
				}
			}()
		}
		wg.Wait()
		s.Close()
	}
}

func TestOddPaths(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"a?b#c%20d.db", "sp ace.db"} {
		p := filepath.Join(dir, name)
		s, err := Open(p)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if err := s.PutQuestion(context.Background(), sample("q01", 1)); err != nil {
			t.Fatal(err)
		}
		s.Close()
		s, err = Open(p)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := s.GetQuestion(context.Background(), "q01"); err != nil {
			t.Fatalf("%s reopen: %v", name, err)
		}
		s.Close()
	}
	matches, _ := filepath.Glob(filepath.Join(dir, "a*"))
	if len(matches) == 0 {
		t.Error("db file not created at literal path")
	}
}

func TestTwoStoresConcurrentWritesAndReads(t *testing.T) {
	_, p := openTemp(t)
	a, err := Open(p)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	b, err := Open(p)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	ctx := context.Background()
	if err := a.PutQuestion(ctx, tagged("q01", 0)); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	done := make(chan struct{})
	for w, st := range []*Store{a, b} {
		wg.Add(1)
		go func(w int, st *Store) {
			defer wg.Done()
			for i := 0; i < 25; i++ {
				if err := st.PutQuestion(ctx, tagged("q01", w*100+i+1)); err != nil {
					t.Errorf("put: %v", err)
				}
			}
		}(w, st)
	}
	var rg sync.WaitGroup
	for r := 0; r < 4; r++ {
		rg.Add(1)
		go func(r int) {
			defer rg.Done()
			st := a
			if r%2 == 1 {
				st = b
			}
			for {
				select {
				case <-done:
					return
				default:
				}
				q, err := st.GetQuestion(ctx, "q01")
				if err != nil {
					t.Errorf("get: %v", err)
					return
				}
				checkTag(t, q)
			}
		}(r)
	}
	wg.Wait()
	close(done)
	rg.Wait()
	q, _ := a.GetQuestion(ctx, "q01")
	checkTag(t, q)
}

// tagged builds a question whose every child carries the same version tag.
func tagged(id string, v int) Question {
	q := sample(id, 1)
	q.Title = fmt.Sprintf("v%d", v)
	q.Concepts, q.Snippets, q.Think, q.JavaFiles = nil, nil, nil, nil
	for k := 0; k < 3; k++ {
		q.Concepts = append(q.Concepts, Concept{ID: fmt.Sprintf("c%d", k), Title: q.Title})
		q.Snippets = append(q.Snippets, Snippet{ID: fmt.Sprintf("s%d", k), Label: q.Title})
		q.Think = append(q.Think, ThinkPrompt{Prompt: q.Title})
		q.JavaFiles = append(q.JavaFiles, JavaFile{Path: fmt.Sprintf("f%d.java", k), Source: q.Title})
	}
	return q
}

func checkTag(t *testing.T, q Question) {
	t.Helper()
	if len(q.Concepts) != 3 || len(q.Snippets) != 3 || len(q.Think) != 3 || len(q.JavaFiles) != 3 {
		t.Errorf("torn read: %d/%d/%d/%d children", len(q.Concepts), len(q.Snippets), len(q.Think), len(q.JavaFiles))
		return
	}
	for k := 0; k < 3; k++ {
		if q.Concepts[k].Title != q.Title || q.Snippets[k].Label != q.Title || q.Think[k].Prompt != q.Title || q.JavaFiles[k].Source != q.Title {
			t.Errorf("mixed versions under title %s", q.Title)
			return
		}
	}
}

func TestForeignKeysOnEveryConn(t *testing.T) {
	s, _ := openTemp(t)
	ctx := context.Background()
	var conns []*sql.Conn
	for i := 0; i < 4; i++ {
		c, err := s.db.Conn(ctx)
		if err != nil {
			t.Fatal(err)
		}
		conns = append(conns, c)
	}
	for i, c := range conns {
		var fk int
		var jm string
		if err := c.QueryRowContext(ctx, "PRAGMA foreign_keys").Scan(&fk); err != nil || fk != 1 {
			t.Errorf("conn %d foreign_keys=%d err=%v", i, fk, err)
		}
		if err := c.QueryRowContext(ctx, "PRAGMA journal_mode").Scan(&jm); err != nil || jm != "wal" {
			t.Errorf("conn %d journal_mode=%s err=%v", i, jm, err)
		}
		c.Close()
	}
}
