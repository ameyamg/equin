import type { ClassName } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  WithTooltip,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type {
  PopoverWidth,
  PopoverPadding,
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
 * How the popover's content meets its edges. Two arms, and a popover is on
 * exactly one (stating both is a type error):
 *
 * - **On the part** (`layout`): the popover draws a `Part.Panel` itself
 *   (`skin="popover"`), as `PaneChrome layout` draws a pane's `Part.Pane`.
 *   The content states no inset: `flow` pads to the theme's popover inset on
 *   every side; `fill` pays none on either axis, for one child that runs edge
 *   to edge (a list, a code block, a picker with its own chrome). `header`
 *   and `footer` are the panel's bars: they do not scroll, their content
 *   stands on the popover's text edge, their hairline on its edge.
 * - **The old body** (`padding`, `rows`): the popover pads by a step the call
 *   site picks. Kept for the sites not moved yet (research/2026-11-27-global-
 *   surface-parts.md, "Popover pilot"); nothing new is written on it.
 */
type InlinePopoverBody =
  | {
      /**
       * The popover is a `Part.Panel`: `flow` (padded) or `fill` (edge to
       * edge). Optional in the type so a wrapper can forward its own
       * optional `layout`; left out, the popover is on the old body.
       */
      layout?: PanelLayout;
      padding?: never;
      rows?: never;
    }
  | {
      layout?: undefined;
      /** Padding role forwarded to PopoverContent; default `panel`. */
      padding?: PopoverPadding;
      /** The content is padded rows: publish the text rail (see `OverlayPanel`). */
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
      {layout === undefined ? (
        <PopoverContent
          align={align}
          side={side}
          width={width}
          padding={padding}
          maxHeight={maxHeight}
          finalFocus={finalFocus}
          resetOnClose={resetOnClose}
          header={header}
          footer={footer}
          rows={rows}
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
