// Package highlight renders Java source as class-based HTML using chroma.
package highlight

import (
	"strings"

	"github.com/alecthomas/chroma/v2"
	chtml "github.com/alecthomas/chroma/v2/formatters/html"
	"github.com/alecthomas/chroma/v2/lexers"
	"github.com/alecthomas/chroma/v2/styles"
)

var formatter = chtml.New(chtml.WithClasses(true), chtml.PreventSurroundingPre(true))

// Java highlights code as `<pre class="hl"><code>…</code></pre>` with token
// classes (no inline styles, no line numbers). The text content of the result
// equals code exactly.
func Java(code string) (string, error) {
	lexer := lexers.Get("java")
	it, err := lexer.Tokenise(&chroma.TokeniseOptions{State: "root", EnsureLF: false}, code)
	if err != nil {
		return "", err
	}
	toks := it.Tokens()
	// The lexer may append a newline that is not in the input; drop it.
	if !strings.HasSuffix(code, "\n") && len(toks) > 0 {
		last := &toks[len(toks)-1]
		if strings.HasSuffix(last.Value, "\n") {
			last.Value = strings.TrimSuffix(last.Value, "\n")
		}
		if last.Value == "" {
			toks = toks[:len(toks)-1]
		}
	}
	var b strings.Builder
	b.WriteString(`<pre class="hl"><code>`)
	if err := formatter.Format(&b, styles.Fallback, chroma.Literator(toks...)); err != nil {
		return "", err
	}
	b.WriteString(`</code></pre>`)
	return b.String(), nil
}
