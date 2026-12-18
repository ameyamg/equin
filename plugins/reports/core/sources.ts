// Report origins, split by who may report them. ReportSource is derived from the
// arrays so the union and the runtime allow-lists can never drift. Lives in
// core (not the plugin-private shared/) so cross-plugin recorders — e.g.
// slow-ops' record-slow-op — can narrow against the canonical union instead of
// re-declaring their own literal copy.
export const SERVER_REPORT_SOURCES = [
  "server-uncaught",
  "server-unhandled",
  "server-caught",
  "server-slow-op",
  "server-queue-monitor",
  "server-live-state-monitor",
  "server-op-rate-monitor",
  "server-client-rate-monitor",
  "server-read-set-monitor",
  "server-boot-budget-monitor",
  // The daily restart-cost ranking (debug/restart-cost): the ops whose work
  // was held as evidence of restarts' recoveries, totalled over a day. A
  // scheduled observation, not an error anyone caught.
  "server-restart-cost",
  "server-boot-monitor",
  "server-boot-watchdog",
  "server-session-monitor",
  "server-transcript-watcher",
  "server-duress-shed",
  // The reports engine's own fan-out rollup: filed by recordReport when a kind
  // blows past its per-window distinct-fingerprint ceiling and the alerts are
  // collapsed into one accounting row.
  "server-report-storm",
  "server-duress-monitor",
  "server-stall-monitor",
  // The database lock watch (database/lock-watch): a session held others back,
  // or sat idle inside a transaction, past its bound. A scheduled observation
  // of the database, not an error anyone caught.
  "server-db-lock-watch",
  // The unusual-refusals watch (debug/http-refusals): an endpoint began
  // answering a 4xx it had not given in 7 days, or far above its normal rate.
  // An observation of the backend's answers, not an error anyone caught.
  "server-refusal-watch",
  // Main's daily upstream check: the repo this checkout was cloned from has
  // commits local `main` does not. Its own source because nothing failed — it
  // is a scheduled observation of another repository, not an error anyone
  // caught.
  "server-upstream-monitor",
  // The host file-I/O detector (infra/host/io-health): the fs-latency
  // monitor's log showed a sustained degradation of this machine's disk or
  // file system. A scheduled observation of the host, not an error anyone caught.
  "server-host-io-monitor",
  // A whole live set (network/live `all: { unbounded: { reason, budget } }`)
  // loaded past its declared budget: its reason no longer holds.
  "server-live-set-budget",
  // A side table folded into pushed live sets (`all`, a preloaded window)
  // written past its budget: an exposure missing its `writeHot` declaration.
  "server-pushed-fold-writes",
  "server-cost-monitor",
  // Model discovery (conversations/model-provider/catalog): the Claude CLI's
  // model menu named something outside the model id grammar, or left out a
  // family. An observation of the bundled Claude Code, not an error anyone caught.
  "server-model-discovery",
  // The compaction-context delivery check (conversations/compaction-context/
  // delivery-check): an agent's transcript shows that the context handed back
  // after a compaction did not reach it whole — the Claude CLI cut the hook's
  // output. An observation of the bundled Claude Code, not an error anyone caught.
  "server-compaction-context",
  // The boot-time audit of this namespace's saved settings: some of the user's
  // own config overrides sit where no live config reads them any more (a plugin
  // was removed, or moved onto a destination that already had settings).
  "server-config-audit",
  // The Google place provider (page/place/google) was handed a place type its
  // copy of Google's Table A lacks. An observation of Google's taxonomy moving,
  // not an error anyone caught: the place still resolved.
  "server-place-google",
  // The tab-memory climb watch (debug/profiling/tab-memory): a Chrome renderer
  // of the user's Chrome sat past its memory bar, or kept climbing. A scheduled
  // observation of the user's browser, not an error anyone caught.
  "server-tab-memory-monitor",
  // A build of main ended `failed` (build/failure-report): told by main's
  // backend from the run's ledger row and transcript. Not an error anyone
  // caught in this process — the build is another process's verdict.
  "server-build",
  // A test file of main went from passing to failing, confirmed by a second
  // failing run (debug/tests/failing-report): told by main's backend from the
  // idle test runner's verdicts. The tests' verdict, not an error anyone caught.
  "server-idle-tests",
  // A report a backend filed synchronously on its way out of a DELIBERATE
  // `process.exit()` — not a crash (nothing threw) and not a caught error
  // (nobody is still running to catch it). Its own source because that
  // distinction is the whole content of the report: the process decided its
  // state was unrecoverable and said so before leaving.
  "server-fatal",
  // A watched GitHub workflow run failed (integrations/github-events): told by
  // main's backend from GitHub's own delivery (or the catch-up listing of a
  // forwarder start). Another system's verdict, not an error anyone caught.
  "server-github-events",
  // A registered external project's declared command fails on its main
  // (conversations/workspace/repo/project-runs): the project's own verdict,
  // seen when its run on main closes. Not an error in equin's code.
  "server-project-runs",
  // A deployed site's public URL failed main's once-a-minute probe through
  // Cloudflare (apps/deploy/box-link/link's public-path probe) for several
  // minutes running. A scheduled observation of the public path, not an
  // error anyone caught.
  "server-site-probe",
  // A step of a deployed site's mail path failed a check (apps/deploy/
  // site-messages/mail-flow): Resend's delivery event on a send to the site's
  // own address, a mail check that never arrived, or the domain's MX / Email
  // Routing rule. An observation of another system, not an error anyone caught.
  "server-mail-flow",
  // A deployed server's operating system stood behind past its grace
  // (apps/deploy/box-os): a reboot pending, security updates waiting, apt's
  // lists stale, Caddy behind, the release's support ending. An observation of
  // the box, read over its read-only account — not an error anyone caught.
  "server-box-os",
  // A deploy run whose own script or command broke on the box (apps/deploy/
  // deployments): the CLI connected, ran equin's generated converge / ship /
  // restart step, and it exited non-zero — a bug in equin's deploy code, not a
  // refusal the user acts on. Filed when the run's verdict is stamped.
  "server-deploy-run",
  // A report filed by a process with NO server — a CLI run, a supervised child —
  // through the report outbox (plugins/reports/plugins/outbox), and recorded by
  // main's drain. Server-only so the browser endpoint cannot claim it: nothing
  // over HTTP comes from a CLI.
  "cli",
  // An error a deployed website's anonymous VISITOR hit, pulled from the site's
  // box by the computer (apps/deploy/site-reports/import). Server-only so the
  // browser endpoint cannot claim it, and untrusted
  // (UNTRUSTED_REPORT_SOURCES): strangers wrote its content.
  "website-visitor",
] as const;
export const CLIENT_REPORT_SOURCES = [
  "browser-error",
  "browser-rejection",
  "react-boundary",
  "client-endpoint",
  "live-state-wedge",
  "client-slow-op",
  "client-render-loop",
  // A browser tab's main thread froze (reports/main-thread-stall): filed by a
  // live tab of the origin on the frozen one's behalf.
  "client-main-thread-stall",
  // A click / key press whose next paint came late (reports/main-thread-stall's
  // slow interactions), filed by the tab itself.
  "client-slow-interaction",
  "client-optimistic-divergence",
  // The server permanently rejected an optimistic op or a detached write
  // (reports/optimistic-rejection) — the user's edit was lost.
  "client-optimistic-rejection",
  // Retired: the old pending-turn store's turn-unconfirmed reports. Nothing
  // files it now; kept so existing rows still parse.
  "client-turn-unconfirmed",
  "client-live-state-stale-drop",
  // A server error a browser host caught in its worker (the page's own
  // in-browser server: a live loader's failure, a route handler's throw),
  // handed to the page with its stack (browser-server's `server-error`) — the
  // worker runs no reports engine, so the page files it (reports/crash).
  "client-browser-host",
  // A live read whose query gained an error (reports/resource-errors) — one per
  // failing (key, params) episode, however many hooks observe it.
  "client-resource-error",
  "client-caret-flight",
  "client-adaptive-bar",
  "client-viewport-escape",
  // A popover control panel whose page is wider than the panel
  // (reports/panel-overflow).
  "client-panel-overflow",
  // A windowed list whose scroller grows with its content, so it draws every
  // row (reports/unbounded-window).
  "client-unbounded-window",
  // An open popover's anchor left the document or went display: none
  // (reports/popover-anchor-lost).
  "client-popover-anchor-lost",
  // The element the reader pressed in a scroller moved with no scroll input
  // from them (reports/scroll-anchor-moved).
  "client-scroll-anchor-moved",
  // An app sidebar's icon rail drew a glyph off its axis
  // (reports/rail-cell-fault).
  "client-rail-cell-fault",
  // A collapsible's trigger opened onto content that did not fold with motion
  // (reports/unanimated-disclosure).
  "client-unanimated-disclosure",
  // A painted ring cut by a clip or covered by an opaque box
  // (reports/ring-cut).
  "client-ring-cut",
  // A dispatch slot fell back inside a PluginScope though the page holds a
  // matching contribution the scope dropped (reports/scoped-out-dispatch).
  "client-scoped-out-dispatch",
  // A tool took an input its transcript card's schema rejects
  // (reports/tool-input-drift).
  "client-tool-input-drift",
  "client-collab-hydration",
  "client-page-undo-conflict",
  "client-theme-resolution",
  // A symbol drawn in the scope of a strict icon family that does not map it
  // (reports/icon-family-gap): the scope shows the family's gap glyph.
  "client-icon-family-gap",
  // A held icon sprite without the symbol an <Icon> draws
  // (reports/icon-missing-glyph): the build's icon manifest missed the name.
  "client-icon-missing-glyph",
  "boot-snapshot",
  // A Core.Boot task failed or ran past App's boot deadline (web-core's
  // boot-tasks): the page is showing its boot waiting / error screen.
  "client-boot-task",
  // The boot sequence itself threw before the app rendered (web-core's App):
  // the page shows "Couldn't start the app" instead of the app.
  "client-boot-crash",
  // The loaded plugins disagree with the list catalog the page was shipped,
  // once every plugin loaded (web-sdk's `catalogMismatches`): an entry the
  // catalog holds that never loaded (a missing companion: its owner degrades
  // with no error of its own), or an entry whose fact differs from the build's.
  "client-list-catalog",
  // Retired: web-sdk's repo-wide companion manifest check, folded into the
  // list catalog check above. Nothing files it now; kept so existing rows
  // (and reports imported from older builds) still parse.
  "client-missing-companion",
  // Voice mode lost its voice, its microphone or the reply's stream mid-way
  // (conversations/conversation-view/voice-mode): the surface says so in
  // yellow, and this files it.
  "client-voice-mode",
  "plugin-load",
  "client-storage",
  // A stored entry ANOTHER build's schema wrote that this tab cannot read
  // (web-storage's `other-schema`; the entry is left in place). From an
  // outdated tab: a newer build's entry (skew, proven by the bundle
  // comparison — reports/core's SKEW_PROOF). From a current tab: an older
  // schema's entry this build neither reads nor migrates (a bug).
  "client-storage-other-schema",
  // React state the user changed that a remount threw away (reports/
  // reload-loss): the dev unmount detector saw a page-level place unmount
  // with it neither kept nor marked transient. Developer mode only.
  "client-reload-loss",
  // A tab recording's upload request failed (companions/browser-extension/
  // recorder's relay page): whatever the status, the recording stopped early.
  "client-tab-recorder",
] as const;
export type ReportSource =
  | (typeof SERVER_REPORT_SOURCES)[number]
  | (typeof CLIENT_REPORT_SOURCES)[number];
