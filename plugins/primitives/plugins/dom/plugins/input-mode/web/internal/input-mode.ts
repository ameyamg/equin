import { useLayoutEffect } from "react";
import { z } from "zod";
import {
  useBrowserValue,
  useMediaQuery,
} from "@plugins/primitives/plugins/dom/plugins/render-mode/web";
import { defineStore } from "@plugins/primitives/plugins/dom/plugins/web-storage/web";
import {
  forcedTouchMode,
  INSTALLED_WINDOW_QUERY,
  MOBILE_VIEW_ATTRIBUTE,
  MOBILE_VIEW_EVENT,
  MOUSE_QUERY,
  type PageView,
  PHONE_QUERY,
  resolveTouch,
  TOUCH_MODE_ATTRIBUTE,
  TOUCH_QUERY,
  type TouchMode,
} from "../../core";

/**
 * The Touch mode the user picked (one entry; none = Auto). Per browser, not
 * per account: forcing touch on a laptop must not force it on the phone.
 * `local`, so every window of the browser shares it.
 */
const touchModeStore = defineStore<Exclude<TouchMode, "auto"> | "phone">({
  owner: "input-mode.touch",
  pageWide: { reason: "how the whole page is pointed at, not one app's state" },
  label: "Touch mode settings",
  area: "local",
  cap: "1 KB",
  ttl: Infinity,
  whenFull: "refuse",
  // `phone` (Phone-sized) was written by builds before Mobile view: a
  // narrowed window is no longer a phone, and Auto is touch in Mobile view,
  // so it reads as Auto.
  schema: z.enum(["phone", "on", "off"]),
});

const readTouchMode = (): TouchMode => {
  const read = touchModeStore.read();
  return read.kind === "value" && read.value !== "phone" ? read.value : "auto";
};
const subscribeTouchMode = (onChange: () => void): (() => void) =>
  touchModeStore.subscribe("", onChange);

/** The Touch mode the user picked: Auto, or forced on / off. */
export function useTouchMode(): TouchMode {
  return useBrowserValue({
    name: "Touch mode",
    read: readTouchMode,
    subscribe: subscribeTouchMode,
    staticValue: "auto",
  });
}

/** Pick Touch mode, for every window of this browser. */
export function setTouchMode(mode: TouchMode): void {
  if (mode === "auto") {
    touchModeStore.remove();
    return;
  }
  // A refused write is announced by web-storage (a toast and the health
  // row); the setting then stays as it was.
  touchModeStore.write("", mode);
}

/**
 * This tab's Mobile view (one entry; none = off). Per tab — `session`, so a
 * reload keeps it and every other tab stays as it is: one tab tries the phone
 * layout while the rest keep the desktop's.
 */
const mobileViewStore = defineStore<true>({
  owner: "input-mode.mobile-view",
  pageWide: { reason: "how the whole tab is drawn, not one app's state" },
  label: "Mobile view",
  area: "session",
  cap: "1 KB",
  ttl: Infinity,
  whenFull: "refuse",
  schema: z.literal(true),
});

const readMobileView = (): boolean => mobileViewStore.read().kind === "value";
const subscribeMobileView = (onChange: () => void): (() => void) =>
  mobileViewStore.subscribe("", onChange);

/** Whether this tab's Mobile view is on: the page drawn as a phone's at any
 *  width, and touch under Touch mode Auto. */
export function useMobileView(): boolean {
  return useBrowserValue({
    name: "Mobile view",
    read: readMobileView,
    subscribe: subscribeMobileView,
    staticValue: false,
  });
}

/** Turn this tab's Mobile view on or off (this tab only). The window keeps
 *  its size: the browser extension's Mobile view also sizes it. */
export function setMobileView(on: boolean): void {
  if (!on) {
    mobileViewStore.remove();
    return;
  }
  // A refused write is announced by web-storage (a toast and the health
  // row); the tab then stays as it was.
  mobileViewStore.write("", true);
}

/**
 * Whether the user is pointing with a finger: a coarse pointer that cannot
 * hover — or Touch mode forcing it in this tab (On; Auto in Mobile view).
 * For what the finger
 * changes: target sizes, hover-revealed controls, drag activation, keyboard
 * hints. Static render: false.
 */
export function useIsTouch(): boolean {
  const deviceTouch = useMediaQuery(TOUCH_QUERY, false);
  const mode = useTouchMode();
  const mobileView = useMobileView();
  return resolveTouch({ mode, deviceTouch, mobileView });
}

/**
 * Whether a press made with `pointerType` counts as a finger's: a touch, or —
 * while Touch mode forces touch in this window — a mouse, so a laptop trying
 * the touch layout long-presses, holds-to-drag and swipes with the mouse as a
 * finger would. A pen keeps its own behaviour. Read at the press (not a
 * hook): for gesture code running in event listeners.
 */
export function isFingerPointer(pointerType: string): boolean {
  if (pointerType === "touch") return true;
  if (pointerType !== "mouse") return false;
  return (
    forcedTouchMode({
      mode: readTouchMode(),
      mobileView: readMobileView(),
    }) === "on"
  );
}

/**
 * Whether a press made with `pointerType` came from a real touchscreen — not
 * a mouse acting as a finger. Only for what the device itself does with a
 * physical touch and never with a mouse: the browser fires touch events for
 * it, pans the page by `touch-action`, captures it implicitly, sends no mouse
 * moves while it slides. For how the app answers a finger (no hover, hold to
 * drag, a tap that reveals), read {@link isFingerPointer}.
 */
export function isPhysicalTouch(pointerType: string): boolean {
  return pointerType === "touch";
}

/**
 * {@link useIsPhone}, read once (not a hook): for code running in event
 * listeners.
 */
export function readIsPhone(): boolean {
  return window.matchMedia(PHONE_QUERY).matches || readMobileView();
}

/**
 * How this page is drawn right now ({@link PageView}), read once (not a
 * hook): the phone layout and why, how the user points, the viewport. For
 * code that records the moment — a task filed about the page.
 */
export function readPageView(): PageView {
  const mobileView = readMobileView();
  return {
    phone: readIsPhone(),
    mobileView,
    touch: resolveTouch({
      mode: readTouchMode(),
      mobileView,
      deviceTouch: window.matchMedia(TOUCH_QUERY).matches,
    }),
    mouse: window.matchMedia(MOUSE_QUERY).matches,
    width: Math.round(window.innerWidth),
    height: Math.round(window.innerHeight),
  };
}

/**
 * Whether the page is drawn as a phone's: a real phone's window (under
 * 768 px, no mouse — {@link PHONE_QUERY}), or this tab's Mobile view. A
 * desktop window narrowed by hand is not. For frame-level choices only (the
 * phone action button, one pane at a time, a drawer for the sidebar); a
 * component sizing itself reads its own box. Static render: false.
 */
export function useIsPhone(): boolean {
  const phoneDevice = useMediaQuery(PHONE_QUERY, false);
  const mobileView = useMobileView();
  return phoneDevice || mobileView;
}

/**
 * Whether the device is driven by a mouse or a trackpad ({@link MOUSE_QUERY}): a real
 * device signal, independent of the window's width, Mobile view and Touch
 * mode — a laptop tab in Mobile view still has one; a real phone has none. For desktop tools kept on a
 * laptop in Mobile view (the floating action bar beside the phone action
 * button). Static render: false.
 */
export function useHasMouse(): boolean {
  return useMediaQuery(MOUSE_QUERY, false);
}

/**
 * Whether the page runs as an installed app (its own window, no browser
 * chrome): there is then no browser Back button and no browser edge swipe, so
 * the page's own swipe Back is the only one. In a browser tab the browser's
 * edge swipe already goes back through history (a pane open is a history
 * entry), and Safari's cannot be cancelled. Static render: false.
 */
export function useIsInstalledWindow(): boolean {
  return useMediaQuery(INSTALLED_WINDOW_QUERY, false);
}

/**
 * Keeps `<html>` in step with what CSS cannot know by itself: the forced
 * Touch mode ({@link TOUCH_MODE_ATTRIBUTE}, so `touch:` agrees with
 * {@link useIsTouch}) and this tab's Mobile view
 * ({@link MOBILE_VIEW_ATTRIBUTE}, so `phone:` agrees with
 * {@link useIsPhone}); and answers {@link MOBILE_VIEW_EVENT}, the browser
 * extension's Mobile view switch. Mounted once, at `Core.Root`.
 */
export function InputModeAttributes(): null {
  const mode = useTouchMode();
  const mobileView = useMobileView();
  const forced = forcedTouchMode({ mode, mobileView });
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (forced === undefined) root.removeAttribute(TOUCH_MODE_ATTRIBUTE);
    else root.setAttribute(TOUCH_MODE_ATTRIBUTE, forced);
    return () => root.removeAttribute(TOUCH_MODE_ATTRIBUTE);
  }, [forced]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute(MOBILE_VIEW_ATTRIBUTE, mobileView ? "on" : "off");
    return () => root.removeAttribute(MOBILE_VIEW_ATTRIBUTE);
  }, [mobileView]);
  useLayoutEffect(() => {
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (detail !== "on" && detail !== "off")
        throw new Error(
          `${MOBILE_VIEW_EVENT} carries "on" or "off", not ${JSON.stringify(detail)}`,
        );
      setMobileView(detail === "on");
    };
    window.addEventListener(MOBILE_VIEW_EVENT, onEvent);
    return () => window.removeEventListener(MOBILE_VIEW_EVENT, onEvent);
  }, []);
  return null;
}
