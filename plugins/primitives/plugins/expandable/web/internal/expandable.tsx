import { useState, type ReactNode } from "react";
import {
  FoldMotion,
  useCollapsible,
} from "@plugins/primitives/plugins/collapsible/web";
import {
  Inset,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";

const keyboardArrowUpIcon = symbol("keyboard-arrow-up");
const keyboardArrowDownIcon = symbol("keyboard-arrow-down");

export interface ExpandableProps {
  /** The content to clamp. */
  children: ReactNode;
  /**
   * Collapsed clamp height in px. Content rendered taller than this is clipped
   * with a fade and gains a "Show more" toggle. Default 192 (= 12rem).
   */
  collapsedHeight?: number;
  /**
   * Controlled expanded state. When provided, the component is controlled: it
   * renders this value and never tracks its own — the owner must update it from
   * `onToggle`. When omitted, the component is uncontrolled and owns the state.
   */
  expanded?: boolean;
  /** Notified with the next expanded state whenever the user toggles. */
  onToggle?: (expanded: boolean) => void;
  /**
   * The toggle's two labels, for a host that names what is hidden ("Full
   * message"). Default "Show more" / "Show less".
   */
  labels?: { more: string; less: string };
  className?: string;
}

const DEFAULT_LABELS = { more: "Show more", less: "Show less" };

/**
 * Clamps tall content to `collapsedHeight` and reveals a Show more / Show less
 * toggle — but only when the content **actually overflows** that height.
 *
 * A collapsible whose fold peeks (`FoldMotion`'s `peek`): closed, the content
 * is drawn clamped and fading out; the toggle is the collapsible's trigger
 * (`triggerProps`), so it reports its state and the fold guards see it, and
 * the clamp tweens open and back on the app's one fold clock. Whether the
 * content overflows is measured by the fold (its rendered height, on every
 * resize — soft wrapping, font size and loading media included), never
 * guessed from character or newline counts.
 */
export function Expandable({
  children,
  collapsedHeight = 192,
  expanded,
  onToggle,
  labels = DEFAULT_LABELS,
  className,
}: ExpandableProps) {
  const { open, triggerProps, contentProps } = useCollapsible({
    open: expanded,
    onOpenChange: onToggle,
  });
  const [overflows, setOverflows] = useState(false);

  return (
    <div className={className}>
      <FoldMotion
        {...contentProps}
        peek={`${collapsedHeight}px`}
        onPeekOverflow={setOverflows}
      >
        {/* One box the fold measures (text children have none). A flow root:
            the content's margins stay inside it whether or not the fold
            clips, so the height the unfold tweens to is the height it settles
            at (a paragraph's margins collapsing out once the clip is released
            snapped the end of the unfold by their size). */}
        <div className="flow-root">{children}</div>
      </FoldMotion>
      {overflows ? (
        <Inset t="xs">
          <button
            {...triggerProps}
            className="text-caption text-muted-foreground hover:text-foreground"
          >
            <Stack direction="row" gap="xs" align="center">
              <Icon
                icon={open ? keyboardArrowUpIcon : keyboardArrowDownIcon}
                className="size-3.5"
              />
              {open ? labels.less : labels.more}
            </Stack>
          </button>
        </Inset>
      ) : null}
    </div>
  );
}
