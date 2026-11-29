package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"archetype/server/internal/store"
)

func openTemp(t *testing.T) *store.Store {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "s.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return st
}

func TestApplySeedEmbeddedWhenUnset(t *testing.T) {
	st := openTemp(t)
	ctx := context.Background()
	ran, err := applySeed(ctx, st, "")
	if err != nil || !ran {
		t.Fatalf("ran=%v err=%v", ran, err)
	}
	idx, err := st.ListIndex(ctx, true, "")
	if err != nil || len(idx) != 11 {
		t.Fatalf("len=%d err=%v", len(idx), err)
	}
	if ran, err := applySeed(ctx, st, ""); err != nil || ran {
		t.Fatalf("second run: ran=%v err=%v", ran, err)
	}
}

func TestApplySeedExplicitMissingIsFatal(t *testing.T) {
	st := openTemp(t)
	_, err := applySeed(context.Background(), st, filepath.Join(t.TempDir(), "nope.sql"))
	if !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("err=%v", err)
	}
}

func TestApplySeedExplicitFileUsed(t *testing.T) {
	st := openTemp(t)
	p := filepath.Join(t.TempDir(), "s.sql")
	os.WriteFile(p, []byte("INSERT INTO questions (id,n,title,updated_at) VALUES ('q50-x',50,'t','2020-01-01T00:00:00Z');"), 0o644)
	ran, err := applySeed(context.Background(), st, p)
	if err != nil || !ran {
		t.Fatalf("ran=%v err=%v", ran, err)
	}
	idx, _ := st.ListIndex(context.Background(), true, "")
	if len(idx) != 1 {
		t.Fatalf("len=%d", len(idx))
	}
}
