import type { ReactNode } from "react";
import { InlineFrame } from "@plugins/primitives/plugins/embed/plugins/frame/web";
import { fillClasses } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import {
  selfClass,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { FoldSwap, useCollapsible } from "../../web";

/**
 * Swaps of two different contents of ONE shape (the same height closed and
 * open), each with its toggle UNDER it, in a scroller too short to scroll:
 * with nothing to scroll by, the scroll owner cannot keep the toggle still,
 * so it stays only if the swap never makes the layout shorter on the way —
 * one `FoldSwap`, one clock.
 *
 *  - `swap-line`: a line ↔ another line (Mail's header: its preview line ↔
 *    its addresses line).
 *  - `swap-frame`: a line ↔ a fitted `InlineFrame` as tall as the line — a
 *    content that sizes itself late: the frame is 0 px until its document
 *    reports its height.
 *
 * Each column is `[data-stage="<name>"]`, its scroller the owned `<Scroll>`
 * inside it, its toggle `[data-press="<name>"]`. Drives
 * `dom/auto-scroll/e2e/anchor-invariant.ts`.
 */
export default function FoldSwapsExhibit(): ReactNode {
  return (
    <Stack direction="row" gap="md" className="h-dvh p-md">
      <Column stage="swap-line" title="A line ↔ another line">
        <SwapWithToggleBelow
          stage="swap-line"
          full={<Line>All the addresses, on a line of their own</Line>}
        />
      </Column>
      <Column stage="swap-frame" title="A line ↔ a fitted frame">
        <SwapWithToggleBelow
          stage="swap-frame"
          full={
            <InlineFrame
              fit
              scheme="light"
              title="The full text"
              className="w-full border-0"
              html={FRAME_HTML}
            />
          }
        />
      </Column>
    </Stack>
  );
}

/** A document exactly one line tall (the summary's 24 px). */
const FRAME_HTML =
  '<style>body{margin:0}</style><div style="height:24px;font:14px/24px sans-serif">The full text, in a frame</div>';

function Column({
  stage,
  title,
  children,
}: {
  stage: string;
  title: string;
  children: ReactNode;
}): ReactNode {
  return (
    <Stack
      gap="sm"
      className={cn(
        fillClasses("x"),
        "min-h-0 rounded-md border border-border",
      )}
      data-stage={stage}
    >
      <Text variant="label" className="px-md pt-sm font-semibold">
        {title}
      </Text>
      <Scroll fill own>
        <Stack gap="none" className="px-md pb-md">
          {children}
        </Stack>
      </Scroll>
    </Stack>
  );
}

/** One line, 24 px tall whatever it holds. */
function Line({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="h-[24px]">
      <Text variant="body" className="truncate">
        {children}
      </Text>
    </div>
  );
}

function SwapWithToggleBelow({
  stage,
  full,
}: {
  stage: string;
  full: ReactNode;
}): ReactNode {
  const swap = useCollapsible();
  return (
    <Stack gap="sm">
      <Line>Above the swap</Line>
      <FoldSwap
        {...swap.contentProps}
        closed={<Line>The summary, one line</Line>}
      >
        {full}
      </FoldSwap>
      <button
        {...swap.triggerProps}
        data-press={stage}
        className={cn(
          selfClass("start"),
          "rounded-md border border-border px-sm py-xs",
        )}
      >
        {swap.open ? "Show the summary" : "Show the full text"}
      </button>
    </Stack>
  );
}
