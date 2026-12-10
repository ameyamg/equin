package main

import (
	"encoding/json"
	"html"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// The held page: what a page load of a held worktree gets instead of the app's
// shell. A held backend (Worktree.StopHeld — a data reset, a Postgres major
// upgrade) cannot serve the app the shell would load, so the shell used to
// boot into requests answered 502 with nothing on screen saying why. The page
// shows the hold's reason ("Migrating PostgreSQL 18 → 19") and reloads itself
// the moment the hold ends: its script asks awaitReleasePath, which the
// gateway answers when the hold is released (the hold's released channel,
// closed by Worktree.setPhase) — a long wait on the change itself, not a poll
// of the state.
//
// Served on the app's own host and path (never /gateway/*), so a deployed
// site's visitors get it too. 503 with Retry-After and no-store: a crawler
// reads "come back", and no cache keeps the page past the hold.
//
// --- The hold routes: their own paths, never a page's ---
//
// The held page's wait and an open tab's hold watch are answered by the
// gateway itself, on paths of its own (holdRoutePrefix) — never on a page's
// URL told apart by a request header. A CDN keys its cache
// by URL, not by custom headers: behind Cloudflare's HTML cache a header-
// distinguished request on `/` was answered from the edge with the cached
// shell, so the tab's watch read "unsupported" and the held page reloaded
// into the shell (found reviewing the edge Cache Rule, 2026-12-06). Every
// answer is no-store, and the prefix is one of the deploy site block's
// EDGE_LIVE_PATHS, so neither the site block nor the zone's Cache Rule makes
// it cacheable. Not under /gateway/ (owner-only, refused at a deployed site's
// edge: these answer its visitors) nor /api/ (a backend's routes, which a
// browser host's graph must serve): the gateway's PUBLIC answers, on every
// app host, dispatched before a page path or a backend (handleHoldRoute).

// holdRoutePrefix is the gateway's public hold routes' prefix, reserved on
// every app host: never a file, a page or a backend route.
const holdRoutePrefix = "/_gateway/hold/"

// awaitReleasePath is the held page's wait.
const awaitReleasePath = holdRoutePrefix + "release"

// heldPagePath is the held page on a path of its own, for a page load that
// never reached serveShell: behind an edge that keeps the shell, a load
// during a hold is answered from the edge's copy, the app's boot then meets
// the held backend (its boot snapshot answers 503 with heldHeader) and sends
// the tab here (`heldPageReturnParam` naming the address it was loading).
// Held: the held page, which shows that address in the bar again
// (history.replaceState) so its reload on release loads the app there. Not
// held (any more): a 302 to that address.
const heldPagePath = holdRoutePrefix + "page"

// heldPageReturnParam names the address the tab was loading: a path of this
// host, anything else read as `/`.
const heldPageReturnParam = "return"

// heldPageReturn reads a held-page request's return address (see
// heldPageReturnParam): a path of this host or `/`. Strict, since a browser
// reads a Location more loosely than url.Parse — it drops tabs and newlines
// and reads `\` as `/`, so `/\t/evil.example` is another site. Refused: any
// control character or backslash, a scheme, a host, user info, and a value
// not starting with exactly one `/`.
func heldPageReturn(r *http.Request) string {
	v := r.URL.Query().Get(heldPageReturnParam)
	if !strings.HasPrefix(v, "/") || strings.HasPrefix(v, "//") || strings.ContainsRune(v, '\\') {
		return "/"
	}
	for i := 0; i < len(v); i++ {
		if v[i] < 0x20 || v[i] == 0x7f {
			return "/"
		}
	}
	u, err := url.Parse(v)
	if err != nil || u.Scheme != "" || u.Host != "" || u.User != nil || u.Opaque != "" {
		return "/"
	}
	return v
}

// serveHeldPageRoute answers heldPagePath (see above).
func serveHeldPageRoute(w http.ResponseWriter, r *http.Request, wt *Worktree) {
	if reason, _, held := wt.HoldOf(); held {
		serveHeldPage(w, reason)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	http.Redirect(w, r, heldPageReturn(r), http.StatusFound)
}

// awaitReleaseBudget bounds one wait: an answer before any front proxy's idle
// timeout gives up on a silent request (Caddy, a browser), after which the
// page asks again.
const awaitReleaseBudget = 50 * time.Second

// heldPageDefaultReason is shown for a hold whose holder gave no reason — only
// a holder from before holdBackendDown required one. Neutral on purpose: a hold
// may replace the data, delete it, or remove the app, and only its holder knows
// which (the reaper's holds once read "while its data is replaced" over a
// database being dropped).
const heldPageDefaultReason = "This app is paused"

// awaitRelease answers the held page's wait: 200 once the worktree is not
// held (at once when it already is not), 204 when it is still held after
// awaitReleaseBudget — the page then asks again.
func awaitRelease(w http.ResponseWriter, r *http.Request, wt *Worktree) {
	w.Header().Set("Cache-Control", "no-store")
	_, released, held := wt.HoldOf()
	if held {
		t := time.NewTimer(awaitReleaseBudget)
		defer t.Stop()
		select {
		case <-released:
		case <-t.C:
			w.WriteHeader(http.StatusNoContent)
			return
		case <-r.Context().Done():
			return
		}
	}
	w.WriteHeader(http.StatusOK)
}

// --- Open tabs: the hold watch and held traffic ---
//
// A tab that already runs the app never loads the held page: its socket and
// requests just stop reaching a backend. Two answers let it say why:
//
//   - held traffic: every /api and /ws request to a held worktree is answered
//     503 with heldHeader (and Retry-After, no-store) instead of a bare 502,
//     so a page's own probe (the health client's reachHost) can tell "held on
//     purpose" from "down" — and file no wedge for it. A WebSocket upgrade
//     gets the same answer, though a browser never shows it to the page.
//   - the hold watch: a request to holdWatchPath on the app's own host, its
//     holdWatchBeliefParam `free` or `held`: the state the tab believes. The
//     gateway answers JSON {"held", "reason"?} the moment the hold differs
//     from it — at once when it already does — or 204 after
//     awaitReleaseBudget (ask again); every answer echoes holdWatchHeader,
//     which an older gateway's does not. A `free` watch waits on the worktree's
//     holdBegan (Worktree.setPhase), a `held` one on the hold's release: a
//     long wait on the change itself, not a poll. A tab watches only while
//     its live socket is down (infra/health/backend-held), so a hold that
//     begins mid-stop (the socket closes before the hold is set) is still
//     answered: the watch waits for it.
//
// Both on the app's own host (never /gateway/*), so a deployed site's
// visitors get them too. The path, parameter and header names are pinned to
// the web half's by the backend-held:gateway-in-sync check.

// holdWatchPath is an open tab's hold watch.
const holdWatchPath = holdRoutePrefix + "watch"

// holdWatchBeliefParam is the watch's query parameter naming the state the
// asker believes: holdWatchFree or holdWatchHeld.
const holdWatchBeliefParam = "believe"

// holdWatchHeader is echoed (value "1") on every hold-watch answer: what
// tells a tab this gateway speaks the watch.
const holdWatchHeader = "X-Equin-Hold-Watch"

const (
	holdWatchFree = "free"
	holdWatchHeld = "held"
)

// heldHeader marks an /api or /ws answer as the hold's (value "1").
const heldHeader = "X-Equin-Held"

// holdWatchAnswer is a hold watch's 200 body. Reason is the hold's (the
// default one when the holder gave none); absent when not held.
type holdWatchAnswer struct {
	Held   bool   `json:"held"`
	Reason string `json:"reason,omitempty"`
}

// handleHoldRoute answers a request under holdRoutePrefix, and reports
// whether the path was one. Any other path under the prefix is a 404: the
// prefix is the gateway's, never forwarded to a backend.
func handleHoldRoute(w http.ResponseWriter, r *http.Request, wt *Worktree) bool {
	if !strings.HasPrefix(r.URL.Path, holdRoutePrefix) {
		return false
	}
	switch r.URL.Path {
	case awaitReleasePath:
		awaitRelease(w, r, wt)
	case holdWatchPath:
		watchHold(w, r, wt)
	case heldPagePath:
		serveHeldPageRoute(w, r, wt)
	default:
		w.Header().Set("Cache-Control", "no-store")
		http.Error(w, "no hold route "+r.URL.Path+" (the gateway answers "+awaitReleasePath+", "+holdWatchPath+" and "+heldPagePath+")", http.StatusNotFound)
	}
	return true
}

// watchHold answers a hold watch (see above). A belief other than free / held
// is a 400 naming the two.
func watchHold(w http.ResponseWriter, r *http.Request, wt *Worktree) {
	// Every answer echoes the header: what tells a tab this gateway speaks
	// the watch (an older one answers the path with the SPA shell or the held
	// page).
	w.Header().Set(holdWatchHeader, "1")
	w.Header().Set("Cache-Control", "no-store")
	var believesHeld bool
	switch v := r.URL.Query().Get(holdWatchBeliefParam); v {
	case holdWatchFree:
	case holdWatchHeld:
		believesHeld = true
	default:
		http.Error(w, holdWatchBeliefParam+" must be "+holdWatchFree+" or "+holdWatchHeld+", got "+v, http.StatusBadRequest)
		return
	}
	t := time.NewTimer(awaitReleaseBudget)
	defer t.Stop()
	for {
		now := wt.holdChangeOf()
		if now.held != believesHeld {
			ans := holdWatchAnswer{Held: now.held}
			if now.held {
				ans.Reason = now.reason
				if ans.Reason == "" {
					ans.Reason = heldPageDefaultReason
				}
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(ans)
			return
		}
		select {
		case <-now.changed:
			// Re-read: a release followed by a new hold, or a hold that
			// began and ended, is judged on the state now.
		case <-t.C:
			w.WriteHeader(http.StatusNoContent)
			return
		case <-r.Context().Done():
			return
		}
	}
}

// serveHeldTraffic answers an /api or /ws request to a held worktree: 503,
// heldHeader, the hold's error (its reason and how it ends) as text.
func serveHeldTraffic(w http.ResponseWriter, err error) {
	h := w.Header()
	h.Set(heldHeader, "1")
	h.Set("Cache-Control", "no-store")
	h.Set("Retry-After", "30")
	http.Error(w, err.Error(), http.StatusServiceUnavailable)
}

// serveHeldPage writes the held page for a hold with this reason.
func serveHeldPage(w http.ResponseWriter, reason string) {
	if reason == "" {
		reason = heldPageDefaultReason
	}
	h := w.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	h.Set("Retry-After", "30")
	w.WriteHeader(http.StatusServiceUnavailable)
	_, _ = w.Write([]byte(heldPageHTML(reason)))
}

func heldPageHTML(reason string) string {
	r := html.EscapeString(reason)
	return strings.NewReplacer("{{reason}}", r, "{{wait}}", awaitReleasePath, "{{page}}", heldPagePath, "{{return}}", heldPageReturnParam).Replace(heldPageTemplate)
}

// Served at heldPagePath, the script first puts the address the tab was
// loading back in the bar (validated as heldPageReturn does), so the reload
// below loads the app there. Then it asks awaitReleasePath: 200 → the hold is
// over, reload into the app; 204 → still held, ask again. Anything else — no
// answer at all (the gateway itself restarting), or a front proxy's 502/504 —
// is asked again after 2 s: a bound around a peer that is gone, not a poll of
// the hold, and never a reload onto an edge's error page.
const heldPageTemplate = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>{{reason}} — equin</title>
<style>
  html, body { height: 100%; margin: 0; }
  body {
    display: flex; align-items: center; justify-content: center;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    background: #f7f7f8; color: #1d1d20;
  }
  main { max-width: 32rem; padding: 2rem; text-align: center; }
  h1 { font-size: 1.25rem; font-weight: 600; margin: 0 0 .5rem; }
  p { margin: 0; color: #6b6b73; line-height: 1.5; }
  .dot {
    width: .625rem; height: .625rem; border-radius: 50%; margin: 0 auto 1.25rem;
    background: #6b7cff; animation: pulse 1.6s ease-in-out infinite;
  }
  @keyframes pulse { 50% { opacity: .3; } }
  @media (prefers-color-scheme: dark) {
    body { background: #151517; color: #ececf0; }
    p { color: #9a9aa3; }
  }
</style>
</head>
<body>
<main>
  <div class="dot" aria-hidden="true"></div>
  <h1>{{reason}}</h1>
  <p>This page reloads by itself once the app is back.</p>
</main>
<script>
(async () => {
  if (location.pathname === "{{page}}") {
    // Only an address of this site; anything else is read as "/".
    let to = "/";
    try {
      const back = new URL(new URLSearchParams(location.search).get("{{return}}") || "/", location.origin);
      if (back.origin === location.origin) to = back.pathname + back.search + back.hash;
    } catch {}
    history.replaceState(null, "", to);
  }
  for (;;) {
    let res;
    try {
      res = await fetch("{{wait}}", { cache: "no-store" });
    } catch {
      res = null;
    }
    if (res && res.status === 200) { location.reload(); return; }
    if (!res || res.status !== 204) await new Promise((r) => setTimeout(r, 2000));
  }
})();
</script>
</body>
</html>
`
