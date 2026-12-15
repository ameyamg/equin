// The document a mail body is framed as (`InlineFrame fit`, an opaque
// origin): the body under the reader's policy, on a light page of its own
// (mail is written for one). The policy is the boundary — the server's
// rewrite (`server/internal/render.ts`) only keeps mail working inside it:
//
// - images only from this server's mail routes (the image proxy and the
//   inline-part route — the sender never sees the reader) or `data:`;
// - inline styles, `data:` fonts; no stylesheet, font, media, frame, object,
//   form, worker, connection or base from anywhere.
//
// It names no `script-src` on purpose: the fitted frame's own policy admits
// only its height reporter, and a second policy can only narrow — a
// `default-src` here would block the reporter too.

/**
 * The policy, for the mail routes on `origin` (the page's own server) — or,
 * `null`, for a server no URL reaches (an in-browser one): `data:` images
 * only, its inline parts handed over as bytes, so nothing reaches the page's
 * server.
 */
export function mailFramePolicy(origin: string | null): string {
  return [
    origin === null ? "img-src data:" : `img-src ${origin}/api/mail/ data:`,
    "style-src 'unsafe-inline'",
    "font-src data:",
    "media-src 'none'",
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "worker-src 'none'",
    "manifest-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
}

/**
 * The page a body is drawn on: `white` for one that paints its own colours
 * (mail is written for a white page), or the app's own `theme` — its scheme
 * its text colour (`ink`, a resolved CSS colour) and body font (`font`, a
 * resolved `font` shorthand) on a transparent ground,
 * the app's showing through — for one that paints none. The sender's own
 * styles win over either.
 */
export type MailFramePage =
  | { kind: "white" }
  | { kind: "theme"; scheme: "light" | "dark"; ink: string; font: string };

// The root's height is the fitted frame's own (`InlineFrame fit` sizes it by
// its content, in a layer the mail cannot outrank).
const COMMON_STYLE = `body{margin:0;padding:16px 18px;font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}blockquote{margin:0 0 0 .8ex;border-left:1px solid color-mix(in srgb,currentColor 30%,transparent);padding-left:1ex}`;

function pageStyle(page: MailFramePage): string {
  if (page.kind === "white") {
    return `html{color-scheme:light}body{background:#fff;color:#1f2328}${COMMON_STYLE}`;
  }
  // A theme page has no padding of its own: its text lines up with the
  // reader's, as a plain-text body's does.
  return `html{color-scheme:${page.scheme}}body{background:transparent;color:${page.ink}}${COMMON_STYLE}body{padding:0;font:${page.font}}`;
}

const DOCTYPE = /^\s*<!doctype[^>]*>/i;

/** `html` (a rewritten body) as the framed document on `page`, the policy first (`origin`: as {@link mailFramePolicy}). */
export function mailFrameDocument(
  html: string,
  origin: string | null,
  page: MailFramePage,
): string {
  const head =
    `<meta http-equiv="Content-Security-Policy" content="${mailFramePolicy(origin)}">` +
    `<meta name="referrer" content="no-referrer">` +
    `<style>${pageStyle(page)}</style>`;
  const doctype = DOCTYPE.exec(html);
  return doctype
    ? doctype[0] + head + html.slice(doctype[0].length)
    : `<!doctype html>${head}${html}`;
}
