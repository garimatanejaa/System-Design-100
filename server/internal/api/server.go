// Package api serves the question catalogue over HTTP.
package api

import (
	"crypto/sha256"
	"log"
	"net/http"
	"regexp"

	"archetype/server/internal/store"
)

// Config configures the HTTP handler.
type Config struct {
	AdminToken     string   // empty disables every admin route
	AllowedOrigins []string // exact-match CORS allowlist
	MaxBody        int64    // admin body limit in bytes (default 2 MiB)
}

const defaultMaxBody = 2 << 20

var idRe = regexp.MustCompile(`^q\d{2,3}-[a-z0-9-]+$`)

type server struct {
	cfg Config
	st  *store.Store
}

// New builds the API handler.
func New(cfg Config, st *store.Store) http.Handler {
	if cfg.MaxBody <= 0 {
		cfg.MaxBody = defaultMaxBody
	}
	s := &server{cfg: cfg, st: st}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", s.health)
	mux.HandleFunc("GET /api/questions", s.list)
	mux.HandleFunc("GET /api/concepts", s.concepts)
	mux.HandleFunc("GET /api/questions/{id}", s.get)
	mux.HandleFunc("GET /api/highlight.css", s.css)
	if cfg.AdminToken != "" {
		mux.HandleFunc("GET /api/admin/questions/{id}", s.admin(s.adminGet))
		mux.HandleFunc("PUT /api/admin/questions/{id}", s.admin(s.put))
		mux.HandleFunc("DELETE /api/admin/questions/{id}", s.admin(s.del))
	}
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
	})
	var h http.Handler = mux
	h = etag(h)
	h = s.cors(h)
	h = logRequests(h)
	h = recoverer(h)
	h = nosniff(h)
	return h
}

func logf(format string, args ...any) { log.Printf(format, args...) }

func sha256Sum(s string) [32]byte { return sha256.Sum256([]byte(s)) }
