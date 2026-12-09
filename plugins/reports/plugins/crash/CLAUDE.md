# crash

## What makes one crash one row

`crashFingerprint` hashes the first identity the occurrence actually carries:

1. **Its stack** — top 3 normalized frames, prefixed by the error type.
2. **A caller-declared `errorType`, no stack** — `PaneRestoreCorrupt`,
   `JobDeadline`, `LiveStateWedge:<disc>`, `PluginLoadError <path>`,
   `EndpointError <status> <route>` pass this ON PURPOSE so a family of varying
   messages collapses onto one row. Don't "improve" it by folding the message in.
3. **The message**, when there is neither (browser `window.onerror` with no
   `Error`, server call sites passing `stack: null`), with the per-occurrence
   tokens normalized away so a recurring failure still accumulates on one row.

Whatever the branch, a `scope` is prefixed: what a shared throw site failed
for. Filers derive it from the error with `packages/error-subject`'s
`crashFieldsOf` (a `SubjectError`'s subject, the cause's class code such as a
SQLSTATE, plus the caller's own — a job's name), never by copying `name` /
`stack` by hand (`error-subject/crash-fields-of`). That is what splits the one
migration runner's failures into one row per migration and error class.

`core/crash-kind.test.ts` pins branch 1 and 2 as literal hashes: they reproduce
the pre-2026-09 input byte for byte, so live report rows keep their identity.
Add a case there before changing any of this.

## A fetch with no answer needs a host that answers

An unhandled rejection that is a fetch with no HTTP answer at all (an
`EndpointNetworkError`, or a browser's bare fetch `TypeError` — "Failed to
fetch", "NetworkError when attempting to fetch resource.", "Load failed") is
filed only once the page's own host answers HTTP (`reachHost`, infra/health —
the signal the live-state wedge watchdog files on). Host answers → the network
is up and the request still failed (CORS, a blocked URL, a server that drops
it): filed — a page fetch's rejection names its URL and caller
(`FetchRequestError`, request-guard; the test reads its `browserMessage`). No answer either → the visitor's network (an offline laptop, a
phone's backgrounded tab), or the whole host: a console warning, no report.
`web/internal/fetch-no-answer.ts`.

This is a backstop, not where expected losses are handled. A caller to whom a
lost send is harmless handles it itself (`isLostInTransit`, infra/endpoints),
so its loss never reaches here: the page-telemetry beacons (analytics collect,
the slow-op queue) do. The probe cannot judge them anyway — it runs after the
loss, so a beacon cut off while the tab was hidden met a host that answered
again by then and was filed (equin.ai, 2026-11-19 → 11-22: 49 analytics
collect `EndpointNetworkError`s across 6 reports, all after the probe landed).
Never add a filter here for one more kind of loss: fix the caller.

## A page leaving is not a crash

When a document goes away (navigation, reload, closed tab, removed frame),
WebKit rejects every pending or held Web Lock promise (`navigator.locks.request`
/ `.query`) and pending `permissions.query` with `AbortError: Promise was
rejected because the browsing context is going away`. A lock held for the page's
lifetime is released that way, so every Safari page leaving produced one
unhandled, stackless rejection. The collector recognises that exact,
browser-owned DOMException and warns instead of filing; any other AbortError is
filed, except a cancellation the page asked for (below). `web/internal/context-teardown.ts`.

Firefox does its own version for module loads: once `beforeunload` has run,
every `import()` in flight rejects with "error loading dynamically imported
module", the page still visible and before `pagehide` — a navigation that
stays (a download link) included. A load that can be asked again does so
(web-sdk's `loadAcrossReachLoss`); a bare `import()` whose rejection reaches
the collector while that navigation is under way is warned, not filed
(web-sdk's `isCancelledByNavigation`: from `beforeunload` until the visitor
points at the page again or it is shown from the back/forward cache). A stopgap
for the ~190 bare import sites (task-1796017489-x1ctl3);
report-1794609421-fk1a49.

WebKit does the same with no event to read: iOS never fires `beforeunload`
(every iOS browser is WebKit), nor does desktop WebKit for a navigation to
another site. Imports in flight reject with "Importing a module script
failed." ~5 ms after the navigation starts, and for a navigation within the
site every request the page makes after it is refused ("Load failed", ~1 ms —
measured in Playwright WebKit). So an import whose module the browser never
got (web-sdk's `moduleLoadFailureOf` → `fetch`) goes through the host probe
above, like a fetch with no answer: no answer → not filed. equin.ai/, iOS
Chrome, 2026-12-02 21:10 UTC: the visitor navigated 0.9 s into the load, the
reports were queued and sent by the pagehide flush (report-1794609421-fk1a49
regressed). The plugin loader asks the same question itself (web-sdk's
`loadAcrossReachLoss`, `askPageHost`).

## A cancellation the page asked for is not a crash

Work the page cancels on purpose is cancelled through packages/cancellation's
`createCancellation`, whose abort reason is a `CancelledByCaller` (still an
AbortError). Our own chains handle it, but a promise someone else derived from
the work can leave it unhandled: a browser extension's page-world `fetch`
wrapper with a `.then` side chain that catches nothing turned the hold watch's
abort on unmount into "AbortError: signal is aborted without reason", filed as
a crash in our effect cleanup (equin.ai/demo, report-1796790977-q2i10n). The
collector warns instead of filing any rejection whose reason is a
`CancelledByCaller`. This is not one more kind of loss filtered: the caller is
code we cannot fix, and the reason proves the abort was asked for. The cost: an
unhandled cancellation of our own is not filed either (a stack names where the
reason was made, not who dropped it).

## A browser extension's error says so

A browser extension's page-world script throws into the page's window error
handler, and Firefox and WebKit attribute its frames to the document's own
URL (Dark Reader's stylesheet proxy:
`overrideProperty/<@https://equin.ai/demo:51:24`). So "on our origin" does
not prove a frame is ours. A window error or unhandled rejection therefore
carries `codeOrigin` (`core/code-origin.ts`, `stackCodeOrigin`):

- `page`: a frame is a script file the page loaded from its origin, or a
  function one of the document's inline `<script>`s names;
- `foreign`: every frame is provably elsewhere (another origin, an extension
  scheme, or the document at a function no inline script names);
- `unknown`: anything undecidable.

A window error the browser **muted** can be `foreign` too. An error raised in
a classic script whose response is not CORS-same-origin reaches the page as
`"Script error."`, line 0, no error object (the HTML spec's muted errors).
equin's own scripts never raise one: each is a module (muted flag always
false) or the document's own inline script. But a cross-origin library the
page loads (YouTube's iframe API, Google Maps) throwing on a call of ours
reaches us muted too, so the verdict is `foreign` only while the document
holds no cross-origin http(s) `<script src>`. Otherwise the error is left
unjudged. equin.ai: 344 of them, 2026-11-18 → 11-26, all with no stack
(report-1795714186-8inqlu). `web/internal/muted-error.ts`.

An unhandled rejection raised in another JavaScript world is `foreign` too,
however stackless. An extension's content script runs in an isolated world
with its own `Promise`; Chromium and Firefox never deliver that world's
unhandled rejections to the page, but WebKit does, and the event's `promise`
is then not an instance of the page's `Promise`. Every promise the page's own
code delivers here is of its realm, so that alone proves it (Dark Reader's bare-string
`Unable to load image data:image/svg+xml…` on iOS Safari).
`web/internal/foreign-rejection.ts`.

The verdict never mutes anything. A `foreign` crash is still filed; its task
title reads `[not our code]` and the website-visitor import keeps the
verdict as a typed field with a "Not our code" badge.

## The page shell's own report arrives through the collector

The shell's inline boot-failure script (`framework/web-core`'s `index.html`)
reports a boot file that failed to load. Before the app entry runs, it POSTs
`/api/reports` itself; once the entry has installed the page request guard a
raw POST is refused (and on the website there is no engine to POST to), so it
pushes the body onto `SHELL_REPORT_QUEUE_GLOBAL` instead. The collector takes
that queue when it mounts (`web/internal/shell-reports.ts`): it reports what is
queued, then every later push at once, through `report()` — the page's own
channel.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Crash report kind: browser crash collector and the Debug → Reports summary view. Crash report kind: validates crash payloads, fingerprints by error + stack, and renders per-crash tasks.
- Web:
  - Contributes:
    - `Core.Root` → `CrashCollector`
    - `ReportSinks.Collector` "framework.browser-server"
    - `ReportSinks.Collector` "infra.health"
    - `ReportSinks.Collector` "primitives.dom.element-size.resize-loop-trace"
    - `ReportSinks.Collector` "primitives.error-boundary"
    - `ReportSinks.Collector` "primitives.networking.request-guard"
    - `Reports.KindView` → `CrashSummary`
  - Uses:
    - `framework/browser-server.hostServerErrorSink`
    - `infra/endpoints.EndpointAgentWriteRefusedError`
    - `infra/health.reachHost`
    - `infra/health.wedgeReportSink`
    - `primitives/dom/element-size/resize-loop-trace.claimsResizeLoopError`
    - `primitives/dom/element-size/resize-loop-trace.resizeLoopReportSink`
    - `primitives/error-boundary.boundaryReportSink`
    - `primitives/networking/request-guard.RawApiRequestError`
    - `primitives/networking/request-guard.requestGuardReportSink`
    - `primitives/report-sink.drain`
    - `primitives/ui-context.nearestOwner`
    - `primitives/ui-context.nearestSource`
    - `reports.report`
    - `reports.Reports`
    - `reports/collectors.ReportSinks`
  - Exports (values): `pageCodeOrigin`
- Server:
  - Contributes: `report-kind` "crash"
  - Uses: `reports.ReportKind`
- Core:
  - Uses:
    - `packages/error-subject.normalizeMessage`
    - `packages/list-bound.cappedList`
    - `primitives/ui-context.UiContextMetaSchema`
    - `reports.ReportFingerprintContext`
    - `reports.withoutFitNote`
  - Exports (types):
    - `CodeOrigin`
    - `CrashPayload`
    - `ResizeLoopTrace`
  - Exports (values):
    - `CodeOriginSchema`
    - `crashFingerprint`
    - `CrashPayloadSchema`
    - `formatResizeLoopTrace`
    - `RESIZE_LOOP_OBSERVATIONS_MAX`
    - `RESIZE_LOOP_TARGETS_MAX`
    - `ResizeLoopTraceSchema`
    - `SHELL_REPORT_QUEUE_GLOBAL`
    - `stackCodeOrigin`
- Cross-plugin:
  - Imported by:
    - `apps/deploy/site-reports/import`
    - `infra/jobs/attempt-audit`
    - `reports/failed-action`

<!-- AUTOGENERATED:END -->
