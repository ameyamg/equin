import { defineReportSink } from "@plugins/primitives/plugins/report-sink/core";
import {
  clientWidthPx,
  useResizeObserver,
} from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { useEventCallback } from "@plugins/primitives/plugins/latest-ref/web";
import { watchMutations } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import { useEffect, useRef, type RefObject } from "react";

import { CP_NEEDS_ATTR } from "./width-need";

/**
 * A control panel in a popover whose showing page is WIDER than the panel —
 * the measured backstop behind `width-need.ts`.
 *
 * The surface's width is its content's declared need. A need nobody declared
 * (a foreign grid in a `Section` without `needs`, a new kind of wide control)
 * leaves the panel at a narrower bucket than its content, and the content
 * spills past the panel's edge. That looks *almost* right — a row cut off at
 * the panel edge — which is how it reached a user's screenshot the first time
 * (the Fold rows page drawing the filter builder at menu width). So it is
 * measured where it happens and filed, rather than left to be noticed.
 */
export interface PanelOverflowFault {
  /** The panel's accessible label, or `"unlabelled panel"`. */
  label: string;
  /** The showing page's title (its back header), or `"root"`. */
  page: string;
  /** Every width need the showing page declares (`data-cp-needs`). */
  needs: readonly string[];
  /** The panel's own width, in px. */
  panelWidth: number;
  /** The width its content needs, in px. */
  contentWidth: number;
  /** The element whose content does not fit: the first one past the panel's
   *  edge, or the first grid cell its control spills out of. */
  offender: string;
  message: string;
}

/**
 * Where a panel-overflow fault goes in production. `reports/panel-overflow`
 * registers the mapping to a filed report; with nothing registered `emit` only
 * holds a bounded backlog.
 */
export const panelOverflowReportSink = defineReportSink<PanelOverflowFault>(
  "primitives/plugins/css/plugins/control-panel:panelOverflowReportSink",
);

/** Sub-pixel layout rounding is not an overflow. */
const EPSILON = 0.5;

/**
 * Watch a control panel for content wider than the panel, and fail loudly
 * (report, and throw in dev) the first time it happens.
 *
 * Only a panel inside a `ControlPanelPopover` surface (`cp-surface`) is
 * watched — that is the host whose width is the content's need. A panel the
 * viewport has squeezed below its bucket (`max-width: var(--available-width)`
 * reached) is not a fault: no declaration could have made it fit.
 *
 * Push-based: `useResizeObserver` on the panel (its height follows its content)
 * plus `watchMutations` on its subtree (a pushed page, a level switch),
 * each coalesced to one measurement per frame (the latter after layout). At most one fault per mount.
 */
export function usePanelOverflowGuard(
  ref: RefObject<HTMLElement | null>,
  label: string | undefined,
): void {
  const reported = useRef(false);
  const check = useEventCallback(() => {
    const root = ref.current;
    const surface = root?.closest<HTMLElement>(".cp-surface");
    if (!root || !surface || reported.current || !root.isConnected) return;
    // eslint-disable-next-line element-size/no-rounded-width-in-measure -- weighed against root.scrollWidth (whole px); decides no layout
    const panelWidth = root.clientWidth;
    // `clientWidth` is 0 for a panel that is not laid out (a closing popup).
    if (panelWidth === 0) return;
    const overflow = measureOverflow(root, panelWidth);
    if (overflow === null) return;
    const cap = parseFloat(getComputedStyle(surface).maxWidth);
    if (
      Number.isFinite(cap) &&
      surface.getBoundingClientRect().width >= cap - EPSILON
    ) {
      return;
    }
    reported.current = true;
    failLoudly(describe(root, label, panelWidth, overflow));
  });

  // The panel's height follows its content, so a page growing a row resizes
  // it; the primitive debounces to one measurement per frame.
  useResizeObserver(ref, check);

  // A pushed page or a level switch can change the content without changing
  // the panel's size at all.
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    return watchMutations(
      root,
      {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-cp-showing", CP_NEEDS_ATTR],
      },
      () => {
        check();
      },
    );
  }, [ref, check]);
}

interface Overflow {
  /** The width the content needs, in px. */
  contentWidth: number;
  /** The element whose content does not fit. */
  offender: Element | null;
}

/**
 * Content wider than the room it was given, in either of the two shapes it
 * takes:
 *
 * - the PANEL overflows — a rigid child reaches past the panel's edge;
 * - a CELL overflows — the row grids' tracks are `min-w-0`, so a builder row
 *   in a narrow panel does not push the panel at all: its tracks squeeze, and
 *   each control spills over its neighbour INSIDE the row (a date picker drawn
 *   over the remove button). Only a cell whose own overflow is visible counts:
 *   a cell that clips is truncating on purpose, and its ellipsis is the
 *   design, not a fault.
 *
 * `scrollWidth` only TRIGGERS the check (one cheap read per box); the fault is
 * an ELEMENT box past the edge ({@link elementPastEdge}). `scrollWidth` also
 * counts pseudo-element boxes, and those are never content needing width: on
 * touch every control carries an invisible `::after` hit area reaching a few px
 * past its box by design (`app.css`, "The touch hit area"), so a 32px icon
 * button flush in its `inline` value cell read as a cell overflow on every
 * phone (report-1797634626-rqdgpv).
 */
function measureOverflow(
  root: HTMLElement,
  panelWidth: number,
): Overflow | null {
  const showing = root.querySelector<HTMLElement>("[data-cp-showing]") ?? root;
  if (root.scrollWidth - panelWidth > EPSILON) {
    const past = elementPastEdge(showing, innerRight(root));
    if (past !== null) {
      return { contentWidth: panelWidth + past.excess, offender: past.el };
    }
  }
  for (const cell of showing.querySelectorAll<HTMLElement>("[data-cp-cell]")) {
    if (
      clientWidthPx(cell) > 0 &&
      cell.scrollWidth - cell.clientWidth > EPSILON &&
      getComputedStyle(cell).overflowX === "visible"
    ) {
      const past = elementPastEdge(cell, innerRight(cell));
      if (past !== null) {
        return { contentWidth: panelWidth + past.excess, offender: cell };
      }
    }
  }
  return null;
}

/** The right edge of a box's padding box: where its overflow begins. */
function innerRight(box: HTMLElement): number {
  return box.getBoundingClientRect().left + box.clientLeft + clientWidthPx(box);
}

/**
 * The first element under `box` whose border box (or text) reaches past
 * `edge`, and by how much the furthest one does. Element boxes and text only —
 * a pseudo-element (a touch hit area, a focus halo) paints and takes taps but
 * holds no content, so it can never be what needs a wider panel. Text is
 * measured with a `Range` (which covers no pseudo-element either), so a label
 * spilling out of a squeezed box, or a bare string in a cell, still counts. A
 * descendant that clips its own overflow counts by its own box only: what it
 * clips is not visible past it. A text node's offender is its parent element.
 */
function elementPastEdge(
  box: Element,
  edge: number,
): { el: Element; excess: number } | null {
  let first: Element | null = null;
  let excess = 0;
  const range = document.createRange();
  const pending: Node[] = [...box.childNodes];
  for (let i = 0; i < pending.length; i++) {
    const node = pending[i]!;
    let right: number;
    let owner: Element;
    if (node instanceof Element) {
      right = node.getBoundingClientRect().right;
      owner = node;
    } else if (node.nodeType === Node.TEXT_NODE && node.parentElement) {
      range.selectNodeContents(node);
      right = range.getBoundingClientRect().right;
      owner = node.parentElement;
    } else {
      continue;
    }
    if (right - edge > EPSILON) {
      first ??= owner;
      excess = Math.max(excess, right - edge);
    }
    if (node instanceof Element && clipsNothing(node)) {
      pending.push(...node.childNodes);
    }
  }
  return first === null ? null : { el: first, excess };
}

/** Whether a box lets its content show past its edge: `display: contents`
 *  has no box to clip with, whatever its `overflow` says. */
function clipsNothing(el: Element): boolean {
  const style = getComputedStyle(el);
  return style.display === "contents" || style.overflowX === "visible";
}

function describe(
  root: HTMLElement,
  label: string | undefined,
  panelWidth: number,
  { contentWidth, offender }: Overflow,
): PanelOverflowFault {
  const showing = root.querySelector<HTMLElement>("[data-cp-showing]") ?? root;
  const level = showing.getAttribute("data-cp-level");
  // The back header is the first row before the levels, and only exists on a
  // pushed page; its text is the page's title.
  const page =
    level === null || level === "0"
      ? "root"
      : (root.querySelector("[data-cp-cell='label']")?.textContent?.trim() ??
        `level ${level}`);
  const needs = [
    ...new Set(
      [...showing.querySelectorAll(`[${CP_NEEDS_ATTR}]`)].map(
        (el) => el.getAttribute(CP_NEEDS_ATTR) ?? "",
      ),
    ),
  ];
  const name = label ?? "unlabelled panel";
  const declared = needs.length > 0 ? needs.join(", ") : "none (menu)";
  return {
    label: name,
    page,
    needs,
    panelWidth,
    contentWidth,
    offender: offender ? selectorOf(offender) : "unknown",
    message:
      `control panel "${name}" (page: ${page}) is ${Math.round(panelWidth)}px ` +
      `wide but its content needs ${Math.round(contentWidth)}px. Declared ` +
      `width needs: ${declared}. The content that does not fit needs a ` +
      `width it does not declare — add \`needs\` to the ControlPanel.Section ` +
      `holding it (see control-panel width-need.ts).`,
  };
}

/** A short, human-readable path for an element: tag, data-cp-cell, classes. */
function selectorOf(el: Element): string {
  const cell = el.getAttribute("data-cp-cell");
  const classes = [...el.classList].slice(0, 3).join(".");
  return (
    el.tagName.toLowerCase() +
    (cell ? `[data-cp-cell="${cell}"]` : "") +
    (classes ? `.${classes}` : "")
  );
}

/**
 * Report, then throw in dev — the same policy `viewport-overlay` and
 * `adaptive-bar` take: an overflowing panel is still usable, so production
 * files the fault and keeps painting; dev gets the fastest feedback there is.
 */
function failLoudly(fault: PanelOverflowFault): void {
  panelOverflowReportSink.emit(fault);
  if (import.meta.env.DEV) {
    throw new Error(`control-panel: ${fault.message}`);
  }
}
