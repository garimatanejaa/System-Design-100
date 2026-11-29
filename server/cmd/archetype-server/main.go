// Command archetype-server serves the Archetype question API.
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"archetype/server/internal/api"
	"archetype/server/internal/content"
	"archetype/server/internal/store"
	"archetype/server/seed"
)

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func listenAddr() string {
	if p := os.Getenv("PORT"); p != "" {
		return ":" + strings.TrimPrefix(p, ":")
	}
	return env("ADDR", ":8080")
}

// applySeed seeds an empty store. With seedPath empty it uses the seed.sql
// embedded in the binary; otherwise it reads that file, which must exist.
func applySeed(ctx context.Context, st *store.Store, seedPath string) (bool, error) {
	if seedPath == "" {
		return content.SeedFromScript(ctx, st, seed.SQL, "embedded seed")
	}
	return content.SeedFromSQL(ctx, st, seedPath, true)
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	addr := listenAddr()
	dbPath := env("DB_PATH", "./archetype.db")
	var origins []string
	for _, o := range strings.Split(os.Getenv("ALLOWED_ORIGINS"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			origins = append(origins, o)
		}
	}
	token := os.Getenv("ADMIN_TOKEN")

	st, err := store.Open(dbPath)
	if err != nil {
		return err
	}
	defer st.Close()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	seed := os.Getenv("SEED_SQL")
	seeded, err := applySeed(ctx, st, seed)
	if err != nil {
		return err
	}
	if empty, err := st.IsEmpty(ctx); err == nil && empty {
		log.Printf("WARNING: empty catalogue: no seed applied (SEED_SQL=%q)", seed)
	}
	if seed == "" {
		seed = "(embedded)"
	}
	log.Printf("config addr=%s db=%s seed=%s seeded=%v origins=%v admin=%v", addr, dbPath, seed, seeded, origins, token != "")

	srv := &http.Server{
		Addr:              addr,
		Handler:           api.New(api.Config{AdminToken: token, AllowedOrigins: origins}, st),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 16,
	}
	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	log.Print("shutting down")
	sctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(sctx); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
