package content

import (
	"context"
	"errors"
	"os"

	"archetype/server/internal/store"
)

// SeedFromSQL executes the SQL file at path in one transaction, but only when
// the store holds no questions. A missing file is a no-op. Returns whether the
// seed ran.
func SeedFromSQL(ctx context.Context, st *store.Store, path string) (bool, error) {
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return st.ExecScriptIfEmpty(ctx, string(b))
}
