package content

import (
	"context"
	"errors"
	"fmt"
	"os"
	"regexp"
	"strings"

	"archetype/server/internal/store"
)

// txControlRe matches transaction-control statements, which would break the
// wrapping transaction the seed runs in.
var txControlRe = regexp.MustCompile(`(?i)^(BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b`)

// hasTxControl reports whether any statement of the script starts with a
// transaction-control keyword. String literals, quoted identifiers and comments
// are blanked first, so text inside a multi-line string never counts.
func hasTxControl(script string) bool {
	var b []byte
	s := script
	for i := 0; i < len(s); {
		switch {
		case s[i] == '\'' || s[i] == '"' || s[i] == '`':
			q := s[i]
			i++
			for i < len(s) {
				if s[i] == q {
					if i+1 < len(s) && s[i+1] == q {
						i += 2
						continue
					}
					break
				}
				i++
			}
			i++
			b = append(b, ' ')
		case s[i] == '[':
			for i < len(s) && s[i] != ']' {
				i++
			}
			i++
			b = append(b, ' ')
		case strings.HasPrefix(s[i:], "--"):
			for i < len(s) && s[i] != '\n' {
				i++
			}
		case strings.HasPrefix(s[i:], "/*"):
			end := strings.Index(s[i+2:], "*/")
			if end < 0 {
				i = len(s)
			} else {
				i += end + 4
			}
			b = append(b, ' ')
		default:
			b = append(b, s[i])
			i++
		}
	}
	for _, stmt := range strings.Split(string(b), ";") {
		if txControlRe.MatchString(strings.TrimSpace(stmt)) {
			return true
		}
	}
	return false
}

// SeedFromSQL executes the SQL file at path in one transaction, but only when
// the store holds no questions. A bad script rolls back and returns an error,
// leaving the DB empty. A script containing its own BEGIN/COMMIT/ROLLBACK is
// rejected. If the file is missing it returns nil (no-op) unless required is
// set, in which case the error wraps os.ErrNotExist. Returns whether the seed ran.
func SeedFromSQL(ctx context.Context, st *store.Store, path string, required bool) (bool, error) {
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		if required {
			return false, fmt.Errorf("seed file %s: %w", path, err)
		}
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return SeedFromScript(ctx, st, string(b), "seed file "+path)
}

// SeedFromScript is SeedFromSQL for an in-memory script (for example the one
// embedded in the server binary). name labels the script in error messages.
func SeedFromScript(ctx context.Context, st *store.Store, script, name string) (bool, error) {
	if hasTxControl(script) {
		return false, fmt.Errorf("%s must not contain its own transaction statements (BEGIN/COMMIT/ROLLBACK/SAVEPOINT)", name)
	}
	ran, err := st.ExecScriptIfEmpty(ctx, script)
	if err != nil {
		return false, fmt.Errorf("%s: %w", name, err)
	}
	return ran, nil
}
