import { Toaster as Sonner } from "sonner";
import {
  chromeTheme,
  chromeThemeScope,
} from "@plugins/apps-core/plugins/chrome-theme/web";
import { useElementSize } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { Theme } from "@plugins/primitives/plugins/css/plugins/theme-boundary/web";
import { ViewportOverlay } from "@plugins/primitives/plugins/css/plugins/viewport-overlay/web";
import { DismissAllButton } from "./dismiss-all-button";
import { useToastsSuppressed } from "../internal/suppress-toasts";
import { usePublishReaderAudience } from "../internal/reader-audience";
import { ToastLayer } from "../internal/layer";
import { markToastHostMounted } from "../internal/toast-log";
import { useEffect } from "react";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  VIEWPORT_INSETS_CLASS,
  useBottomReserve,
} from "@plugins/primitives/plugins/dom/plugins/viewport-insets/web";
import { useIsPhone } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";

// Sonner's input vars: its own stylesheet reads them on each toast (`[data-sonner-toast]`)
// below the toaster list they are written on. The names are sonner's, not ours.
const sonnerNormalBgVar = defineScriptVar({
  name: "--normal-bg",
  reach: "subtree",
  why: "sonner's stylesheet paints each toast (a child of the toaster list) with it",
});
const sonnerNormalTextVar = defineScriptVar({
  name: "--normal-text",
  reach: "subtree",
  why: "sonner's stylesheet colours each toast's text (a child of the toaster list) with it",
});
const sonnerNormalBorderVar = defineScriptVar({
  name: "--normal-border",
  reach: "subtree",
  why: "sonner's stylesheet draws each toast's border (a child of the toaster list) with it",
});
const sonnerBorderRadiusVar = defineScriptVar({
  name: "--border-radius",
  reach: "subtree",
  why: "sonner's stylesheet rounds each toast (a child of the toaster list) with it",
});

/**
 * Sonner's own `VIEWPORT_OFFSET` default, restated here because the stack-action
 * strip has to land on the exact same corner inset as the toast stack it sits
 * under. Kept as one number for both viewports so the vertical geometry is
 * identical everywhere (sonner's narrower mobile inset still applies sideways).
 */
const VIEWPORT_OFFSET = 24;
/** Breathing room between the strip and the front toast above it. */
const STACK_GAP = 8;

export function ToasterHost() {
  usePublishReaderAudience();
  // A surface that shows no toasts (the menu-bar panel) is mounted.
  if (useToastsSuppressed()) return null;
  return <Toasts />;
}

function Toasts() {
  const [actionsRef, actionsHeight] = useElementSize((s) => s.height);
  // The toasts log names whether a raised toast had a stack to draw it.
  useEffect(() => markToastHostMounted(), []);

  // The strip is a reserved band, not an overlay: the stack's own bottom offset
  // grows by exactly what the strip measures, so the actions can never paint
  // over the front toast — and cost nothing (0px) while the strip is empty.
  // Measuring rather than hardcoding a height keeps the control's own density
  // tokens the single source of the reservation.
  const reserved = actionsHeight > 0 ? actionsHeight + STACK_GAP : 0;
  // A control floating over the bottom edge (a phone's ⋯ button) covers the
  // bottom `floating` px, home bar included: the stack and its strip sit
  // above whichever is higher, it or the home bar / keyboard.
  const floating = useBottomReserve("all");
  const above = (gap: number) =>
    floating > 0
      ? `max(calc(${gap}px + var(--inset-bottom)), ${floating + STACK_GAP + gap - VIEWPORT_OFFSET}px)`
      : `calc(${gap}px + var(--inset-bottom))`;
  const stackBottom = above(VIEWPORT_OFFSET + reserved);
  // On a phone the bottom edge is where the thumb works (bottom sheets, the
  // composer, the ⋯ button): the stack hangs from the top instead, under the
  // notch, the dismiss-all strip in a reserved band above the front toast.
  const phone = useIsPhone();
  const top = (gap: number) => `calc(${gap}px + var(--safe-top))`;
  const stackTop = top(VIEWPORT_OFFSET + reserved);

  return (
    // The stack and its dismiss-all strip share ONE layer, so no other surface
    // on the stack (the Ask card) can land between them — drawn, like every
    // stack surface, through ViewportOverlay, whose PortalHost makes a popup
    // opened from a toast (a notification's Fix popover) paint above the
    // toasts rather than on the popover layer beneath them. The overlay mounts
    // nothing until the layer's place is known — never a guessed z-index the
    // toasts would then jump off. That loses no toast: sonner (>= 2.0.8)
    // replays every still-active toast to a `<Toaster>` when it subscribes, so
    // one fired before the host mounts shows the moment it does (pinned in
    // toast-ledger.test.tsx). The root is click-through: only the toasts and
    // the strip's button take clicks.
    <ViewportOverlay layer={ToastLayer} className="pointer-events-none">
      {/* Sonner renders its toast list inline (a fixed-position `<ol
          data-sonner-toaster>`, not a React portal), so the `var(--popover)` /
          `var(--border)` / `var(--radius)` in the style prop resolve from this
          wrapper's theme scope. Toasts are chrome: they wear the chrome's
          fixed theme, the same whichever app is focused — and so sonner's own
          light/dark styling follows the chrome's scheme, not the page's color
          mode.

          `surface="none"` is the honest no-paint case the role exists for,
          not an omission: everything under here is an overlay-level card (a
          toast, the dismiss-all strip) that paints itself and is
          fixed-positioned out of this wrapper's flow. A canvas here would be
          an opaque sheet over the whole app. */}
      <Theme name={chromeThemeScope} surface="none">
        <Sonner
          theme={chromeTheme.scheme}
          className={cn(
            VIEWPORT_INSETS_CLASS,
            "toaster group pointer-events-auto",
          )}
          // Above what covers the bottom edge: the home bar, or the
          // on-screen keyboard while it is up (viewport insets).
          position={phone ? "top-center" : "bottom-right"}
          offset={phone ? { top: stackTop } : { bottom: stackBottom }}
          mobileOffset={phone ? { top: stackTop } : { bottom: stackBottom }}
          style={{
            // Sonner's own stylesheet pins the list at z-index 999999999;
            // inside the layer that would paint it over the popups the
            // layer hosts. `auto` leaves it at the layer's own level, under
            // them.
            zIndex: "auto",
            ...sonnerNormalBgVar.style("var(--popover)"),
            ...sonnerNormalTextVar.style("var(--popover-foreground)"),
            ...sonnerNormalBorderVar.style("var(--border)"),
            ...sonnerBorderRadiusVar.style("var(--radius)"),
          }}
        />
        <div
          ref={actionsRef}
          // eslint-disable-next-line layout/no-adhoc-layout -- viewport-corner fixed strip, anchored to the same inset as sonner's own fixed toast list
          className={cn(VIEWPORT_INSETS_CLASS, "fixed")}
          style={
            phone
              ? {
                  right: VIEWPORT_OFFSET,
                  top: top(VIEWPORT_OFFSET),
                }
              : { right: VIEWPORT_OFFSET, bottom: above(VIEWPORT_OFFSET) }
          }
          // The stack's own chrome, named so a screenshot that leaves the
          // toasts out leaves it out too (e2e-harness's TOAST_STRIP).
          data-toast-strip=""
        >
          <DismissAllButton />
        </div>
      </Theme>
    </ViewportOverlay>
  );
}
