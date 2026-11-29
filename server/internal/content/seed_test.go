package content

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"archetype/server/internal/store"
)

func TestSeedGuardTokenAware(t *testing.T) {
	accepted := []string{
		"INSERT INTO questions (id) VALUES ('a\nEnd of story\nBegin again\nRelease it\nCommit now');",
		"-- BEGIN is only a comment\nINSERT INTO t VALUES (1);",
		"/* COMMIT; */ INSERT INTO t VALUES ('it''s\nEND');",
		"INSERT INTO t VALUES (\"x\nCOMMIT\");",
		"INSERT INTO t VALUES (1); -- trailing\nINSERT INTO t VALUES (2);",
	}
	for _, s := range accepted {
		if hasTxControl(s) {
			t.Errorf("wrongly rejected: %q", s)
		}
	}
	rejected := []string{
		"COMMIT;", "BEGIN", "begin transaction;", "  \n-- c\n\tCommit ;", "/* x */ ROLLBACK;",
		"INSERT INTO t VALUES (1);\nEND;", "INSERT INTO t VALUES ('a');COMMIT", "SAVEPOINT x;", "release x;",
		"INSERT INTO t VALUES ('multi\nline'); BeGiN;",
	}
	for _, s := range rejected {
		if !hasTxControl(s) {
			t.Errorf("wrongly accepted: %q", s)
		}
	}
}

func TestSeedFromSQLGuard(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "g.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	p := filepath.Join(t.TempDir(), "s.sql")
	os.WriteFile(p, []byte("-- c\nBEGIN;\nINSERT INTO questions (id,n,title,updated_at) VALUES ('q50-x',50,'t','2020-01-01T00:00:00Z');\nCOMMIT;"), 0o644)
	if _, err := SeedFromSQL(context.Background(), st, p, true); err == nil || !strings.Contains(err.Error(), "transaction") {
		t.Fatalf("err=%v", err)
	}
	os.WriteFile(p, []byte("INSERT INTO questions (id,n,title,notes,updated_at) VALUES ('q50-x',50,'t','a\nEnd\nBegin\nRelease','2020-01-01T00:00:00Z');"), 0o644)
	ran, err := SeedFromSQL(context.Background(), st, p, true)
	if err != nil || !ran {
		t.Fatalf("ran=%v err=%v", ran, err)
	}
	q, err := st.GetQuestion(context.Background(), "q50-x")
	if err != nil || q.Notes != "a\nEnd\nBegin\nRelease" {
		t.Fatalf("%v %q", err, q.Notes)
	}
}
