package highlight

import (
	"html"
	"regexp"
	"strings"
	"testing"
)

const sample = "List<String> xs = new ArrayList<>();\nif (a < b && c > d) {\n\tString s = \"it's \\\"q\\\"\" + 'x';\n}"

var tagRe = regexp.MustCompile(`<[^>]*>`)

func textOf(h string) string {
	h = strings.TrimPrefix(h, `<pre class="hl"><code>`)
	h = strings.TrimSuffix(h, `</code></pre>`)
	return html.UnescapeString(tagRe.ReplaceAllString(h, ""))
}

func TestRoundTrip(t *testing.T) {
	for _, code := range []string{sample, sample + "\n", "\tx\t", ""} {
		h, err := Java(code)
		if err != nil {
			t.Fatal(err)
		}
		if got := textOf(h); got != code {
			t.Errorf("round trip mismatch:\n got %q\nwant %q", got, code)
		}
	}
}

func TestSpansAndWrapper(t *testing.T) {
	h, _ := Java(sample)
	if !strings.Contains(h, "<span class=") || !strings.HasPrefix(h, `<pre class="hl"><code>`) || !strings.HasSuffix(h, "</code></pre>") {
		t.Errorf("bad markup: %s", h)
	}
	if strings.Contains(h, "style=") {
		t.Error("inline style present")
	}
}

func TestCSS(t *testing.T) {
	css := CSS()
	if css != CSS() {
		t.Fatal("not deterministic")
	}
	for _, s := range []string{`[data-theme="latte"] .hl .k{`, `[data-theme="mocha"] .hl .k{`, ".hl{"} {
		if !strings.Contains(css, s) {
			t.Errorf("missing %q", s)
		}
	}
	h, _ := Java(sample)
	for _, m := range regexp.MustCompile(`class="([a-zA-Z0-9 ]+)"`).FindAllStringSubmatch(h, -1) {
		for _, c := range strings.Fields(m[1]) {
			if c == "hl" {
				continue
			}
			for _, th := range []string{"latte", "mocha"} {
				if !strings.Contains(css, `[data-theme="`+th+`"] .hl .`+c+"{") {
					t.Errorf("no %s rule for class %s", th, c)
				}
			}
		}
	}
}
