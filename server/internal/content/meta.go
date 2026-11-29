package content

import (
	"encoding/json"
	"fmt"
	"strings"

	"archetype/server/internal/store"
)

var levels = []string{"Beginner", "Intermediate", "Advanced"}
var tracks = []string{"Infrastructure", "Communication", "Commerce", "Collaboration"}

func isStrArr(raw json.RawMessage) bool {
	if len(raw) == 0 {
		return false
	}
	var v []json.RawMessage
	if json.Unmarshal(raw, &v) != nil || v == nil {
		return false
	}
	for _, e := range v {
		var s string
		if json.Unmarshal(e, &s) != nil {
			return false
		}
	}
	return true
}

func inList(s string, list []string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// utf16Len mirrors JS String.length.
func utf16Len(s string) int {
	n := 0
	for _, r := range s {
		if r >= 0x10000 {
			n += 2
		} else {
			n++
		}
	}
	return n
}

func srcLineCount(src string) int {
	n := strings.Split(src, "\n")
	if n[len(n)-1] == "" {
		n = n[:len(n)-1]
	}
	return len(n)
}

// ValidateMeta ports validateMeta. An empty Tagline/Level/Track means absent.
// sources maps file name to source text and drives snippet file/range checks.
func ValidateMeta(m store.Question, sources map[string]string) []string {
	p := []string{}
	for _, f := range [][2]string{{"id", m.ID}, {"title", m.Title}, {"category", m.Category}, {"playbookSection", m.PlaybookSection}, {"notes", m.Notes}} {
		if f[1] == "" {
			p = append(p, f[0]+" must be a non-empty string")
		}
	}
	if m.Tagline != "" && (strings.TrimSpace(m.Tagline) == "" || utf16Len(m.Tagline) > 100) {
		p = append(p, "tagline must be a non-empty string of at most 100 characters")
	}
	if m.Level != "" && !inList(m.Level, levels) {
		p = append(p, "level must be one of "+strings.Join(levels, ", "))
	}
	if m.Track != "" && !inList(m.Track, tracks) {
		p = append(p, "track must be one of "+strings.Join(tracks, ", "))
	}
	if !isStrArr(m.Requirements) {
		p = append(p, "requirements must be an array of strings")
	}
	if !isStrArr(m.Tradeoffs) {
		p = append(p, "tradeoffs must be an array of strings")
	}

	if m.Concepts == nil {
		p = append(p, "concepts must be an array")
	} else {
		ids := map[string]bool{}
		for i, c := range m.Concepts {
			for _, f := range [][2]string{{"id", c.ID}, {"title", c.Title}, {"question", c.Question}, {"notes", c.Notes}, {"reference", c.Reference}} {
				if f[1] == "" {
					p = append(p, fmt.Sprintf("concepts[%d].%s must be a non-empty string", i, f[0]))
				}
			}
			if c.ID != "" {
				if ids[c.ID] {
					p = append(p, "duplicate concept id "+c.ID)
				}
				ids[c.ID] = true
			}
		}
	}

	for i, t := range m.Think {
		if t.Prompt == "" {
			p = append(p, fmt.Sprintf("thinkItThrough[%d].prompt must be a non-empty string", i))
		}
		if len(t.Hints) > 0 && !isStrArr(t.Hints) {
			p = append(p, fmt.Sprintf("thinkItThrough[%d].hints must be an array of strings", i))
		}
	}

	if m.Snippets == nil {
		p = append(p, "snippets must be an array")
		return p
	}
	ids := map[string]bool{}
	for i, s := range m.Snippets {
		tag := fmt.Sprintf("snippets[%d]", i)
		for _, f := range [][2]string{{"id", s.ID}, {"file", s.File}, {"label", s.Label}} {
			if f[1] == "" {
				p = append(p, fmt.Sprintf("%s.%s must be a non-empty string", tag, f[0]))
			}
		}
		if s.ID != "" {
			if ids[s.ID] {
				p = append(p, "duplicate snippet id "+s.ID)
			}
			ids[s.ID] = true
		}
		a, b := s.StartLine, s.EndLine
		if a < 1 || b < a {
			p = append(p, fmt.Sprintf("%s has invalid line range %d-%d", tag, a, b))
			continue
		}
		n := b - a + 1
		if n < MinSnippetLines {
			p = append(p, fmt.Sprintf("%s (%s) is %d lines; minimum is %d", tag, s.ID, n, MinSnippetLines))
		}
		if n > MaxSnippetLines {
			p = append(p, fmt.Sprintf("%s (%s) is %d lines; maximum is %d", tag, s.ID, n, MaxSnippetLines))
		}
		if s.File == "" {
			continue
		}
		src, ok := sources[s.File]
		if !ok {
			p = append(p, fmt.Sprintf("%s references unknown file %s", tag, s.File))
			continue
		}
		if length := srcLineCount(src); b > length {
			p = append(p, fmt.Sprintf("%s (%s) ends at line %d, beyond %s length %d", tag, s.ID, b, s.File, length))
			continue
		}
		sl := lineSplit.Split(src, -1)
		first := ""
		if a-1 < len(sl) {
			first = sl[a-1]
		}
		last := ""
		if b-1 < len(sl) {
			last = strings.TrimSpace(sl[b-1])
		}
		if !IsDeclarationStart(first) {
			p = append(p, fmt.Sprintf("%s (%s) starts mid-construct at %s:%d (\"%s\"); must start at a declaration, annotation or comment start", tag, s.ID, s.File, a, strings.TrimSpace(first)))
		}
		if last != "}" {
			p = append(p, fmt.Sprintf("%s (%s) must end on a closing brace at %s:%d (found \"%s\")", tag, s.ID, s.File, b, last))
		}
	}
	return p
}
