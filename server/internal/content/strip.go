// Package content ports the TypeScript content validation (scripts/lib) to Go.
package content

import (
	"strings"
)

func isWordByte(c byte) bool {
	return c == '_' || c == '$' || (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
}

// StripForTyping removes Java comments so users never have to type them.
// String, char and text-block literals are respected. Blank lines are removed,
// trailing whitespace trimmed and CRLF normalised to LF.
func StripForTyping(src string) string {
	s := strings.ReplaceAll(src, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	var out strings.Builder
	n := len(s)
	at := func(i int) byte {
		if i < n {
			return s[i]
		}
		return 0
	}
	last := byte(0)
	emit := func(str string) {
		if str == "" {
			return
		}
		out.WriteString(str)
		last = str[len(str)-1]
	}
	i := 0
	for i < n {
		c, c2 := s[i], at(i+1)
		switch {
		case c == '/' && c2 == '/':
			for i < n && s[i] != '\n' {
				i++
			}
		case c == '/' && c2 == '*':
			end := strings.Index(s[i+2:], "*/")
			if end < 0 {
				i = n
			} else {
				end += i + 2
				body := s[i : end+2]
				i = end + 2
				if strings.Contains(body, "\n") {
					emit("\n")
				} else if last != 0 && isWordByte(last) && i < n && isWordByte(s[i]) {
					emit(" ")
				}
			}
		case c == '"' && strings.HasPrefix(s[i:], `"""`):
			stop := n
			if end := strings.Index(s[i+3:], `"""`); end >= 0 {
				stop = i + 3 + end + 3
			}
			emit(s[i:stop])
			i = stop
		case c == '"' || c == '\'':
			j := i + 1
			for j < n && s[j] != c && s[j] != '\n' {
				if s[j] == '\\' {
					j += 2
				} else {
					j++
				}
			}
			stop := j
			if j < n && s[j] == c {
				stop = j + 1
			}
			if stop > n {
				stop = n
			}
			emit(s[i:stop])
			i = stop
		default:
			emit(s[i : i+1])
			i++
		}
	}
	var lines []string
	for _, l := range strings.Split(out.String(), "\n") {
		l = strings.TrimRight(l, " \t\r\f\v")
		if l != "" {
			lines = append(lines, l)
		}
	}
	return strings.Join(lines, "\n")
}
