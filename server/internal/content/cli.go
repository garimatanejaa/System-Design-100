package content

import (
	"context"
	"flag"
	"fmt"
	"io"

	"archetype/server/internal/store"
)

// RunCLI implements the archetypectl subcommands; main only forwards os.Args.
func RunCLI(ctx context.Context, args []string, out io.Writer) error {
	usage := fmt.Errorf("usage: archetypectl import <contentDir> <db> | export-json [--public] <db> <outDir>")
	if len(args) == 0 {
		return usage
	}
	switch args[0] {
	case "import":
		if len(args) != 3 {
			return usage
		}
		qs, err := ImportDir(args[1])
		if err != nil {
			return err
		}
		st, err := store.Open(args[2])
		if err != nil {
			return err
		}
		defer st.Close()
		snips := 0
		for _, q := range qs {
			if err := st.PutQuestion(ctx, q); err != nil {
				return fmt.Errorf("%s: %w", q.ID, err)
			}
			snips += len(q.Snippets)
		}
		fmt.Fprintf(out, "imported %d question(s), %d snippet(s)\n", len(qs), snips)
		return nil
	case "export-json":
		fs := flag.NewFlagSet("export-json", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		public := fs.Bool("public", false, "exclude hidden questions")
		if err := fs.Parse(args[1:]); err != nil || fs.NArg() != 2 {
			return usage
		}
		st, err := store.Open(fs.Arg(0))
		if err != nil {
			return err
		}
		defer st.Close()
		n, err := ExportJSON(ctx, st, fs.Arg(1), *public)
		if err != nil {
			return err
		}
		fmt.Fprintf(out, "exported %d question(s) to %s\n", n, fs.Arg(1))
		return nil
	}
	return usage
}
