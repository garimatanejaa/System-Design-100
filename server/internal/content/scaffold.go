package content

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// scaffoldPlaceholderMarker is carried by a freshly scaffolded Demo.java. The
// verifier rejects it, so an unedited scaffold can never pass verification.
const scaffoldPlaceholderMarker = "FIXME"

// scaffoldDemoTemplate is the Demo.java skeleton; %[1]s is the package and
// %[2]s the placeholder marker.
const scaffoldDemoTemplate = `package %[1]s;

public class Demo {
    public static void main(String[] args) {
        // %[2]s: replace this scaffold with the real solution and runnable assertions.
        // Delete this comment once done; verification rejects the marker on purpose.
        System.out.println("OK");
    }
}
`

var nonSlugRe = regexp.MustCompile(`[^a-z0-9]+`)

// Slugify lowercases raw and collapses everything outside [a-z0-9] into single dashes.
func Slugify(raw string) string {
	return strings.Trim(nonSlugRe.ReplaceAllString(strings.ToLower(raw), "-"), "-")
}

// Scaffold creates <dir>/qNN-slug/{meta.json,src/Demo.java} and returns the new
// folder. The folder is refused if it already exists.
func Scaffold(n int, slugRaw, dir string) (string, error) {
	if n < 0 || n > 999 {
		return "", fmt.Errorf("question number must be an integer 0-999, got %d", n)
	}
	slug := Slugify(slugRaw)
	if slug == "" {
		return "", fmt.Errorf("slug %q has no usable characters", slugRaw)
	}
	nn := fmt.Sprintf("%02d", n)
	id := "q" + nn + "-" + slug
	if !idRe.MatchString(id) {
		return "", fmt.Errorf("invalid question id %q", id)
	}
	root, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	qdir := filepath.Join(root, id)
	if _, err := os.Lstat(qdir); err == nil {
		return "", fmt.Errorf("%s already exists; refusing to overwrite", qdir)
	}
	if err := os.MkdirAll(filepath.Join(qdir, "src"), 0o755); err != nil {
		return "", err
	}
	demo := fmt.Sprintf(scaffoldDemoTemplate, "archetype.q"+nn, scaffoldPlaceholderMarker)
	if err := os.WriteFile(filepath.Join(qdir, "src", "Demo.java"), []byte(demo), 0o644); err != nil {
		return "", err
	}
	meta, err := scaffoldMeta(id, n)
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(qdir, "meta.json"), meta, 0o644); err != nil {
		return "", err
	}
	return qdir, nil
}

func scaffoldMeta(id string, n int) ([]byte, error) {
	concepts := []map[string]string{}
	for i := 1; i <= 4; i++ {
		concepts = append(concepts, map[string]string{
			"id": fmt.Sprintf("placeholder-concept-%d", i), "title": fmt.Sprintf("Placeholder concept %d", i),
			"question": "Placeholder question?", "notes": "Placeholder notes.", "reference": "Placeholder reference.",
		})
	}
	meta := metaOut{
		ID: id, N: n, Title: "Placeholder title", Category: "Placeholder category", PlaybookSection: "Placeholder section",
		Requirements: json.RawMessage(`["Placeholder requirement"]`), Notes: "Placeholder notes.",
		Tradeoffs:      json.RawMessage(`["Placeholder tradeoff"]`),
		Concepts:       concepts,
		ThinkItThrough: json.RawMessage(`{"Placeholder prompt?":["Placeholder hint"]}`),
		Snippets:       []snippetRef{{ID: "demo-main", File: "Demo.java", StartLine: 1, EndLine: 9, Label: "Demo main"}},
	}
	return marshalMeta(meta)
}
