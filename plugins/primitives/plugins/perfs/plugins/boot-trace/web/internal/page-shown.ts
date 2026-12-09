import {
  FIRST_HIDDEN_GLOBAL,
  pageShown,
  type PageShown,
  type ShellHideRecord,
} from "../../core";

/** `activationStart` (Chromium, prerendering): absent from older lib.dom typings. */
function activationStartMs(): number {
  const nav = performance.getEntriesByType("navigation")[0];
  const at: unknown = nav ? Reflect.get(nav, "activationStart") : undefined;
  return typeof at === "number" && Number.isFinite(at) ? at : 0;
}

/** The shell's record, null when unset; a malformed one is thrown. */
function recordedFirstHidden(): ShellHideRecord | null {
  const record: unknown = Reflect.get(window, FIRST_HIDDEN_GLOBAL);
  if (record === undefined) return null;
  const atMs: unknown =
    typeof record === "object" && record !== null
      ? Reflect.get(record, "atMs")
      : undefined;
  const seenVisible: unknown =
    typeof record === "object" && record !== null
      ? Reflect.get(record, "seenVisible")
      : undefined;
  if (
    typeof atMs !== "number" ||
    !Number.isFinite(atMs) ||
    typeof seenVisible !== "boolean"
  ) {
    throw new Error(
      `window.${FIRST_HIDDEN_GLOBAL} is not the shell's hide record: ${JSON.stringify(record)}`,
    );
  }
  return { atMs, seenVisible };
}

/** Only Chromium keeps them, from the navigation's start. */
function visibilityTimed(): boolean {
  return (
    PerformanceObserver.supportedEntryTypes?.includes("visibility-state") ??
    false
  );
}

/**
 * Whether the visitor could see this page load from its navigation's start
 * until now (`core/page-shown.ts`), read from every record the browser and
 * the page shell keep — so a reader mounted late still knows of a hide that
 * happened before it ran.
 */
export function readPageShown(): PageShown {
  const timed = visibilityTimed();
  return pageShown({
    prerendering: Reflect.get(document, "prerendering") === true,
    activationStartMs: activationStartMs(),
    visibilityTimed: timed,
    // Asking another browser for an unknown type answers [] (and may warn).
    visibilityEntries: timed
      ? performance.getEntriesByType("visibility-state")
      : [],
    recordedFirstHidden: recordedFirstHidden(),
    hiddenNow: document.visibilityState !== "visible",
    nowMs: performance.now(),
  });
}

/**
 * Calls `onChange` whenever {@link readPageShown}'s answer may have changed:
 * every visibility change, and a prerendered page's activation
 * (`prerenderingchange` — the visitor asked for it: its wait starts). Returns
 * the unsubscribe.
 */
export function subscribePageShown(onChange: () => void): () => void {
  document.addEventListener("visibilitychange", onChange);
  document.addEventListener("prerenderingchange", onChange);
  return () => {
    document.removeEventListener("visibilitychange", onChange);
    document.removeEventListener("prerenderingchange", onChange);
  };
}
