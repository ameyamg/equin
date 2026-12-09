import { useEffect } from "react";
import { report } from "@plugins/reports/web";
import { claimsResizeLoopError } from "@plugins/primitives/plugins/dom/plugins/element-size/plugins/resize-loop-trace/web";
import { EndpointAgentWriteRefusedError } from "@plugins/infra/plugins/endpoints/web";
import { reachHost } from "@plugins/infra/plugins/health/web";
import { isCancelledByNavigation } from "@plugins/framework/plugins/web-sdk/core";
import { isCancelledByCaller } from "@plugins/packages/plugins/cancellation/core";
import { RawApiRequestError } from "@plugins/primitives/plugins/networking/plugins/request-guard/web";
import {
  describeErrorEvent,
  describeRejection,
} from "../internal/describe-caught";
import { isContextTeardown } from "../internal/context-teardown";
import { fileUnlessOffline } from "../internal/fetch-no-answer";
import { takeShellReports } from "../internal/shell-reports";
import { crashFieldsWithOrigin } from "../internal/code-origin";
import { isForeignMutedError } from "../internal/muted-error";
import { isForeignRealmRejection } from "../internal/foreign-rejection";

// A Core.Root side-effect component (the old reports ReportCollector, now owned
// by the crash kind). It owns the two browser crash signals that are window
// events — window errors and unhandled rejections — and funnels them into the
// generic report() entry point with kind "crash", wrapping the crash-specific
// fields into the `data` payload. The crash signals other plugins emit into
// their own sinks (React error-boundary catches, live-state wedges, the page
// request guard's refusals, traced ResizeObserver loops) are drained by
// `ReportSinks.Collector` contributions instead (../internal/crash-sinks.ts).
// Renders nothing.
export function CrashCollector() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      // A request-guard refusal is filed once, through its own sink (drained by
      // collectRequestGuardCrash, which also gets the ones raised before any
      // handler attached); the guard's
      // `reportError` echo of it is not a second crash.
      if (e.error instanceof RawApiRequestError) return;
      // A ResizeObserver loop is filed by the resize-loop tracer's sink
      // (collectResizeLoopCrash), a frame later, with the observers that caused it.
      if (claimsResizeLoopError(e)) return;
      const err = e.error instanceof Error ? e.error : null;
      void report({
        kind: "crash",
        source: "browser-error",
        message: describeErrorEvent(e),
        url: window.location.href,
        userAgent: navigator.userAgent,
        // No Error object: no type either, so the message is the identity.
        // Muted by the browser with no library of the page's to blame: an
        // extension's script, not ours (`internal/muted-error.ts`).
        data:
          err !== null
            ? crashFieldsWithOrigin(err)
            : isForeignMutedError(e)
              ? { errorType: null, stack: null, codeOrigin: "foreign" }
              : { errorType: null, stack: null },
      });
    };

    const onRejection = (e: PromiseRejectionEvent) => {
      // Main refusing an agent session's write is by design (main is read-only
      // for agents), not a crash: a fire-and-forget write it refuses (a
      // notification the "Request failed" toast posts, a rank write) must not
      // file one report per click.
      if (e.reason instanceof EndpointAgentWriteRefusedError) return;
      // Filed through the request guard's sink already (see onError).
      if (e.reason instanceof RawApiRequestError) return;
      // An abort the page's own code asked for (createCancellation): work it
      // cancelled, not a failure — whoever left this promise unhandled. Ours
      // handle it; on equin.ai/demo a visitor's extension had wrapped
      // `window.fetch` with a side chain that catches nothing, so the hold
      // watch's abort on unmount surfaced there (report-1796790977-q2i10n).
      // No flaw: a rejection's stack is where its reason was made, so the page
      // cannot tell that foreign chain from one of its own — an own unhandled
      // cancellation is not filed either (packages/cancellation CLAUDE.md).
      if (isCancelledByCaller(e.reason)) {
        console.warn(
          `[reports] not filed — a promise rejected by a cancellation the page asked for: ${String(e.reason)}`,
        );
        return;
      }
      // WebKit rejecting a lock / permission promise because this document is
      // going away: the page leaving, not a bug (`internal/context-teardown.ts`).
      if (isContextTeardown(e.reason)) {
        console.warn(
          `[reports] not filed — the browser rejected a promise because this page is going away: ${String(e.reason)}`,
        );
        return;
      }
      // A module load this page's own navigation cancelled (Firefox rejects
      // every import in flight once `beforeunload` has run, the page still
      // visible): the visitor leaving, not a bug (web-sdk's page-reach).
      if (isCancelledByNavigation(e.reason)) {
        console.warn(
          `[reports] not filed — a module load was cancelled by this page's navigation: ${String(e.reason)}`,
        );
        return;
      }
      const err = e.reason instanceof Error ? e.reason : null;
      // Read now: the page may have moved on by the time the host answers.
      const message = describeRejection(e);
      const url = window.location.href;
      // A fetch that got no answer is filed only when this page's host
      // answers HTTP — otherwise it is the visitor's network, not the page
      // (`internal/fetch-no-answer.ts`).
      void fileUnlessOffline(
        e.reason,
        () =>
          void report({
            kind: "crash",
            source: "browser-rejection",
            message,
            url,
            userAgent: navigator.userAgent,
            // No Error object: no type either, so the message is the identity.
            // A promise of another realm: an extension's isolated world, which
            // WebKit hands to the page — not ours (`internal/foreign-rejection.ts`).
            data: isForeignRealmRejection(e)
              ? { errorType: null, stack: null, codeOrigin: "foreign" }
              : err === null
                ? { errorType: null, stack: null }
                : crashFieldsWithOrigin(err),
          }),
        reachHost,
      );
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    // The page shell's own inline reporter (a boot file that failed to load)
    // cannot send once the request guard is installed: it queues its report
    // for this collector, which sends it through report().
    const releaseShellReports = takeShellReports();

    return () => {
      releaseShellReports();
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
