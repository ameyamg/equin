import { useEffect, type ReactNode } from "react";
import type { LiveListResult } from "@plugins/network/plugins/live/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Row } from "@plugins/primitives/plugins/css/plugins/row/web";
import {
  Inset,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { FoldMotion } from "@plugins/primitives/plugins/collapsible/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import {
  useMembersRead,
  type DataViewMembersRead,
  type DataViewRowEntry,
} from "@plugins/primitives/plugins/data-view/web";
import {
  dataPart,
  type ListedEntries,
} from "@plugins/primitives/plugins/data-view/core";
import { OutsideFocusGroup } from "@plugins/primitives/plugins/dom/plugins/focus-group/web";
import { useFoldMembers } from "./fold-members";

const moreIcon = symbol("expand-more");
const errorIcon = symbol("error");

type Entry = DataViewRowEntry<unknown>;

/**
 * What an OPEN entry of the list draws under its row — the one members path
 * of the list, with two callers: a fold row (`fold.by`, its value's rows)
 * and a row with `members` (rows of another collection). The surface's
 * `body` first, then — unless `members` is null — each member as a real
 * entry of the list (`renderMember`), indented, a hairline above each, each
 * its own fold: a member that leaves while the entry stays open (marked
 * done) folds away in place (`useFoldMembers`), what is below following.
 * Then the members' read's failure (Retry) and "Show more" while it can
 * grow, and `after` (a fold row's "Open as a view").
 */
export function EntryMembers({
  open,
  body,
  members,
  loading = false,
  read,
  label,
  size,
  query,
  listed,
  renderMember,
  after,
}: {
  open: boolean;
  /** Drawn above the members; `undefined`: none. */
  body: ReactNode | undefined;
  /** The members to draw, in order; `null`: none drawn (the body alone). */
  members: readonly Entry[] | null;
  /** The members are not known yet (their read has not answered): a
   *  loading line in their place, never an empty list. */
  loading?: boolean;
  /** The members' own live read, when they have one (its Retry and Show
   *  more); `null` for members gathered from the list's rows. */
  read: LiveListResult<unknown> | null;
  /** What the members are of, for the read's failure. */
  label: string;
  size: "sm" | "md";
  /** What the list's rows are a window of: while it holds, a member
   *  leaving folds away. */
  query: string;
  /** What the list draws now: a member moving elsewhere in it is not
   *  leaving (`useFoldMembers`). */
  listed: ListedEntries;
  renderMember: (member: Entry) => ReactNode;
  after?: ReactNode;
}): ReactNode {
  const folding = useFoldMembers(members ?? NO_MEMBERS, {
    open,
    query,
    listed,
  });
  return (
    <>
      {body !== undefined ? (
        <div
          className="border-t border-border/60"
          {...dataPart("dv.members-body")}
        >
          {/* The surface's own body, not the list's rows: it keeps its own
              keys and Tab stops (the members' walk is the list's). */}
          <OutsideFocusGroup>{body}</OutsideFocusGroup>
        </div>
      ) : null}
      {members === null ? null : (
        <Stack gap="none">
          {folding.drawn.map((member) => (
            // Each member its own fold: one that leaves (marked done, a
            // Done all) folds away in place, and what is below it — the
            // card's end, the list under it — follows.
            <FoldMotion
              key={member.key}
              open={!folding.leaving(member.key)}
              onClosed={() => folding.gone(member.key)}
            >
              {/* A hairline above each member, edge to edge of the card. */}
              <div className="border-t border-border/60">
                <Inset l="lg">{renderMember(member)}</Inset>
              </div>
            </FoldMotion>
          ))}
          {loading ? (
            <div className="border-t border-border/60">
              <Inset l="lg">
                <Row size={size} {...dataPart("dv.members-loading")}>
                  <Loading variant="text" />
                </Row>
              </Inset>
            </div>
          ) : null}
          {read?.status === "error" ? (
            <div className="border-t border-border/60">
              <Inset l="lg">
                <Row
                  size={size}
                  onClick={() => void read.refetch()}
                  // Its glyph, so the failure is a mark in an app sidebar's
                  // icon rail, not an empty cell.
                  icon={
                    <Icon
                      icon={errorIcon}
                      aria-hidden
                      className="text-destructive"
                    />
                  }
                  {...dataPart("dv.members-error")}
                >
                  <Text variant="caption" className="text-destructive">
                    {`Could not read ${label}: ${read.error.message} — retry`}
                  </Text>
                </Row>
              </Inset>
            </div>
          ) : null}
          {read?.status === "ready" && read.canGrow ? (
            <div className="border-t border-border/60">
              <Inset l="lg">
                <Row
                  size={size}
                  onClick={() => read.loadMore()}
                  icon={<Icon icon={moreIcon} aria-hidden />}
                  {...dataPart("dv.members-more")}
                >
                  <Text variant="caption" className="text-muted-foreground">
                    {read.growing ? "Loading…" : "Show more"}
                  </Text>
                </Row>
              </Inset>
            </div>
          ) : null}
          {after}
        </Stack>
      )}
    </>
  );
}

const NO_MEMBERS: readonly Entry[] = [];

/** An open entry's members read, as the list holds it: whose (`key` — a
 *  fold row's value, a row's key) and the read. */
export interface HeldMembersRead {
  key: string;
  read: LiveListResult<unknown>;
}

/**
 * An open entry's members read (renders nothing), reported up to the list,
 * which holds it: what the entry stands for, its members' keys for the
 * selection and the step keys. Mounted only while the entry is open.
 */
export function MembersReader({
  read,
  readKey,
  onRead,
}: {
  read: DataViewMembersRead<unknown>;
  readKey: string;
  onRead: (held: HeldMembersRead) => void;
}): ReactNode {
  const result = useMembersRead(read);
  useEffect(
    () => onRead({ key: readKey, read: result }),
    [onRead, readKey, result],
  );
  return null;
}

/** A read's members as entries of the list, once it answered (`null`
 *  until then, and on a failure). */
export function readEntries(
  read: LiveListResult<unknown> | null,
  rowKey: (row: unknown) => string,
): readonly Entry[] | null {
  return read?.status === "ready"
    ? read.data.map((row) => ({ row, key: rowKey(row) }))
    : null;
}
