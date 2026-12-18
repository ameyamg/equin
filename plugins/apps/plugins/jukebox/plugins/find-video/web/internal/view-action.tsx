import type { ReactNode } from "react";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { and } from "@plugins/network/plugins/live/plugins/filter/core";
import { matchResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useDataViewLiveRead } from "@plugins/primitives/plugins/data-view/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import {
  jukeboxSongs,
  type SongsWhere,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import type { SavedViewActionProps } from "@plugins/apps/plugins/jukebox/plugins/library/web";
import { useFindVideo } from "./use-find-video";

const findIcon = symbol("refresh");

/**
 * How many songs one review walks through: the songs window's own bound.
 * A longer list is reviewed in turns — each song given a video leaves the
 * view, so the next Find new videos picks up the rest (the toast says how
 * many are left).
 */
const REVIEW_MAX = 500;

type SongsOrder = readonly (readonly [
  (typeof jukeboxSongs.sortable)[number],
  "asc" | "desc",
])[];

/** The view's order as the songs window's, or the first column it cannot order by. */
function songsOrderOf(
  orderBy: readonly (readonly [string, "asc" | "desc"])[],
):
  { kind: "ok"; orderBy: SongsOrder } | { kind: "unsortable"; column: string } {
  const out: (readonly [
    (typeof jukeboxSongs.sortable)[number],
    "asc" | "desc",
  ])[] = [];
  for (const [column, direction] of orderBy) {
    const field = jukeboxSongs.sortable.find((f) => f === column);
    if (field === undefined) return { kind: "unsortable", column };
    out.push([field, direction]);
  }
  return { kind: "ok", orderBy: out };
}

/**
 * Find new videos — the header's primary action on a view of dead videos
 * (Broken links): the dialog over every song the view shows, in its order,
 * one at a time. Absent on any other view, and once the view is counted empty.
 */
export function FindVideosViewAction({
  view,
  where,
  songs,
}: SavedViewActionProps): ReactNode {
  if (view.holds !== "dead-videos" || songs === 0) return null;
  return <FindVideosButton where={where} total={songs} />;
}

function FindVideosButton({
  where,
  total,
}: {
  where: SongsWhere;
  /** How many songs the whole view holds; undefined while counted. */
  total: number | undefined;
}): ReactNode {
  const read = useDataViewLiveRead();
  switch (read.kind) {
    case "none":
      throw new Error(
        "FindVideosButton: the saved view reads no live source — it cannot say what it shows",
      );
    case "error":
      throw read.error;
    case "loading":
      return <FindVideosLabel disabled />;
    case "ready": {
      const order = songsOrderOf(read.orderBy);
      if (order.kind === "unsortable") {
        return (
          <FindVideosLabel
            disabled
            tooltip={`Can't review in this order: sort by something other than ${order.column}`}
          />
        );
      }
      // The view's own narrowing (its filters, its search) and order, so the
      // review walks the rows as shown.
      return (
        <FindVideosOver
          where={
            read.viewWhere === undefined
              ? where
              : and(where, read.viewWhere as SongsWhere)
          }
          narrowed={read.viewWhere !== undefined}
          orderBy={order.orderBy}
          total={total}
        />
      );
    }
  }
}

function FindVideosOver({
  where,
  narrowed,
  orderBy,
  total,
}: {
  where: SongsWhere;
  /** The view's filters or search narrow it: the review is not the whole list. */
  narrowed: boolean;
  orderBy: SongsOrder;
  total: number | undefined;
}): ReactNode {
  const findVideo = useFindVideo();
  const toast = useToast();
  const rows = useLive(jukeboxSongs, { where, orderBy, limit: REVIEW_MAX });
  return matchResource(rows, {
    loading: () => <FindVideosLabel disabled />,
    error: (err) => {
      throw err;
    },
    ready: (songs) => {
      const reviewed = () => {
        const n = songs.length;
        // One song: its own toast (a new video, or nothing on Skip) says it.
        if (n === 1) return;
        const whole = !narrowed && total !== undefined && n >= total;
        toast({
          type: "jukebox-videos-reviewed",
          category: "confirmations",
          title: whole
            ? "Every broken link reviewed"
            : `${n.toLocaleString()} broken link${n === 1 ? "" : "s"} reviewed`,
          description: whole
            ? "Each song given a new video has left Broken links."
            : narrowed
              ? "The ones your search or filters showed."
              : "The rest are still listed: Find new videos again for them.",
        });
      };
      return (
        <FindVideosLabel
          disabled={songs.length === 0}
          onClick={() => findVideo(songs, { onReviewed: reviewed })}
        />
      );
    },
  });
}

function FindVideosLabel({
  disabled,
  tooltip,
  onClick,
}: {
  disabled: boolean;
  tooltip?: string;
  onClick?: () => Promise<void>;
}): ReactNode {
  return (
    <Button disabled={disabled} tooltip={tooltip} onClick={onClick}>
      <Icon icon={findIcon} /> Find new videos
    </Button>
  );
}
