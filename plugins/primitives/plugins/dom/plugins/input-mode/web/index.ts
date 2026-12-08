import {
  Core,
  type PluginDefinition,
} from "@plugins/framework/plugins/web-sdk/core";
import { InputModeAttributes } from "./internal/input-mode";

export {
  isFingerPointer,
  isPhysicalTouch,
  readIsPhone,
  readPageView,
  setMobileView,
  setTouchMode,
  useHasMouse,
  useIsInstalledWindow,
  useIsPhone,
  useIsTouch,
  useMobileView,
  useTouchMode,
} from "./internal/input-mode";

export default {
  description:
    "How the user points and how much room the window has, each answered once: useIsTouch() (a finger — coarse pointer, no hover — or Touch mode forcing it: On, or Auto in Mobile view), isFingerPointer(pointerType) (a touch, or a mouse while Touch mode forces touch: gestures read it at the press, so a laptop long-presses, holds-to-drag and swipes with the mouse), isPhysicalTouch(pointerType) (a real touchscreen only — for what the browser itself does with a touch: touch events, touch-action panning, implicit capture), useIsPhone() (the page drawn as a phone's: a real phone's window — under 768px with no mouse — or this tab's Mobile view; a desktop window narrowed by hand stays a desktop's), useMobileView() / setMobileView(on) (this tab's Mobile view, per tab in sessionStorage, stamped on <html> as data-mobile-view and settable from outside the page's code by the equin:mobile-view event — the browser extension's switch, which also sizes the window), useHasMouse() (the device's primary pointer is a mouse or trackpad — fine and hovering — whatever the width and Touch mode: a laptop in Mobile view has one, a real phone none), useIsInstalledWindow() (an installed app's own window: no browser Back, no browser edge swipe), with the matching Tailwind variants touch: and phone: in ui-kit's app.css. Touch mode (Auto / On / Off, per browser: useTouchMode / setTouchMode) is stamped on <html> as data-touch-mode so the touch: variant follows it. The input-mode/no-raw-input-query lint rule sends every pointer / hover / viewport-width media query here, and input-mode/no-raw-pointer-type every `pointerType === \"touch\"` / `\"mouse\"` comparison.",
  contributions: [Core.Root({ component: InputModeAttributes, scope: "page" })],
} satisfies PluginDefinition;
