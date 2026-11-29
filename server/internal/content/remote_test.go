package content

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"archetype/server/internal/store"
)

const testToken = "tok-SECRET-123"

// fakeAdmin is a minimal stand-in for the admin API backed by one question.
type fakeAdmin struct {
	mu      sync.Mutex
	srv     *httptest.Server
	getBody []byte
	putBody []byte
	putCode int
	putResp string
	auths   []string
}

func newFakeAdmin(t *testing.T, q store.Question) *fakeAdmin {
	t.Helper()
	f := &fakeAdmin{putCode: 200, putResp: `{"ok":true}`}
	b, err := EditableJSON(q)
	if err != nil {
		t.Fatal(err)
	}
	f.getBody = b
	f.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		f.auths = append(f.auths, r.Header.Get("Authorization"))
		if r.Header.Get("Authorization") != "Bearer "+testToken {
			w.WriteHeader(401)
			io.WriteString(w, `{"error":"unauthorized"}`)
			return
		}
		if r.URL.Path != "/api/admin/questions/"+q.ID {
			w.WriteHeader(404)
			io.WriteString(w, `{"error":"not found"}`)
			return
		}
		switch r.Method {
		case "GET":
			w.Header().Set("Content-Type", "application/json")
			w.Write(f.getBody)
		case "PUT":
			f.putBody, _ = io.ReadAll(r.Body)
			if r.Header.Get("Content-Type") != "application/json" {
				w.WriteHeader(415)
				return
			}
			w.WriteHeader(f.putCode)
			io.WriteString(w, f.putResp)
		}
	}))
	t.Cleanup(f.srv.Close)
	return f
}

func seedQuestion(t *testing.T, id string) store.Question {
	t.Helper()
	db := importedDB(t)
	st, err := store.Open(db)
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	q, err := st.GetQuestion(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	return q
}

func noLeak(t *testing.T, what string, texts ...string) {
	t.Helper()
	for _, s := range texts {
		if strings.Contains(s, testToken) {
			t.Fatalf("token leaked in %s: %q", what, s)
		}
	}
}

func TestRemotePullMatchesLocalPull(t *testing.T) {
	q := seedQuestion(t, "q01-url-shortener")
	f := newFakeAdmin(t, q)
	t.Setenv("ADMIN_TOKEN", testToken)
	remoteDir, localDir := t.TempDir(), t.TempDir()
	// flags in any position
	out := mustCLI(t, "pull", "--remote", f.srv.URL, q.ID, remoteDir)
	noLeak(t, "output", out)
	if _, err := PullQuestion(q, localDir, false); err != nil {
		t.Fatal(err)
	}
	a, b := readTreeAll(t, filepath.Join(remoteDir, q.ID)), readTreeAll(t, filepath.Join(localDir, q.ID))
	if len(a) < 2 {
		t.Fatalf("too few files %v", a)
	}
	for k, v := range b {
		if a[k] != v {
			t.Errorf("%s differs between remote and local pull", k)
		}
	}
	if len(a) != len(b) {
		t.Errorf("file sets differ: %d vs %d", len(a), len(b))
	}
	// exists without --force, then replaced with it, flag after positionals
	if _, err := runCLI(t, "pull", "--remote="+f.srv.URL, q.ID, remoteDir); err == nil || !strings.Contains(err.Error(), "--force") {
		t.Fatalf("expected exists error: %v", err)
	}
	mustCLI(t, "pull", q.ID, remoteDir, "--force", "--remote", f.srv.URL)
}

func readTreeAll(t *testing.T, root string) map[string]string {
	t.Helper()
	m := map[string]string{}
	filepath.Walk(root, func(p string, fi os.FileInfo, err error) error {
		if err == nil && !fi.IsDir() {
			b, _ := os.ReadFile(p)
			rel, _ := filepath.Rel(root, p)
			m[rel] = string(b)
		}
		return nil
	})
	return m
}

func TestRemoteURLFromEnv(t *testing.T) {
	q := seedQuestion(t, "q01-url-shortener")
	f := newFakeAdmin(t, q)
	t.Setenv("ADMIN_TOKEN", testToken)
	t.Setenv("ARCHETYPE_URL", f.srv.URL+"/") // trailing slash tolerated
	dir := t.TempDir()
	mustCLI(t, "pull", "--remote", q.ID, dir)
	mustCLI(t, "push", "--remote", filepath.Join(dir, q.ID))
	if f.putBody == nil {
		t.Fatal("no PUT sent")
	}
}

func TestRemotePushSendsEditableBody(t *testing.T) {
	q := seedQuestion(t, "q01-url-shortener")
	f := newFakeAdmin(t, q)
	t.Setenv("ADMIN_TOKEN", testToken)
	dir := t.TempDir()
	mustCLI(t, "pull", "--remote", f.srv.URL, q.ID, dir)
	out := mustCLI(t, "push", filepath.Join(dir, q.ID), "--remote", f.srv.URL)
	noLeak(t, "output", out)
	if !strings.Contains(out, "pushed "+q.ID) {
		t.Fatal(out)
	}
	if !bytes.Equal(f.putBody, f.getBody) {
		t.Errorf("PUT body differs from admin GET body of the same question\nput %d bytes, get %d bytes", len(f.putBody), len(f.getBody))
	}
	var m map[string]any
	if err := json.Unmarshal(f.putBody, &m); err != nil || m["javaFiles"] == nil {
		t.Fatalf("body %v %v", err, m)
	}
}

func TestRemotePushShowsServerErrorsAndTokenNeverLeaks(t *testing.T) {
	q := seedQuestion(t, "q01-url-shortener")
	f := newFakeAdmin(t, q)
	f.putCode, f.putResp = 400, `{"errors":["snippets[0] is too short","design: bad relation"]}`
	t.Setenv("ADMIN_TOKEN", testToken)
	dir := t.TempDir()
	mustCLI(t, "pull", "--remote", f.srv.URL, q.ID, dir)
	out, err := runCLI(t, "push", "--remote", f.srv.URL, filepath.Join(dir, q.ID))
	if err == nil {
		t.Fatal("expected failure")
	}
	for _, want := range []string{"snippets[0] is too short", "design: bad relation"} {
		if !strings.Contains(out, want) {
			t.Errorf("missing %q in %q", want, out)
		}
	}
	noLeak(t, "output/err", out, err.Error())
}

func TestRemoteAuthAndEnvErrors(t *testing.T) {
	q := seedQuestion(t, "q01-url-shortener")
	f := newFakeAdmin(t, q)
	dir := t.TempDir()

	t.Setenv("ADMIN_TOKEN", "")
	if _, err := runCLI(t, "pull", "--remote", f.srv.URL, q.ID, dir); err == nil || !strings.Contains(err.Error(), "ADMIN_TOKEN") {
		t.Fatalf("missing token: %v", err)
	}
	if len(f.auths) != 0 {
		t.Error("request sent without token")
	}
	t.Setenv("ADMIN_TOKEN", "wrong-token-value")
	out, err := runCLI(t, "pull", "--remote", f.srv.URL, q.ID, dir)
	if err == nil || !strings.Contains(err.Error(), "401") {
		t.Fatalf("wrong token: %v", err)
	}
	noLeak(t, "x", out, err.Error())
	if strings.Contains(err.Error(), "wrong-token-value") || strings.Contains(out, "wrong-token-value") {
		t.Error("wrong token echoed")
	}
	t.Setenv("ADMIN_TOKEN", testToken)
	if _, err := runCLI(t, "pull", "--remote", f.srv.URL, "q99-nope", dir); err == nil || !strings.Contains(err.Error(), "404") {
		t.Fatalf("unknown id: %v", err)
	}
	t.Setenv("ARCHETYPE_URL", "")
	if _, err := runCLI(t, "pull", "--remote", q.ID, dir); err == nil || !strings.Contains(err.Error(), "ARCHETYPE_URL") {
		t.Fatalf("no url: %v", err)
	}
}

func TestRemoteRefusesPlainHTTPToNonLoopbackAndRedirects(t *testing.T) {
	t.Setenv("ADMIN_TOKEN", testToken)
	_, err := runCLI(t, "pull", "--remote", "http://example.com", "q01-url-shortener", t.TempDir())
	if err == nil || !strings.Contains(err.Error(), "plain http") {
		t.Fatalf("plain http: %v", err)
	}
	noLeak(t, "err", err.Error())
	for _, bad := range []string{"ftp://x", "https://"} {
		if _, err := newRemoteClientT(bad); err == nil {
			t.Errorf("%q accepted", bad)
		}
	}
	// a redirect must not be followed (the token would travel to the target)
	var hit bool
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hit = true }))
	defer target.Close()
	redir := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL+"/x", http.StatusFound)
	}))
	defer redir.Close()
	out, err := runCLI(t, "pull", "--remote", redir.URL, "q01-url-shortener", t.TempDir())
	if err == nil || hit {
		t.Fatalf("redirect followed or accepted: hit=%v err=%v", hit, err)
	}
	noLeak(t, "out", out, err.Error())
}

func newRemoteClientT(u string) (*remoteClient, error) { return newRemoteClient(u) }

func TestRemoteClientHasTimeout(t *testing.T) {
	t.Setenv("ADMIN_TOKEN", testToken)
	c, err := newRemoteClient("http://127.0.0.1:1")
	if err != nil {
		t.Fatal(err)
	}
	if c.hc.Timeout != 30*time.Second {
		t.Errorf("timeout %v", c.hc.Timeout)
	}
	if _, err := newRemoteClient("http://[::1]:8080"); err != nil {
		t.Errorf("ipv6 loopback: %v", err)
	}
	if _, err := newRemoteClient("http://localhost:8080"); err != nil {
		t.Errorf("localhost: %v", err)
	}
}

func TestRemotePushValidatesLocallyFirst(t *testing.T) {
	q := seedQuestion(t, "q01-url-shortener")
	f := newFakeAdmin(t, q)
	t.Setenv("ADMIN_TOKEN", testToken)
	dir := t.TempDir()
	mustCLI(t, "pull", "--remote", f.srv.URL, q.ID, dir)
	meta := filepath.Join(dir, q.ID, "meta.json")
	b, _ := os.ReadFile(meta)
	os.WriteFile(meta, bytes.Replace(b, []byte(`"title"`), []byte(`"titel"`), 1), 0o644)
	before := len(f.auths)
	out, err := runCLI(t, "push", "--remote", f.srv.URL, filepath.Join(dir, q.ID))
	if err == nil || !strings.Contains(out, "INVALID") {
		t.Fatalf("expected local rejection: %v %s", err, out)
	}
	if len(f.auths) != before {
		t.Error("invalid folder was sent to the server")
	}
}

func TestCheckFolder(t *testing.T) {
	needJDK(t)
	root := t.TempDir()
	// a freshly scaffolded folder fails (placeholder + invalid meta)
	mustCLI(t, "new", "5", "demo thing", root)
	out, err := runCLI(t, "check", filepath.Join(root, "q05-demo-thing"))
	if err == nil || !strings.Contains(out, "FAIL") {
		t.Fatalf("scaffold passed check: %v %s", err, out)
	}
	// a real, passing folder (pulled from the seed) passes with javac + Demo
	q := seedQuestion(t, "q01-url-shortener")
	if _, err := PullQuestion(q, root, false); err != nil {
		t.Fatal(err)
	}
	out = mustCLI(t, "check", filepath.Join(root, q.ID))
	if !strings.Contains(out, "PASS "+q.ID) {
		t.Fatal(out)
	}
	// break the Java: javac must fail it, nonzero exit
	demo := filepath.Join(root, q.ID, "src", "Demo.java")
	src, _ := os.ReadFile(demo)
	os.WriteFile(demo, append(src, []byte("\nthis is not java;\n")...), 0o644)
	out, err = runCLI(t, "check", filepath.Join(root, q.ID))
	if err == nil || !strings.Contains(out, "FAIL "+q.ID) {
		t.Fatalf("broken java passed: %v %s", err, out)
	}
	if _, err := runCLI(t, "check", filepath.Join(root, "missing")); err == nil {
		t.Error("missing dir accepted")
	}
	if _, err := runCLI(t, "check"); err == nil {
		t.Error("usage not enforced")
	}
}
