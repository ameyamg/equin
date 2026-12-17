// The document a content-height InlineFrame frames (`InlineFrame fit`): the
// caller's markup with, ahead of anything of its own, a policy that admits
// ONE script — ours, by a nonce minted per document — and that script, which
// reports the document's height to the parent. The markup's own scripts,
// inline handlers and `javascript:` URLs stay blocked, as in a frame with no
// `allow-scripts` at all: the sandbox lets scripts run, the policy lets only
// the reporter. A policy once applied cannot be removed by the page, and a
// second one (the caller's, or the markup's) can only narrow it — which is
// why the caller's own policy must leave `script-src` to this one.

/** The message the reporter posts: the frame document's height, in CSS px. */
export const FIT_HEIGHT_MESSAGE = "equin-inline-frame-height";

/** A reported height past this is a lie (a hostile page cannot post one: only the reporter runs) or a runaway layout: clamped. */
export const FIT_MAX_HEIGHT = 200_000;

/**
 * The message the reporter posts when the reader scrolls, touches, presses
 * or presses a key inside the document: none of it reaches the parent page,
 * while the scroll it makes does (a fitted frame never scrolls itself).
 */
export const FIT_ACTIVITY_MESSAGE = "equin-inline-frame-activity";

const DOCTYPE = /^\s*<!doctype[^>]*>/i;

/** A nonce: 128 random bits, base64. */
export function mintNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

/**
 * The reporter, as source: the root element's laid-out height — its content,
 * not the viewport (the frame is sized to what it reports, so the viewport's
 * height would only ever confirm itself) — posted on every resize and once
 * loaded (late images). It also says when the reader acts inside the
 * document ({@link FIT_ACTIVITY_MESSAGE}), at most every 50 ms.
 */
function reporter(): string {
  return `(function(){var last=-1;function post(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h===last)return;last=h;parent.postMessage({type:${JSON.stringify(FIT_HEIGHT_MESSAGE)},height:h},"*")}new ResizeObserver(post).observe(document.documentElement);addEventListener("load",post);post();var at=-1e9;function act(){var n=performance.now();if(n-at<50)return;at=n;parent.postMessage({type:${JSON.stringify(FIT_ACTIVITY_MESSAGE)}},"*")}["wheel","touchstart","touchmove","pointerdown","keydown"].forEach(function(t){addEventListener(t,act,{capture:true,passive:true})})})()`;
}

/**
 * The root sized by its content, never by the frame's viewport: the frame is
 * sized to what the root reports, so a root at `height:100%` or
 * `min-height:100vh` reports the viewport back — 0 at first, so the frame
 * stays 0 tall and the document is never seen (a newsletter's
 * `html, body { height: 100% !important }`, Mail thread 1a21c0611f46c4cc,
 * task-1796213258-ktvzo6), or growing by its own padding every frame.
 *
 * In a cascade layer, declared before anything of the markup's: an
 * `!important` declaration in a layer beats every unlayered `!important` one
 * whatever its specificity or order, and an earlier layer beats a later one.
 * A plain `!important` rule here lost to the markup's own, which came later.
 */
const FIT_ROOT_STYLE =
  "@layer equin-fit-root{html,body{height:auto!important;min-height:0!important;max-height:none!important}}";

/**
 * `html` framed to fit: the script policy, the root's sizing
 * ({@link FIT_ROOT_STYLE}) and the reporter placed right after the doctype
 * (keeping standards mode) — the parser opens an implicit `<head>` for them,
 * so they apply before anything the markup carries.
 */
export function fitDocument(html: string, nonce: string): string {
  const head =
    `<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-${nonce}'">` +
    `<style>${FIT_ROOT_STYLE}</style>` +
    `<script nonce="${nonce}">${reporter()}</script>`;
  const doctype = DOCTYPE.exec(html);
  return doctype
    ? doctype[0] + head + html.slice(doctype[0].length)
    : head + html;
}

/** The height a message from the frame reports, or null when it is not the reporter's. */
export function reportedHeight(data: unknown): number | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as { type?: unknown; height?: unknown };
  if (d.type !== FIT_HEIGHT_MESSAGE || typeof d.height !== "number") {
    return null;
  }
  if (!Number.isFinite(d.height) || d.height < 0) return null;
  return Math.min(Math.ceil(d.height), FIT_MAX_HEIGHT);
}

/** Whether a message from the frame is the reporter's "the reader acted here". */
export function reportedActivity(data: unknown): boolean {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { type?: unknown }).type === FIT_ACTIVITY_MESSAGE
  );
}
