import type { ContentTrust } from "@plugins/infra/plugins/paths/plugins/file-systems/core";
import type { InlineFrameAllowance } from "@plugins/primitives/plugins/embed/plugins/frame/web";

/**
 * The policy a page the user owns runs under (a file on their disk, in their
 * browser storage, in a checkout). The frame is already an opaque origin
 * (sandbox without `allow-same-origin`), so it cannot READ the app; this stops
 * it from SENDING to it — a script, image, form or fetch aimed at
 * `http://*.localhost` would otherwise reach the app's endpoints (a CSRF from a
 * downloaded file). Everything is limited to `https:` / `data:` / `blob:`,
 * which no local endpoint answers on.
 */
const OWN_CSP = [
  "default-src https: data: blob: 'unsafe-inline' 'unsafe-eval'",
  "form-action https:",
  "base-uri 'none'",
].join("; ");

/**
 * The policy a stranger's page runs under (a mail attachment): nothing it
 * names is fetched — no script, no remote image (a tracking pixel would tell
 * the sender it was opened, and from where), no stylesheet, font or frame
 * from anywhere; only what it carries inline (`data:` images and fonts,
 * inline styles).
 */
const UNTRUSTED_CSP = [
  "default-src 'none'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "style-src 'unsafe-inline'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

/**
 * What the frame of a page of each trust may do. Its own page runs as a page
 * does (scripts, forms, dialogs, links in a new tab). A stranger's page runs
 * nothing — no script (which also stops a `<meta refresh>`: a frame without
 * scripts has no automatic features), no form — and its links open in a new
 * tab, outside the sandbox (`isolateHtml` targets every link there), as a
 * mail body's do.
 */
export function frameAllowances(
  trust: ContentTrust,
): readonly InlineFrameAllowance[] {
  return trust === "own"
    ? ["scripts", "popups", "forms", "modals"]
    : ["popups", "popups-to-escape-sandbox"];
}

const DOCTYPE = /^\s*<!doctype[^>]*>/i;

/**
 * The page's markup with the policy of its trust placed before anything of
 * its own. Right after the doctype (keeping standards mode): the parser opens
 * an implicit `<head>` for the `<meta>`, so it applies before the first
 * script or image the page carries, and a policy once applied cannot be
 * removed by the page.
 */
export function isolateHtml(html: string, trust: ContentTrust): string {
  const csp = trust === "own" ? OWN_CSP : UNTRUSTED_CSP;
  // A stranger's link opens a tab, never in the frame: a page navigated in
  // would carry none of this policy (its trackers would load). The first
  // `<base target>` is the document's; a later one of the page's is ignored,
  // and `base-uri 'none'` refuses any `<base href>` it brings.
  const lead = trust === "own" ? "" : '<base target="_blank">';
  const meta = `${lead}<meta http-equiv="Content-Security-Policy" content="${csp}">`;
  const doctype = DOCTYPE.exec(html);
  return doctype
    ? doctype[0] + meta + html.slice(doctype[0].length)
    : meta + html;
}
