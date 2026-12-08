import { useLayoutEffect, useState } from "react";
import { z } from "zod";
import { useBrowserValue } from "@plugins/primitives/plugins/dom/plugins/render-mode/web";
import { defineStore } from "@plugins/primitives/plugins/dom/plugins/web-storage/web";
import { readIsPhone } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import {
  KEYBOARD_INSET_VAR,
  keyboardInsetOf,
  keyboardInsetRule,
  SIMULATED_KEYBOARD_HEIGHT,
} from "../../core";

/**
 * The simulated keyboard's height, when the user (or a test) turned it on.
 * Headless Chromium and a laptop have no on-screen keyboard, so this stands in
 * for one: while an editable element has focus, the inset is this tall, as a
 * phone's keyboard would be. Per browser, like Touch mode. No entry: off.
 */
const simulationStore = defineStore<number>({
  owner: "viewport-insets.keyboard-simulation",
  pageWide: {
    reason: "stands in for the device's keyboard, which covers the whole page",
  },
  label: "Simulated on-screen keyboard",
  area: "local",
  cap: "1 KB",
  ttl: Infinity,
  whenFull: "refuse",
  schema: z.number().int().positive(),
});

function readSimulation(): number | null {
  const read = simulationStore.read();
  return read.kind === "value" ? read.value : null;
}

/** Whether the simulated keyboard is on (its height), or `null`. */
export function useKeyboardSimulation(): number | null {
  return useBrowserValue({
    name: "Simulated keyboard",
    read: readSimulation,
    subscribe: (onChange) => simulationStore.subscribe("", onChange),
    staticValue: null,
  });
}

/** Turn the simulated keyboard on (a phone's height) or off. */
export function setKeyboardSimulation(on: boolean): void {
  if (on) simulationStore.write("", SIMULATED_KEYBOARD_HEIGHT);
  else simulationStore.remove();
}

const TEXT_INPUT_TYPES = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
]);

/** Whether focusing `el` brings up a phone's on-screen keyboard. */
function opensKeyboard(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement)
    return TEXT_INPUT_TYPES.has(el.type) && !el.readOnly && !el.disabled;
  return el instanceof HTMLElement && el.isContentEditable;
}

/**
 * The real keyboard, from `visualViewport`. Read only when the visual viewport
 * reports a change (and when the subscription opens): `clientHeight` is a
 * layout read, and a keyboard never comes or goes without that report. Read
 * on every focus move as well, it forced a style and layout recalc of the page
 * inside each click that moved focus — a desktop window opening a tab
 * (report-1796753241-dkazgn).
 */
function measureReal(): number {
  const vv = window.visualViewport;
  return vv
    ? keyboardInsetOf({
        layoutHeight: document.documentElement.clientHeight,
        visualHeight: vv.height,
        offsetTop: vv.offsetTop,
        scale: vv.scale,
      })
    : 0;
}

/**
 * The simulated keyboard, while the simulation is on and an editable has
 * focus. Only in a page drawn as a phone's (a tab in Mobile view): the setting
 * is per browser, and a laptop's other tabs have no keyboard to stand in for.
 * Reads no layout.
 */
function measureSimulated(): number {
  const simulated = readSimulation();
  return simulated !== null &&
    readIsPhone() &&
    opensKeyboard(document.activeElement)
    ? simulated
    : 0;
}

// One subscription for the page, opened by its first reader and closed by
// its last: the visual viewport's resize / scroll (the real keyboard), focus
// moving (for the simulation, which follows focus as a real keyboard does) and
// the simulation setting itself.
let current = 0;
/** The real keyboard at the visual viewport's last report. */
let real = 0;
const readers = new Set<() => void>();
let close: (() => void) | null = null;

/** Publish the larger of the two keyboards, if it changed. */
function update(): void {
  const next = Math.max(real, measureSimulated());
  if (next === current) return;
  current = next;
  for (const reader of readers) reader();
}

function onViewport(): void {
  real = measureReal();
  update();
}

function open(): () => void {
  const vv = window.visualViewport;
  // Focus has moved by the time the microtask runs (during `focusout`,
  // `activeElement` may still be the element leaving).
  const onFocus = () => queueMicrotask(update);
  vv?.addEventListener("resize", onViewport);
  vv?.addEventListener("scroll", onViewport);
  document.addEventListener("focusin", onFocus);
  document.addEventListener("focusout", onFocus);
  const unsubscribe = simulationStore.subscribe("", update);
  onViewport();
  return () => {
    vv?.removeEventListener("resize", onViewport);
    vv?.removeEventListener("scroll", onViewport);
    document.removeEventListener("focusin", onFocus);
    document.removeEventListener("focusout", onFocus);
    unsubscribe();
  };
}

function subscribe(onChange: () => void): () => void {
  readers.add(onChange);
  close ??= open();
  return () => {
    readers.delete(onChange);
    if (readers.size > 0) return;
    close?.();
    close = null;
    current = 0;
    real = 0;
  };
}

const read = (): number => current;

/**
 * How much of the frame the on-screen keyboard takes, in CSS px: 0 while it
 * is down — and 0 where the browser already shrank the layout viewport for it
 * (Chrome Android, `resizes-content`), since there is nothing left to take.
 * So it says "the frame must make room", not "a keyboard is up". For the rare
 * reader that must compute with it; layout reads the CSS variables instead
 * (`--keyboard-inset`, `--inset-bottom`, `--dock-bottom`, or `KeyboardDock`).
 * Static render: 0.
 */
export function useKeyboardInset(): number {
  return useBrowserValue({
    name: "Keyboard inset",
    read,
    subscribe,
    staticValue: 0,
  });
}

/**
 * Publishes the keyboard's height as {@link KEYBOARD_INSET_VAR} on its readers
 * (`#root` and every element wearing `VIEWPORT_INSETS_CLASS`) through a
 * stylesheet of its own, adopted while mounted — never on `<html>`, whose
 * inherited custom property would restyle the whole page on each change. So
 * the frame (`#root`, in app.css) ends at the keyboard's top edge. Mounted
 * once, at `Core.Root`.
 */
export function KeyboardInsetVar(): null {
  const inset = useKeyboardInset();
  const [sheet] = useState(() => new CSSStyleSheet());
  useLayoutEffect(() => {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (s) => s !== sheet,
      );
    };
  }, [sheet]);
  useLayoutEffect(() => {
    // 0 is app.css's own default: the sheet then holds nothing.
    sheet.replaceSync(inset === 0 ? "" : keyboardInsetRule(inset));
  }, [inset, sheet]);
  return null;
}
