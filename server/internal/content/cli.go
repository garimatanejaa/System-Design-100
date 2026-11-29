package content

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"archetype/server/internal/highlight"
	"archetype/server/internal/store"
)

const cliUsage = `usage:
  archetypectl import <contentDir> <db>
  archetypectl export-json [--public] <db> <outDir>
  archetypectl verify <db> [id...]
  archetypectl pull [--force] <db> <id> <dir>
  archetypectl push <db> <dir>
  archetypectl new <n> <slug> <dir>
  archetypectl export-sql <db> <file>
  archetypectl seed <db> <file>
  archetypectl css <file>
flags may appear in any position; "--" ends flag parsing`

// errUsage is returned for malformed command lines.
var errUsage = errors.New(cliUsage)

// parseArgs splits args into positionals and the allowed boolean flags,
// accepting flags in any position. A bare "--" makes the rest positional.
func parseArgs(args []string, allowed ...string) (pos []string, flags map[string]bool, err error) {
	flags = map[string]bool{}
	ok := map[string]bool{}
	for _, a := range allowed {
		ok[a] = true
	}
	rest := false
	for _, a := range args {
		switch {
		case rest || a == "-" || !strings.HasPrefix(a, "-"):
			pos = append(pos, a)
		case a == "--":
			rest = true
		default:
			name := strings.TrimPrefix(strings.TrimPrefix(a, "-"), "-")
			if !ok[name] {
				return nil, nil, fmt.Errorf("unknown flag %s\n%s", a, cliUsage)
			}
			flags[name] = true
		}
	}
	return pos, flags, nil
}

// RunCLI implements the archetypectl subcommands; main only forwards os.Args.
// Any returned error means a nonzero exit.
func RunCLI(ctx context.Context, args []string, out io.Writer) error {
	if len(args) == 0 {
		return errUsage
	}
	cmd, rest := args[0], args[1:]
	switch cmd {
	case "import":
		pos, _, err := parseArgs(rest)
		if err != nil || len(pos) != 2 {
			return orUsage(err)
		}
		qs, err := ImportDir(pos[0])
		if err != nil {
			return err
		}
		return withStore(pos[1], func(st *store.Store) error {
			snips := 0
			for _, q := range qs {
				if err := st.PutQuestion(ctx, q); err != nil {
					return fmt.Errorf("%s: %w", q.ID, err)
				}
				snips += len(q.Snippets)
			}
			fmt.Fprintf(out, "imported %d question(s), %d snippet(s)\n", len(qs), snips)
			return nil
		})
	case "export-json":
		pos, flags, err := parseArgs(rest, "public")
		if err != nil || len(pos) != 2 {
			return orUsage(err)
		}
		return withStore(pos[0], func(st *store.Store) error {
			n, err := ExportJSON(ctx, st, pos[1], flags["public"])
			if err != nil {
				return err
			}
			fmt.Fprintf(out, "exported %d question(s) to %s\n", n, pos[1])
			return nil
		})
	case "verify":
		pos, _, err := parseArgs(rest)
		if err != nil || len(pos) < 1 {
			return orUsage(err)
		}
		return withStore(pos[0], func(st *store.Store) error { return cliVerify(ctx, st, pos[1:], out) })
	case "pull":
		pos, flags, err := parseArgs(rest, "force")
		if err != nil || len(pos) != 3 {
			return orUsage(err)
		}
		if !idRe.MatchString(pos[1]) {
			return fmt.Errorf("invalid question id %q: must match ^q\\d{2,3}-[a-z0-9-]+$", pos[1])
		}
		return withStore(pos[0], func(st *store.Store) error {
			q, err := st.GetQuestion(ctx, pos[1])
			if err != nil {
				return fmt.Errorf("%s: %w", pos[1], err)
			}
			target, err := PullQuestion(q, pos[2], flags["force"])
			if err != nil {
				return err
			}
			fmt.Fprintf(out, "pulled %s to %s\n", q.ID, target)
			return nil
		})
	case "push":
		pos, _, err := parseArgs(rest)
		if err != nil || len(pos) != 2 {
			return orUsage(err)
		}
		q, problems := ReadQuestionDir(pos[1])
		if len(problems) > 0 {
			fmt.Fprintf(out, "INVALID %s:\n  %s\n", pos[1], strings.Join(problems, "\n  "))
			return fmt.Errorf("push %s: %d validation problem(s)", pos[1], len(problems))
		}
		return withStore(pos[0], func(st *store.Store) error {
			if err := st.PutQuestion(ctx, q); err != nil {
				return fmt.Errorf("%s: %w", q.ID, err)
			}
			fmt.Fprintf(out, "pushed %s (%d snippet(s))\n", q.ID, len(q.Snippets))
			return nil
		})
	case "new":
		pos, _, err := parseArgs(rest)
		if err != nil || len(pos) != 3 {
			return orUsage(err)
		}
		n, err := strconv.Atoi(pos[0])
		if err != nil {
			return fmt.Errorf("question number must be an integer 0-999, got %q", pos[0])
		}
		dir, err := Scaffold(n, pos[1], pos[2])
		if err != nil {
			return err
		}
		fmt.Fprintf(out, "created %s\nreplace the %s placeholder in src/Demo.java and fill meta.json, then: archetypectl push <db> %s && archetypectl verify <db> %s\n",
			dir, scaffoldPlaceholderMarker, dir, filepath.Base(dir))
		return nil
	case "export-sql":
		pos, _, err := parseArgs(rest)
		if err != nil || len(pos) != 2 {
			return orUsage(err)
		}
		return withStore(pos[0], func(st *store.Store) error {
			sql, err := ExportSQL(ctx, st)
			if err != nil {
				return err
			}
			if err := os.WriteFile(pos[1], []byte(sql), 0o644); err != nil {
				return err
			}
			fmt.Fprintf(out, "wrote %s\n", pos[1])
			return nil
		})
	case "css":
		pos, _, err := parseArgs(rest)
		if err != nil || len(pos) != 1 {
			return orUsage(err)
		}
		if err := os.WriteFile(pos[0], []byte(highlight.CSS()), 0o644); err != nil {
			return err
		}
		fmt.Fprintf(out, "wrote highlight css to %s\n", pos[0])
		return nil
	case "seed":
		pos, _, err := parseArgs(rest)
		if err != nil || len(pos) != 2 {
			return orUsage(err)
		}
		if _, err := os.Stat(pos[1]); err != nil {
			return err
		}
		return withStore(pos[0], func(st *store.Store) error {
			ran, err := SeedFromSQL(ctx, st, pos[1], true)
			if err != nil {
				return err
			}
			if ran {
				fmt.Fprintf(out, "seeded %s from %s\n", pos[0], pos[1])
			} else {
				// A non-empty database is the source of truth: seeding is a no-op, not an error.
				fmt.Fprintf(out, "database %s already has questions; seed skipped\n", pos[0])
			}
			return nil
		})
	}
	return errUsage
}

func orUsage(err error) error {
	if err != nil {
		return err
	}
	return errUsage
}

func withStore(path string, fn func(*store.Store) error) error {
	st, err := store.Open(path)
	if err != nil {
		return err
	}
	defer st.Close()
	return fn(st)
}

func cliVerify(ctx context.Context, st *store.Store, ids []string, out io.Writer) error {
	for _, id := range ids {
		if !idRe.MatchString(id) {
			return fmt.Errorf("invalid question id %q: must match ^q\\d{2,3}-[a-z0-9-]+$", id)
		}
	}
	if len(ids) == 0 {
		idx, err := st.ListIndex(ctx, true, "")
		if err != nil {
			return err
		}
		for _, e := range idx {
			ids = append(ids, e.ID)
		}
	}
	if len(ids) == 0 {
		return errors.New("no questions to verify")
	}
	failed := 0
	for _, id := range ids {
		q, err := st.GetQuestion(ctx, id)
		if err != nil {
			return fmt.Errorf("%s: %w", id, err)
		}
		ok, errs := VerifyQuestion(q)
		if err := st.PutVerification(ctx, id, ok, strings.Join(errs, "\n"), SourceHash(q)); err != nil {
			return err
		}
		if ok {
			fmt.Fprintf(out, "PASS %s\n", id)
		} else {
			failed++
			fmt.Fprintf(out, "FAIL %s\n  %s\n", id, strings.Join(errs, "\n  "))
		}
	}
	if failed > 0 {
		return fmt.Errorf("%d of %d question(s) failed verification", failed, len(ids))
	}
	return nil
}
