// The document a content-height InlineFrame frames (`InlineFrame fit`): the
// caller's markup with, ahead of anything of its own, a policy that admits
// ONE script — ours, by a nonce minted per document — and that script, which
// reports the document's height to the parent. The markup's own scripts,
// inline handlers and `javascript:` URLs stay blocked, as in a frame with no
// `allow-scripts` at all: the sandbox lets scripts run, the policy lets only
// the reporter. A policy once applied cannot be removed by the page, and a
// second one (the caller's, or the markup's) can only narrow it — which is
// why the caller's own policy must leave `script-src` to this one.

/**
 * The message the reporter posts: the frame document's height, in CSS px —
 * and, for a document framed with a marked line ({@link fitDocument}'s
 * `lineAt`), that line's top in the document, in CSS px (`-1` with nothing
 * laid out after the marker). Posted only once the document is parsed.
 */
export const FIT_HEIGHT_MESSAGE = "equin-inline-frame-height";

/**
 * The message the PARENT posts to a document framed with a marked line:
 * `{ type, hidden }` — whether everything after the line is hidden
 * (`visibility: hidden`: laid out as before, so no height moves, but never
 * painted, focused, found by Find or read by a screen reader). A caller
 * clamping the frame at the line hides what the clamp cuts once it rests
 * there: clipped alone, a Tab or a Find inside would scroll it into the clamp.
 * Only a message from the frame's parent counts.
 */
export const FIT_LINE_HIDE_MESSAGE = "equin-inline-frame-line-hide";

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
 * loaded (late images) — but never while the frame is laid out nowhere (a
 * frame mounted under `display: none`, warmed before its fold opens: its
 * viewport has no width and its document measures 0, which is no height).
 * It reports once shown, the root's width changing. Read as a size, that 0
 * cleared the frame's pending size and a swap towards it shrank to nothing
 * first (task-1797562584-w9plzd). Nor while the document is still parsing:
 * the reporter is its first script, run before the body exists, and the root
 * then measures a document with nothing in it. Posted at once, that ~0 px
 * cleared the pending size too, and the swap shrank towards it until the
 * parsed height arrived — a frame or more later under load (`anchor-invariant`'s
 * `swap-frame-open`, −23 px in 3 runs of 20 at 2x; task-1797551499-4s1a4k).
 * It posts once parsed (`DOMContentLoaded`), then on every resize and once
 * loaded. It also says what the reader does inside the
 * document ({@link FIT_INPUT_MESSAGE}): each wheel with its deltas in px
 * (a pinch-zoom wheel, `ctrlKey`, is none), each touch event with the first
 * finger's place on the SCREEN — the document moves with the page scrolling
 * under the finger, so its own client coordinates would not — and each
 * scroll key.
 */
function reporter(nonce: string, line: boolean): string {
  // The marked line: the top of the first element laid out after the marker
  // in document order (the parser may close the marker's element first: a
  // `<p>` left open before a `<blockquote>` keeps the marker as its last
  // child), -1 with none (nothing is posted while parsing). And what
  // follows it hidden on the parent's word (FIT_LINE_HIDE_MESSAGE): every
  // following sibling of the marker and of each of its ancestors.
  const lineRead = line
    ? `var m=document.querySelector(${JSON.stringify(`template[${FIT_LINE_ATTR}="${nonce}"]`)}),l=null;if(m){var w=document.createTreeWalker(document.documentElement,1),n;w.currentNode=m;while((n=w.nextNode())&&n.getClientRects().length===0);l=n?Math.floor(n.getBoundingClientRect().top-r.top):-1}hide();`
    : "var l=null;";
  const lineHide = line
    ? `var H=false;function hide(){var m=document.querySelector(${JSON.stringify(`template[${FIT_LINE_ATTR}="${nonce}"]`)});for(var e=m;e&&e!==document.body&&e!==document.documentElement;e=e.parentElement)for(var s=e.nextElementSibling;s;s=s.nextElementSibling)if(H)s.setAttribute(${JSON.stringify(FIT_AFTER_ATTR)},"");else s.removeAttribute(${JSON.stringify(FIT_AFTER_ATTR)})}addEventListener("message",function(e){if(e.source!==parent||!e.data||e.data.type!==${JSON.stringify(FIT_LINE_HIDE_MESSAGE)})return;H=e.data.hidden===true;hide()});`
    : "";
  return `(function(){var last="";${lineHide}function post(){if(!innerWidth||document.readyState==="loading")return;var r=document.documentElement.getBoundingClientRect(),h=Math.ceil(r.height);${lineRead}var k=h+"/"+l;if(k===last)return;last=k;parent.postMessage({type:${JSON.stringify(FIT_HEIGHT_MESSAGE)},height:h,line:l},"*")}new ResizeObserver(post).observe(document.documentElement);addEventListener("DOMContentLoaded",post);addEventListener("load",post);post();var T=${JSON.stringify(FIT_INPUT_MESSAGE)},o={capture:true,passive:true};function say(m){m.type=T;parent.postMessage(m,"*")}addEventListener("wheel",function(e){if(e.ctrlKey)return;var k=e.deltaMode===1?16:e.deltaMode===2?800:1;say({input:"wheel",dx:e.deltaX*k,dy:e.deltaY*k})},o);function touch(e){var t=e.touches[0];say(t?{input:e.type,x:t.screenX,y:t.screenY,n:e.touches.length}:{input:e.type,n:0})}["touchstart","touchmove","touchend","touchcancel"].forEach(function(t){addEventListener(t,touch,o)});var K=${JSON.stringify(SCROLL_KEYS)};addEventListener("keydown",function(e){if(K.indexOf(e.key)>=0)say({input:"key"})},o)})()`;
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
  "@layer equin-fit-root{html,body{height:auto!important;min-height:0!important;max-height:none!important}[data-equin-fit-after]{visibility:hidden!important}}";

/** What the reporter marks hidden after the line (styled in FIT_ROOT_STYLE). */
const FIT_AFTER_ATTR = "data-equin-fit-after";

/**
 * The marker {@link fitDocument} puts at `lineAt`: a `<template>` (no box, no
 * content, allowed anywhere — inside a table too) carrying the document's
 * nonce, so markup that did not see the nonce cannot forge it.
 */
const FIT_LINE_ATTR = "data-equin-fit-line";

/**
 * `html` framed to fit: the script policy, the root's sizing
 * ({@link FIT_ROOT_STYLE}) and the reporter placed right after the doctype
 * (keeping standards mode) — the parser opens an implicit `<head>` for them,
 * so they apply before anything the markup carries.
 *
 * `lineAt`, an index into `html` where an element starts: the reporter also
 * reports that element's top in the document (`line`, {@link reportedFit}) —
 * where a caller clamping the frame cuts it (Mail's quoted history, folded
 * behind "…" under ONE frame of the whole body) — and hides what follows it
 * on the parent's word ({@link FIT_LINE_HIDE_MESSAGE}).
 */
export function fitDocument(
  html: string,
  nonce: string,
  lineAt?: number,
): string {
  if (lineAt !== undefined) {
    if (!Number.isInteger(lineAt) || lineAt < 0 || lineAt > html.length)
      throw new Error(`fitDocument: lineAt ${lineAt} is not in the markup`);
    html =
      html.slice(0, lineAt) +
      `<template ${FIT_LINE_ATTR}="${nonce}"></template>` +
      html.slice(lineAt);
  }
  const head =
    `<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-${nonce}'">` +
    `<style>${FIT_ROOT_STYLE}</style>` +
    `<script nonce="${nonce}">${reporter(nonce, lineAt !== undefined)}</script>`;
  const doctype = DOCTYPE.exec(html);
  return doctype
    ? doctype[0] + head + html.slice(doctype[0].length)
    : head + html;
}

/**
 * What a fitted frame's reporter says of its document: its height (CSS px),
 * and for a document framed with a marked line where that line is — its top
 * (CSS px, clamped to the height), `"none"` when the parsed document lays out
 * nothing after the marker, `null` for a document framed with no line (the
 * reporter posts nothing while its document is parsing).
 */
export interface FitReport {
  height: number;
  line: number | "none" | null;
}

/** What a message from the frame reports, or null when it is not the reporter's. */
export function reportedFit(data: unknown): FitReport | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as { type?: unknown; height?: unknown; line?: unknown };
  if (d.type !== FIT_HEIGHT_MESSAGE || typeof d.height !== "number") {
    return null;
  }
  if (!Number.isFinite(d.height) || d.height < 0) return null;
  const height = Math.min(Math.ceil(d.height), FIT_MAX_HEIGHT);
  if (d.line === null || d.line === undefined) return { height, line: null };
  if (d.line === -1) return { height, line: "none" };
  if (typeof d.line !== "number" || !Number.isFinite(d.line)) return null;
  return { height, line: Math.max(0, Math.min(Math.floor(d.line), height)) };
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
