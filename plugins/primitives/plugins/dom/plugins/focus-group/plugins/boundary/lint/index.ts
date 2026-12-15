import portalIsAFocusScope from "./portal-is-a-focus-scope";
import type { LintContribution } from "@plugins/framework/plugins/tooling/plugins/lint/core";

/**
 * `portal-is-a-focus-scope`: every portal (react-dom's `createPortal`, a
 * base-ui `<X.Portal>`) is a focus scope, so no portalled surface joins the
 * arrow-key walk of the page behind it. Sanctioned only for this plugin's own
 * scoped `createPortal` (its `exempt/index.ts`).
 */
export default {
  name: "focus-scope",
  rules: {
    "portal-is-a-focus-scope": portalIsAFocusScope,
  },
  noDebt: ["portal-is-a-focus-scope"],
} satisfies LintContribution;
