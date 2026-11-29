package content

import (
	"context"
	"errors"
	"fmt"
	"os"
	"regexp"

	"archetype/server/internal/store"
)

// txControlRe matches transaction-control statements, which would break the
// wrapping transaction the seed runs in.
var txControlRe = regexp.MustCompile(`(?im)^\s*(BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b`)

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
	if txControlRe.Match(b) {
		return false, fmt.Errorf("seed file %s must not contain its own transaction statements (BEGIN/COMMIT/ROLLBACK/SAVEPOINT)", path)
	}
	ran, err := st.ExecScriptIfEmpty(ctx, string(b))
	if err != nil {
		return false, fmt.Errorf("seed file %s: %w", path, err)
	}
	return ran, nil
}
