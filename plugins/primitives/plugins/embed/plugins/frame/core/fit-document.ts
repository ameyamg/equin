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
 * The message the reporter posts when the reader wheels, touches or presses
 * a scroll key inside the document: none of it reaches the parent page,
 * while the scroll it makes does (a fitted frame never scrolls itself).
 */
export const FIT_INPUT_MESSAGE = "equin-inline-frame-input";

/** What the reader did inside a fitted document ({@link reportedInput}). */
export type FitInput =
  | { kind: "wheel"; deltaX: number; deltaY: number }
  | { kind: "touchstart" | "touchmove"; x: number; y: number; touches: number }
  | { kind: "touchend" | "touchcancel"; touches: number }
  | { kind: "key" };

/** The keys that scroll a page (the reporter says only these). */
const SCROLL_KEYS = [
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
];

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
 * loaded (late images). It also says what the reader does inside the
 * document ({@link FIT_INPUT_MESSAGE}): each wheel with its deltas in px
 * (a pinch-zoom wheel, `ctrlKey`, is none), each touch event with the first
 * finger's place on the SCREEN — the document moves with the page scrolling
 * under the finger, so its own client coordinates would not — and each
 * scroll key.
 */
function reporter(): string {
  return `(function(){var last=-1;function post(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h===last)return;last=h;parent.postMessage({type:${JSON.stringify(FIT_HEIGHT_MESSAGE)},height:h},"*")}new ResizeObserver(post).observe(document.documentElement);addEventListener("load",post);post();var T=${JSON.stringify(FIT_INPUT_MESSAGE)},o={capture:true,passive:true};function say(m){m.type=T;parent.postMessage(m,"*")}addEventListener("wheel",function(e){if(e.ctrlKey)return;var k=e.deltaMode===1?16:e.deltaMode===2?800:1;say({input:"wheel",dx:e.deltaX*k,dy:e.deltaY*k})},o);function touch(e){var t=e.touches[0];say(t?{input:e.type,x:t.screenX,y:t.screenY,n:e.touches.length}:{input:e.type,n:0})}["touchstart","touchmove","touchend","touchcancel"].forEach(function(t){addEventListener(t,touch,o)});var K=${JSON.stringify(SCROLL_KEYS)};addEventListener("keydown",function(e){if(K.indexOf(e.key)>=0)say({input:"key"})},o)})()`;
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

/** A wheel delta or screen coordinate past this is no gesture: clamped. */
const INPUT_MAX = 100_000;

function bounded(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.max(-INPUT_MAX, Math.min(INPUT_MAX, v));
}

/** The input a message from the frame reports, or null when it is not the reporter's. */
export function reportedInput(data: unknown): FitInput | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.type !== FIT_INPUT_MESSAGE) return null;
  const touches = bounded(d.n);
  switch (d.input) {
    case "key":
      return { kind: "key" };
    case "wheel": {
      const deltaX = bounded(d.dx);
      const deltaY = bounded(d.dy);
      return deltaX === null || deltaY === null
        ? null
        : { kind: "wheel", deltaX, deltaY };
    }
    case "touchstart":
    case "touchmove": {
      const x = bounded(d.x);
      const y = bounded(d.y);
      return x === null || y === null || touches === null || touches < 1
        ? null
        : { kind: d.input, x, y, touches };
    }
    case "touchend":
    case "touchcancel":
      return touches === null || touches < 0
        ? null
        : { kind: d.input, touches };
    default:
      return null;
  }
}
