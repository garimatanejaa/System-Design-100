package content

import (
	"archetype/server/internal/highlight"
	"bytes"
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"archetype/server/internal/store"
)

func runCLI(t *testing.T, args ...string) (string, error) {
	t.Helper()
	var out bytes.Buffer
	err := RunCLI(context.Background(), args, &out)
	return out.String(), err
}

func mustCLI(t *testing.T, args ...string) string {
	t.Helper()
	out, err := runCLI(t, args...)
	if err != nil {
		t.Fatalf("%v: %v\n%s", args, err, out)
	}
	return out
}

func rawDB(t *testing.T, path string) *sql.DB {
	t.Helper()
	d, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { d.Close() })
	return d
}

// importedDB returns a temp DB seeded from the committed seed.sql (all 11 questions).
func importedDB(t *testing.T) string {
	t.Helper()
	db := filepath.Join(t.TempDir(), "a.db")
	mustCLI(t, "seed", db, filepath.Join("..", "..", "seed", "seed.sql"))
	return db
}

func readTree(t *testing.T, dir string) map[string]string {
	t.Helper()
	m := map[string]string{}
	for _, f := range []string{"problems.json", "index.json"} {
		b, err := os.ReadFile(filepath.Join(dir, f))
		if err != nil {
			t.Fatal(err)
		}
		m[f] = string(b)
	}
	return m
}

func exportJSON(t *testing.T, db string) map[string]string {
	t.Helper()
	out := t.TempDir()
	mustCLI(t, "export-json", db, out)
	return readTree(t, out)
}

func TestFlagsInAnyPosition(t *testing.T) {
	db := importedDB(t)
	for i, args := range [][]string{
		{"export-json", "--public", db, ""},
		{"export-json", db, "--public", ""},
		{"export-json", db, "", "--public"},
		{"export-json", "-public", db, ""},
	} {
		dir := t.TempDir()
		for j := range args {
			if args[j] == "" {
				args[j] = dir
			}
		}
		mustCLI(t, args...)
		b, _ := os.ReadFile(filepath.Join(dir, "problems.json"))
		if strings.Contains(string(b), `"q00-sample"`) {
			t.Errorf("case %d: --public did not hide the fixture", i)
		}
	}
	if _, err := runCLI(t, "export-json", db, t.TempDir(), "--bogus"); err == nil {
		t.Error("unknown flag accepted")
	}
	// pull: --force before, between and after the positionals
	for _, mk := range []func(d string) []string{
		func(d string) []string { return []string{"pull", "--force", db, "q01-url-shortener", d} },
		func(d string) []string { return []string{"pull", db, "--force", "q01-url-shortener", d} },
		func(d string) []string { return []string{"pull", db, "q01-url-shortener", d, "--force"} },
	} {
		mustCLI(t, mk(t.TempDir())...)
	}
	// "--" ends flag parsing
	if _, err := runCLI(t, "pull", db, "--", "q01-url-shortener", t.TempDir()); err != nil {
		t.Error(err)
	}
}

func TestUsageAndUnknown(t *testing.T) {
	for _, args := range [][]string{nil, {"bogus"}, {"verify"}, {"pull", "a"}, {"new", "1"}, {"seed", "a"}} {
		if _, err := runCLI(t, args...); err == nil {
			t.Errorf("%v: expected error", args)
		}
	}
}

func TestVerifyCLI(t *testing.T) {
	needJDK(t)
	db := importedDB(t)
	out := mustCLI(t, "verify", db, "q00-sample")
	if !strings.Contains(out, "PASS q00-sample") {
		t.Fatalf("out: %s", out)
	}
	raw := rawDB(t, db)
	var ok int
	var hash string
	if err := raw.QueryRow(`SELECT ok, source_hash FROM verification WHERE question_id='q00-sample'`).Scan(&ok, &hash); err != nil || ok != 1 || len(hash) != 64 {
		t.Fatalf("verification row: ok=%d hash=%q err=%v", ok, hash, err)
	}
	if _, err := runCLI(t, "verify", db, "../etc"); err == nil {
		t.Error("traversal id accepted")
	}
	if _, err := runCLI(t, "verify", db, "q77-nope"); err == nil {
		t.Error("unknown id accepted")
	}
}

func TestVerifyCLIFailExitsNonzero(t *testing.T) {
	needJDK(t)
	db := importedDB(t)
	// break q00's Demo and push it
	dir := t.TempDir()
	mustCLI(t, "pull", db, "q00-sample", dir)
	demo := filepath.Join(dir, "q00-sample", "src")
	files, _ := filepath.Glob(filepath.Join(demo, "*.java"))
	b, _ := os.ReadFile(files[0])
	// a trailing marker line leaves line counts of existing snippets untouched
	os.WriteFile(files[0], append(b, []byte("// TODO later\n")...), 0o644)
	mustCLI(t, "push", db, filepath.Join(dir, "q00-sample"))
	out, err := runCLI(t, "verify", db, "q00-sample")
	if err == nil || !strings.Contains(out, "FAIL q00-sample") || !strings.Contains(out, "TODO") {
		t.Fatalf("err=%v out=%s", err, out)
	}
	var ok int
	if err := rawDB(t, db).QueryRow(`SELECT ok FROM verification WHERE question_id='q00-sample'`).Scan(&ok); err != nil || ok != 0 {
		t.Fatalf("ok=%d err=%v", ok, err)
	}
}

func TestPullPushRoundTrip(t *testing.T) {
	db := importedDB(t)
	before := exportJSON(t, db)
	dir := t.TempDir()
	for _, id := range []string{"q00-sample", "q01-url-shortener", "q05-chat-system"} {
		mustCLI(t, "pull", db, id, dir)
		mustCLI(t, "push", db, filepath.Join(dir, id))
	}
	after := exportJSON(t, db)
	for k := range before {
		if before[k] != after[k] {
			t.Fatalf("%s changed after pull/push round trip", k)
		}
	}
	// pulled meta.json keeps the original key order and layout of the content folders
	b, _ := os.ReadFile(filepath.Join(dir, "q01-url-shortener", "meta.json"))
	var keys []string
	for _, line := range strings.Split(string(b), "\n") {
		if strings.HasPrefix(line, `  "`) {
			keys = append(keys, strings.SplitN(strings.TrimPrefix(line, `  "`), `"`, 2)[0])
		}
	}
	want := "id n tagline level track title category playbookSection requirements notes tradeoffs concepts thinkItThrough design snippets"
	if strings.Join(keys, " ") != want {
		t.Fatalf("key order: %v", keys)
	}
}

func TestPullRefusals(t *testing.T) {
	db := importedDB(t)
	dir := t.TempDir()
	mustCLI(t, "pull", db, "q00-sample", dir)
	if _, err := runCLI(t, "pull", db, "q00-sample", dir); err == nil || !strings.Contains(err.Error(), "--force") {
		t.Fatalf("existing non-empty dir accepted: %v", err)
	}
	mustCLI(t, "pull", db, "q00-sample", dir, "--force")
	for _, id := range []string{"../q00-sample", "q00-sample/..", "/etc/passwd", "q00-sample/../../x", "Q00-sample", "q0-x", "q1000-x", ""} {
		if _, err := runCLI(t, "pull", db, id, dir); err == nil {
			t.Errorf("id %q accepted", id)
		}
	}
	if _, err := runCLI(t, "pull", db, "q77-nope", dir); err == nil {
		t.Error("unknown id accepted")
	}
	if _, err := os.Stat(filepath.Join(dir, "..", "x")); err == nil {
		t.Error("escaped dir")
	}
}

func TestPushInvalid(t *testing.T) {
	db := importedDB(t)
	dir := t.TempDir()
	mustCLI(t, "pull", db, "q00-sample", dir)
	q := filepath.Join(dir, "q00-sample")
	b, _ := os.ReadFile(filepath.Join(q, "meta.json"))
	os.WriteFile(filepath.Join(q, "meta.json"), []byte(strings.Replace(string(b), `"id": "q00-sample"`, `"id": "../evil"`, 1)), 0o644)
	out, err := runCLI(t, "push", db, q)
	if err == nil || !strings.Contains(out, "id must match") {
		t.Fatalf("err=%v out=%s", err, out)
	}
	os.WriteFile(filepath.Join(q, "meta.json"), []byte(`{"id":"q88-x"`), 0o644)
	if _, err := runCLI(t, "push", db, q); err == nil {
		t.Fatal("broken json accepted")
	}
	if _, err := runCLI(t, "push", db, filepath.Join(dir, "missing")); err == nil {
		t.Fatal("missing dir accepted")
	}
}

func TestNewScaffoldLifecycle(t *testing.T) {
	needJDK(t)
	root := t.TempDir()
	out := mustCLI(t, "new", "3", "Split Wise!", root)
	qdir := filepath.Join(root, "q03-split-wise")
	if !strings.Contains(out, qdir) {
		t.Fatalf("out %s", out)
	}
	demo, err := os.ReadFile(filepath.Join(qdir, "src", "Demo.java"))
	if err != nil || !strings.Contains(string(demo), "package archetype.q03;") || !strings.Contains(string(demo), scaffoldPlaceholderMarker) {
		t.Fatalf("demo: %v %s", err, demo)
	}
	// scaffold meta is not yet valid-by-content: push rejects, and verify of the raw scaffold names the marker
	q := store.Question{ID: "q03-split-wise", JavaFiles: []store.JavaFile{{Path: "Demo.java", Source: string(demo)}}}
	if ok, errs := VerifyQuestion(q); ok || !strings.Contains(joined(errs), scaffoldPlaceholderMarker) {
		t.Fatalf("scaffold verified: %v", errs)
	}

	// replace the Demo with a real passing one and fix the snippet range
	var sb strings.Builder
	sb.WriteString("package archetype.q03;\n\npublic class Demo {\n")
	for i := 0; i < 24; i++ {
		fmt.Fprintf(&sb, "    static int f%d(int x) { return x + %d; }\n", i, i)
	}
	sb.WriteString("    public static void main(String[] args) {\n        assert f1(1) == 2 : \"f1\";\n        System.out.println(\"OK\");\n    }\n}\n")
	os.WriteFile(filepath.Join(qdir, "src", "Demo.java"), []byte(sb.String()), 0o644)
	mb, _ := os.ReadFile(filepath.Join(qdir, "meta.json"))
	os.WriteFile(filepath.Join(qdir, "meta.json"), []byte(strings.NewReplacer(`"startLine": 1`, `"startLine": 3`, `"endLine": 9`, `"endLine": 32`).Replace(string(mb))), 0o644)

	db := filepath.Join(t.TempDir(), "n.db")
	mustCLI(t, "push", db, qdir)
	if v := mustCLI(t, "verify", db, "q03-split-wise"); !strings.Contains(v, "PASS q03-split-wise") {
		t.Fatal(v)
	}
}

func TestNewScaffoldRules(t *testing.T) {
	root := t.TempDir()
	mustCLI(t, "new", "4", "cache", root)
	if _, err := runCLI(t, "new", "4", "cache", root); err == nil || !strings.Contains(err.Error(), "already exists") {
		t.Fatalf("overwrite: %v", err)
	}
	mustCLI(t, "new", "100", "x", root)
	mustCLI(t, "new", "999", "max", root)
	mustCLI(t, "new", "0", "zero", root)
	d, _ := os.ReadFile(filepath.Join(root, "q100-x", "src", "Demo.java"))
	if !strings.Contains(string(d), "package archetype.q100;") {
		t.Fatal(string(d))
	}
	for _, p := range []string{"q00-zero", "q999-max"} {
		if _, err := os.Stat(filepath.Join(root, p)); err != nil {
			t.Error(err)
		}
	}
	for _, args := range [][]string{{"new", "-1", "x", root}, {"new", "1.5", "x", root}, {"new", "1000", "x", root}, {"new", "5", "!!!", root}, {"new", "abc", "x", root}} {
		if _, err := runCLI(t, args...); err == nil {
			t.Errorf("%v accepted", args)
		}
	}
	// slug sanitising: traversal characters collapse to dashes
	mustCLI(t, "new", "7", "../../Evil Name", root)
	if _, err := os.Stat(filepath.Join(root, "q07-evil-name")); err != nil {
		t.Error(err)
	}
}

func TestExportSQLSeedRoundTrip(t *testing.T) {
	db := importedDB(t)
	before := exportJSON(t, db)
	sqlPath := filepath.Join(t.TempDir(), "seed.sql")
	mustCLI(t, "export-sql", db, sqlPath)
	first, _ := os.ReadFile(sqlPath)
	s := string(first)
	if strings.Contains(s, "verification") || strings.Contains(s, "BEGIN") {
		t.Error("dump must not mention verification or transactions")
	}
	if !strings.Contains(s, "INSERT INTO questions") || strings.Index(s, "INSERT INTO questions") > strings.Index(s, "INSERT INTO snippets") {
		t.Error("unexpected statement order")
	}

	fresh := filepath.Join(t.TempDir(), "b.db")
	if out := mustCLI(t, "seed", fresh, sqlPath); !strings.Contains(out, "seeded") {
		t.Fatal(out)
	}
	after := exportJSON(t, fresh)
	for k := range before {
		if before[k] != after[k] {
			t.Fatalf("%s differs after export-sql/seed", k)
		}
	}
	// deterministic: dumping the seeded db yields the identical file
	sql2 := filepath.Join(t.TempDir(), "seed2.sql")
	mustCLI(t, "export-sql", fresh, sql2)
	second, _ := os.ReadFile(sql2)
	if string(first) != string(second) {
		t.Fatal("export-sql is not deterministic across a seed round trip")
	}
	// non-empty db: documented no-op, success
	if out := mustCLI(t, "seed", fresh, sqlPath); !strings.Contains(out, "skipped") {
		t.Fatal(out)
	}
	if _, err := runCLI(t, "seed", fresh, filepath.Join(t.TempDir(), "missing.sql")); err == nil {
		t.Fatal("missing seed file accepted")
	}
}

func TestSQLEscaping(t *testing.T) {
	cases := map[string]string{
		"plain":    `'plain'`,
		"it's":     `'it''s'`,
		"a\nb":     `CAST(X'610A62' AS TEXT)`,
		"\r\nEND;": `CAST(X'0D0A454E443B' AS TEXT)`,
		"":         `''`,
	}
	for in, want := range cases {
		if got := sqlStr(in); got != want {
			t.Errorf("sqlStr(%q)=%s want %s", in, got, want)
		}
	}
	// hostile content round-trips through seed
	st, err := store.Open(filepath.Join(t.TempDir(), "h.db"))
	if err != nil {
		t.Fatal(err)
	}
	q := tmpQuestion("package archetype.q99;\n// it's \"x\"; DROP TABLE questions;--\nCOMMIT;\nEND\n")
	q.Title = "Bob's \\ title\nline2"
	if err := st.PutQuestion(context.Background(), q); err != nil {
		t.Fatal(err)
	}
	script, err := ExportSQL(context.Background(), st)
	if err != nil {
		t.Fatal(err)
	}
	st.Close()
	p := filepath.Join(t.TempDir(), "s.sql")
	os.WriteFile(p, []byte(script), 0o644)
	db2 := filepath.Join(t.TempDir(), "h2.db")
	mustCLI(t, "seed", db2, p)
	st2, _ := store.Open(db2)
	defer st2.Close()
	got, err := st2.GetQuestion(context.Background(), "q99-tmp")
	if err != nil || got.Title != q.Title || got.JavaFiles[0].Source != q.JavaFiles[0].Source {
		t.Fatalf("err=%v got=%+v", err, got)
	}
}

func TestLargeSourceSeedRoundTrip(t *testing.T) {
	var sb strings.Builder
	sb.WriteString("package archetype.q42;\n\npublic class Demo {\n")
	for i := 0; i < 1600; i++ {
		fmt.Fprintf(&sb, "    static int f%d(int x) { return x + %d; } // it's line %d\n", i, i, i)
	}
	sb.WriteString("    public static void main(String[] args) {\n        System.out.println(\"OK\");\n    }\n}\n")
	// two snippets exercise the code/html columns with multi-line values
	q := store.Question{
		ID: "q42-big", N: 42, Title: "Big", Category: "c", PlaybookSection: "s", Notes: "line1\nEnd\nline3",
		Requirements: []byte(`["r"]`), Tradeoffs: []byte(`["t"]`), Concepts: []store.Concept{}, Think: []store.ThinkPrompt{},
		JavaFiles: []store.JavaFile{{Path: "Demo.java", Source: sb.String()}},
		Snippets:  []store.Snippet{{ID: "a", File: "Demo.java", Label: "A", StartLine: 3, EndLine: 40}, {ID: "b", File: "Demo.java", Label: "B", StartLine: 100, EndLine: 140}},
	}
	built, err := BuildSnippets(q)
	if err != nil {
		t.Fatal(err)
	}
	q.Snippets = built
	db := filepath.Join(t.TempDir(), "big.db")
	st, err := store.Open(db)
	if err != nil {
		t.Fatal(err)
	}
	if err := st.PutQuestion(context.Background(), q); err != nil {
		t.Fatal(err)
	}
	st.Close()
	before := exportJSON(t, db)
	sqlPath := filepath.Join(t.TempDir(), "seed.sql")
	mustCLI(t, "export-sql", db, sqlPath)
	fresh := filepath.Join(t.TempDir(), "fresh.db")
	mustCLI(t, "seed", fresh, sqlPath)
	after := exportJSON(t, fresh)
	for k := range before {
		if before[k] != after[k] {
			t.Fatalf("%s differs", k)
		}
	}
	st2, _ := store.Open(fresh)
	defer st2.Close()
	got, err := st2.GetQuestion(context.Background(), "q42-big")
	if err != nil || got.JavaFiles[0].Source != sb.String() || len(got.Snippets) != 2 || got.Snippets[0].HTML == "" {
		t.Fatalf("err=%v", err)
	}
}

func TestCSSSubcommandWritesHighlightCSS(t *testing.T) {
	f := filepath.Join(t.TempDir(), "h.css")
	if _, err := runCLI(t, "css", f); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(f)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != highlight.CSS() {
		t.Fatal("css file differs from highlight.CSS()")
	}
	if _, err := runCLI(t, "css"); err == nil {
		t.Fatal("expected usage error")
	}
}

// The committed web stylesheet must match the generator; regenerate with
// `cd server && go run ./cmd/archetypectl css ../web/app/highlight.css`.
func TestCommittedHighlightCSSInSync(t *testing.T) {
	got, err := os.ReadFile(filepath.Join("..", "..", "..", "web", "app", "highlight.css"))
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != highlight.CSS() {
		t.Fatal("web/app/highlight.css is stale; regenerate with archetypectl css")
	}
	for _, sel := range []string{`[data-theme="latte"] .hl .k`, `[data-theme="mocha"] .hl .k`} {
		if !strings.Contains(string(got), sel) {
			t.Fatalf("missing %s", sel)
		}
	}
}
