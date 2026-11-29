package content

import (
	"encoding/json"
	"html"
	"os"
	"regexp"
	"strings"
	"testing"

	"archetype/server/internal/store"
)

func sampleQuestion(t *testing.T) store.Question {
	t.Helper()
	raw, err := os.ReadFile("../../testdata/content/q00-sample/meta.json")
	if err != nil {
		t.Fatal(err)
	}
	var meta struct {
		ID       string
		Snippets []store.Snippet
	}
	if err := json.Unmarshal(raw, &meta); err != nil {
		t.Fatal(err)
	}
	q := store.Question{ID: meta.ID, Snippets: meta.Snippets}
	for _, f := range []string{"Greeter.java", "Demo.java"} {
		b, err := os.ReadFile("../../testdata/content/q00-sample/src/" + f)
		if err != nil {
			t.Fatal(err)
		}
		q.JavaFiles = append(q.JavaFiles, store.JavaFile{Path: f, Source: string(b)})
	}
	return q
}

var tagRe = regexp.MustCompile(`<[^>]*>`)

func TestBuildSnippetsSample(t *testing.T) {
	q := sampleQuestion(t)
	out, err := BuildSnippets(q)
	if err != nil {
		t.Fatal(err)
	}
	if len(out) != len(q.Snippets) || len(out) == 0 {
		t.Fatalf("got %d snippets", len(out))
	}
	for i, s := range out {
		ref := q.Snippets[i]
		raw, _, _ := CutSnippet(q.JavaFiles[0].Source, ref.StartLine, ref.EndLine)
		if ref.File != "Greeter.java" {
			raw, _, _ = CutSnippet(q.JavaFiles[1].Source, ref.StartLine, ref.EndLine)
		}
		want := StripForTyping(raw)
		if s.Code != want || s.ID != ref.ID || s.Label != ref.Label || s.File != ref.File {
			t.Errorf("snippet %s mismatch", s.ID)
		}
		if strings.Contains(s.Code, "//") || strings.Contains(s.Code, "/*") || strings.Contains(s.Code, "\n\n") {
			t.Errorf("comments or blank lines left in %s", s.ID)
		}
		if s.Lines != strings.Count(s.Code, "\n")+1 || s.Chars != utf16Len(s.Code) {
			t.Errorf("lines/chars wrong for %s", s.ID)
		}
		txt := html.UnescapeString(tagRe.ReplaceAllString(s.HTML, ""))
		if txt != s.Code {
			t.Errorf("html text != code for %s", s.ID)
		}
	}
}

func qWith(file, src string, a, b int) store.Question {
	return store.Question{ID: "qx", JavaFiles: []store.JavaFile{{Path: file, Source: src}},
		Snippets: []store.Snippet{{ID: "s1", File: file, StartLine: a, EndLine: b}}}
}

func TestBuildSnippetsCRLF(t *testing.T) {
	out, err := BuildSnippets(qWith("A.java", "class A {\r\n    int x;\r\n}\r\n", 1, 3))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(out[0].Code, "\r") || strings.Contains(out[0].HTML, "\r") {
		t.Error("CR present")
	}
	if out[0].Code != "class A {\n    int x;\n}" || out[0].Lines != 3 {
		t.Errorf("got %q lines %d", out[0].Code, out[0].Lines)
	}
}

func TestBuildSnippetsErrors(t *testing.T) {
	_, err := BuildSnippets(qWith("A.java", "class A {}\n", 1, 9))
	if err == nil || !strings.Contains(err.Error(), "s1") || !strings.Contains(err.Error(), "qx") {
		t.Errorf("want error naming question and snippet, got %v", err)
	}
	q := qWith("A.java", "x\n", 1, 1)
	q.Snippets[0].File = "B.java"
	_, err = BuildSnippets(q)
	if err == nil || !strings.Contains(err.Error(), "s1") {
		t.Errorf("missing file: %v", err)
	}
}

func TestBuildSnippetsUTF16(t *testing.T) {
	out, err := BuildSnippets(qWith("A.java", "String s = \"a😀b\";\n", 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	if out[0].Chars != 18 || len([]rune(out[0].Code)) != 17 {
		t.Errorf("chars=%d runes=%d", out[0].Chars, len([]rune(out[0].Code)))
	}
}
