import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Popover,
  PopoverContent,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { isInToast } from "@plugins/shell/plugins/toast/web";
import type { DataViewSearchSuggestions } from "../../../core";
import { focusElement } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import { VIEWPORT_INSETS_CLASS } from "@plugins/primitives/plugins/dom/plugins/viewport-insets/web";
import { ViewportOverlay } from "@plugins/primitives/plugins/css/plugins/viewport-overlay/web";
import { Column } from "@plugins/primitives/plugins/css/plugins/column/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { useClaimBack } from "@plugins/primitives/plugins/pane/plugins/back-claim/web";
import { symbol } from "@plugins/ui/plugins/icons/core";

const backIcon = symbol("arrow-back");

/** What ArrowDown can land on inside the panel. */
const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The search field with its suggestions panel (`DataViewSearch.suggestions`).
 * On a phone (`page`) the panel is a full-screen search page
 * (`PhoneSearchPage`); elsewhere it hangs under the field, non-modal — focus stays in the field, so
 * typing goes on while it is open. The field taking focus or being typed in
 * opens it; Escape and a press outside both the field and the panel close it
 * (a press on the field itself is not "outside": the panel is the field's; nor
 * is one on a toast, whose Undo is about what the panel shows).
 * ArrowDown moves into the panel's first control.
 */
export function SearchWithSuggestions({
  input,
  inputRef,
  suggestions,
  page,
}: {
  input: ReactNode;
  inputRef: RefObject<HTMLInputElement | null>;
  suggestions: DataViewSearchSuggestions;
  /**
   * Open as the phone's full-screen search page. The toolbar's call: on a
   * phone, unless the field sits in the compact fold's options popover —
   * the page, portaled outside it, would read as an outside press that
   * closes (and unmounts) the fold under it.
   */
  page: boolean;
}): ReactNode {
  return page ? (
    <PhoneSearchPage
      input={input}
      inputRef={inputRef}
      suggestions={suggestions}
    />
  ) : (
    <AnchoredSuggestions
      input={input}
      inputRef={inputRef}
      suggestions={suggestions}
    />
  );
}

/** ArrowDown from the field: into the panel's first control. */
function arrowIntoPanel(e: KeyboardEvent, panel: HTMLElement | null): void {
  const first = panel?.querySelector<HTMLElement>(FOCUSABLE);
  if (first === null || first === undefined) return;
  e.preventDefault();
  focusElement(first, { reveal: false });
}

function AnchoredSuggestions({
  input,
  inputRef,
  suggestions,
}: {
  input: ReactNode;
  inputRef: RefObject<HTMLInputElement | null>;
  suggestions: DataViewSearchSuggestions;
}): ReactNode {
  // State, not a ref: the positioner reads the anchor while rendering.
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { open, onOpenChange } = suggestions;
  return (
    <Popover
      open={open}
      modal={false}
      onOpenChange={(next, details) => {
        if (next) {
          onOpenChange(true);
          return;
        }
        // Not "outside": the field (the panel is its own), and a toast (its
        // Undo is about what the panel shows).
        const target = details.event?.target;
        if (
          target instanceof Node &&
          (anchor?.contains(target) === true || isInToast(target))
        )
          return;
        onOpenChange(false);
        if (details.reason === "escape-key") inputRef.current?.blur();
      }}
    >
      {/* The anchor box: the field's own focus and typing open the panel. */}
      <div
        ref={setAnchor}
        // As tall as the field's cell: a `bare` field fills it.
        className="h-full"
        onFocus={() => onOpenChange(true)}
        onInput={() => onOpenChange(true)}
        onKeyDown={(e) => {
          // Focus stays in the field, outside the popup, where base-ui's own
          // Escape dismissal does not listen: the field closes the panel.
          if (e.key === "Escape" && open) {
            e.preventDefault();
            onOpenChange(false);
            inputRef.current?.blur();
            return;
          }
          if (e.key !== "ArrowDown" || !open) return;
          arrowIntoPanel(e, panelRef.current);
        }}
      >
        {input}
      </div>
      <PopoverContent
        anchor={anchor}
        align="end"
        width="2xl"
        // Debt (task-1794239361-kagy27): its content picks its own insets.
        layout="fill"
        maxHeight="viewport"
        // Always under the field: a panel taller than the room below scrolls
        // (the viewport cap) rather than flipping beside the field.
        collisionAvoidance={{ side: "none" }}
        initialFocus={false}
        finalFocus={false}
        // Never a sheet: on a phone the field opens `PhoneSearchPage`.
        phone="anchored"
      >
        <div ref={panelRef}>{suggestions.content}</div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The phone's search: the field taking focus (a tap on the search pill) opens
 * a page over the whole screen — Back and the field on top, the suggestions
 * filling the rest down to the on-screen keyboard's top edge, so every
 * result has room. The field MOVES into the page (one field, never two: the
 * bar keeps an empty cell of its height) and keeps the focus there, so the
 * keyboard stays up. Back (the button, the system Back) and Escape close it,
 * as does the host closing it (a picked result); closing keeps the query.
 */
function PhoneSearchPage({
  input,
  inputRef,
  suggestions,
}: {
  input: ReactNode;
  inputRef: RefObject<HTMLInputElement | null>;
  suggestions: DataViewSearchSuggestions;
}): ReactNode {
  const panelRef = useRef<HTMLDivElement>(null);
  const { open, onOpenChange } = suggestions;
  const close = () => {
    onOpenChange(false);
    inputRef.current?.blur();
  };
  useClaimBack(open, close);
  // The field remounted in the page: give it the focus the bar's field had,
  // in the same task as the tap (a layout effect of the focus's own render),
  // so a phone keeps its keyboard up.
  useLayoutEffect(() => {
    const field = inputRef.current;
    if (open && field !== null) focusElement(field, { reveal: false });
  }, [open, inputRef]);
  if (!open) {
    return (
      <div
        className="h-full"
        // The field itself, never a control beside it (a trailing pill a tap
        // focuses): its tap must reach it, not move it into the page.
        onFocus={(e) => {
          if (e.target === inputRef.current) onOpenChange(true);
        }}
      >
        {input}
      </div>
    );
  }
  return (
    <>
      {/* The bar's cell keeps its height while the field is in the page. */}
      <div className="h-full" aria-hidden />
      <ViewportOverlay
        role="dialog"
        aria-label="Search"
        // The page ends at the keyboard's top edge and clears the notch.
        className={`${VIEWPORT_INSETS_CLASS} bg-background`}
        // Escape anywhere in the page (the field, or a result ArrowDown
        // moved into) closes it.
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          close();
        }}
        style={{
          paddingTop: "var(--safe-top)",
          paddingBottom: "var(--keyboard-inset)",
        }}
      >
        <Column
          className="h-full"
          header={
            <Line className="control-lg gap-xs px-xs">
              <IconButton icon={backIcon} label="Back" onClick={close} />
              <Fill
                className="h-full"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    close();
                    return;
                  }
                  if (e.key === "ArrowDown")
                    arrowIntoPanel(e, panelRef.current);
                }}
              >
                {input}
              </Fill>
            </Line>
          }
          body={<div ref={panelRef}>{suggestions.content}</div>}
        />
      </ViewportOverlay>
    </>
  );
}
