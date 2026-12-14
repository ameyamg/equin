import type { ClassName } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  WithTooltip,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type {
  PopoverWidth,
  PopoverHeldPadding,
  PopoverMaxHeight,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  Part,
  type PanelLayout,
} from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import type { ComponentProps } from "react";

type ContentPositionerProps = Pick<
  ComponentProps<typeof PopoverContent>,
  "align" | "side" | "finalFocus" | "resetOnClose" | "header" | "footer"
>;

/**
 * How the popover's content meets its edges: a `layout`, by what the content
 * is. No layout takes a step.
 *
 * - `flow` / `fill`: the popover draws a `Part.Panel` itself
 *   (`skin="popover"`), as `PaneChrome layout` draws a pane's `Part.Pane`.
 *   `flow` pads to the theme's popover inset on every side; `fill` pays none
 *   on either axis, for one child that runs edge to edge (a list, a code
 *   block, a picker with its own chrome). `header` and `footer` are the
 *   panel's bars: they do not scroll, their content stands on the popover's
 *   text edge, their hairline on its edge.
 * - `rows`: the content is a list of rows (`Row` pills, menu rows). The
 *   popup is ui-kit's rows body, a menu's (`PopoverContent layout="rows"`):
 *   it stands on the fill edge, so a row's hover fill sits `xs` from the
 *   panel's edge, and `header`, `footer` and loose text line up with the
 *   rows' text. The strips are sticky inside the one scroller.
 * - `snug`: the same `xs` inset around content that is not menu rows (a
 *   picker that draws its own rows): no text indent.
 * - left out: ui-kit's padded popover body (`PopoverContent`'s own `flow`):
 *   `flow`'s pixels with no bars and no scroller of its own. One site, held
 *   on it: the UI-context chip, whose host closes when a click moves focus
 *   onto a part's scrolling body (task-1796736900-5c9r5j). Write `flow`.
 *
 * `padding` (+ `rows`) is the held arm: a step that is no layout's, kept by
 * the sites that cannot take a layout without moving their pixels
 * (`PopoverHeldPadding`). Debt: nothing new is written on it.
 */
type InlinePopoverBody =
  | {
      layout?: PanelLayout | "rows" | "snug";
      padding?: never;
      rows?: never;
    }
  | {
      layout?: undefined;
      /** Held: a step that is no layout's (see `PopoverHeldPadding`). */
      padding: PopoverHeldPadding;
      /** Held: the content is padded rows (the rail's text rail). */
      rows?: boolean;
    };

interface InlinePopoverBase extends ContentPositionerProps {
  /** Trigger element — open/close behavior is merged via base-ui render prop. */
  trigger: React.ReactElement;
  /** Popover panel content. */
  children: React.ReactNode;
  /** Optional tooltip shown on trigger hover. */
  tooltip?: React.ReactNode;
  /** Closed width role forwarded to PopoverContent; default size-to-content. */
  width?: PopoverWidth;
  /**
   * Max-height COMFORT CAP forwarded to PopoverContent; default `viewport`.
   * The panel already fits the viewport and scrolls unconditionally — this only
   * makes a long list SHORTER than the space it has, so it opens as a menu-sized
   * box instead of a viewport-tall wall.
   */
  maxHeight?: PopoverMaxHeight;
  /**
   * Extra classes forwarded to PopoverContent. Must NOT carry width, padding or
   * max-height — use the `width` / `layout` / `maxHeight` props instead.
   */
  contentClassName?: ClassName;
  /** Controlled open state — omit for uncontrolled. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export type InlinePopoverProps = InlinePopoverBase & InlinePopoverBody;

export function InlinePopover({
  trigger,
  children,
  tooltip,
  align = "start",
  side = "bottom",
  width,
  padding,
  maxHeight,
  contentClassName,
  finalFocus,
  resetOnClose,
  header,
  footer,
  rows,
  layout,
  open,
  onOpenChange,
}: InlinePopoverProps) {
  const triggerNode = <PopoverTrigger render={trigger} />;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {tooltip ? (
        <WithTooltip content={tooltip}>{triggerNode}</WithTooltip>
      ) : (
        triggerNode
      )}
      {layout === undefined || layout === "rows" || layout === "snug" ? (
        <PopoverContent
          align={align}
          side={side}
          width={width}
          maxHeight={maxHeight}
          finalFocus={finalFocus}
          resetOnClose={resetOnClose}
          header={header}
          footer={footer}
          {...(padding !== undefined ? { padding, rows } : { layout })}
          className={contentClassName}
        >
          {children}
        </PopoverContent>
      ) : (
        // The part owns the inset, the strips and the scroller; the popup
        // only floats, sizes and clamps it (`scroll="content"`).
        <PopoverContent
          align={align}
          side={side}
          width={width}
          maxHeight={maxHeight}
          finalFocus={finalFocus}
          resetOnClose={resetOnClose}
          scroll="content"
          className={contentClassName}
        >
          <Part.Panel
            skin="popover"
            layout={layout}
            header={header ?? undefined}
            footer={footer ?? undefined}
          >
            {children}
          </Part.Panel>
        </PopoverContent>
      )}
    </Popover>
  );
}
