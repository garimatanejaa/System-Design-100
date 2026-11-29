package content

import "regexp"

// stripJava blanks comments, string/char literals and text blocks.
func stripJava(src string) string {
	var out []byte
	i, n := 0, len(src)
	for i < n {
		c := src[i]
		switch {
		case c == '/' && i+1 < n && src[i+1] == '/':
			for i < n && src[i] != '\n' {
				i++
			}
		case c == '/' && i+1 < n && src[i+1] == '*':
			end := indexFrom(src, "*/", i+2)
			if end < 0 {
				i = n
			} else {
				i = end + 2
			}
			out = append(out, ' ')
		case c == '"' && i+2 < n && src[i+1] == '"' && src[i+2] == '"':
			end := indexFrom(src, `"""`, i+3)
			if end < 0 {
				i = n
			} else {
				i = end + 3
			}
			out = append(out, ' ')
		case c == '"' || c == '\'':
			i++
			for i < n && src[i] != c && src[i] != '\n' {
				if src[i] == '\\' {
					i += 2
				} else {
					i++
				}
			}
			i++
			out = append(out, ' ')
		default:
			out = append(out, c)
			i++
		}
	}
	return string(out)
}

func indexFrom(s, sub string, from int) int {
	if from > len(s) {
		return -1
	}
	for i := from; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return i
		}
	}
	return -1
}

// The JS lookbehind (?<![.\w$]) is emulated by consuming one preceding byte.
var typeDeclRe = regexp.MustCompile(`(?:^|[^.\w$])(?:class|interface|record|enum)\s+([A-Za-z_$][\w$]*)`)
var enumDeclRe = regexp.MustCompile(`(?:^|[^.\w$])enum\s+([A-Za-z_$][\w$]*)`)

func declNames(re *regexp.Regexp, sources map[string]string) map[string]bool {
	names := map[string]bool{}
	for _, src := range sources {
		for _, m := range re.FindAllStringSubmatch(stripJava(src), -1) {
			names[m[1]] = true
		}
	}
	return names
}

// JavaTypeNames returns the names of all classes, interfaces, records and enums
// (including nested) declared in the sources.
func JavaTypeNames(sources map[string]string) map[string]bool {
	return declNames(typeDeclRe, sources)
}

func enumNames(sources map[string]string) map[string]bool {
	return declNames(enumDeclRe, sources)
}
