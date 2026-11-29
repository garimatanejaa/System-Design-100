package content

import (
	"fmt"
	"regexp"
	"strings"
)

const (
	MinSnippetLines = 20
	MaxSnippetLines = 80
)

var lineSplit = regexp.MustCompile(`\r?\n`)

// CutSnippet cuts an inclusive 1-based line range out of source.
func CutSnippet(source string, start, end int) (string, int, error) {
	all := lineSplit.Split(source, -1)
	if len(all) > 0 && all[len(all)-1] == "" {
		all = all[:len(all)-1]
	}
	if start < 1 || end < start || end > len(all) {
		return "", 0, fmt.Errorf("range %d-%d invalid (%d lines)", start, end, len(all))
	}
	sl := all[start-1 : end]
	return strings.Join(sl, "\n"), len(sl), nil
}

const mods = `(?:public|private|protected|static|final|abstract|synchronized|native|default|sealed|non-sealed|transient|volatile|strictfp)`

var (
	modRe      = regexp.MustCompile(`^` + mods + `\s+`)
	genericRe  = regexp.MustCompile(`^<[^()]*?>\s+`)
	notTypeRe  = regexp.MustCompile(`^(?:return|throw|new|else|break|continue|case|yield|assert|if|for|while|do|switch|try|catch|finally)\b`)
	declTailRe = regexp.MustCompile(`^[\w.$?]+(?:<[^()]*)?(?:\[\])*\s+\w+\s*(?:[(=;{<,]|$|(?:extends|implements|permits|throws)\b)`)
	ctorRe     = regexp.MustCompile(`^(?:(?:public|private|protected)\s+)?[A-Z]\w*\s*\(`)
	pkgImpRe   = regexp.MustCompile(`^(package|import)\s`)
)

// matchDecl emulates the TS DECL regex, whose negative lookahead RE2 lacks:
// try every position where the type could start (after any prefix of
// modifiers and an optional generic parameter list).
func matchDecl(t string) bool {
	rest := t
	for {
		if tryTypeStart(rest) {
			return true
		}
		loc := modRe.FindStringIndex(rest)
		if loc == nil {
			return false
		}
		rest = rest[loc[1]:]
	}
}

func tryTypeStart(s string) bool {
	check := func(x string) bool { return !notTypeRe.MatchString(x) && declTailRe.MatchString(x) }
	if check(s) {
		return true
	}
	// optional "<...>\s+" prefix, lazy with any valid end
	if strings.HasPrefix(s, "<") {
		for k := 1; k < len(s); k++ {
			if s[k] == '(' || s[k] == ')' {
				break
			}
			if s[k] == '>' {
				rest := s[k+1:]
				trimmed := strings.TrimLeft(rest, " \t\n\r\f")
				if len(trimmed) < len(rest) && check(trimmed) {
					return true
				}
			}
		}
	}
	return false
}

// IsDeclarationStart reports whether a source line plausibly starts a
// class/member declaration, annotation, or comment.
func IsDeclarationStart(line string) bool {
	t := strings.TrimSpace(line)
	if t == "" {
		return false
	}
	if strings.HasPrefix(t, "@") || strings.HasPrefix(t, "/*") || strings.HasPrefix(t, "//") {
		return true
	}
	if pkgImpRe.MatchString(t) {
		return true
	}
	return matchDecl(t) || ctorRe.MatchString(t)
}
