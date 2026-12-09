import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import type { TSESTree } from "@typescript-eslint/utils";

const createRule = lintRuleCreator(import.meta.url);

// Code the page runs: `web/`, and `core/` (importable by every runtime, the
// browser's included). The page's crash collector is where an abort's
// rejection surfaces as a report (report-1796790977-q2i10n).
const IN_SCOPE_SEGMENTS = ["/web/", "/core/"];

/** `new AbortController()` / `new globalThis.AbortController()`. */
function isAbortControllerNew(node: TSESTree.NewExpression): boolean {
  const callee = node.callee;
  if (callee.type === "Identifier") return callee.name === "AbortController";
  return (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.property.type === "Identifier" &&
    callee.property.name === "AbortController"
  );
}

// No flaw: the platform's AbortController cannot be taken out of the realm,
// and its `abort()` with no argument rejects with an anonymous DOMException;
// createCancellation is the API without that spelling. Partial by design: a
// controller aborted with a reason of its own type (a timeout, a cut read) is
// a sanctioned exemption, and `AbortSignal.timeout` is the deadline rules'
// concern (packages/deadline).
export default createRule({
  name: "no-anonymous-abort",
  meta: {
    type: "problem",
    docs: {
      description:
        "Browser code cancels its own work through `createCancellation(what)` " +
        "(`@plugins/packages/plugins/cancellation/core`), never a bare " +
        "`AbortController`: its `abort()` rejects with an anonymous " +
        "DOMException that, surfacing from a promise someone else left " +
        "unhandled, is filed as a crash (report-1796790977-q2i10n).",
    },
    schema: [],
    messages: {
      anonymousAbort:
        "Use `createCancellation(what)` from " +
        "`@plugins/packages/plugins/cancellation/core` instead of " +
        "`new AbortController()`: its `cancel()` aborts with a " +
        "`CancelledByCaller` naming the work (still an AbortError), which the " +
        "crash collector knows was asked for. A bare `abort()` rejects with an " +
        "anonymous DOMException that reads as a crash wherever a promise of " +
        "the work goes unhandled — a browser extension's fetch wrapper " +
        "included (report-1796790977-q2i10n).",
    },
  },
  defaultOptions: [],
  create(context) {
    const filename = (context.filename ?? "").split("\\").join("/");
    if (!IN_SCOPE_SEGMENTS.some((s) => filename.includes(s))) return {};
    return {
      NewExpression(node: TSESTree.NewExpression) {
        if (isAbortControllerNew(node))
          context.report({ node, messageId: "anonymousAbort" });
      },
    };
  },
});
