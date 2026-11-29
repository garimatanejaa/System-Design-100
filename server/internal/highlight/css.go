package highlight

import (
	"bytes"
	"regexp"
	"sort"
	"strings"
	"sync"

	"github.com/alecthomas/chroma/v2"
	"github.com/alecthomas/chroma/v2/styles"
)

// The code surface is dark in both app themes (matching the previous Shiki
// look, where the surface used var(--code-bg)). Light-theme token colors would
// be illegible on it, so the latte scope deliberately uses the catppuccin-mocha
// token palette; mocha uses it too. Mocha text (#cdd6f4) on #14231c is ~11:1.
var themes = []struct{ name, style string }{
	{"latte", "catppuccin-mocha"},
	{"mocha", "catppuccin-mocha"},
}

const surface = `background-color:var(--code-bg,#14231c);color:#cdd6f4;padding:.75rem 1rem;border-radius:.75rem;overflow-x:auto;margin:0;`

// Layout classes chroma emits for line numbers/highlighted lines; unused here.
var skip = map[string]bool{".bg": true, ".chroma": true, ".hl": true, ".line": true, ".ln": true, ".lnt": true, ".lntd": true, ".lntable": true, ".lnlinks": true}

var (
	cssOnce sync.Once
	cssText string
	ruleRe  = regexp.MustCompile(`(?m)^/\*[^\n]*\*/ \.chroma (\.[A-Za-z0-9]+) \{ ([^}]*) \}$`)
)

// CSS returns deterministic stylesheet text: code-surface rules plus token
// class rules scoped under [data-theme="latte"] and [data-theme="mocha"].
func CSS() string {
	cssOnce.Do(func() {
		var out strings.Builder
		out.WriteString(".hl{" + surface + "}\n.hl code{font-family:inherit;background:none;padding:0;}\n")
		for _, th := range themes {
			var buf bytes.Buffer
			if err := formatter.WriteCSS(&buf, styles.Get(th.style)); err != nil {
				continue
			}
			var rules []string
			seen := map[string]bool{}
			for _, m := range ruleRe.FindAllStringSubmatch(buf.String(), -1) {
				if skip[m[1]] {
					continue
				}
				seen[m[1]] = true
				rules = append(rules, `[data-theme="`+th.name+`"] .hl `+m[1]+`{`+m[2]+"}")
			}
			// Token classes the style leaves unstyled still get a rule so every class in the markup is covered.
			var plain []string
			for _, c := range chroma.StandardTypes {
				if c != "" && !seen["."+c] && !skip["."+c] {
					plain = append(plain, c)
				}
			}
			sort.Strings(plain)
			for _, c := range plain {
				rules = append(rules, `[data-theme="`+th.name+`"] .hl .`+c+`{color:inherit}`)
			}
			out.WriteString(strings.Join(rules, "\n"))
			out.WriteString("\n")
		}
		cssText = out.String()
	})
	return cssText
}
