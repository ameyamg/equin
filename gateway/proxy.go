package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
)

// Proxy is the gateway's top-level http.Handler. It dispatches every request
// to one of: gateway API, static file, backend HTTP proxy, or backend WS proxy.
type Proxy struct {
	reg    *Registry
	routes *CentralRoutesStore
	sup    *Supervisor
	// defaultNamespace is the fallback worktree for requests that resolve to no
	// namespace (bare localhost, no central-route match). Empty in dev/multi-app
	// mode (such requests 404); set to the single app's name in a packaged
	// single-app build (desktop/Tauri, single-origin web) so a webview with no
	// `<name>.localhost` subdomain still reaches the backend.
	defaultNamespace string
	// publicHosts are the hostnames a deployed site is served under (Caddy
	// forwards them unchanged); principalOf counts them as equin hosts.
	publicHosts map[string]bool
	// panics files a handler panic as a report (handler_panic.go).
	panics *panicReporter
	// deployer runs main's convergence (main_deploy.go); nil when this gateway
	// was started without -main-checkout.
	deployer *mainDeployer
	// handover replaces this generation by a successor (handover.go); nil
	// when this gateway runs with no keeper.
	handover *handover
	// identity is what GET /gateway/identity answers (identity.go).
	identity *gatewayIdentity
}

func NewProxy(reg *Registry, routes *CentralRoutesStore, sup *Supervisor, defaultNamespace string, panics *panicReporter) *Proxy {
	return &Proxy{reg: reg, routes: routes, sup: sup, defaultNamespace: defaultNamespace, panics: panics}
}

func (p *Proxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// A handler panic is a 500, an error line and a report — not net/http's
	// INFO-level "http: panic serving" line and a dropped connection.
	sw := &startedWriter{ResponseWriter: w}
	w = sw
	defer p.panics.recoverHandlerPanic(sw, r)

	// Handed over: everything that still reaches this generation (a request
	// on a connection accepted before its listeners closed) is the
	// successor's. Forwarded untouched — the successor stamps it itself.
	if p.handover.forwardIfHandedOver(w, r, nil) {
		return
	}

	// The gateway's own words to a backend, on its own dials only — never a
	// client's to send, on any host (the content host's requests reach a
	// backend too): the boot tier, on a booting backend's readiness probe
	// (waitReady), and the retire notice, to a backend it swapped out
	// (retire_notice.go).
	r.Header.Del(bootTierHeader)
	r.Header.Del(retireNoticeHeader)

	// A content host is a world of its own (content.go): stamped `content`,
	// routed by path, nothing but declared content routes. Ahead of everything
	// else — `<item>.content.localhost` would otherwise read as a namespace,
	// and a central route would match on any host.
	if item, ok := parseContentHost(r.Host); ok {
		p.serveContent(w, r, item)
		return
	}

	// Who is calling, decided once, before anything is dispatched. The stamp
	// overwrites whatever the client sent, and rides both the reverse proxy and
	// the WebSocket replay (r.Write) — see principal.go.
	principal := principalOf(r, p.publicHosts)
	r.Header.Del(principalHeader)
	r.Header.Set(principalHeader, principal)
	// No socket is open to a foreign page (WebSockets ignore the same-origin
	// policy). A visitor's upgrade goes on: the backend admits it only on a
	// socket a deployed site serves its visitors.
	if principal == principalAnonymous && isWebSocketUpgrade(r) {
		writeCrossSiteRefusal(w, r)
		return
	}

	worktreeName := parseWorktree(r.Host)

	// /gateway/* is reserved on every host, including the no-subdomain root.
	// The gateway's own control API answers the owner only — every method,
	// every host (a visitor through a deployed site's edge included). Refused
	// in the one branch that dispatches to it, so no path reaches the API
	// without passing the gate.
	if strings.HasPrefix(r.URL.Path, "/gateway/") {
		if gatewayAPIRefused(principal) {
			writeCrossSiteRefusal(w, r)
			return
		}
		p.handleGatewayAPI(w, r)
		return
	}

	// Central routing manifest: paths declared by central plugins are forwarded
	// to the singleton central backend regardless of which host the request
	// arrived on (including bare localhost). The manifest is written by the
	// central runtime itself on boot, from the routes it registered
	// (central-core/bin/routes-manifest.ts), to ~/.equin/state/gateway/central-routes.json and watched
	// for changes — see central_routes.go. Auth's `/api/auth/{start,callback}/*`
	// callbacks (which Google requires on bare-localhost) reach central through
	// this same mechanism since auth migrated to the central runtime.
	if backend := p.routes.Get().Match(r.URL.Path); backend != "" {
		worktreeName = backend
	}

	// Single-app fallback: a packaged build sets a default namespace so a
	// subdomain-less request (a desktop webview at bare localhost / tauri://,
	// or Windows where *.localhost does not resolve) still routes to the one
	// app. Lowest precedence — an explicit subdomain or a central route wins.
	// Empty default ⇒ today's behavior (such requests 404), so dev is unaffected.
	if worktreeName == "" && p.defaultNamespace != "" {
		worktreeName = p.defaultNamespace
	}

	if worktreeName == "" {
		// An API path on a host that names no app reached the gateway only as
		// a central route — and central does not serve it. Say that, typed,
		// rather than the namespace hint: the caller (a backend calling
		// central through its gateway) is not missing a host name, it is
		// asking a central whose code — and so whose route manifest — is
		// older than its own, or a route central never had.
		if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/ws/") {
			writeCentralRouteUnknown(w, r, p.routes.Get())
			return
		}
		http.Error(w, "equin gateway. Use <name>.localhost.", http.StatusNotFound)
		return
	}

	// Resolve, not Get: a worktree whose spec.json is on disk but which the
	// fsnotify watch never registered (FD pressure) is loaded on demand here, so
	// the request is served instead of 404ing until the next reconcile tick.
	wt := p.reg.Resolve(worktreeName)
	if wt == nil {
		http.Error(w, "unknown worktree: "+worktreeName, http.StatusNotFound)
		return
	}

	// The held page's wait, an open tab's hold watch and the held page on its
	// own path (held_page.go): the gateway's own public paths, answered
	// before a page path or a backend — which a hold has stopped — is asked.
	if handleHoldRoute(w, r, wt) {
		return
	}

	if isBackendPath(r.URL.Path) {
		if isWebSocketUpgrade(r) {
			p.handleWebSocket(w, r, wt)
		} else {
			p.handleHTTP(w, r, wt)
		}
		return
	}

	p.handleStatic(w, r, wt)
}

// ─── route handlers ──────────────────────────────────────────

// indexURL is the one URL in a dist whose bytes change from build to build.
// Both places that serve the SPA shell spell it through this constant so they
// cannot drift apart.
const indexURL = "/index.html"

// documentPolicy is the Document-Policy every app document is served with.
//
// js-profiling lets the page run Chrome's JS Self-Profiling API
// (`new Profiler(…)`, which throws without it): the main-thread stall
// detector (plugins/reports/plugins/main-thread-stall, web/internal/
// stall-profiler.ts) keeps a rolling sampled trace so a recovered freeze's
// report names the stacks that ran during it, not only the task's entry
// point. The policy only permits profiling; nothing samples until the page
// starts a Profiler. Set in serveShell, the one place the shell is served,
// so every app document — direct hit, SPA fallback, spliced or plain — has it.
const (
	documentPolicyHeader = "Document-Policy"
	documentPolicy       = "js-profiling"
)

// serveIndex serves the SPA shell, which must never be replayed from a browser
// cache without asking us first.
//
// Every other file in a dist is content-addressed — its hash is in its path —
// so a stale copy is simply the file that URL names. index.html is the sole
// exception: one URL, new bytes on every build. Served with no Cache-Control at
// all (what http.ServeFile does on its own), a browser falls back to heuristic
// freshness — roughly a tenth of the document's age at fetch time — and replays
// its stored copy for that window without contacting us. A tab opened after a
// build then boots the PREVIOUS bundle, whose content-addressed URLs all still
// resolve, so it runs old code faithfully and only the in-app "Server updated"
// reload prompt reveals it.
//
// no-cache lets the browser keep storing the file but forces revalidation, which
// an unchanged dist answers with a bodiless 304.
func serveIndex(w http.ResponseWriter, r *http.Request, indexPath string) {
	w.Header().Set("Cache-Control", "no-cache")
	if strings.HasSuffix(r.URL.Path, indexURL) {
		// http.ServeFile redirects an explicit /index.html to the directory
		// form; the document itself is only ever served at a path.
		http.ServeFile(w, r, indexPath)
		return
	}
	serveStaticFile(w, r, indexPath)
}

// serveArtifact serves a content-addressed module file: its directory is named
// by the hash of everything that built it, so the bytes under one URL never
// change and a browser may keep them for good without asking again. Without
// Cache-Control a browser guesses (heuristic freshness) and revalidates code it
// already holds — one round trip per module, over a thousand per page load.
func serveArtifact(w http.ResponseWriter, r *http.Request, file string) {
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	serveStaticFile(w, r, file)
}

// hashedAssetsPrefix holds vite's content-hashed stylesheet and fonts. Their
// year-long Cache-Control is the deployed edge's (the generated Caddy site
// block); the gateway sends none, so it never contends with that header.
const hashedAssetsPrefix = "/assets/"

// serveRevalidated serves a dist file whose name carries no hash — the root
// icons, the web manifest, anything outside /artifacts/ and /assets/ — so the
// same URL can hold new bytes after a build. no-cache, like the shell: without
// it a browser or a CDN in front (Cloudflare caches such files for hours by
// default when the origin is silent) keeps serving the previous build's copy.
func serveRevalidated(w http.ResponseWriter, r *http.Request, file string) {
	w.Header().Set("Cache-Control", "no-cache")
	serveStaticFile(w, r, file)
}

// serveShell serves the SPA shell, and on a document load starts the backend
// alongside it (prestartBackend). The only place handleStatic serves the shell,
// so the direct hit and the SPA fallback cannot disagree about prestarting or
// about what is spliced into the shell for this path:
//
//   - the head the backend rendered for the first frame (document_head.go: the
//     theme's CSS, before </head>);
//   - who may frame it, when the backend named its app path
//     (document_head.go: `Content-Security-Policy: frame-ancestors …`);
//   - the page's static snapshot, when the dist's snapshot manifest lists the
//     path (snapshot.go: title, description, canonical, the hiding rule, and
//     the fragment after the root div).
//
// A path at or under an address the manifest lists as moved (an app's former
// base path) is a 301 to the same path under its new one (query kept), so a
// link published before the move keeps working.
//
// Bare `/` of a dist whose snapshot manifest names a home is a 301 to it
// (query kept): the app redirects `/` to its home app only once its JS runs,
// so without this a crawler would read an empty shell at the site's
// most-linked address.
//
// Unless the manifest says the home is served at `/` (homeAtRoot): then a
// request's path is an ADDRESS, read as the route under the home
// (`/vision` → `/about/vision`) for every lookup above; bare `/` is the home
// itself; and the route's own spelling (`/about/…`) is a 301 to its address.
//
// Both compose. The bytes then vary by path, theme and build, so the file's own
// validators no longer describe them: the ETag is a hash of the bytes served,
// which keeps an unchanged page a bodiless 304 and makes any change a 200.
//
// A snapshot that is listed but cannot be served (unusable manifest, missing
// fragment, a shell without the root div) is a 500 naming the cause, never the
// plain shell: the plain shell would silently hide the page's text from every
// crawler while looking fine in a browser.
func serveShell(w http.ResponseWriter, r *http.Request, wt *Worktree, webDir string) {
	// A held backend cannot serve the app the shell would load: the page says
	// why instead, and reloads itself once the hold ends (held_page.go).
	if reason, _, held := wt.HoldOf(); held {
		serveHeldPage(w, reason)
		return
	}
	indexPath := filepath.Join(webDir, indexURL)
	prestartBackend(r, wt)
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set(documentPolicyHeader, documentPolicy)
	// An explicit /index.html is redirected to the directory form by the plain
	// serve (http.ServeFile); the document itself is only ever served at a path.
	if strings.HasSuffix(r.URL.Path, indexURL) {
		serveIndex(w, r, indexPath)
		return
	}

	set, hasSnapshot := readSnapshot(webDir)
	// The address a request names (`/vision`) and the app route it shows
	// (`/about/vision`): the same path unless the composition serves its home
	// app at `/` (homeAtRoot) — then every lookup keyed by app path (the head,
	// the framing policy, the snapshot's pages) takes the route.
	pagePath := snapshotRequestPath(r.URL.Path)
	atRoot := hasSnapshot && set.err == nil && set.homeAtRoot
	routePath, routePage := r.URL.Path, pagePath
	if atRoot {
		routePage = addressToRoute(pagePath, set.home)
		routePath = routePage
	}

	headFragment, csp := shellHead(wt, routePath)
	if csp != "" {
		// Before any answer below — a redirect, a 304, a 500 — so no response
		// for this path goes out without it.
		w.Header().Set("Content-Security-Policy", csp)
	}
	var page *snapshotPage
	if hasSnapshot {
		if set.err != nil {
			http.Error(w, "static snapshot unusable: "+set.err.Error(), http.StatusInternalServerError)
			return
		}
		redirect := func(target string) {
			if r.URL.RawQuery != "" {
				target += "?" + r.URL.RawQuery
			}
			http.Redirect(w, r, target, http.StatusMovedPermanently)
		}
		if target, moved := movedTarget(set.moved, r.URL.Path); moved {
			// Under a root home, a target in the home app is its address,
			// so an old link takes one hop, not two.
			if atRoot && underBase(target, set.home) {
				target = routeToAddress(target, set.home)
			}
			redirect(target)
			return
		}
		if atRoot && underBase(pagePath, set.home) {
			// The route's own spelling (`/about/vision`) — a link published
			// before the home moved to `/` — answers with its address.
			redirect(routeToAddress(pagePath, set.home))
			return
		}
		if !atRoot && r.URL.Path == "/" && set.home != "" {
			redirect(set.home)
			return
		}
		if p, listed := set.pages[routePage]; listed {
			if p.err != nil {
				http.Error(w, "static snapshot of "+routePage+" unusable: "+p.err.Error(), http.StatusInternalServerError)
				return
			}
			page = &p
		}
	}
	if headFragment == "" && page == nil {
		serveIndex(w, r, indexPath)
		return
	}

	body, err := os.ReadFile(indexPath)
	if err != nil {
		// The plain serve reports it the way it always has.
		serveIndex(w, r, indexPath)
		return
	}
	if headFragment != "" {
		if spliced, ok := spliceHead(body, headFragment); ok {
			body = spliced
		} else {
			slog.Error("document head: shell has no </head>", "index", indexPath)
		}
	}
	if page != nil {
		// The address, never the route: what the visitor (and a robot) asked for.
		canonical := requestOrigin(r.Host, r.Header.Get(forwardedProtoHeader)) + pagePath
		spliced, err := spliceSnapshot(body, *page, canonical)
		if err != nil {
			slog.Error("snapshot: cannot splice", "index", indexPath, "path", pagePath, "err", err)
			http.Error(w, "static snapshot of "+pagePath+": "+err.Error(), http.StatusInternalServerError)
			return
		}
		body = spliced
	}
	sum := fnv.New64a()
	_, _ = sum.Write(body)
	serveBytes(w, r, "index.html", fmt.Sprintf(`"sh-%x"`, sum.Sum64()), body)
}

// prestartBackend starts the backend, at browser priority, when a browser
// loads the app's page. Without it the backend is first asked for by the
// app's first /api or /ws request — after the browser has fetched and run the
// app's code — and the whole server boot is then paid on top of that; started
// here, the two overlap.
//
// Only a document navigation counts: the shell's own assets, and any
// non-browser fetch of a path, never start anything. Fire-and-forget: the
// static response is never delayed and never fails because of it. A failed
// spawn is logged, and the app's own /api or /ws request then surfaces it
// exactly as it would have. Ensure dedupes against a running or in-flight
// start (and a browser joining a background start promotes it). The context
// outlives the request, which ends as soon as the shell is written.
func prestartBackend(r *http.Request, wt *Worktree) {
	if r.Header.Get("Sec-Fetch-Dest") != "document" {
		return
	}
	ctx := context.WithoutCancel(r.Context())
	go func() {
		if _, err := wt.Ensure(ctx, StartBrowser, startCause(r, "page load")); err != nil {
			slog.Warn("page-load backend start failed", "worktree", wt.Name, "err", err)
			return
		}
		// A page load is a use of the app: without this, a backend about to be
		// swept would be torn down under the page that just asked for it.
		wt.TouchBackend()
	}()
}

// handleStatic serves a file from the worktree's web/dist directory. Any path
// that doesn't match an existing file falls back to index.html so the SPA
// client router can handle it (including paths with extensions like /file/foo.ts)
// — except /artifacts/*, which never falls back (see below).
func (p *Proxy) handleStatic(w http.ResponseWriter, r *http.Request, wt *Worktree) {
	webDir := wt.Spec().Web
	if webDir == "" {
		// Headless backend (e.g. central) — no static bundle to serve.
		http.NotFound(w, r)
		return
	}
	upath := path.Clean(r.URL.Path)
	if upath == "/" || upath == "." {
		upath = indexURL
	}
	full := filepath.Join(webDir, upath)

	info, err := os.Stat(full)
	if err == nil && !info.IsDir() {
		if upath == indexURL {
			serveShell(w, r, wt, webDir)
			return
		}
		if strings.HasPrefix(upath, "/artifacts/") {
			serveArtifact(w, r, full)
			return
		}
		if strings.HasPrefix(upath, hashedAssetsPrefix) {
			serveStaticFile(w, r, full)
			return
		}
		serveRevalidated(w, r, full)
		return
	}
	// /artifacts/* URLs are content-addressed module files (import-map targets),
	// never SPA routes: serving index.html for a miss — including a dangling
	// store symlink — would hand the module loader an HTML document and surface
	// as a cryptic parse error. An honest 404 instead.
	if strings.HasPrefix(upath, "/artifacts/") {
		// no-store: an address can be missing only for a moment (a build
		// still publishing, a retained graph being restored), so no cache — a
		// CDN in front included — may keep the 404 for that URL.
		w.Header().Set("Cache-Control", "no-store")
		http.NotFound(w, r)
		return
	}
	// File not found or is a directory → SPA fallback regardless of extension.
	// The client router decides whether it's a real route or a 404.
	indexPath := filepath.Join(webDir, indexURL)
	if _, ierr := os.Stat(indexPath); ierr == nil {
		serveShell(w, r, wt, webDir)
		return
	}
	http.NotFound(w, r)
}

// handleHTTP cold-starts the backend if needed and proxies the request. The
// request is counted against the serving backend for the duration so a hot
// restart drains it before terminating the process (avoids mid-request 502s).
func (p *Proxy) handleHTTP(w http.ResponseWriter, r *http.Request, wt *Worktree) {
	bk, err := wt.Ensure(r.Context(), startReasonOf(r), startCause(r, "http"))
	if p.handover.forwardIfHandedOver(w, r, err) {
		return
	}
	if errors.Is(err, ErrHeld) {
		serveHeldTraffic(w, err)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	if !bk.serveHTTP(w, r) {
		// Handed off to a handover's successor since Ensure answered: the
		// request is the successor's.
		if !p.handover.forwardIfHandedOver(w, r, errHandedOver) {
			http.Error(w, "backend handed over", http.StatusBadGateway)
		}
		return
	}
	wt.TouchBackend()
}

// serveHTTP proxies r to b, recorded as one of its connections for as long as
// it is in flight. It answers false, having written nothing, when b was
// handed off to a handover's successor (the request is the successor's).
func (b *backend) serveHTTP(w http.ResponseWriter, r *http.Request) bool {
	conn := newOpenConn(connHTTP, r, time.Now())
	// The gateway's own way to end the response, should it turn out standing
	// (standing.go): cancelling the proxied request aborts it.
	ctx, cut := context.WithCancel(r.Context())
	defer cut()
	conn.cut = cut
	r = r.WithContext(ctx)
	if r.Body != nil && r.Body != http.NoBody {
		r.Body = countingBody{r.Body, conn}
	}
	if !b.openHTTP(conn) {
		return false
	}
	defer b.closeHTTP(conn)
	b.proxy.ServeHTTP(countingResponse{w, conn, b}, r)
	return true
}

// handleWebSocket cold-starts the backend, hijacks the client connection, and
// shuttles bytes both ways until either side closes. The connection lives on
// the backend that was active at dial time only while that backend serves: a
// hot restart closes it at its swap (backend.retire), and the client
// reconnects to the new backend.
func (p *Proxy) handleWebSocket(w http.ResponseWriter, r *http.Request, wt *Worktree) {
	bk, err := wt.Ensure(r.Context(), startReasonOf(r), startCause(r, "websocket"))
	if p.handover.forwardIfHandedOver(w, r, err) {
		return
	}
	if errors.Is(err, ErrHeld) {
		serveHeldTraffic(w, err)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	if bk == nil {
		http.Error(w, "backend socket unavailable", http.StatusBadGateway)
		return
	}

	dialCtx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	var d net.Dialer
	backendConn, err := d.DialContext(dialCtx, "unix", bk.socketPath)
	if err != nil {
		http.Error(w, "backend dial: "+err.Error(), http.StatusBadGateway)
		return
	}
	defer backendConn.Close()

	hj, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "hijack unsupported", http.StatusInternalServerError)
		return
	}
	clientConn, _, err := hj.Hijack()
	if err != nil {
		return
	}
	defer clientConn.Close()
	// Closed if this generation is handed over: the client reconnects to the
	// successor, onto the same running backend.
	if !p.handover.trackWS(clientConn) {
		return
	}
	defer p.handover.untrackWS(clientConn)

	// Forward the original request line + headers to the backend over UDS.
	// Bun doesn't validate Host against the listener type; leaving the
	// incoming Host intact is fine and matches what backends saw under TCP.
	if err := r.Write(backendConn); err != nil {
		return
	}

	wt.TouchBackend()
	// Closed when bk stops serving (a hot restart's swap): the client
	// reconnects to the successor. Refused if that already happened.
	ws := wsPair{clientConn, backendConn}
	conn := newOpenConn(connWebSocket, r, time.Now())
	if !bk.addWS(ws, conn) {
		return
	}
	defer bk.removeWS(ws)

	errc := make(chan error, 2)
	go func() {
		_, e := io.Copy(countingWriter{backendConn, conn, true}, clientConn)
		errc <- e
	}()
	go func() {
		_, e := io.Copy(countingWriter{clientConn, conn, false}, backendConn)
		errc <- e
	}()
	<-errc
}

// wsPair is one proxied WebSocket: closing it closes both legs, ending the
// copies in handleWebSocket.
type wsPair struct{ client, backend net.Conn }

func (p wsPair) Close() error {
	return errors.Join(p.client.Close(), p.backend.Close())
}

// handleGatewayAPI serves /gateway/* endpoints.
func (p *Proxy) handleGatewayAPI(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/gateway/handover" {
		p.handover.serve(w, r)
		return
	}
	if r.URL.Path == "/gateway/identity" {
		p.serveIdentity(w, r)
		return
	}
	if r.URL.Path == "/gateway/services" && r.Method == http.MethodGet {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(p.sup.List())
		return
	}

	const servicesPrefix = "/gateway/services/"
	// POST …/<name>/hold?reason=… stands the service's watchdog down (the
	// holder then stops the daemon); POST …/<name>/release starts it again and
	// re-arms the watchdog (Supervisor.Hold / Release).
	if strings.HasPrefix(r.URL.Path, servicesPrefix) && r.Method == http.MethodPost {
		rest := strings.TrimPrefix(r.URL.Path, servicesPrefix)
		name, action, ok := strings.Cut(rest, "/")
		if !ok || name == "" {
			http.NotFound(w, r)
			return
		}
		var snap ServiceSnapshot
		var err error
		switch action {
		case "hold":
			reason := strings.TrimSpace(r.URL.Query().Get("reason"))
			if reason == "" {
				http.Error(w, "a service hold needs ?reason=<why>: it is what /gateway/services shows while the service is down", http.StatusBadRequest)
				return
			}
			snap, err = p.sup.Hold(r.Context(), name, reason)
		case "release":
			snap, err = p.sup.Release(r.Context(), name)
		default:
			http.NotFound(w, r)
			return
		}
		if err != nil {
			if p.handover.forwardIfHandedOver(w, r, err) {
				return
			}
			switch {
			case errors.Is(err, ErrUnknownService):
				http.Error(w, err.Error(), http.StatusNotFound)
			case errors.Is(err, ErrServiceNotHeld):
				http.Error(w, err.Error(), http.StatusConflict)
			default:
				http.Error(w, action+" failed: "+err.Error(), http.StatusInternalServerError)
			}
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(snap)
		return
	}
	if strings.HasPrefix(r.URL.Path, servicesPrefix) && r.Method == http.MethodGet {
		name := strings.TrimPrefix(r.URL.Path, servicesPrefix)
		name = strings.TrimSuffix(name, "/status")
		snap := p.sup.Get(name)
		if snap == nil {
			http.Error(w, "unknown service: "+name, http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(snap)
		return
	}

	if r.URL.Path == "/gateway/deploy" || r.URL.Path == "/gateway/deploy/converge" {
		p.handleDeploy(w, r)
		return
	}

	if r.URL.Path == "/gateway/worktrees" && r.Method == http.MethodGet {
		list := p.reg.List()
		out := make([]WorktreeStatus, 0, len(list))
		for _, wt := range list {
			out = append(out, wt.Snapshot())
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(out)
		return
	}

	// Every open connection of every backend up (connections.go): what holds
	// one up. ?worktree=<name> narrows it to one.
	if r.URL.Path == "/gateway/connections" && r.Method == http.MethodGet {
		only := r.URL.Query().Get("worktree")
		now := time.Now()
		out := []BackendConnections{}
		for _, wt := range p.reg.List() {
			if only != "" && wt.Name != only {
				continue
			}
			if bc, ok := wt.connectionsOf(now); ok {
				out = append(out, bc)
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(out)
		return
	}

	const prefix = "/gateway/worktrees/"
	if strings.HasPrefix(r.URL.Path, prefix) {
		rest := strings.TrimPrefix(r.URL.Path, prefix)
		slash := strings.Index(rest, "/")
		if slash <= 0 {
			http.NotFound(w, r)
			return
		}
		name := rest[:slash]
		action := rest[slash+1:]
		if name == "" || strings.Contains(name, "/") {
			http.NotFound(w, r)
			return
		}
		wt := p.reg.Resolve(name)
		if wt == nil {
			http.Error(w, "unknown worktree: "+name, http.StatusNotFound)
			return
		}

		switch {
		case action == "restart" && r.Method == http.MethodPost:
			ctx := r.Context()
			// Optional body {"spec": …}: boot that candidate and commit it
			// (memory + spec.json) only once its backend serves (deploy_spec.go).
			cand, err := readRestartBody(r.Body)
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			if cand == nil {
				// No body: the caller is a build that just rewrote this
				// worktree's spec.json (a new dist path, a new server argv).
				// Adopt it BEFORE restarting: Restart snapshots wt.Spec() to
				// spawn with, so refreshing after would apply the new argv only
				// on some later respawn, and the build would report "deployed"
				// against the previous spec.
				p.reg.RefreshSpec(name)
			}
			if status, err := deployRestart(ctx, wt, cand, startCause(r, "restart route")); err != nil {
				if p.handover.forwardIfHandedOver(w, r, err) {
					return
				}
				http.Error(w, err.Error(), status)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"restarted":true}` + "\n"))
			return

		case action == "stop" && r.Method == http.MethodPost:
			// The idle sweeper's teardown, on demand: the backend exits, the
			// worktree stays registered at idle, and the next request
			// cold-starts it (the cold-start benchmark's reset step). Same
			// stop path and the same pinned rule as Registry.Sweep.
			//
			// ?hold=1: stop and HOLD it down — no request cold-starts it until
			// a deploy start (POST …/restart) does. The step before replacing
			// the namespace's data (Worktree.StopHeld).
			// &reason=<text>: why, in words for whoever loads the app
			// meanwhile — the held page shows it (held_page.go).
			if wt.Pinned() {
				http.Error(w, name+" is pinned and is never stopped", http.StatusConflict)
				return
			}
			held := r.URL.Query().Get("hold") == "1"
			// Not the request's own context: a caller that hangs up must not
			// turn the backend's SIGTERM grace into an instant SIGKILL
			// (terminateBackend ends the grace when its context does).
			stop := wt.Stop
			if held {
				reason := r.URL.Query().Get("reason")
				stop = func(ctx context.Context) error { return wt.StopHeld(ctx, reason) }
			}
			if err := stop(context.WithoutCancel(r.Context())); err != nil {
				if p.handover.forwardIfHandedOver(w, r, err) {
					return
				}
				if errors.Is(err, ErrStopping) {
					http.Error(w, "backend is stopping; retry shortly", http.StatusServiceUnavailable)
					return
				}
				http.Error(w, "stop failed: "+err.Error(), http.StatusInternalServerError)
				return
			}
			snap := wt.Snapshot()
			// Stop returns at once when another Stop is already tearing the
			// backend down; it has not exited yet, so do not report it stopped.
			if snap.State == StateStopping.String() {
				http.Error(w, "backend is stopping; retry shortly", http.StatusServiceUnavailable)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(snap)
			return

		case action == "logs" && r.Method == http.MethodGet:
			streamBackendLogs(w, r, wt, p.handover.replaced())
			return
		}
	}

	http.NotFound(w, r)
}

// deployRestart applies a deploy to wt, whatever it is doing: a hot restart
// when a backend serves, a deploy start when none does. A boot in flight (a
// start traffic asked for, or a hot restart's successor taking over from a
// backend that exited mid-restart) is waited out first and the deploy then
// applied to what it settled to — joining it would answer the build with a
// backend booted from the spec before this deploy. cand, when non-nil, is the
// spec to boot, committed only once its backend is ready (Restart,
// DeployStart); nil boots the current spec. Returns the HTTP status of a
// failure.
func deployRestart(ctx context.Context, wt *Worktree, cand *DeploySpec, cause string) (int, error) {
	for range 3 {
		switch state := wt.Snapshot().State; state {
		case "running", "restarting":
			if err := wt.Restart(ctx, cand); err != nil {
				return http.StatusInternalServerError, fmt.Errorf("hot restart failed: %w", err)
			}
			return http.StatusOK, nil
		case "idle", "broken":
			var err error
			if cand == nil {
				_, err = wt.Ensure(ctx, StartDeploy, cause)
			} else {
				err = wt.DeployStart(ctx, cand, cause)
				if errors.Is(err, errDeployRaced) {
					continue
				}
			}
			if err != nil {
				return http.StatusInternalServerError, fmt.Errorf("cold start failed: %w", err)
			}
			return http.StatusOK, nil
		case "starting":
			// Only a wait: its outcome is read back as the state the loop
			// switches on next (running → restart, broken → a deploy start).
			if err := wt.awaitBoot(ctx); err != nil {
				return http.StatusServiceUnavailable, fmt.Errorf("deploy gave up waiting on the boot in flight: %w", err)
			}
		default:
			return http.StatusServiceUnavailable, fmt.Errorf("backend is %s; retry shortly", state)
		}
	}
	return http.StatusServiceUnavailable, errors.New("backend is starting again; retry shortly")
}

// streamBackendLogs serves a Server-Sent Events stream of a worktree's
// backend stdout/stderr. On connect, one `event: history` message delivers
// the current ring buffer contents; each subsequent log line is sent as
// `event: entry`. The stream ends when the client disconnects.
//
// handedOver ends the stream when this generation is replaced (its state is
// this generation's ring): EventSource reconnects to the successor.
func streamBackendLogs(w http.ResponseWriter, r *http.Request, wt *Worktree, handedOver <-chan struct{}) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	snapshot, ch, unsub := wt.logBuf.Subscribe()
	defer unsub()

	historyPayload, err := json.Marshal(map[string]any{"entries": snapshot})
	if err != nil {
		return
	}
	if _, err := fmt.Fprintf(w, "event: history\ndata: %s\n\n", historyPayload); err != nil {
		return
	}
	flusher.Flush()

	pingTick := time.NewTicker(25 * time.Second)
	defer pingTick.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-handedOver:
			return
		case e, ok := <-ch:
			if !ok {
				return
			}
			payload, err := json.Marshal(e)
			if err != nil {
				continue
			}
			if _, err := fmt.Fprintf(w, "event: entry\ndata: %s\n\n", payload); err != nil {
				return
			}
			flusher.Flush()
		case <-pingTick.C:
			if _, err := fmt.Fprintf(w, ": ping\n\n"); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

// ─── pure helpers ────────────────────────────────────────────

// parseWorktree extracts the namespace from a Host header.
// Returns "" for loopback hostnames or anything not matching <name>.localhost.
// <name> may carry dots (`sonata.att-XXX`); see nameRegex in registry.go.
func parseWorktree(host string) string {
	h := hostOnly(host)
	switch h {
	case "localhost", "127.0.0.1", "::1":
		return ""
	}
	if !strings.HasSuffix(h, ".localhost") {
		return ""
	}
	// Multi-label names are legal: a namespace is `<composition>.<checkout>`
	// (`sonata.att-XXX.localhost`), with both sentinels elided so today's
	// single-label URLs are unchanged. The name is returned verbatim and
	// validated by `nameRegex` in Resolve/loadFile — the gateway never
	// decomposes it. The loopback short-circuit above must stay ahead of this,
	// since `127.0.0.1` and `::1` contain dots and colons of their own.
	name := strings.TrimSuffix(h, ".localhost")
	if target, ok := hostAliases[name]; ok {
		return target
	}
	return name
}

// hostAliases maps an extra host label onto the namespace it serves:
// `equin.localhost` is the main app. An alias is a Host spelling only — never a
// registry entry, socket or database — so it is resolved here, before anything
// looks the name up.
//
// KEEP IN SYNC with NAMESPACE_HOST_ALIASES in
// plugins/infra/plugins/namespace/core/namespace.ts — enforced by the
// `namespace:grammar-in-sync` check, which reads these literals.
var hostAliases = map[string]string{
	"equin": "singularity",
}

// backendRootPaths are the exact root paths, outside /api/ and /ws/, the
// backend answers: the crawlable plugin's robots.txt and sitemap.xml, built per
// request from the composition's declared website pages (404 when it has none,
// which a crawler reads as allow-all). Exact matches only — `/robots.txt.bak`
// or `/sitemap.xml/x` stay static paths. Forwarded whether or not the dist has
// a snapshot: the backend, not the gateway, knows the pages.
var backendRootPaths = map[string]bool{
	"/robots.txt":  true,
	"/sitemap.xml": true,
}

func isBackendPath(p string) bool {
	return strings.HasPrefix(p, "/api/") || strings.HasPrefix(p, "/ws/") || backendRootPaths[p]
}

// startCause describes the request that asks for a backend, for the spawn's
// log line (Ensure logs it only when the call begins a spawn): what kind of
// request, its method and path, and the headers that say who sent it — fetch
// metadata, Origin, User-Agent. A backend that cannot boot is respawned by
// whoever keeps asking; this is the only record of who that is.
func startCause(r *http.Request, kind string) string {
	return fmt.Sprintf("%s %s %s dest=%q mode=%q origin=%q ua=%q", kind, r.Method, r.URL.Path,
		r.Header.Get("Sec-Fetch-Dest"), r.Header.Get("Sec-Fetch-Mode"), r.Header.Get("Origin"), r.Header.Get("User-Agent"))
}

// startReasonOf classifies a backend-bound request: StartBrowser for a
// browser waiting on the result — a document navigation, or a WebSocket a
// page opened (browsers send Sec-Fetch-Mode: websocket plus the page's
// Origin) — and StartBackground for everything else, the app's own fetch()es
// included: by then its document load has already started the backend.
func startReasonOf(r *http.Request) StartReason {
	if r.Header.Get("Sec-Fetch-Dest") == "document" {
		return StartBrowser
	}
	if isWebSocketUpgrade(r) && r.Header.Get("Sec-Fetch-Mode") == "websocket" && r.Header.Get("Origin") != "" {
		return StartBrowser
	}
	return StartBackground
}

func isWebSocketUpgrade(r *http.Request) bool {
	return strings.EqualFold(r.Header.Get("Upgrade"), "websocket")
}

// handleDeploy serves main's deploy trigger (main_deploy.go):
//
//	GET  /gateway/deploy           its state: the ref seen, a run going, pending edges, the last run
//	POST /gateway/deploy/converge  an edge, {"cause": "…"} — 202 once recorded
//
// Both answer 404 when this gateway deploys nothing (no -main-checkout), so a
// backend asking an older or a release gateway is told rather than ignored.
func (p *Proxy) handleDeploy(w http.ResponseWriter, r *http.Request) {
	if p.deployer == nil {
		http.Error(w, "this gateway runs no main deploy (started without -main-checkout); ./equin start --force installs the current one", http.StatusNotFound)
		return
	}
	switch {
	case r.URL.Path == "/gateway/deploy" && r.Method == http.MethodGet:
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(p.deployer.Status())
	case r.URL.Path == "/gateway/deploy/converge" && r.Method == http.MethodPost:
		var body struct {
			Cause string `json:"cause"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil || body.Cause == "" {
			http.Error(w, `body must be {"cause": "<why>"}`, http.StatusBadRequest)
			return
		}
		p.deployer.Trigger("requested: " + cutLine(body.Cause))
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		_ = json.NewEncoder(w).Encode(p.deployer.Status())
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}
