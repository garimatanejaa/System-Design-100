package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"archetype/server/internal/content"
	"archetype/server/internal/store"
	"archetype/server/seed"
)

func TestMain(m *testing.M) {
	log.SetOutput(io.Discard)
	os.Exit(m.Run())
}

const token = "s3cret-token"
const origin = "https://app.example.com"

func newStore(t *testing.T, withContent bool) *store.Store {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	if withContent {
		if ran, err := content.SeedFromScript(context.Background(), st, seed.SQL, "seed.sql"); err != nil || !ran {
			t.Fatalf("seed: ran=%v err=%v", ran, err)
		}
	}
	return st
}

func setup(t *testing.T) (http.Handler, *store.Store) {
	st := newStore(t, true)
	return api(st, Config{AdminToken: token, AllowedOrigins: []string{origin}, MaxBody: 1 << 20}), st
}

func api(st *store.Store, c Config) http.Handler { return New(c, st) }

func do(h http.Handler, method, path string, body []byte, hdr map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, bytes.NewReader(body))
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func adminHdr() map[string]string {
	return map[string]string{"Authorization": "Bearer " + token, "Content-Type": "application/json"}
}

func decode(t *testing.T, b []byte) any {
	t.Helper()
	var v any
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatalf("bad json %q: %v", b, err)
	}
	return v
}

func golden(t *testing.T, name string) []any {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("..", "..", "testdata", "golden", name))
	if err != nil {
		t.Fatal(err)
	}
	return decode(t, b).([]any)
}

func stripHTML(p map[string]any) {
	for _, s := range p["snippets"].([]any) {
		delete(s.(map[string]any), "html")
	}
}

func TestHealth(t *testing.T) {
	h, _ := setup(t)
	r := do(h, "GET", "/api/health", nil, nil)
	if r.Code != 200 || strings.TrimSpace(r.Body.String()) != `{"ok":true}` {
		t.Fatalf("%d %s", r.Code, r.Body)
	}
}

func TestListMatchesGolden(t *testing.T) {
	h, _ := setup(t)
	all := golden(t, "index.json")
	var public []any
	for _, e := range all {
		if e.(map[string]any)["id"] != "q00-sample" {
			public = append(public, e)
		}
	}
	for _, c := range []struct {
		path string
		want []any
	}{{"/api/questions", public}, {"/api/questions?hidden=1", all}} {
		r := do(h, "GET", c.path, nil, nil)
		if r.Code != 200 {
			t.Fatalf("%s: %d", c.path, r.Code)
		}
		if got := decode(t, r.Body.Bytes()).([]any); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: list differs from golden", c.path)
		}
	}
}

func TestGetMatchesGolden(t *testing.T) {
	h, _ := setup(t)
	for _, w := range golden(t, "problems.json") {
		want := w.(map[string]any)
		id := want["id"].(string)
		r := do(h, "GET", "/api/questions/"+id, nil, nil)
		if r.Code != 200 {
			t.Fatalf("%s: %d", id, r.Code)
		}
		got := decode(t, r.Body.Bytes()).(map[string]any)
		stripHTML(got)
		stripHTML(want)
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%s differs from golden", id)
		}
	}
}

func TestNotFoundAndInvalidID(t *testing.T) {
	h, _ := setup(t)
	r := do(h, "GET", "/api/questions/q99-nope", nil, nil)
	if r.Code != 404 || strings.TrimSpace(r.Body.String()) != `{"error":"not found"}` {
		t.Fatalf("%d %s", r.Code, r.Body)
	}
	for _, id := range []string{"bad", "Q01-x", "q1-x", "q01-X", "q01-a_b", "q0001-x"} {
		if r := do(h, "GET", "/api/questions/"+id, nil, nil); r.Code != 400 {
			t.Errorf("%s: %d", id, r.Code)
		}
		if r := do(h, "DELETE", "/api/admin/questions/"+id, nil, adminHdr()); r.Code != 400 {
			t.Errorf("delete %s: %d", id, r.Code)
		}
	}
}

func TestETagAndCache(t *testing.T) {
	h, _ := setup(t)
	for _, p := range []string{"/api/questions", "/api/questions/q01-url-shortener", "/api/highlight.css"} {
		r := do(h, "GET", p, nil, nil)
		tag := r.Header().Get("ETag")
		if r.Code != 200 || !strings.HasPrefix(tag, `"`) || strings.HasPrefix(tag, "W/") {
			t.Fatalf("%s: %d etag=%q", p, r.Code, tag)
		}
		if r.Header().Get("Cache-Control") != "public, max-age=60" {
			t.Errorf("%s cache-control %q", p, r.Header().Get("Cache-Control"))
		}
		r2 := do(h, "GET", p, nil, map[string]string{"If-None-Match": tag})
		if r2.Code != 304 || r2.Body.Len() != 0 {
			t.Errorf("%s: want 304 got %d", p, r2.Code)
		}
		r3 := do(h, "GET", p, nil, map[string]string{"If-None-Match": `"other"`})
		if r3.Code != 200 {
			t.Errorf("%s: mismatch should be 200, got %d", p, r3.Code)
		}
	}
	r := do(h, "GET", "/api/highlight.css", nil, nil)
	if !strings.HasPrefix(r.Header().Get("Content-Type"), "text/css") || r.Body.Len() == 0 {
		t.Errorf("css: %q", r.Header().Get("Content-Type"))
	}
}

func TestCORS(t *testing.T) {
	h, _ := setup(t)
	r := do(h, "GET", "/api/health", nil, map[string]string{"Origin": origin})
	if r.Header().Get("Access-Control-Allow-Origin") != origin || !strings.Contains(r.Header().Get("Vary"), "Origin") {
		t.Errorf("allowed: %v", r.Header())
	}
	r = do(h, "GET", "/api/health", nil, map[string]string{"Origin": "https://evil.example.com"})
	if r.Header().Get("Access-Control-Allow-Origin") != "" || !strings.Contains(r.Header().Get("Vary"), "Origin") {
		t.Errorf("disallowed: %v", r.Header())
	}
	pre := map[string]string{"Origin": origin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization, content-type"}
	r = do(h, "OPTIONS", "/api/admin/questions/q01-x", nil, pre)
	if r.Code != 204 || r.Header().Get("Access-Control-Allow-Origin") != origin ||
		r.Header().Get("Access-Control-Allow-Headers") != "Authorization, Content-Type" ||
		!strings.Contains(r.Header().Get("Access-Control-Allow-Methods"), "PUT") {
		t.Errorf("preflight: %d %v", r.Code, r.Header())
	}
	pre["Origin"] = "https://evil.example.com"
	r = do(h, "OPTIONS", "/api/admin/questions/q01-x", nil, pre)
	if r.Code == 204 || r.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Errorf("disallowed preflight: %d %v", r.Code, r.Header())
	}
}

// putBody builds a valid PUT body from a stored question.
func putBody(t *testing.T, st *store.Store, id string, mutate func(map[string]any)) []byte {
	t.Helper()
	q, err := st.GetQuestion(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	pj, _ := json.Marshal(content.ToProblem(q))
	var m map[string]any
	dec := json.NewDecoder(bytes.NewReader(pj))
	dec.UseNumber()
	if err := dec.Decode(&m); err != nil {
		t.Fatal(err)
	}
	// Keep raw blobs and prompt order byte-identical (map decoding would sort keys).
	m["thinkItThrough"] = content.ThinkJSON(q.Think)
	if len(q.Design) > 0 {
		m["design"] = q.Design
	}
	m["requirements"], m["tradeoffs"] = q.Requirements, q.Tradeoffs
	// snippets in meta carry only refs; code/html are rebuilt server side.
	var refs []map[string]any
	for _, s := range q.Snippets {
		refs = append(refs, map[string]any{"id": s.ID, "file": s.File, "label": s.Label, "startLine": s.StartLine, "endLine": s.EndLine})
	}
	m["snippets"] = refs
	m["javaFiles"] = q.JavaFiles
	if mutate != nil {
		mutate(m)
	}
	b, _ := json.Marshal(m)
	return b
}

func TestAdminAuth(t *testing.T) {
	h, st := setup(t)
	body := putBody(t, st, "q01-url-shortener", nil)
	path := "/api/admin/questions/q01-url-shortener"
	for name, hdr := range map[string]map[string]string{
		"none":   {"Content-Type": "application/json"},
		"wrong":  {"Authorization": "Bearer nope", "Content-Type": "application/json"},
		"scheme": {"Authorization": token, "Content-Type": "application/json"},
		"empty":  {"Authorization": "Bearer ", "Content-Type": "application/json"},
	} {
		if r := do(h, "PUT", path, body, hdr); r.Code != 401 {
			t.Errorf("%s: %d", name, r.Code)
		}
		if r := do(h, "DELETE", path, nil, hdr); r.Code != 401 {
			t.Errorf("delete %s: %d", name, r.Code)
		}
	}
	r := do(h, "PUT", path, body, adminHdr())
	if r.Code != 200 || r.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%d %s %v", r.Code, r.Body, r.Header())
	}
	if !reflect.DeepEqual(decode(t, r.Body.Bytes()), map[string]any{"ok": true, "id": "q01-url-shortener"}) {
		t.Errorf("body %s", r.Body)
	}
}

func TestAdminDisabledWithEmptyToken(t *testing.T) {
	st := newStore(t, true)
	h := api(st, Config{AdminToken: "", AllowedOrigins: []string{origin}})
	body := putBody(t, st, "q01-url-shortener", nil)
	for _, hdr := range []map[string]string{adminHdr(), {"Authorization": "Bearer ", "Content-Type": "application/json"}, nil} {
		if r := do(h, "PUT", "/api/admin/questions/q01-url-shortener", body, hdr); r.Code != 404 {
			t.Errorf("put: %d", r.Code)
		}
		if r := do(h, "DELETE", "/api/admin/questions/q01-url-shortener", nil, hdr); r.Code != 404 {
			t.Errorf("delete: %d", r.Code)
		}
	}
	if _, err := st.GetQuestion(context.Background(), "q01-url-shortener"); err != nil {
		t.Fatal(err)
	}
}

func TestPutInvalidSnippetRange(t *testing.T) {
	h, st := setup(t)
	before := do(h, "GET", "/api/questions/q01-url-shortener", nil, nil).Body.String()
	body := putBody(t, st, "q01-url-shortener", func(m map[string]any) {
		m["title"] = ""
		s := m["snippets"].([]map[string]any)
		s[0]["startLine"], s[0]["endLine"] = 9000, 9001
	})
	r := do(h, "PUT", "/api/admin/questions/q01-url-shortener", body, adminHdr())
	if r.Code != 400 {
		t.Fatalf("%d %s", r.Code, r.Body)
	}
	var resp struct{ Errors []string }
	json.Unmarshal(r.Body.Bytes(), &resp)
	if len(resp.Errors) < 2 {
		t.Errorf("want all errors listed, got %v", resp.Errors)
	}
	if after := do(h, "GET", "/api/questions/q01-url-shortener", nil, nil).Body.String(); after != before {
		t.Error("DB changed after rejected PUT")
	}
}

func TestPutRejections(t *testing.T) {
	h, st := setup(t)
	path := "/api/admin/questions/q01-url-shortener"
	ok := putBody(t, st, "q01-url-shortener", nil)

	hdr := adminHdr()
	hdr["Content-Type"] = "text/plain"
	if r := do(h, "PUT", path, ok, hdr); r.Code != 415 {
		t.Errorf("content-type: %d", r.Code)
	}
	if r := do(h, "PUT", "/api/admin/questions/q02-rate-limiter", ok, adminHdr()); r.Code != 400 {
		t.Errorf("id mismatch: %d", r.Code)
	}
	big := putBody(t, st, "q01-url-shortener", func(m map[string]any) { m["notes"] = strings.Repeat("x", 2<<20) })
	if r := do(h, "PUT", path, big, adminHdr()); r.Code != 413 {
		t.Errorf("oversized: %d", r.Code)
	}
	unk := putBody(t, st, "q01-url-shortener", func(m map[string]any) { m["bogus"] = 1 })
	if r := do(h, "PUT", path, unk, adminHdr()); r.Code != 400 {
		t.Errorf("unknown field: %d", r.Code)
	}
	trav := putBody(t, st, "q01-url-shortener", func(m map[string]any) {
		m["javaFiles"] = []map[string]string{{"path": "../x.java", "source": "class X{}"}}
	})
	if r := do(h, "PUT", path, trav, adminHdr()); r.Code != 400 {
		t.Errorf("bad java path: %d", r.Code)
	}
	if r := do(h, "PUT", path, []byte(`{`), adminHdr()); r.Code != 400 {
		t.Errorf("bad json: %d", r.Code)
	}
}

func TestPutThenGetAndDelete(t *testing.T) {
	h, st := setup(t)
	path := "/api/admin/questions/q01-url-shortener"
	body := putBody(t, st, "q01-url-shortener", func(m map[string]any) { m["title"] = "Changed Title" })
	if r := do(h, "PUT", path, body, adminHdr()); r.Code != 200 {
		t.Fatalf("%d %s", r.Code, r.Body)
	}
	got := decode(t, do(h, "GET", "/api/questions/q01-url-shortener", nil, nil).Body.Bytes()).(map[string]any)
	if got["title"] != "Changed Title" {
		t.Errorf("title %v", got["title"])
	}
	if len(got["snippets"].([]any)) == 0 || got["snippets"].([]any)[0].(map[string]any)["html"] == "" {
		t.Error("snippets not rebuilt")
	}
	if r := do(h, "DELETE", path, nil, adminHdr()); r.Code != 200 || r.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("delete %d", r.Code)
	}
	if r := do(h, "GET", "/api/questions/q01-url-shortener", nil, nil); r.Code != 404 {
		t.Errorf("after delete: %d", r.Code)
	}
	if r := do(h, "DELETE", path, nil, adminHdr()); r.Code != 404 {
		t.Errorf("second delete: %d", r.Code)
	}
}

func TestPutPreservesThinkOrder(t *testing.T) {
	h, st := setup(t)
	id := "q01-url-shortener"
	before := do(h, "GET", "/api/questions/"+id, nil, nil).Body.String()
	if r := do(h, "PUT", "/api/admin/questions/"+id, putBody(t, st, id, nil), adminHdr()); r.Code != 200 {
		t.Fatalf("%d %s", r.Code, r.Body)
	}
	if after := do(h, "GET", "/api/questions/"+id, nil, nil).Body.String(); after != before {
		for i := 0; i < len(after) && i < len(before); i++ {
			if after[i] != before[i] {
				lo := max(0, i-80)
				t.Fatalf("PUT of unchanged question altered JSON at %d:\nbefore %q\nafter  %q", i, before[lo:min(len(before), i+80)], after[lo:min(len(after), i+80)])
			}
		}
		t.Fatalf("length differs %d vs %d", len(before), len(after))
	}
}

func TestSearchInjectionSafe(t *testing.T) {
	h, _ := setup(t)
	for _, q := range []string{"' OR 1=1 --", "%", "_", `"; DROP TABLE questions; --`} {
		r := do(h, "GET", "/api/questions?q="+urlEscape(q), nil, nil)
		if r.Code != 200 || strings.TrimSpace(r.Body.String()) != "[]" {
			t.Errorf("%q: %d %s", q, r.Code, r.Body)
		}
	}
	if r := do(h, "GET", "/api/questions?q="+strings.Repeat("a", 101), nil, nil); r.Code != 400 {
		t.Errorf("long q: %d", r.Code)
	}
	if r := do(h, "GET", "/api/questions?q=url", nil, nil); r.Code != 200 || strings.TrimSpace(r.Body.String()) == "[]" {
		t.Errorf("q=url: %d %s", r.Code, r.Body)
	}
}

func urlEscape(s string) string {
	return strings.NewReplacer("%", "%25", "'", "%27", " ", "%20", `"`, "%22", ";", "%3B", "#", "%23", "&", "%26").Replace(s)
}

func TestPanicRecovery(t *testing.T) {
	h := recoverer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { panic("boom") }))
	r := do(h, "GET", "/x", nil, nil)
	if r.Code != 500 || !strings.Contains(r.Body.String(), `"error"`) || strings.Contains(r.Body.String(), "boom") {
		t.Fatalf("%d %s", r.Code, r.Body)
	}
}

func TestSeedOnEmptyOnce(t *testing.T) {
	st := newStore(t, false)
	ctx := context.Background()
	dir := t.TempDir()
	script := filepath.Join(dir, "seed.sql")
	if ran, err := content.SeedFromSQL(ctx, st, filepath.Join(dir, "missing.sql"), false); ran || err != nil {
		t.Fatalf("missing file: %v %v", ran, err)
	}
	sql := `INSERT INTO questions (id, n, title, category, playbook_section, notes, hidden, requirements, tradeoffs, updated_at)
VALUES ('q50-seeded', 50, 'Seeded', 'c', 'p', 'n', 0, '[]', '[]', '2026-01-01T00:00:00Z');`
	if err := os.WriteFile(script, []byte(sql), 0o644); err != nil {
		t.Fatal(err)
	}
	ran, err := content.SeedFromSQL(ctx, st, script, false)
	if err != nil || !ran {
		t.Fatalf("first seed: %v %v", ran, err)
	}
	// Restart simulation: question set changed, seed must not come back.
	if err := st.DeleteQuestion(ctx, "q50-seeded"); err != nil {
		t.Fatal(err)
	}
	other := putBodyQuestion(t)
	if err := st.PutQuestion(ctx, other); err != nil {
		t.Fatal(err)
	}
	if ran, err := content.SeedFromSQL(ctx, st, script, false); ran || err != nil {
		t.Fatalf("re-seed: %v %v", ran, err)
	}
	if _, err := st.GetQuestion(ctx, "q50-seeded"); err == nil {
		t.Fatal("seed re-applied")
	}
}

func putBodyQuestion(t *testing.T) store.Question {
	t.Helper()
	q, err := newStore(t, true).GetQuestion(context.Background(), "q10-file-sync")
	if err != nil {
		t.Fatal(err)
	}
	return q
}

const seedInsert = `INSERT INTO questions (id, n, title, category, playbook_section, notes, hidden, requirements, tradeoffs, updated_at)
VALUES ('%s', %d, 'T', 'c', 'p', 'n', 0, '[]', '[]', '2026-01-01T00:00:00Z');`

func writeSeed(t *testing.T, body string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "seed.sql")
	if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestSeedRequiredMissingFails(t *testing.T) {
	st := newStore(t, false)
	ran, err := content.SeedFromSQL(context.Background(), st, filepath.Join(t.TempDir(), "nope.sql"), true)
	if ran || !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("%v %v", ran, err)
	}
}

func TestSeedBadScriptRollsBack(t *testing.T) {
	st := newStore(t, false)
	ctx := context.Background()
	bad := fmt.Sprintf(seedInsert, "q60-a", 60) + "\nINSERT INTO no_such_table VALUES (1);"
	ran, err := content.SeedFromSQL(ctx, st, writeSeed(t, bad), false)
	if ran || err == nil {
		t.Fatalf("%v %v", ran, err)
	}
	if empty, _ := st.IsEmpty(ctx); !empty {
		t.Fatal("partial seed left rows behind")
	}
}

func TestSeedMultiStatement(t *testing.T) {
	st := newStore(t, false)
	ctx := context.Background()
	two := fmt.Sprintf(seedInsert, "q61-a", 61) + "\n" + fmt.Sprintf(seedInsert, "q62-b", 62) + "\n"
	ran, err := content.SeedFromSQL(ctx, st, writeSeed(t, two), false)
	if err != nil || !ran {
		t.Fatalf("%v %v", ran, err)
	}
	idx, _ := st.ListIndex(ctx, true, "")
	if len(idx) != 2 {
		t.Fatalf("want 2 rows, got %d", len(idx))
	}
}

func TestSeedRejectsOwnTransaction(t *testing.T) {
	st := newStore(t, false)
	ctx := context.Background()
	for _, wrap := range []string{"BEGIN;\n%s\nCOMMIT;", "begin transaction;\n%s", "%s\ncommit;"} {
		body := fmt.Sprintf(wrap, fmt.Sprintf(seedInsert, "q63-a", 63))
		ran, err := content.SeedFromSQL(ctx, st, writeSeed(t, body), false)
		if ran || err == nil || !strings.Contains(err.Error(), "transaction") {
			t.Errorf("%q: %v %v", wrap, ran, err)
		}
	}
	if empty, _ := st.IsEmpty(ctx); !empty {
		t.Fatal("rows leaked")
	}
}

func TestSecurityHeadersAndAuthParsing(t *testing.T) {
	h, st := setup(t)
	for _, p := range []string{"/api/health", "/api/questions", "/api/highlight.css", "/api/questions/q99-nope", "/api/nothing"} {
		if r := do(h, "GET", p, nil, nil); r.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Errorf("%s: missing nosniff", p)
		}
	}
	if r := do(h, "PUT", "/api/admin/questions/q01-url-shortener", nil, nil); r.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Error("admin: missing nosniff")
	}
	body := putBody(t, st, "q01-url-shortener", nil)
	for _, a := range []string{"bearer " + token, "BEARER   " + token, "Bearer  " + token} {
		hdr := map[string]string{"Authorization": a, "Content-Type": "application/json"}
		if r := do(h, "PUT", "/api/admin/questions/q01-url-shortener", body, hdr); r.Code != 200 {
			t.Errorf("%q: %d", a, r.Code)
		}
	}
	for _, a := range []string{"Basic " + token, "Bearer", "Bearer " + token + " x", "Bearer" + token, "Token " + token} {
		hdr := map[string]string{"Authorization": a, "Content-Type": "application/json"}
		if r := do(h, "PUT", "/api/admin/questions/q01-url-shortener", body, hdr); r.Code != 401 {
			t.Errorf("%q: %d", a, r.Code)
		}
	}
}

func TestPutTrailingDataRejected(t *testing.T) {
	h, st := setup(t)
	body := append(putBody(t, st, "q01-url-shortener", nil), []byte(` {"x":1}`)...)
	if r := do(h, "PUT", "/api/admin/questions/q01-url-shortener", body, adminHdr()); r.Code != 400 {
		t.Fatalf("%d", r.Code)
	}
}

func TestETagWildcardAndHead(t *testing.T) {
	h, _ := setup(t)
	p := "/api/questions/q01-url-shortener"
	if r := do(h, "GET", p, nil, map[string]string{"If-None-Match": "*"}); r.Code != 304 {
		t.Errorf("*: %d", r.Code)
	}
	g := do(h, "GET", p, nil, nil)
	hd := do(h, "HEAD", p, nil, nil)
	if hd.Code != 200 || hd.Body.Len() != 0 || hd.Header().Get("ETag") != g.Header().Get("ETag") {
		t.Errorf("head: %d len=%d", hd.Code, hd.Body.Len())
	}
	if r := do(h, "HEAD", p, nil, map[string]string{"If-None-Match": g.Header().Get("ETag")}); r.Code != 304 {
		t.Errorf("head inm: %d", r.Code)
	}
}

func TestNoCredentialedCORS(t *testing.T) {
	h, _ := setup(t)
	pre := map[string]string{"Origin": origin, "Access-Control-Request-Method": "PUT"}
	for _, r := range []*httptest.ResponseRecorder{
		do(h, "GET", "/api/health", nil, map[string]string{"Origin": origin}),
		do(h, "OPTIONS", "/api/admin/questions/q01-x", nil, pre),
	} {
		if _, ok := r.Header()["Access-Control-Allow-Credentials"]; ok {
			t.Error("Allow-Credentials must not be set")
		}
	}
}

func TestHiddenReadableByID(t *testing.T) {
	h, _ := setup(t)
	if r := do(h, "GET", "/api/questions/q00-sample", nil, nil); r.Code != 200 {
		t.Errorf("%d", r.Code)
	}
}

func goldenConcepts(t *testing.T, includeHidden bool) []any {
	t.Helper()
	out := []any{}
	for _, w := range golden(t, "problems.json") {
		p := w.(map[string]any)
		if !includeHidden && p["id"] == "q00-sample" {
			continue
		}
		for _, c := range p["concepts"].([]any) {
			row := map[string]any{"problemId": p["id"], "problemTitle": p["title"], "problemN": p["n"]}
			for k, v := range c.(map[string]any) {
				row[k] = v
			}
			out = append(out, row)
		}
	}
	return out
}

func TestConceptsMatchGolden(t *testing.T) {
	h, _ := setup(t)
	for _, c := range []struct {
		path   string
		hidden bool
	}{{"/api/concepts", false}, {"/api/concepts?hidden=1", true}} {
		r := do(h, "GET", c.path, nil, nil)
		if r.Code != 200 {
			t.Fatalf("%s: %d", c.path, r.Code)
		}
		got := decode(t, r.Body.Bytes()).([]any)
		want := goldenConcepts(t, c.hidden)
		if len(want) == 0 || len(got) != len(want) {
			t.Fatalf("%s: got %d want %d", c.path, len(got), len(want))
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%s differs from golden concepts", c.path)
		}
	}
	pub, all := goldenConcepts(t, false), goldenConcepts(t, true)
	if len(all) == len(pub) {
		t.Log("note: hidden question has no concepts; exclusion is not observable on real content")
	}
}

func TestConceptsHiddenExcludedByDefault(t *testing.T) {
	st := newStore(t, false)
	ctx := context.Background()
	mk := func(id string, n int, hidden bool) store.Question {
		return store.Question{ID: id, N: n, Title: id, Category: "c", Hidden: hidden,
			Concepts: []store.Concept{{ID: "b", Title: "B", Question: "q", Notes: "n", Reference: "r"}, {ID: "a", Title: "A", Question: "q", Notes: "n", Reference: "r", ReadFirst: "/x"}}}
	}
	for _, q := range []store.Question{mk("q02-two", 2, false), mk("q00-hid", 0, true), mk("q01-one", 1, false)} {
		if err := st.PutQuestion(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	h := api(st, Config{})
	var ids []string
	for _, x := range decode(t, do(h, "GET", "/api/concepts", nil, nil).Body.Bytes()).([]any) {
		m := x.(map[string]any)
		ids = append(ids, m["problemId"].(string)+"/"+m["id"].(string))
	}
	if want := "q01-one/b q01-one/a q02-two/b q02-two/a"; strings.Join(ids, " ") != want {
		t.Errorf("got %v want %s", ids, want)
	}
	if n := len(decode(t, do(h, "GET", "/api/concepts?hidden=1", nil, nil).Body.Bytes()).([]any)); n != 6 {
		t.Errorf("hidden=1: %d", n)
	}
}

func TestConceptsHeaders(t *testing.T) {
	h, _ := setup(t)
	r := do(h, "GET", "/api/concepts", nil, map[string]string{"Origin": origin})
	tag := r.Header().Get("ETag")
	if r.Code != 200 || !strings.HasPrefix(tag, `"`) || r.Header().Get("Cache-Control") != "public, max-age=60" ||
		r.Header().Get("Access-Control-Allow-Origin") != origin || r.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("%d %v", r.Code, r.Header())
	}
	if r2 := do(h, "GET", "/api/concepts", nil, map[string]string{"If-None-Match": tag}); r2.Code != 304 || r2.Body.Len() != 0 {
		t.Errorf("want 304 got %d", r2.Code)
	}
}

func TestAdminGetRequiresAuth(t *testing.T) {
	h, _ := setup(t)
	path := "/api/admin/questions/q01-url-shortener"
	for _, hdr := range []map[string]string{nil, {"Authorization": "Bearer wrong"}, {"Authorization": "Basic " + token}} {
		if r := do(h, "GET", path, nil, hdr); r.Code != 401 {
			t.Errorf("hdr %v: %d", hdr, r.Code)
		}
	}
	r := do(h, "GET", path, nil, adminHdr())
	if r.Code != 200 || r.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%d cc=%q", r.Code, r.Header().Get("Cache-Control"))
	}
	m := decode(t, r.Body.Bytes()).(map[string]any)
	for _, k := range []string{"id", "n", "title", "category", "playbookSection", "requirements", "notes", "tradeoffs", "concepts", "thinkItThrough", "snippets", "javaFiles"} {
		if _, ok := m[k]; !ok {
			t.Errorf("missing key %s", k)
		}
	}
	if jf := m["javaFiles"].([]any); len(jf) == 0 || jf[0].(map[string]any)["source"] == "" {
		t.Error("javaFiles empty")
	}
	if sn := m["snippets"].([]any)[0].(map[string]any); sn["code"] != nil || sn["html"] != nil {
		t.Errorf("snippets must be refs only: %v", sn)
	}
}

func TestAdminGetNotFoundAndDisabled(t *testing.T) {
	h, _ := setup(t)
	if r := do(h, "GET", "/api/admin/questions/q99-nope", nil, adminHdr()); r.Code != 404 {
		t.Errorf("unknown: %d", r.Code)
	}
	if r := do(h, "GET", "/api/admin/questions/BAD", nil, adminHdr()); r.Code != 400 {
		t.Errorf("bad id: %d", r.Code)
	}
	h2 := api(newStore(t, true), Config{})
	if r := do(h2, "GET", "/api/admin/questions/q01-url-shortener", nil, adminHdr()); r.Code != 404 {
		t.Errorf("disabled: %d", r.Code)
	}
}

// GET admin -> PUT admin must leave every stored question identical, including
// think-prompt order and the raw design blob.
func TestAdminGetPutRoundTrip(t *testing.T) {
	h, st := setup(t)
	idx, err := st.ListIndex(context.Background(), true, "")
	if err != nil || len(idx) == 0 {
		t.Fatal(err)
	}
	sawDesign := false
	for _, e := range idx {
		before, err := st.GetQuestion(context.Background(), e.ID)
		if err != nil {
			t.Fatal(err)
		}
		sawDesign = sawDesign || len(before.Design) > 0
		publicBefore := do(h, "GET", "/api/questions/"+e.ID, nil, nil).Body.String()
		g := do(h, "GET", "/api/admin/questions/"+e.ID, nil, adminHdr())
		if g.Code != 200 {
			t.Fatalf("%s get %d", e.ID, g.Code)
		}
		if p := do(h, "PUT", "/api/admin/questions/"+e.ID, g.Body.Bytes(), adminHdr()); p.Code != 200 {
			t.Fatalf("%s put %d %s", e.ID, p.Code, p.Body)
		}
		after, err := st.GetQuestion(context.Background(), e.ID)
		if err != nil {
			t.Fatal(err)
		}
		before.UpdatedAt, after.UpdatedAt = time.Time{}, time.Time{} // PUT legitimately bumps it
		if !reflect.DeepEqual(compactRaw(before), compactRaw(after)) {
			bj, _ := json.Marshal(before)
			aj, _ := json.Marshal(after)
			i := 0
			for i < len(bj) && i < len(aj) && bj[i] == aj[i] {
				i++
			}
			t.Errorf("%s: stored question changed by GET->PUT at %d\nbefore ...%s\nafter  ...%s", e.ID, i, bj[max(0, i-60):min(len(bj), i+60)], aj[max(0, i-60):min(len(aj), i+60)])
		}
		if publicAfter := do(h, "GET", "/api/questions/"+e.ID, nil, nil).Body.String(); publicAfter != publicBefore {
			t.Errorf("%s: public JSON changed", e.ID)
		}
		if again := do(h, "GET", "/api/admin/questions/"+e.ID, nil, adminHdr()); again.Body.String() != g.Body.String() {
			t.Errorf("%s: admin GET not stable", e.ID)
		}
	}
	if !sawDesign {
		t.Error("no seed question had a design blob; round trip not exercised")
	}
}

// compactRaw strips insignificant whitespace from the raw JSON blobs: the
// editable JSON is indented, so stored bytes may differ in whitespace only.
// Key order, values and prompt order are still compared exactly.
func compactRaw(q store.Question) store.Question {
	c := func(r json.RawMessage) json.RawMessage {
		var b bytes.Buffer
		if len(r) == 0 || json.Compact(&b, r) != nil {
			return r
		}
		return b.Bytes()
	}
	q.Requirements, q.Tradeoffs, q.Design = c(q.Requirements), c(q.Tradeoffs), c(q.Design)
	q.Think = append([]store.ThinkPrompt(nil), q.Think...)
	for i := range q.Think {
		q.Think[i].Hints = c(q.Think[i].Hints)
	}
	return q
}
