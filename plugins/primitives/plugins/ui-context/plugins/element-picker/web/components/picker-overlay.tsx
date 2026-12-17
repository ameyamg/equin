import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  Placed,
  placedClasses,
  placedStyle,
} from "@plugins/primitives/plugins/css/plugins/coords/web";
import { useEffect, useState } from "react";
import {
  Inset,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { ViewportOverlay } from "@plugins/primitives/plugins/css/plugins/viewport-overlay/web";
import {
  formatElementDescriptor,
  uiContextLabel,
  type UiContextLabel,
  type UiContextMeta,
} from "@plugins/primitives/plugins/ui-context/core";
import {
  collectMeta,
  PICKABLE_FRAME_ATTR,
  pickableFrames,
  watchPickableFrames,
} from "@plugins/primitives/plugins/ui-context/web";
import { ForAudience } from "@plugins/audience/plugins/developer-mark/web";
import { isModHeld } from "@plugins/primitives/plugins/shortcuts/web";
import { PickerLayer } from "../internal/layer";
import { resolveTarget } from "../internal/resolve-target";

interface Highlight {
  rect: DOMRect;
  /** What the chip will call the element once picked — the same words, so the
   *  hover previews the pick rather than describing its markup. */
  label: UiContextLabel;
  /** The innermost plugin owning the element: shown to a developer only. */
  pluginId?: string;
}

/** The label half of a highlight, read once per hovered element (`collectMeta`
 *  walks the lineage and the owner chain — a mousemove inside the same element
 *  only moves the box). */
interface Described {
  el: Element;
  label: UiContextLabel;
  pluginId?: string;
}

/**
 * A frame's document receives the pointer and the keyboard over its box: a
 * move, press or key there never reaches this window, so the picker's window
 * listeners go deaf over it — the click lands in the frame (and takes focus,
 * so Escape no longer reaches us either). While picking, no frame takes the
 * pointer — the frame element itself is hit-tested like any other element and
 * is what a click over it picks — EXCEPT a pickable frame (ui-context's
 * registry): its document picks for itself and reports to us, so it keeps the
 * pointer. Lifted while `mod` passes clicks through, so a ⌘-click still
 * reaches every frame's content.
 */
const FRAMES_INERT = `:is(iframe, frame, object, embed):not([${PICKABLE_FRAME_ATTR}]) { pointer-events: none !important; }`;

/**
 * Swallows the `click` that follows a pick's `pointerup`, which the browser
 * dispatches after the overlay (and its listeners) are gone. An element that
 * gets no click (a disabled control) leaves nothing to swallow, so the next
 * press ends the watch: a click always follows its own press.
 */
function swallowTrailingClick(): void {
  const swallow = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    stop();
  };
  const stop = () => {
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("pointerdown", stop, true);
  };
  window.addEventListener("click", swallow, true);
  window.addEventListener("pointerdown", stop, true);
}

function describe(el: Element): Described {
  const meta = collectMeta(el);
  return { el, label: uiContextLabel(meta), pluginId: meta.pluginId };
}

export function PickerOverlay({
  onPick,
  onCancel,
}: {
  /** The pick, already read (an element inside a pickable frame comes back
   *  as the frame's meta with its `inFrame` part). */
  onPick: (meta: UiContextMeta) => void;
  onCancel: () => void;
}) {
  const [highlight, setHighlight] = useState<Highlight | null>(null);

  useEffect(() => {
    // Holding `mod` (⌘ / Ctrl) hands the pointer back to the app: a mod-click
    // is a real click, so the user can open the menu, sub-menu or popover that
    // holds what they mean, then pick inside it. The highlight drops while it is
    // held, so the screen says which of the two a click will do.
    let pointer: { x: number; y: number } | null = null;
    let passThrough = false;
    let described: Described | null = null;

    const frames = new CSSStyleSheet();
    frames.replaceSync(FRAMES_INERT);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, frames];
    const setPassThrough = (next: boolean) => {
      if (next === passThrough) return;
      passThrough = next;
      frames.replaceSync(next ? "" : FRAMES_INERT);
    };
    // A frame focused before the pick (the reader clicked into it) holds the
    // keyboard: hand it back to this document so Escape cancels.
    if (document.activeElement instanceof HTMLIFrameElement) {
      document.activeElement.blur();
    }

    const refresh = () => {
      const el =
        pointer && !passThrough ? resolveTarget(pointer.x, pointer.y) : null;
      if (!el) {
        setHighlight(null);
        return;
      }
      if (described?.el !== el) described = describe(el);
      setHighlight({
        rect: el.getBoundingClientRect(),
        label: described.label,
        pluginId: described.pluginId,
      });
    };

    // Pickable frames pick inside their own documents; their highlight
    // stands while the pointer is over them (this window hears no move
    // there). `inFrame` is the frame whose highlight is shown, if any.
    let inFrame: HTMLIFrameElement | null = null;
    const sessions = new Map<HTMLIFrameElement, () => void>();
    // The modifier `isModHeld` reads on this platform, for the frames to read.
    const mod = isModHeld({ metaKey: true, ctrlKey: false }) ? "meta" : "ctrl";
    const syncFrames = () => {
      const live = pickableFrames();
      for (const [frame, stop] of sessions) {
        if (live.has(frame)) continue;
        stop();
        sessions.delete(frame);
        if (inFrame === frame) {
          inFrame = null;
          setHighlight(null);
        }
      }
      for (const [frame, pickable] of live) {
        if (sessions.has(frame)) continue;
        sessions.set(
          frame,
          pickable.start(
            {
              onHover: (hover) => {
                if (!hover) {
                  // Only the frame's own highlight goes: the pointer may
                  // already be back over this page, drawing its own.
                  if (inFrame === frame) {
                    inFrame = null;
                    setHighlight(null);
                  }
                  return;
                }
                inFrame = frame;
                setHighlight({
                  rect: hover.rect,
                  label: uiContextLabel({
                    url: "",
                    element: formatElementDescriptor(hover.target),
                  }),
                });
              },
              onPick: (inner) => {
                // Read the frame before anything re-renders around it.
                onPick({ ...collectMeta(frame), inFrame: inner });
              },
              onCancel,
            },
            mod,
          ),
        );
      }
    };
    syncFrames();
    const unwatchFrames = watchPickableFrames(syncFrames);

    const onMove = (e: MouseEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
      inFrame = null;
      setPassThrough(isModHeld(e));
      refresh();
    };

    // A pick is a press the picker swallowed, completed on its `pointerup` —
    // never on `click`. A disabled form control (an unlisted role's
    // description textarea) gets pointer events but no `click` at all, so a
    // picker waiting for one sat armed while the press did nothing.
    //
    // The press is swallowed in the capture phase, before it reaches the
    // document. Picking is often launched from inside an open popover; without
    // this the press on the underlying app element reads as an outside-press and
    // dismisses the popover (and moves focus out of it) before the chip is
    // injected. preventDefault also keeps focus where it is (no focus-out
    // dismissal, no field entering edit mode).
    let pressed = false;
    const onDown = (e: PointerEvent) => {
      pressed = false;
      if (isModHeld(e)) return;
      if (!resolveTarget(e.clientX, e.clientY)) return;
      pressed = true;
      e.preventDefault();
      e.stopPropagation();
    };

    const onUp = (e: PointerEvent) => {
      if (!pressed) return;
      pressed = false;
      e.preventDefault();
      e.stopPropagation();
      const el = resolveTarget(e.clientX, e.clientY);
      if (!el) return;
      // The press's `click` (when the element gets one) comes after the
      // overlay is gone: it must not reach the app as a real click.
      swallowTrailingClick();
      // Read the element before anything re-renders around it.
      onPick(collectMeta(el));
    };

    // A click while armed is either the tail of a press handled above or a
    // `mod` pass-through; the former never reaches the app.
    const onClick = (e: MouseEvent) => {
      if (isModHeld(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }
      // Pressing or releasing `mod` without moving the pointer flips the mode
      // too; the event's own modifier state already reflects the change.
      if (isModHeld(e) !== passThrough) {
        setPassThrough(isModHeld(e));
        refresh();
      }
    };

    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("click", onClick, true);
    // eslint-disable-next-line shortcuts/no-window-key-listener -- pick mode is page-wide by design (it overlays every surface) and listens only while picking; Escape cancels it.
    window.addEventListener("keydown", onKey, true);
    // eslint-disable-next-line shortcuts/no-window-key-listener -- same page-wide pick mode: releasing mod (⌘ / Ctrl) hands clicks back to the picker.
    window.addEventListener("keyup", onKey, true);
    return () => {
      unwatchFrames();
      for (const stop of sessions.values()) stop();
      sessions.clear();
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (s) => s !== frames,
      );
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
    };
  }, [onPick, onCancel]);

  return (
    // pointer-events:none so document.elementFromPoint returns the underlying
    // app element rather than this overlay.
    <ViewportOverlay
      layer={PickerLayer}
      data-element-picker
      className="pointer-events-none"
    >
      {highlight && (
        <>
          <Placed
            decorative
            x={{ start: highlight.rect.left, size: highlight.rect.width }}
            y={{ start: highlight.rect.top, size: highlight.rect.height }}
            className="bg-primary/10 border-primary border-2"
          />
          {/* What a person calls the element, as its chip will once picked;
              the owning plugin id beside it is developer text, so only a
              developer sees it — marked as such. */}
          <Stack
            direction="row"
            gap="2xs"
            align="center"
            className={cn(
              placedClasses({ decorative: true }),
              "text-caption whitespace-nowrap",
            )}
            style={placedStyle(
              { start: highlight.rect.left },
              { start: Math.max(0, highlight.rect.top - 22) },
            )}
          >
            <Inset
              x="2xs"
              y="none"
              className="bg-primary text-primary-foreground rounded-sm"
            >
              {highlight.label.title}
              {highlight.label.kind ? ` · ${highlight.label.kind}` : ""}
            </Inset>
            {highlight.pluginId && (
              <ForAudience audience="developer" mark="inline">
                <Inset
                  x="2xs"
                  y="none"
                  className="bg-popover text-muted-foreground rounded-sm border"
                >
                  {highlight.pluginId}
                </Inset>
              </ForAudience>
            )}
          </Stack>
        </>
      )}
    </ViewportOverlay>
  );
}
