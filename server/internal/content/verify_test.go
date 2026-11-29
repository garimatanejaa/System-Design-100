package content

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"archetype/server/internal/store"
)

func needJDK(t *testing.T) {
	t.Helper()
	for _, b := range []string{"javac", "java"} {
		if _, err := exec.LookPath(b); err != nil {
			t.Skipf("%s not on PATH", b)
		}
	}
}

func demoSrc(body string) string {
	return "package archetype.q99;\npublic class Demo { public static void main(String[] a) { " + body + " } }\n"
}

func tmpQuestion(src string) store.Question {
	return store.Question{
		ID: "q99-tmp", N: 99, Title: "t", Category: "c", PlaybookSection: "s", Notes: "n",
		Requirements: json.RawMessage(`[]`), Tradeoffs: json.RawMessage(`[]`),
		JavaFiles: []store.JavaFile{{Path: "Demo.java", Source: src}},
		Snippets:  []store.Snippet{}, Concepts: []store.Concept{}, Think: []store.ThinkPrompt{},
	}
}

func joined(errs []string) string { return strings.Join(errs, "\n") }

func verifySample(t *testing.T) store.Question {
	t.Helper()
	q, problems := ReadQuestionDir(filepath.Join("..", "..", "testdata", "content", "q00-sample"))
	if len(problems) > 0 {
		t.Fatal(problems)
	}
	return q
}

func TestVerifyQuestion(t *testing.T) {
	needJDK(t)
	t.Run("sample passes", func(t *testing.T) {
		ok, errs := VerifyQuestion(verifySample(t))
		if !ok || len(errs) > 0 {
			t.Fatalf("ok=%v errs=%v", ok, errs)
		}
	})
	t.Run("minimal valid question passes", func(t *testing.T) {
		ok, errs := VerifyQuestion(tmpQuestion(demoSrc("assert 1 == 1;")))
		if !ok {
			t.Fatal(errs)
		}
	})
	t.Run("javac syntax error", func(t *testing.T) {
		ok, errs := VerifyQuestion(tmpQuestion("package archetype.q99; public class Demo { int x = ; }"))
		if ok || !strings.Contains(joined(errs), "javac") {
			t.Fatalf("ok=%v errs=%v", ok, errs)
		}
	})
	t.Run("demo assertion failure", func(t *testing.T) {
		ok, errs := VerifyQuestion(tmpQuestion(demoSrc(`assert 1 == 2 : "boom";`)))
		if ok || !strings.Contains(joined(errs), "boom") {
			t.Fatalf("ok=%v errs=%v", ok, errs)
		}
	})
	t.Run("forbidden markers name file:line", func(t *testing.T) {
		for marker, want := range map[string]string{"// TODO finish": "TODO", "// FIXME x": "FIXME", `throw new UnsupportedOperationException("not implemented");`: "not implemented"} {
			ok, errs := VerifyQuestion(tmpQuestion(demoSrc(marker + "\n")))
			// the marker swallows the closing braces only for comments; the scan runs before javac anyway
			if ok || !strings.Contains(joined(errs), want) || !strings.Contains(joined(errs), "Demo.java:2:") {
				t.Errorf("%s: ok=%v errs=%v", marker, ok, errs)
			}
		}
	})
	t.Run("invalid meta", func(t *testing.T) {
		q := tmpQuestion(demoSrc(""))
		q.Title = ""
		ok, errs := VerifyQuestion(q)
		if ok || !strings.Contains(joined(errs), "meta.json") {
			t.Fatalf("ok=%v errs=%v", ok, errs)
		}
		q = tmpQuestion(demoSrc(""))
		q.Snippets = []store.Snippet{{ID: "x", File: "Demo.java", Label: "l", StartLine: 1, EndLine: 40}}
		ok, errs = VerifyQuestion(q)
		if ok || !strings.Contains(joined(errs), "beyond") {
			t.Fatalf("ok=%v errs=%v", ok, errs)
		}
	})
	t.Run("design errors are prefixed", func(t *testing.T) {
		q := verifySample(t)
		var d map[string]any
		if err := json.Unmarshal(q.Design, &d); err != nil {
			t.Fatal(err)
		}
		d["patterns"].([]any)[0].(map[string]any)["where"] = "NoSuchClass"
		q.Design, _ = json.Marshal(d)
		ok, errs := VerifyQuestion(q)
		if ok || !strings.Contains(joined(errs), "design: ") || !strings.Contains(joined(errs), "NoSuchClass") {
			t.Fatalf("ok=%v errs=%v", ok, errs)
		}
	})
	t.Run("bad id, no files, unsafe names", func(t *testing.T) {
		q := tmpQuestion(demoSrc(""))
		q.ID = "bogus"
		if ok, _ := VerifyQuestion(q); ok {
			t.Error("bad id passed")
		}
		q = tmpQuestion(demoSrc(""))
		q.JavaFiles = nil
		if ok, errs := VerifyQuestion(q); ok || !strings.Contains(joined(errs), "no Java files") {
			t.Errorf("no files: %v", errs)
		}
		for _, name := range []string{"../Evil.java", "/abs/Evil.java", "a/b.java", "Evil.txt", `..\Evil.java`} {
			q = tmpQuestion(demoSrc(""))
			q.JavaFiles[0].Path = name
			if ok, errs := VerifyQuestion(q); ok || !strings.Contains(joined(errs), "invalid java file name") {
				t.Errorf("%s: %v", name, errs)
			}
		}
	})
}

func TestVerifyMissingJDK(t *testing.T) {
	t.Setenv("PATH", t.TempDir())
	ok, errs := VerifyQuestion(tmpQuestion(demoSrc("")))
	if ok || !strings.Contains(joined(errs), "javac not found on PATH") {
		t.Fatalf("ok=%v errs=%v", ok, errs)
	}
}

func TestVerifyCleansTempDir(t *testing.T) {
	needJDK(t)
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	VerifyQuestion(tmpQuestion(demoSrc("")))
	if ents, _ := os.ReadDir(tmp); len(ents) != 0 {
		t.Fatalf("temp dir not cleaned: %v", ents)
	}
}

func TestSourceHashStable(t *testing.T) {
	a := tmpQuestion("x")
	b := tmpQuestion("x")
	if SourceHash(a) != SourceHash(b) || SourceHash(a) == SourceHash(tmpQuestion("y")) {
		t.Fatal("hash not stable/sensitive")
	}
}

func TestVerifyBigOutputIsCapped(t *testing.T) {
	needJDK(t)
	// ~5 MB on stdout, then a failing assertion: the failure must still be reported, with bounded text.
	body := `StringBuilder sb = new StringBuilder(); for (int i = 0; i < 1000; i++) sb.append("0123456789"); String line = sb.toString();
		for (int i = 0; i < 500; i++) System.out.println(line);
		System.err.println("boom-err"); assert false : "late";`
	ok, errs := VerifyQuestion(tmpQuestion(demoSrc(body)))
	if ok || !strings.Contains(joined(errs), "boom-err") || len(joined(errs)) > 4*maxCapturedOut {
		t.Fatalf("ok=%v len=%d", ok, len(joined(errs)))
	}
	// big output but success passes normally
	ok, errs = VerifyQuestion(tmpQuestion(demoSrc(`String line = "x".repeat(10000); for (int i = 0; i < 500; i++) System.out.println(line);`)))
	if !ok {
		t.Fatal(errs)
	}
	// truncation marker appears when stdout alone is the only message
	ok, errs = VerifyQuestion(tmpQuestion(demoSrc(`String line = "x".repeat(10000); for (int i = 0; i < 500; i++) System.out.println(line); System.exit(3);`)))
	if ok || !strings.Contains(joined(errs), "output truncated") {
		t.Fatalf("ok=%v", ok)
	}
}

func TestVerifyTimeoutKillsProcessGroup(t *testing.T) {
	needJDK(t)
	old := javaTimeout
	javaTimeout = 3 * time.Second
	defer func() { javaTimeout = old }()
	marker := filepath.Join(t.TempDir(), "child-survived")
	// The Demo spawns a shell child that would create the marker after 6 s, then sleeps forever.
	body := `try { new ProcessBuilder("sh", "-c", "sleep 6; touch ` + marker + `").start(); Thread.sleep(600000); } catch (Exception e) { throw new RuntimeException(e); }`
	start := time.Now()
	ok, errs := VerifyQuestion(tmpQuestion(demoSrc(body)))
	if ok || !strings.Contains(joined(errs), "timed out") {
		t.Fatalf("ok=%v errs=%v", ok, errs)
	}
	if d := time.Since(start); d > 20*time.Second {
		t.Fatalf("took %s", d)
	}
	time.Sleep(4 * time.Second)
	if _, err := os.Stat(marker); err == nil {
		t.Fatal("child outlived the timeout")
	}
}
