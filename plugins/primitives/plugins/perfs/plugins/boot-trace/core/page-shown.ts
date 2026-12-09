/**
 * Whether the visitor could see this page load, and from when — the question
 * every load timing must ask before it means anything: a browser does not
 * paint a tab no one is looking at, so a paint that waited for the tab to be
 * shown measures the visitor, not the load; and a page loaded before anyone
 * asked for it (prerendered) is waited for only from the instant it is shown.
 *
 * A reader that mounts with the app (seconds into a slow load) cannot answer
 * it from what it sees then: the page may have been hidden and shown again
 * before it ran, or hidden before it subscribed to `visibilitychange`. So the
 * answer is read from records that start with the page:
 *
 * - the page shell's inline record (`framework/web-core`'s `index.html`): the
 *   first instant the document was not visible once it was shown (never
 *   while prerendering), and whether it had been seen visible before, kept on
 *   {@link FIRST_HIDDEN_GLOBAL} by a listener installed while the head
 *   parses — every browser. The head parses when the browser gets to it, not
 *   at the navigation: Safari parses a background tab's document only later
 *   (about 85 s after the navigation, equin.ai 2026-12-09), so a page found
 *   hidden at the record's first look was never seen visible;
 * - Chromium's `visibility-state` performance entries, which start at the
 *   navigation itself (so a hide before the shell's script ran is known too);
 * - prerendering (Chrome's omnibox or speculation rules): the navigation's
 *   `activationStart` is when the visitor asked for the page. The wait starts
 *   there: what the page did before is no one's wait, what it still had to do
 *   after is the visitor's. While it is still prerendering, nothing was
 *   waited for yet.
 */

/**
 * The global the page shell's inline script records the first hide on (a
 * {@link ShellHideRecord}, set once, never while prerendering), read by
 * {@link pageShown}'s web reader. Absent while the page has been visible
 * since it was shown.
 */
export const FIRST_HIDDEN_GLOBAL = "__equinFirstHidden";

/** The page shell's record of the first hide ({@link FIRST_HIDDEN_GLOBAL}). */
export interface ShellHideRecord {
  /** When the shell's script saw the page not visible (`performance.now()`). */
  atMs: number;
  /**
   * Whether the script had seen the page visible before then. False: the
   * page was already hidden at its first look (while the head parsed), so
   * no one knows when it was hidden — the shell never saw it visible.
   */
  seenVisible: boolean;
}

/**
 * Whether the visitor could see the page load. Every instant is on the page's
 * own clock (`performance.now()`, navigation start = 0).
 */
export type PageShown =
  /** Still prerendering: no one has asked for the page yet, nothing was waited for. */
  | { kind: "not-shown-yet" }
  /**
   * Shown at `fromMs` — 0, or the activation of a prerendered page — and
   * visible from then until now.
   */
  | { kind: "shown"; fromMs: number }
  /**
   * Shown at `fromMs`, then first not visible at `atMs` (≥ `fromMs`;
   * `atMs === fromMs`: opened in the background).
   */
  | { kind: "hidden"; fromMs: number; atMs: number };

/** What the browser keeps about the page's visibility (the web reader fills it). */
export interface PageShownRecords {
  /** `document.prerendering`: still prerendering now. */
  prerendering: boolean;
  /** The navigation's `activationStart`: > 0 once a prerendered page was shown. */
  activationStartMs: number;
  /**
   * Whether the browser times visibility from the navigation's start
   * (Chromium's `visibility-state` entries): then {@link visibilityEntries}
   * say when the page was hidden, before the shell's script ran too.
   */
  visibilityTimed: boolean;
  /** Chromium's `visibility-state` entries (empty elsewhere). */
  visibilityEntries: readonly { name: string; startTime: number }[];
  /** The shell's inline record ({@link FIRST_HIDDEN_GLOBAL}), null when unset. */
  recordedFirstHidden: ShellHideRecord | null;
  /** The document is not visible now. */
  hiddenNow: boolean;
  /** `performance.now()`. */
  nowMs: number;
}

/**
 * When the page was shown, and the earliest instant after it any record says
 * the page was not visible. A prerendering page is hidden until its
 * activation, so a hide before `activationStart` is the prerender, not the
 * visitor. A page the shell found hidden at its first look, where nothing
 * times visibility from the navigation, counts as hidden from when it was
 * shown (opened in the background): nothing saw it visible, and taking it as
 * visible until that look made a background tab Safari parsed 85 s late
 * read as 85 s of waiting (report-1796498138-4w0zgm). PURE.
 */
export function pageShown(r: PageShownRecords): PageShown {
  if (r.prerendering) return { kind: "not-shown-yet" };
  const fromMs = Math.max(0, r.activationStartMs);
  let at = Infinity;
  const consider = (ms: number) => {
    if (ms >= fromMs) at = Math.min(at, ms);
  };
  for (const e of r.visibilityEntries) {
    if (e.name === "hidden") consider(e.startTime);
  }
  const record = r.recordedFirstHidden;
  if (record !== null) {
    consider(record.seenVisible || r.visibilityTimed ? record.atMs : fromMs);
  }
  if (r.hiddenNow) consider(r.nowMs);
  return at === Infinity
    ? { kind: "shown", fromMs }
    : { kind: "hidden", fromMs, atMs: at };
}

/**
 * How long the visitor waited for a milestone the page reached at `atMs`:
 * ms from when the page was shown (0 when it was already reached then — a
 * prerender that finished it). Null when it is not reached, the page is not
 * shown yet, or it was reached only at or after the first hide (the tab being
 * shown again, not the load finishing). PURE.
 */
export function waitedForMs(
  shown: PageShown,
  atMs: number | null,
): number | null {
  if (atMs === null || shown.kind === "not-shown-yet") return null;
  if (shown.kind === "hidden" && atMs >= shown.atMs) return null;
  return Math.max(0, atMs - shown.fromMs);
}

/**
 * How long the visitor saw the page before it was first hidden (ms from when
 * it was shown; 0 = opened in the background), null while it is visible
 * throughout or not shown yet. PURE.
 */
export function shownForMs(shown: PageShown): number | null {
  return shown.kind === "hidden" ? shown.atMs - shown.fromMs : null;
}

/**
 * When a prerendered page was shown (its `activationStart`, ms after the
 * navigation started), null for a page shown from its navigation's start or
 * not shown yet. PURE.
 */
export function prerenderShownAtMs(shown: PageShown): number | null {
  return shown.kind !== "not-shown-yet" && shown.fromMs > 0
    ? shown.fromMs
    : null;
}
