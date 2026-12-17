import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useStickyScroll } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { JumpToBottomButton } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/jump-button/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";

/** Rows drawn before the stream starts: enough to scroll at any height. */
const INITIAL_ROWS = 60;
/**
 * How the stream lands. `bursts`: a step every STEP_MS (a server's pushes),
 * several frames painted between two growths. `frames`: a step every
 * animation frame, so every frame grows (a reply streaming at full speed).
 */
export type FollowerPace = "bursts" | "frames";
/** A `bursts` step lands every STEP_MS. */
const STEP_MS = 80;
/** The stream stops here (a page left open must not grow forever). */
const MAX_ROWS = 600;

/**
 * A stick-to-bottom follower (`useStickyScroll` on a `<Scroll>`): rows
 * stream in at the end and the last row grows as it "types", the way a
 * transcript streams a reply. Drives `dom/auto-scroll/e2e/follower.ts`:
 * following while it streams, parked by the reader's wheel, a press that
 * changes nothing, jump to bottom, a reload.
 *
 * The scroller is `[data-follower]`, each row `[data-row-key]`, the jump
 * button `aria-label="Jump to bottom"`.
 */
export default function FollowerExhibit(): ReactNode {
  return <FollowerStream pace="bursts" />;
}

export function FollowerStream({
  pace,
  initialRows = INITIAL_ROWS,
  maxRows = MAX_ROWS,
}: {
  pace: FollowerPace;
  /** Rows drawn before the stream starts. */
  initialRows?: number;
  /** The stream stops here. */
  maxRows?: number;
}): ReactNode {
  const [rows, setRows] = useState(initialRows);
  const [words, setWords] = useState(1);
  // The stream: a timer or a frame callback standing in for a server's
  // pushes (an exhibit has no server). A row lands every 6 steps; the last
  // row grows on the others.
  useEffect(() => {
    if (rows >= maxRows) return;
    const step = () => {
      if (words >= 6) {
        setRows((n) => n + 1);
        setWords(1);
      } else setWords((w) => w + 1);
    };
    if (pace === "frames") {
      const frame = requestAnimationFrame(step);
      return () => cancelAnimationFrame(frame);
    }
    const timer = setTimeout(step, STEP_MS);
    return () => clearTimeout(timer);
  }, [rows, words, pace, maxRows]);

  const { scrollRef, bottomSentinel, isFollowing, jumpToBottom } =
    useStickyScroll();
  // Stable: a new callback ref would detach and re-attach the scroller (and
  // its reload keep) on every row.
  const attach = useCallback(
    (el: HTMLElement | null) => {
      scrollRef.current = el as HTMLDivElement | null;
    },
    [scrollRef],
  );
  return (
    <Stack gap="sm" className="h-dvh p-md">
      <Line gap="md">
        <Text
          variant="label"
          data-follow-state={isFollowing ? "following" : "parked"}
        >
          {isFollowing ? "Following" : "Parked"} · {rows} rows
        </Text>
        <JumpToBottomButton handle={{ isFollowing, jumpToBottom }} />
      </Line>
      <Scroll
        fill
        own
        ref={attach}
        data-follower=""
        className="rounded-md border border-border"
      >
        <Stack gap="none" className="px-md">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} data-row-key={`row-${i}`} className="py-sm">
              <Text variant="body">
                Row {i + 1}
                {i === rows - 1
                  ? ` — ${"streaming text ".repeat(words * 4)}`
                  : ` — ${"settled text ".repeat(6)}`}
              </Text>
            </div>
          ))}
        </Stack>
        {bottomSentinel}
      </Scroll>
    </Stack>
  );
}
