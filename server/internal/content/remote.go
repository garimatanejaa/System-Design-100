package content

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"archetype/server/internal/store"
)

const (
	remoteTimeout = 30 * time.Second
	maxRemoteBody = 16 << 20
)

// remoteClient talks to the admin API. The token is only ever placed in the
// Authorization header; it is never logged, printed or put in an error.
type remoteClient struct {
	base  string
	token string
	hc    *http.Client
}

// newRemoteClient resolves the base URL (flag value, else ARCHETYPE_URL) and
// the required ADMIN_TOKEN. Plain http is allowed only for loopback hosts so
// the token cannot cross the network in clear text.
func newRemoteClient(flagURL string) (*remoteClient, error) {
	raw := strings.TrimSpace(flagURL)
	if raw == "" {
		raw = strings.TrimSpace(os.Getenv("ARCHETYPE_URL"))
	}
	if raw == "" {
		return nil, errors.New("no server URL: pass --remote <url> or set ARCHETYPE_URL")
	}
	tok := strings.TrimSpace(os.Getenv("ADMIN_TOKEN"))
	if tok == "" {
		return nil, errors.New("ADMIN_TOKEN is not set: export ADMIN_TOKEN=<the server's admin token>")
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
		return nil, fmt.Errorf("invalid server URL %q: want https://host (http only for localhost)", raw)
	}
	if u.Scheme == "http" && !isLoopback(u.Hostname()) {
		return nil, fmt.Errorf("refusing plain http to %s: the admin token would be sent unencrypted; use https", u.Hostname())
	}
	u.User, u.RawQuery, u.Fragment = nil, "", ""
	return &remoteClient{
		base:  strings.TrimRight(u.String(), "/"),
		token: tok,
		hc: &http.Client{
			Timeout: remoteTimeout,
			// Never follow redirects: the token must only go where the user pointed us.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}, nil
}

func isLoopback(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func (c *remoteClient) do(ctx context.Context, method, id string, body []byte) (int, []byte, error) {
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+"/api/admin/questions/"+url.PathEscape(id), rd)
	if err != nil {
		return 0, nil, errors.New("could not build request")
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.hc.Do(req)
	if err != nil {
		// Report the cause without the request (which holds the header).
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return 0, nil, fmt.Errorf("%s %s: %w", method, c.base, err)
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, maxRemoteBody))
	if err != nil {
		return 0, nil, fmt.Errorf("reading response: %w", err)
	}
	return resp.StatusCode, b, nil
}

// statusError turns a non-2xx admin response into an error, surfacing the
// server's "error" text when it sent one.
func statusError(status int, body []byte) error {
	var e struct {
		Error string `json:"error"`
	}
	_ = json.Unmarshal(body, &e)
	switch {
	case status == http.StatusUnauthorized:
		return errors.New("server rejected the admin token (401): check ADMIN_TOKEN")
	case status == http.StatusNotFound && e.Error == "not found":
		return errors.New("not found (404): unknown question id, or the server has no admin API (ADMIN_TOKEN unset on the server)")
	case e.Error != "":
		return fmt.Errorf("server error (%d): %s", status, e.Error)
	}
	return fmt.Errorf("unexpected response status %d", status)
}

func remotePull(ctx context.Context, flagURL, id, dir string, force bool, out io.Writer) error {
	if !idRe.MatchString(id) {
		return fmt.Errorf("invalid question id %q: must match ^q\\d{2,3}-[a-z0-9-]+$", id)
	}
	c, err := newRemoteClient(flagURL)
	if err != nil {
		return err
	}
	status, body, err := c.do(ctx, http.MethodGet, id, nil)
	if err != nil {
		return err
	}
	if status != http.StatusOK {
		return fmt.Errorf("pull %s: %w", id, statusError(status, body))
	}
	q, err := ParseMeta(body, true)
	if err != nil {
		return fmt.Errorf("pull %s: unreadable server response: %w", id, err)
	}
	if q.ID != id {
		return fmt.Errorf("pull %s: server returned question %q", id, q.ID)
	}
	target, err := PullQuestion(q, dir, force)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "pulled %s from %s to %s\n", q.ID, c.base, target)
	return nil
}

func remotePush(ctx context.Context, flagURL, dir string, out io.Writer) error {
	q, problems := ReadQuestionDir(dir)
	if len(problems) > 0 {
		fmt.Fprintf(out, "INVALID %s:\n  %s\n", dir, strings.Join(problems, "\n  "))
		return fmt.Errorf("push %s: %d validation problem(s)", dir, len(problems))
	}
	c, err := newRemoteClient(flagURL)
	if err != nil {
		return err
	}
	body, err := EditableJSON(q)
	if err != nil {
		return err
	}
	status, resp, err := c.do(ctx, http.MethodPut, q.ID, body)
	if err != nil {
		return err
	}
	if status == http.StatusBadRequest {
		var e struct {
			Errors []string `json:"errors"`
			Error  string   `json:"error"`
		}
		if json.Unmarshal(resp, &e) == nil && (len(e.Errors) > 0 || e.Error != "") {
			if e.Error != "" {
				e.Errors = append(e.Errors, e.Error)
			}
			fmt.Fprintf(out, "REJECTED by server %s:\n  %s\n", q.ID, strings.Join(e.Errors, "\n  "))
			return fmt.Errorf("push %s: server rejected it with %d problem(s)", q.ID, len(e.Errors))
		}
	}
	if status != http.StatusOK {
		return fmt.Errorf("push %s: %w", q.ID, statusError(status, resp))
	}
	fmt.Fprintf(out, "pushed %s to %s (%d snippet(s))\n", q.ID, c.base, len(q.Snippets))
	return nil
}

// cliCheck verifies a question folder offline: static validation, javac and Demo.
func cliCheck(dir string, out io.Writer) error {
	q, problems := ReadQuestionDir(dir)
	if len(problems) > 0 {
		fmt.Fprintf(out, "FAIL %s\n  %s\n", dir, strings.Join(problems, "\n  "))
		return fmt.Errorf("check %s: %d validation problem(s)", dir, len(problems))
	}
	return reportVerify(q, out)
}

func reportVerify(q store.Question, out io.Writer) error {
	ok, errs := VerifyQuestion(q)
	if ok {
		fmt.Fprintf(out, "PASS %s\n", q.ID)
		return nil
	}
	fmt.Fprintf(out, "FAIL %s\n  %s\n", q.ID, strings.Join(errs, "\n  "))
	return fmt.Errorf("%s failed verification", q.ID)
}
