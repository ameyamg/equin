import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useResizeObserver } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import {
  createInViewWatcher,
  type InViewWatcher,
} from "@plugins/primitives/plugins/dom/plugins/in-view/web";
import { useReportPopupOpen } from "@plugins/primitives/plugins/overlay/plugins/popup-open/web";
import { usePluginScopeId } from "@plugins/framework/plugins/web-sdk/core";
import { HINT_ANCHOR_ATTR, targetKey, type HintTarget } from "../../core";
import { inScope } from "./scope-key";
import { generatesBox } from "@plugins/primitives/plugins/dom/plugins/box-presence/web";

/**
 * The page's anchor registry: every element a `useHintAnchor` ref is attached
 * to, keyed by its target key, plus the two things the host says about a key —
 * HELD (a tip or a step is on it, or it pulses) and PULSING (a tour just ended
 * and points at it). Push-based: elements register through their ref, readers
 * subscribe; no selector, no polling, no MutationObserver.
 *
 * Several elements may register one key at once (a keep-alive tab renders a
 * hidden copy of a row; the action bar has two mutually-exclusive hosts), so a
 * key holds a list and {@link resolveAnchorElement} picks the newest one that
 * is actually rendered.
 */
// Page-global by design: one hint host per page reads the anchors every
// surface registers (a tour crosses apps and tabs).
const elements = new Map<string, HTMLElement[]>();
// eslint-disable-next-line scoped-store/no-module-mutable-store -- page-global by design: one hint host per page reads the anchors every surface registers (a tour crosses apps and tabs), so what it holds cannot be a per-surface scoped store
let held: ReadonlySet<string> = new Set();
// eslint-disable-next-line scoped-store/no-module-mutable-store -- page-global by design (see `elements`): what the one host pulses
let pulsing: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function notify(): void {
  for (const l of listeners) l();
}

export function subscribeAnchors(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * Whether each registered element is rendered, as last read in the frame's
 * after-layout phase (`useHintAnchor`'s ResizeObserver: its first read after
 * the element mounts, then every box change). The ONLY place the registry
 * reads layout: registration and resolution read this state, never the DOM.
 * A read on their path — React's commit and its passive effects — lands
 * between the commit's DOM writes and forces a full style recalc of the
 * half-swapped page: a "Back to Desktop" click recomputed the old app's and
 * the new app's styles inside its handler, then again after the old app
 * unmounted (report-1796597581-e8nnxm, 220–520 ms). Absent: not looked at
 * yet, which resolves as not rendered — a tip waits the one frame until its
 * anchor is laid out. Also so a box change that does not flip it (an ordinary
 * resize) notifies nobody. A flip is seen only as a box change, so an anchor
 * must be one whose box changes when it is shown or hidden: not a plain
 * `display: inline` element (always 0×0 to a ResizeObserver) nor one whose
 * content box is 0×0 while shown — no anchor today is either.
 */
const lastRendered = new WeakMap<HTMLElement, boolean>();

/**
 * A registered element was laid out for the first time or its box changed
 * (`useHintAnchor` watches it through the element-size primitive's
 * ResizeObserver, whose callbacks run after layout, where the read is free):
 * record whether it is rendered, notifying when that is new or flipped.
 * Registration cannot see it — it runs on the commit path, and the element
 * never re-registers — yet a flip is how a popover kept mounted while closed (Improve's
 * draft form: registered once, then `display: none` / shown on every close /
 * open), a folded toolbar panel or a keep-alive tab's copy appears and
 * leaves. A `display` change on the element or any ancestor moves its box
 * between zero and its size, which is exactly what a ResizeObserver reports.
 * (A `visibility: hidden` flip keeps the box and is not seen — no registered
 * anchor's owner hides that way.)
 */
function recheckRendered(el: HTMLElement): void {
  const now = isRendered(el);
  if (lastRendered.get(el) === now) return;
  lastRendered.set(el, now);
  notify();
}

/**
 * Registered elements currently intersecting the viewport. A contextual tip
 * shows only on an anchor the user can see — a chip scrolled out of the
 * transcript would leave the card pointing at nothing — so this is watched
 * for every anchor, through ONE page-wide in-view watcher, and a flip
 * notifies like any other anchor change. (A tour step scrolls its target
 * into view instead; it does not read this.)
 */
const onScreen = new WeakSet<HTMLElement>();
let screenWatcher: InViewWatcher | null = null;

function watchOnScreen(el: HTMLElement): void {
  screenWatcher ??= createInViewWatcher((entries) => {
    let changed = false;
    for (const entry of entries) {
      const target = entry.target as HTMLElement;
      if (entry.isIntersecting === onScreen.has(target)) continue;
      if (entry.isIntersecting) onScreen.add(target);
      else onScreen.delete(target);
      changed = true;
    }
    if (changed) notify();
  });
  screenWatcher.observe(el);
}

/**
 * The anchor ids each element is registered under (a family's id, not one
 * row's key), written on the element as `data-hint-anchor` (a JSON array):
 * the DOM's own record of what a tip or a tour step can point at, read by the
 * phone audit (`debug/phone-audit`) to find an anchor that is on screen on a
 * laptop and has nothing to point at on a phone. Written here, at
 * registration, so no owner can register an anchor the audit cannot see.
 */
const idsOf = new WeakMap<HTMLElement, string[]>();

function markIds(el: HTMLElement, ids: string[]): void {
  idsOf.set(el, ids);
  if (ids.length > 0) el.setAttribute(HINT_ANCHOR_ATTR, JSON.stringify(ids));
  else el.removeAttribute(HINT_ANCHOR_ATTR);
}

function registerAnchor(
  key: string,
  anchorId: string,
  el: HTMLElement,
): () => void {
  watchOnScreen(el);
  elements.set(key, [...(elements.get(key) ?? []), el]);
  markIds(el, [...(idsOf.get(el) ?? []), anchorId]);
  notify();
  return () => {
    const rest = (elements.get(key) ?? []).filter((e) => e !== el);
    if (rest.length > 0) elements.set(key, rest);
    else elements.delete(key);
    // Drops one occurrence: an element may hold one id under two keys.
    const ids = [...(idsOf.get(el) ?? [])];
    ids.splice(ids.indexOf(anchorId), 1);
    markIds(el, ids);
    notify();
  };
}

function isRendered(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  // checkVisibility is Safari 17.4+ (newer than the browser floor).
  if (typeof el.checkVisibility === "function")
    return el.checkVisibility({ visibilityProperty: true });
  return generatesBox(el) && getComputedStyle(el).visibility !== "hidden";
}

/**
 * The newest rendered element registered under `key`, or null when none is on
 * the page. `onScreen`: only one intersecting the viewport (a tip's anchor).
 * Read from the registry's state ({@link lastRendered}, `onScreen`), never
 * from layout: it runs in render (`useSyncExternalStore`'s snapshot) and on
 * every notify.
 */
export function resolveAnchorElement(
  key: string,
  opts?: { onScreen?: boolean },
): HTMLElement | null {
  const list = elements.get(key);
  if (!list) return null;
  for (let i = list.length - 1; i >= 0; i--) {
    const el = list[i]!;
    if (lastRendered.get(el) !== true) continue;
    if (opts?.onScreen && !onScreen.has(el)) continue;
    return el;
  }
  return null;
}

/** The host declares which keys a tip or a step is on (the anchor and any cue). */
export function setHeldAnchors(keys: readonly string[]): void {
  const next = new Set(keys);
  if (next.size === held.size && [...next].every((k) => held.has(k))) return;
  held = next;
  notify();
}

/** Pulses `key` for `ms` (held open meanwhile) — the tour-exit pointer at `?`. */
export function pulseAnchor(key: string, ms: number): void {
  pulsing = new Set([...pulsing, key]);
  notify();
  // One timer per pulse: the pulse IS a timed state (it ends on its own), not
  // a poll for a change.
  setTimeout(() => {
    pulsing = new Set([...pulsing].filter((k) => k !== key));
    notify();
  }, ms);
}

/**
 * Registers the element it is attached to as `target`'s anchor and returns
 * the callback ref. While a tip or a tour step is on it — or it pulses after a
 * tour — it reports itself as an open popup to its enclosing
 * `PopupOpenScope`, so an anchor inside the floating action bar holds the bar
 * unfolded through the same counted signal the bar's own popups use.
 *
 * `target` is a plain anchor or `family.at(params)`; a new key re-registers.
 * `null` / `undefined` registers nothing — for a generic component handed an
 * optional anchor by its host (the task-draft form's `hintAnchors`), so the
 * hook is still called unconditionally.
 *
 * Inside a `<PluginScope>` (the demo's embedded app) the key is the scope's
 * ({@link inScope}): the demo's launcher is not the page's, and a tip the demo
 * asked for points at the demo's.
 */
export function useHintAnchor(
  target: HintTarget | null | undefined,
): (el: HTMLElement | null) => void {
  const scope = usePluginScopeId();
  const key = target ? inScope(scope, targetKey(target)) : null;
  const anchorId = target?.id ?? null;
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(
    () =>
      el && key !== null && anchorId !== null
        ? registerAnchor(key, anchorId, el)
        : undefined,
    [key, anchorId, el],
  );
  // Shown / hidden in place (a kept-mounted popover opening): see
  // `recheckRendered`. Undebounced: the read runs in the observer's own
  // delivery, after layout (free, and before the frame paints the flip) —
  // a debounced one would run in the next frame's rAF, before its layout.
  useResizeObserver(
    () => (key === null ? null : el),
    () => {
      if (el && key !== null) recheckRendered(el);
    },
    { deps: [el, key], debounce: false },
  );
  const isHeld = useSyncExternalStore(
    subscribeAnchors,
    () => key !== null && (held.has(key) || pulsing.has(key)),
    () => false,
  );
  useReportPopupOpen(isHeld);
  return useCallback((node: HTMLElement | null) => setEl(node), []);
}

/**
 * Whether `target` is pulsing right now — the anchor's owner draws it (the `?`
 * button's ring after a tour ends). The hold is already applied by
 * {@link useHintAnchor}.
 */
export function useHintAnchorPulse(target: HintTarget): boolean {
  const key = inScope(usePluginScopeId(), targetKey(target));
  return useSyncExternalStore(
    subscribeAnchors,
    () => pulsing.has(key),
    () => false,
  );
}
