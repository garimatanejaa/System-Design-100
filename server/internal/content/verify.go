package content

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"archetype/server/internal/store"
)

// idRe is the shape of a question id (and of its authoring folder name).
var idRe = regexp.MustCompile(`^q(\d{2,3})-[a-z0-9-]+$`)

// Forbidden markers: an unfinished scaffold or stub must never pass verification.
// Ported from scripts/verify-content.ts (FORBIDDEN).
var forbiddenMarkers = []*regexp.Regexp{
	regexp.MustCompile(`\bTODO\b`),
	regexp.MustCompile(`\bFIXME\b`),
	regexp.MustCompile(`UnsupportedOperationException\(\s*"not implemented"`),
}

// forbiddenMarkerSource are the printable sources of forbiddenMarkers, in the
// same form the TypeScript verifier reported them (RegExp.source).
var forbiddenMarkerSource = []string{`\bTODO\b`, `\bFIXME\b`, `UnsupportedOperationException\(\s*"not implemented"`}

// Timeouts and the output cap are variables so tests can shrink them.
var (
	javacTimeout   = 60 * time.Second
	javaTimeout    = 30 * time.Second
	maxCapturedOut = 64 << 10
)

// limitedBuffer keeps the first max bytes written and discards the rest, so a
// chatty Demo cannot exhaust memory.
type limitedBuffer struct {
	buf       bytes.Buffer
	max       int
	truncated bool
}

func (l *limitedBuffer) Write(p []byte) (int, error) {
	if room := l.max - l.buf.Len(); room > 0 {
		if len(p) <= room {
			l.buf.Write(p)
		} else {
			l.buf.Write(p[:room])
			l.truncated = true
		}
	} else if len(p) > 0 {
		l.truncated = true
	}
	return len(p), nil
}

func (l *limitedBuffer) Bytes() []byte {
	if l.truncated {
		return append(append([]byte(nil), l.buf.Bytes()...), []byte("\n... output truncated ...")...)
	}
	return l.buf.Bytes()
}

// childEnv is the parent environment minus JVM option injection variables.
func childEnv() []string {
	var env []string
	for _, kv := range os.Environ() {
		if strings.HasPrefix(kv, "JAVA_TOOL_OPTIONS=") || strings.HasPrefix(kv, "_JAVA_OPTIONS=") || strings.HasPrefix(kv, "JDK_JAVA_OPTIONS=") {
			continue
		}
		env = append(env, kv)
	}
	return env
}

// plainJavaName reports whether name is a bare *.java file name (no directories,
// no traversal), so it is safe to write below a temp directory.
func plainJavaName(name string) bool {
	if name == "" || name == "." || name == ".." || !strings.HasSuffix(name, ".java") {
		return false
	}
	return !strings.ContainsAny(name, "/\\\x00") && filepath.Base(name) == name
}

// SourceHash is the hex sha256 over the question's Java sources (path-sorted).
func SourceHash(q store.Question) string {
	files := append([]store.JavaFile(nil), q.JavaFiles...)
	sort.Slice(files, func(i, j int) bool { return files[i].Path < files[j].Path })
	h := sha256.New()
	for _, f := range files {
		h.Write([]byte(f.Path))
		h.Write([]byte{0})
		h.Write([]byte(f.Source))
		h.Write([]byte{0})
	}
	return hex.EncodeToString(h.Sum(nil))
}

func cmdErrText(err error, stdout, stderr []byte) string {
	if s := strings.TrimSpace(string(stderr)); s != "" {
		return s
	}
	if s := strings.TrimSpace(string(stdout)); s != "" {
		return s
	}
	return err.Error()
}

// runTool runs name with args in dir; on failure it returns the printable error text.
func runTool(timeout time.Duration, dir, name string, args ...string) (string, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir = dir
	cmd.WaitDelay = 2 * time.Second
	cmd.Env = childEnv()
	killProcessGroup(cmd)
	so, se := &limitedBuffer{max: maxCapturedOut}, &limitedBuffer{max: maxCapturedOut}
	cmd.Stdout, cmd.Stderr = so, se
	if err := cmd.Run(); err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return fmt.Sprintf("timed out after %s\n%s", timeout, cmdErrText(err, so.Bytes(), se.Bytes())), false
		}
		return cmdErrText(err, so.Bytes(), se.Bytes()), false
	}
	return "", true
}

// VerifyQuestion ports scripts/verify-content.ts: forbidden-marker scan, javac,
// running Demo with assertions on, then meta and design validation.
func VerifyQuestion(q store.Question) (ok bool, errs []string) {
	fail := func() (bool, []string) { return len(errs) == 0, errs }

	m := idRe.FindStringSubmatch(q.ID)
	if m == nil {
		errs = append(errs, fmt.Sprintf("id must look like qNN-slug: %s", q.ID))
		return fail()
	}
	pkg := "archetype.q" + m[1]

	if len(q.JavaFiles) == 0 {
		errs = append(errs, "no Java files")
		return fail()
	}
	files := append([]store.JavaFile(nil), q.JavaFiles...)
	sort.Slice(files, func(i, j int) bool { return files[i].Path < files[j].Path })
	for _, f := range files {
		if !plainJavaName(f.Path) {
			errs = append(errs, fmt.Sprintf("invalid java file name %q (must be a plain *.java name)", f.Path))
		}
	}
	if len(errs) > 0 {
		return fail()
	}

	for _, f := range files {
		for i, line := range strings.Split(f.Source, "\n") {
			for k, re := range forbiddenMarkers {
				if re.MatchString(line) {
					errs = append(errs, fmt.Sprintf("%s:%d: forbidden marker %s (TODO/FIXME/not-implemented)", f.Path, i+1, forbiddenMarkerSource[k]))
				}
			}
		}
	}
	if len(errs) > 0 {
		return fail()
	}

	for _, tool := range []string{"javac", "java"} {
		if _, err := exec.LookPath(tool); err != nil {
			errs = append(errs, fmt.Sprintf("%s not found on PATH: a JDK (21+) is required to verify questions", tool))
			return fail()
		}
	}

	tmp, err := os.MkdirTemp("", "archetype-verify-")
	if err != nil {
		errs = append(errs, "temp dir: "+err.Error())
		return fail()
	}
	defer os.RemoveAll(tmp)
	srcDir := filepath.Join(tmp, "src")
	outDir := filepath.Join(tmp, "out")
	if err := os.MkdirAll(srcDir, 0o755); err != nil {
		errs = append(errs, "temp dir: "+err.Error())
		return fail()
	}
	args := []string{"-d", outDir}
	for _, f := range files {
		if err := os.WriteFile(filepath.Join(srcDir, f.Path), []byte(f.Source), 0o644); err != nil {
			errs = append(errs, "write "+f.Path+": "+err.Error())
			return fail()
		}
		args = append(args, f.Path)
	}
	if text, ok := runTool(javacTimeout, srcDir, "javac", args...); !ok {
		errs = append(errs, "javac failed:\n"+text)
		return fail()
	}
	if text, ok := runTool(javaTimeout, tmp, "java", "-ea", "-cp", outDir, pkg+".Demo"); !ok {
		errs = append(errs, fmt.Sprintf("java %s.Demo failed:\n%s", pkg, text))
	}
	if len(errs) == 0 {
		errs = append(errs, checkMeta(q, files)...)
	}
	return fail()
}

func checkMeta(q store.Question, files []store.JavaFile) []string {
	sources := map[string]string{}
	for _, f := range files {
		sources[f.Path] = f.Source
	}
	var out []string
	for _, p := range ValidateMeta(q, sources) {
		out = append(out, "meta.json: "+p)
	}
	if hasDesign(q) {
		for _, p := range ValidateDesign(q.Design, sources) {
			out = append(out, "design: "+p)
		}
	}
	return out
}
