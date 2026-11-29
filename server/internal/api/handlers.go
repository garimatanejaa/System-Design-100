package api

import (
	"bytes"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"

	"archetype/server/internal/content"
	"archetype/server/internal/highlight"
	"archetype/server/internal/store"
)

const maxQueryLen = 100

var javaNameRe = regexp.MustCompile(`^[A-Za-z0-9_]+\.java$`)

func writeJSON(w http.ResponseWriter, status int, v any) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		http.Error(w, `{"error":"internal error"}`, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	w.Write(bytes.TrimRight(b.Bytes(), "\n"))
}

func errJSON(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func serverErr(w http.ResponseWriter, err error) {
	logf("store error: %v", err)
	errJSON(w, http.StatusInternalServerError, "internal error")
}

func (s *server) health(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *server) list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	if utf8.RuneCountInString(q) > maxQueryLen {
		errJSON(w, http.StatusBadRequest, "q too long")
		return
	}
	entries, err := s.st.ListIndex(r.Context(), r.URL.Query().Get("hidden") == "1", q)
	if err != nil {
		serverErr(w, err)
		return
	}
	out := make([]content.IndexEntryJSON, 0, len(entries))
	for _, e := range entries {
		out = append(out, content.IndexFromEntry(e))
	}
	w.Header().Set("Cache-Control", "public, max-age=60")
	writeJSON(w, http.StatusOK, out)
}

// concepts serves every concept with its question's identity, for cross-problem browse.
func (s *server) concepts(w http.ResponseWriter, r *http.Request) {
	out, err := s.st.ListConcepts(r.Context(), r.URL.Query().Get("hidden") == "1")
	if err != nil {
		serverErr(w, err)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=60")
	writeJSON(w, http.StatusOK, out)
}

// get serves any stored question by id, hidden ones included: hidden only
// affects the list endpoint.
func (s *server) get(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !idRe.MatchString(id) {
		errJSON(w, http.StatusBadRequest, "invalid id")
		return
	}
	q, err := s.st.GetQuestion(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		errJSON(w, http.StatusNotFound, "not found")
		return
	}
	if err != nil {
		serverErr(w, err)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=60")
	writeJSON(w, http.StatusOK, content.ToProblem(q))
}

func (s *server) css(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/css; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=60")
	io.WriteString(w, highlight.CSS())
}

// admin wraps a handler with Bearer-token auth and no-store.
func (s *server) admin(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		tok, ok := bearerToken(r.Header.Get("Authorization"))
		// Hash both sides so the compare is constant-time regardless of length.
		if !ok || !tokenEqual(tok, s.cfg.AdminToken) {
			w.Header().Set("WWW-Authenticate", "Bearer")
			errJSON(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		next(w, r)
	}
}

func tokenEqual(a, b string) bool {
	ha, hb := sha256Sum(a), sha256Sum(b)
	return subtle.ConstantTimeCompare(ha[:], hb[:]) == 1
}

func (s *server) put(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !idRe.MatchString(id) {
		errJSON(w, http.StatusBadRequest, "invalid id")
		return
	}
	if mt := strings.TrimSpace(strings.SplitN(r.Header.Get("Content-Type"), ";", 2)[0]); !strings.EqualFold(mt, "application/json") {
		errJSON(w, http.StatusUnsupportedMediaType, "content-type must be application/json")
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, s.cfg.MaxBody))
	if err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			errJSON(w, http.StatusRequestEntityTooLarge, "request body too large")
			return
		}
		errJSON(w, http.StatusBadRequest, "could not read body")
		return
	}
	q, err := content.ParseMeta(body, true)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"errors": []string{err.Error()}})
		return
	}
	var problems []string
	if q.ID != id {
		problems = append(problems, "body id "+q.ID+" does not match path id "+id)
	}
	seen := map[string]bool{}
	for _, f := range q.JavaFiles {
		if !javaNameRe.MatchString(f.Path) {
			problems = append(problems, "javaFiles path "+f.Path+" must be a plain *.java file name")
		}
		if seen[f.Path] {
			problems = append(problems, "duplicate javaFiles path "+f.Path)
		}
		seen[f.Path] = true
	}
	if len(problems) > 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"errors": problems})
		return
	}
	built, problems := content.ValidateAndBuild(q)
	if len(problems) > 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"errors": problems})
		return
	}
	if err := s.st.PutQuestion(r.Context(), built); err != nil {
		serverErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": id})
}

// adminGet serves the editable shape (the JSON PUT accepts), including
// javaFiles, so GET -> PUT round-trips unchanged.
func (s *server) adminGet(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !idRe.MatchString(id) {
		errJSON(w, http.StatusBadRequest, "invalid id")
		return
	}
	q, err := s.st.GetQuestion(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		errJSON(w, http.StatusNotFound, "not found")
		return
	}
	if err != nil {
		serverErr(w, err)
		return
	}
	b, err := content.EditableJSON(q)
	if err != nil {
		serverErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	w.Write(b)
}

func (s *server) del(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !idRe.MatchString(id) {
		errJSON(w, http.StatusBadRequest, "invalid id")
		return
	}
	err := s.st.DeleteQuestion(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		errJSON(w, http.StatusNotFound, "not found")
		return
	}
	if err != nil {
		serverErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": id})
}

// bearerToken parses "Bearer <token>" with a case-insensitive scheme and
// tolerant of repeated spaces. Anything else fails closed.
func bearerToken(h string) (string, bool) {
	f := strings.Fields(h)
	if len(f) != 2 || !strings.EqualFold(f[0], "Bearer") {
		return "", false
	}
	return f[1], true
}
