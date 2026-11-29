// Command archetypectl imports content into SQLite and exports it back to JSON.
package main

import (
	"context"
	"fmt"
	"os"

	"archetype/server/internal/content"
)

func main() {
	if err := content.RunCLI(context.Background(), os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
