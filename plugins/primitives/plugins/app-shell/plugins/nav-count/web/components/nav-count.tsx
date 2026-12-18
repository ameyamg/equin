import type { ReactElement, ReactNode } from "react";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { StatusDot } from "@plugins/primitives/plugins/css/plugins/status-dot/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type { ResourceResult } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  SIDEBAR_COUNT_ATTENTION_PICK,
  SIDEBAR_COUNT_PICK,
} from "@plugins/ui/plugins/tokens/plugins/sidebar-metrics/core";
import type { Count, CountTone, Counts } from "../../core";

/** Each tone's box and colours (sidebar-metrics / sidebar-palette `sidebarCount…`). */
const TONE_CLASS: Record<CountTone, string> = {
  plain:
    "h-sidebar-count p-sidebar-count rounded-sidebar-count bg-sidebar-count text-sidebar-count-foreground",
  attention:
    "h-sidebar-count-attention p-sidebar-count-attention rounded-sidebar-count-attention bg-sidebar-count-attention text-sidebar-count-attention-foreground",
  live: "h-sidebar-count p-sidebar-count rounded-sidebar-count bg-sidebar-count text-sidebar-count-foreground",
};

function listOf(counts: Counts): readonly Count[] {
  if (typeof counts === "number") return [{ n: counts }];
  if ("n" in counts) return [counts as Count];
  return counts as readonly Count[];
}

/**
 * One count, drawn from the theme's tokens — the only way a count is drawn
 * at a row's end. The rows that take counts (an app-shell nav entry's
 * `useCount`, a pane section head's `count` read, a tree row's `count`) take
 * them as DATA and draw them here, so no app draws its own count out of
 * the theme's reach.
 *
 * `step="base"`: the pick draws the rung it names in a compact region too, as
 * the `count` treatment never steps down. Tabular figures, so counts down a
 * column align; its corners are the theme's (a pill by default). `content-center`: a pill shorter than its rung's
 * line (an 11px number on the `2xs` rung's 16px line, in a 15px box padded
 * 1px) overflows its grid track, which would start at the box's top and
 * draw the number 1.5px low; centring the track keeps it on the pill's middle.
 */
function CountMark({ count }: { count: Count }): ReactElement {
  const tone = count.tone ?? "plain";
  const mark = (
    <Center
      as="span"
      className={cn("content-center", TONE_CLASS[tone])}
      title={tone === "live" ? undefined : count.label}
    >
      <Text
        pick={
          tone === "attention"
            ? SIDEBAR_COUNT_ATTENTION_PICK
            : SIDEBAR_COUNT_PICK
        }
        step="base"
        className="tabular-nums"
      >
        {count.n.toLocaleString()}
      </Text>
    </Center>
  );
  if (tone !== "live") return mark;
  return (
    <Inline gap="2xs" title={count.label}>
      <StatusDot tone="live" />
      {mark}
    </Inline>
  );
}

/**
 * The counts a row draws at its end, in order (nothing for an empty list).
 * Not drawn in an app sidebar's icon rail, where the row is its glyph.
 */
export function NavCount({ counts }: { counts: Counts }): ReactNode {
  const list = listOf(counts);
  if (list.length === 0) return null;
  return (
    <Inline gap="xs" className="rail:hidden">
      {list.map((c, i) => (
        <CountMark key={i} count={c} />
      ))}
    </Inline>
  );
}

/**
 * A count read drawn: nothing while it loads (a row's count is a quiet
 * summary; the row itself is already there), a destructive `!` naming the
 * failure when the read failed, the counts once known.
 */
export function LiveNavCount({
  read,
}: {
  read: ResourceResult<Counts>;
}): ReactNode {
  switch (read.status) {
    case "loading":
      return null;
    case "error":
      return (
        <Text
          variant="count"
          tone="destructive"
          title={read.error.message}
          className="rail:hidden"
        >
          !
        </Text>
      );
    case "ready":
      return <NavCount counts={read.data} />;
  }
}
