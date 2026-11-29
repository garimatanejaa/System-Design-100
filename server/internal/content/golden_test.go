package content

import (
	"context"
	"encoding/json"
	"fmt"
	"html"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
	"unicode/utf16"

	"archetype/server/internal/store"
)

func decodeAny(t *testing.T, b []byte) any {
	t.Helper()
	var v any
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func firstDiff(path string, a, b any) string {
	switch x := a.(type) {
	case map[string]any:
		y, ok := b.(map[string]any)
		if !ok {
			return path + ": type differs"
		}
		keys := map[string]bool{}
		for k := range x {
			keys[k] = true
		}
		for k := range y {
			keys[k] = true
		}
		ks := make([]string, 0, len(keys))
		for k := range keys {
			ks = append(ks, k)
		}
		sort.Strings(ks)
		for _, k := range ks {
			xv, xo := x[k]
			yv, yo := y[k]
			if xo != yo {
				return fmt.Sprintf("%s.%s: present in got=%v want=%v", path, k, xo, yo)
			}
			if d := firstDiff(path+"."+k, xv, yv); d != "" {
				return d
			}
		}
		return ""
	case []any:
		y, ok := b.([]any)
		if !ok {
			return path + ": type differs"
		}
		if len(x) != len(y) {
			return fmt.Sprintf("%s: length got=%d want=%d", path, len(x), len(y))
		}
		for i := range x {
			if d := firstDiff(fmt.Sprintf("%s[%d]", path, i), x[i], y[i]); d != "" {
				return d
			}
		}
		return ""
	}
	if !reflect.DeepEqual(a, b) {
		return fmt.Sprintf("%s: got=%v want=%v", path, a, b)
	}
	return ""
}

func snippetsOf(p any) []any {
	s, _ := p.(map[string]any)["snippets"].([]any)
	return s
}

func sortByN(a []any) {
	sort.SliceStable(a, func(i, j int) bool {
		return a[i].(map[string]any)["n"].(float64) < a[j].(map[string]any)["n"].(float64)
	})
}

// seededStore loads the committed seed.sql into a fresh store and returns all
// questions (hidden included) in index order.
func seededStore(t *testing.T) (*store.Store, []store.Question) {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("..", "..", "seed", "seed.sql"))
	if err != nil {
		t.Fatal(err)
	}
	st, err := store.Open(filepath.Join(t.TempDir(), "g.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	ctx := context.Background()
	if ran, err := SeedFromScript(ctx, st, string(b), "seed.sql"); err != nil || !ran {
		t.Fatalf("seed: ran=%v err=%v", ran, err)
	}
	idx, err := st.ListIndex(ctx, true, "")
	if err != nil {
		t.Fatal(err)
	}
	var out []store.Question
	for _, e := range idx {
		q, err := st.GetQuestion(ctx, e.ID)
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, q)
	}
	return st, out
}

// TestSeedMatchesGolden is the oracle check: seed.sql must reproduce the golden
// snapshot taken from the original content folders, so it can never drift.
func TestSeedMatchesGolden(t *testing.T) {
	_, qs := seededStore(t)
	var problems []ProblemJSON
	var idx []IndexEntryJSON
	for _, q := range qs {
		problems = append(problems, ToProblem(q))
		idx = append(idx, ToIndex(q))
	}

	pb, _ := json.Marshal(problems)
	ib, _ := json.Marshal(idx)
	gp, err := os.ReadFile("../../testdata/golden/problems.json")
	if err != nil {
		t.Fatal(err)
	}
	gi, err := os.ReadFile("../../testdata/golden/index.json")
	if err != nil {
		t.Fatal(err)
	}

	gotP, wantP := decodeAny(t, pb).([]any), decodeAny(t, gp).([]any)
	gotI, wantI := decodeAny(t, ib).([]any), decodeAny(t, gi).([]any)
	sortByN(gotP)
	sortByN(wantP)
	sortByN(gotI)
	sortByN(wantI)

	// Separate structural checks on html, design, lines/chars.
	if len(gotP) != len(wantP) {
		t.Fatalf("problem count got=%d want=%d", len(gotP), len(wantP))
	}
	for i := range gotP {
		id := gotP[i].(map[string]any)["id"]
		if !reflect.DeepEqual(gotP[i].(map[string]any)["design"], wantP[i].(map[string]any)["design"]) {
			t.Errorf("%v: design differs: %s", id, firstDiff("design", gotP[i].(map[string]any)["design"], wantP[i].(map[string]any)["design"]))
		}
		gs, ws := snippetsOf(gotP[i]), snippetsOf(wantP[i])
		if len(gs) != len(ws) {
			t.Fatalf("%v: snippet count got=%d want=%d", id, len(gs), len(ws))
		}
		for j := range gs {
			g, w := gs[j].(map[string]any), ws[j].(map[string]any)
			code := g["code"].(string)
			h := g["html"].(string)
			if got := html.UnescapeString(tagRe.ReplaceAllString(h, "")); got != code {
				t.Errorf("%v/%v: html text != code", id, g["id"])
			}
			if !strings.Contains(h, "<span") {
				t.Errorf("%v/%v: html has no <span", id, g["id"])
			}
			if g["lines"] != w["lines"] || g["chars"] != w["chars"] {
				t.Errorf("%v/%v: lines/chars got=%v/%v want=%v/%v", id, g["id"], g["lines"], g["chars"], w["lines"], w["chars"])
			}
			if float64(len(utf16.Encode([]rune(code)))) != g["chars"].(float64) {
				t.Errorf("%v/%v: chars is not UTF-16 length", id, g["id"])
			}
			delete(g, "html")
			delete(w, "html")
		}
	}
	if d := firstDiff("problems", any(gotP), any(wantP)); d != "" {
		t.Errorf("problems.json mismatch: %s", d)
	}
	if !reflect.DeepEqual(gotP, wantP) {
		t.Error("problems not deep-equal")
	}
	if d := firstDiff("index", any(gotI), any(wantI)); d != "" {
		t.Errorf("index.json mismatch: %s", d)
	}
	if !reflect.DeepEqual(gotI, wantI) {
		t.Error("index not deep-equal")
	}
}

func TestThinkOrderPreserved(t *testing.T) {
	ts, err := parseThink(json.RawMessage(`{"zeta?":["a"],"alpha?":["b"],"mid?":["c"]}`))
	if err != nil {
		t.Fatal(err)
	}
	if len(ts) != 3 || ts[0].Prompt != "zeta?" || ts[1].Prompt != "alpha?" || ts[2].Prompt != "mid?" {
		t.Fatalf("order lost: %+v", ts)
	}
	b, _ := json.Marshal(ToProblem(store.Question{Think: ts}))
	if !strings.Contains(string(b), `"thinkItThrough":{"zeta?":["a"],"alpha?":["b"],"mid?":["c"]}`) {
		t.Fatalf("marshal order: %s", b)
	}
	_, qs := seededStore(t)
	if len(qs) == 0 {
		t.Fatal("no questions")
	}
	for _, q := range qs {
		if q.ID == "q01-url-shortener" && len(q.Think) < 2 {
			t.Fatalf("think items lost: %d", len(q.Think))
		}
	}
}

func TestBrokenMetaNamesQuestion(t *testing.T) {
	dir := t.TempDir()
	q := filepath.Join(dir, "q09-broken")
	if err := os.MkdirAll(filepath.Join(q, "src"), 0o755); err != nil {
		t.Fatal(err)
	}
	meta := `{"id":"q09-broken","n":9,"title":"","category":"c","playbookSection":"p","requirements":"x","notes":"n","tradeoffs":[],"concepts":[],"thinkItThrough":{},"snippets":[{"id":"a","file":"Missing.java","startLine":1,"endLine":9,"label":"l"}]}`
	if err := os.WriteFile(filepath.Join(q, "meta.json"), []byte(meta), 0o644); err != nil {
		t.Fatal(err)
	}
	_, err := ImportDir(dir)
	if err == nil {
		t.Fatal("expected error")
	}
	for _, want := range []string{"q09-broken", "title", "requirements"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error lacks %q: %v", want, err)
		}
	}
	// Unparseable meta also names the question.
	if err := os.WriteFile(filepath.Join(q, "meta.json"), []byte(`{`), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := ImportDir(dir); err == nil || !strings.Contains(err.Error(), "q09-broken") {
		t.Fatalf("got %v", err)
	}
}

func TestBlobNumberFidelity(t *testing.T) {
	q := store.Question{
		ID: "x", Requirements: json.RawMessage(`[]`), Tradeoffs: json.RawMessage(`[]`),
		Design: json.RawMessage(`{"big":12345678901234567890,"f":1.10,"e":1e5}`),
	}
	st, err := store.Open("")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	if err := st.PutQuestion(context.Background(), q); err != nil {
		t.Fatal(err)
	}
	got, err := st.GetQuestion(context.Background(), "x")
	if err != nil {
		t.Fatal(err)
	}
	b, err := json.Marshal(ToProblem(got))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(b), `"design":{"big":12345678901234567890,"f":1.10,"e":1e5}`) {
		t.Fatalf("number fidelity lost: %s", b)
	}
	if _, ok := decodeAny(t, b).(map[string]any)["tagline"]; ok {
		t.Fatal("empty tagline must be omitted")
	}
}

func TestExportJSONPublicExcludesHidden(t *testing.T) {
	st, qs := seededStore(t)
	for _, public := range []bool{false, true} {
		out := t.TempDir()
		n, err := ExportJSON(context.Background(), st, out, public)
		if err != nil {
			t.Fatal(err)
		}
		want := len(qs)
		if public {
			want--
		}
		if n != want {
			t.Errorf("public=%v n=%d want %d", public, n, want)
		}
		b, _ := os.ReadFile(filepath.Join(out, "index.json"))
		if hasSample := strings.Contains(string(b), "q00-sample"); hasSample == public {
			t.Errorf("public=%v sample present=%v", public, hasSample)
		}
	}
}

func TestImportDirFixture(t *testing.T) {
	qs, err := ImportDir(filepath.Join("..", "..", "testdata", "content"))
	if err != nil {
		t.Fatal(err)
	}
	if len(qs) != 1 || qs[0].ID != "q00-sample" || !qs[0].Hidden || len(qs[0].Snippets) == 0 {
		t.Fatalf("unexpected import: %+v", qs)
	}
	// the committed seed carries the same fixture
	_, all := seededStore(t)
	if all[0].ID != "q00-sample" || all[0].Title != qs[0].Title {
		t.Fatalf("seed fixture differs from testdata: %q vs %q", all[0].Title, qs[0].Title)
	}
}
