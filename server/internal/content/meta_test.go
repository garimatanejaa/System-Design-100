package content

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"archetype/server/internal/store"
)

func ref(file string, a, b int) store.Snippet {
	return store.Snippet{ID: "s1", File: file, StartLine: a, EndLine: b, Label: "A"}
}

func goodMeta() store.Question {
	return store.Question{
		ID: "q01-x", N: 1, Title: "T", Category: "c", PlaybookSection: "s",
		Requirements: json.RawMessage(`["r"]`), Notes: "n", Tradeoffs: json.RawMessage(`["t"]`),
		Concepts: []store.Concept{{ID: "c1", Title: "t", Question: "q", Notes: "n", Reference: "r"}},
		Think:    []store.ThinkPrompt{{Prompt: "q", Hints: json.RawMessage(`["a"]`)}},
		Snippets: []store.Snippet{ref("A.java", 1, 25)},
	}
}

func lines100() map[string]string { return map[string]string{"A.java": numbered(100)} }

func j(e []string) string { return strings.Join(e, "\n") }

func TestValidateMetaBasics(t *testing.T) {
	src := lines100()
	if e := ValidateMeta(goodMeta(), nil); len(e) == 0 {
		// no sources: snippet file unknown
	} else if !strings.Contains(j(e), "A.java") {
		t.Fatalf("unexpected %v", e)
	}
	// numbered lines are not declarations; use a decl-friendly source
	good := map[string]string{"A.java": declSource(100)}
	if e := ValidateMeta(goodMeta(), good); len(e) != 0 {
		t.Fatalf("valid meta rejected: %v", e)
	}
	_ = src

	m := goodMeta()
	m.Tagline, m.Level, m.Track = "Short and sweet.", "Advanced", "Commerce"
	if e := ValidateMeta(m, good); len(e) != 0 {
		t.Fatalf("valid optional fields rejected: %v", e)
	}
	for _, track := range []string{"Infrastructure", "Communication", "Commerce", "Collaboration"} {
		m.Track = track
		if e := ValidateMeta(m, good); len(e) != 0 {
			t.Fatalf("track %s rejected: %v", track, e)
		}
	}
	for _, lv := range []string{"Beginner", "Intermediate", "Advanced"} {
		m.Level = lv
		if e := ValidateMeta(m, good); len(e) != 0 {
			t.Fatalf("level %s rejected: %v", lv, e)
		}
	}
}

func declSource(n int) string {
	l := []string{"public class A {"}
	for i := 2; i <= n; i++ {
		if i%25 == 0 {
			l = append(l, "}")
		} else {
			l = append(l, fmt.Sprintf("    int f%d = 0;", i))
		}
	}
	return strings.Join(l, "\n")
}

func TestValidateMetaRejects(t *testing.T) {
	good := map[string]string{"A.java": declSource(100)}
	type tc struct {
		name string
		mut  func(*store.Question)
		want string
	}
	cases := []tc{
		{"bad level", func(m *store.Question) { m.Level = "Expert" }, "level"},
		{"bad track", func(m *store.Question) { m.Track = "Misc" }, "track"},
		{"blank tagline", func(m *store.Question) { m.Tagline = "  " }, "tagline"},
		{"long tagline", func(m *store.Question) { m.Tagline = strings.Repeat("x", 101) }, "tagline"},
		{"nil concepts", func(m *store.Question) { m.Concepts = nil }, "concepts"},
		{"missing id", func(m *store.Question) { m.ID = "" }, "id must be a non-empty string"},
		{"missing title", func(m *store.Question) { m.Title = "" }, "title"},
		{"missing category", func(m *store.Question) { m.Category = "" }, "category"},
		{"missing playbook", func(m *store.Question) { m.PlaybookSection = "" }, "playbookSection"},
		{"missing notes", func(m *store.Question) { m.Notes = "" }, "notes"},
		{"requirements not array", func(m *store.Question) { m.Requirements = json.RawMessage(`{"a":1}`) }, "requirements must be an array of strings"},
		{"requirements non-string", func(m *store.Question) { m.Requirements = json.RawMessage(`[1]`) }, "requirements must be an array of strings"},
		{"requirements missing", func(m *store.Question) { m.Requirements = nil }, "requirements"},
		{"tradeoffs null", func(m *store.Question) { m.Tradeoffs = json.RawMessage(`null`) }, "tradeoffs"},
		{"concept missing field", func(m *store.Question) { m.Concepts[0].Reference = "" }, "concepts[0].reference must be a non-empty string"},
		{"duplicate concept", func(m *store.Question) { m.Concepts = append(m.Concepts, m.Concepts[0]) }, "duplicate concept id c1"},
		{"think hints shape", func(m *store.Question) { m.Think[0].Hints = json.RawMessage(`[1,2]`) }, "thinkItThrough"},
		{"think hints not array", func(m *store.Question) { m.Think[0].Hints = json.RawMessage(`"x"`) }, "thinkItThrough"},
		{"think prompt empty", func(m *store.Question) { m.Think[0].Prompt = "" }, "thinkItThrough"},
		{"nil snippets", func(m *store.Question) { m.Snippets = nil }, "snippets"},
		{"duplicate snippet ids", func(m *store.Question) { m.Snippets = []store.Snippet{ref("A.java", 1, 25), ref("A.java", 30, 55)} }, "duplicate snippet id s1"},
		{"range beyond file", func(m *store.Question) { m.Snippets = []store.Snippet{ref("A.java", 90, 110)} }, "beyond"},
		{"under 20", func(m *store.Question) { m.Snippets = []store.Snippet{ref("A.java", 1, 19)} }, "minimum is 20"},
		{"over 80", func(m *store.Question) { m.Snippets = []store.Snippet{ref("A.java", 1, 81)} }, "maximum is 80"},
		{"unknown file", func(m *store.Question) { m.Snippets = []store.Snippet{ref("Nope.java", 1, 25)} }, "Nope.java"},
		{"invalid range", func(m *store.Question) { m.Snippets = []store.Snippet{ref("A.java", 0, 25)} }, "invalid line range 0-25"},
		{"reversed range", func(m *store.Question) { m.Snippets = []store.Snippet{ref("A.java", 30, 20)} }, "invalid line range"},
		{"snippet missing label", func(m *store.Question) { m.Snippets[0].Label = "" }, "snippets[0].label"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			m := goodMeta()
			c.mut(&m)
			if got := j(ValidateMeta(m, good)); !strings.Contains(got, c.want) {
				t.Fatalf("want %q in %q", c.want, got)
			}
		})
	}
	// tagline of exactly 100 is accepted
	m := goodMeta()
	m.Tagline = strings.Repeat("x", 100)
	if e := ValidateMeta(m, good); len(e) != 0 {
		t.Fatalf("100-char tagline rejected: %v", e)
	}
	// duplicate snippets message only
	m = goodMeta()
	m.Snippets = []store.Snippet{ref("A.java", 1, 25), ref("A.java", 30, 55)}
	if !strings.Contains(j(ValidateMeta(m, good)), "duplicate") {
		t.Fatal("expected duplicate")
	}
}

func TestValidateMetaStartLineSanity(t *testing.T) {
	var l []string
	l = append(l, "/**", " * doc", " */", "class A {", "}", "")
	for i := 0; i < 30; i++ {
		l = append(l, "int x;")
	}
	l[20] = "}"
	src := strings.Join(l, "\n")
	files := map[string]string{"A.java": src}
	for _, start := range []int{3, 5, 6} {
		m := goodMeta()
		m.Snippets = []store.Snippet{ref("A.java", start, start+20)}
		if !strings.Contains(j(ValidateMeta(m, files)), "mid-construct") {
			t.Errorf("start %d: expected mid-construct", start)
		}
	}
	ok := goodMeta()
	ok.Snippets = []store.Snippet{ref("A.java", 1, 21)}
	if e := ValidateMeta(ok, files); len(e) != 0 {
		t.Fatalf("javadoc-start rejected: %v", e)
	}
}

func TestValidateMetaDeclBoundaries(t *testing.T) {
	pad := func(first string) []string {
		l := []string{first}
		for i := 0; i < 20; i++ {
			l = append(l, "    int y = 0;")
		}
		return append(l, "}")
	}
	mk := func(lines []string) string {
		m := goodMeta()
		m.Snippets = []store.Snippet{ref("A.java", 1, 22)}
		return j(ValidateMeta(m, map[string]string{"A.java": strings.Join(lines, "\n")}))
	}
	for _, s := range []string{"public class A {", "final class A<T> extends B<T> {", "public sealed interface A permits B {", "enum A {", "record A(int x) {", "@FunctionalInterface", "/**", "/*", "// note", "    @Override", "    A(int x) {"} {
		if got := mk(pad(s)); got != "" {
			t.Errorf("%q: %s", s, got)
		}
	}
	for _, s := range []string{"        this.x = y;", "        return x;", "        foo(x);", "        x = 1;", "        if (x) {", "        else {", "        throw e;", "        } else {", " * cont", "", "    )"} {
		if got := mk(pad(s)); !strings.Contains(got, "starts") {
			t.Errorf("%q: expected starts, got %q", s, got)
		}
	}
	l := pad("public class A {")
	l[21] = "    int z = 1;"
	out := mk(l)
	for _, w := range []string{"s1", "A.java:22", "closing brace"} {
		if !strings.Contains(out, w) {
			t.Errorf("missing %q in %q", w, out)
		}
	}
	b := pad("public class A {")
	b[21] = ""
	b = append(b, "// end")
	if !strings.Contains(mk(b), "closing brace") {
		t.Error("blank last line should fail")
	}
	// CRLF sources work
	crlf := strings.Join(pad("public class A {"), "\r\n") + "\r\n"
	m := goodMeta()
	m.Snippets = []store.Snippet{ref("A.java", 1, 22)}
	if e := ValidateMeta(m, map[string]string{"A.java": crlf}); len(e) != 0 {
		t.Errorf("crlf: %v", e)
	}
}
