import type { FactCardPlace } from "../slots";
import type { ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { ResourceErrorInline } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  MAIL_BUNDLES,
  mailThreadSort,
  moveMailSort,
  undoMailSortMove,
  type MailBundleId,
  type MailThreadSort,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { SortingMark } from "./fact-marks";
import { FactCard } from "./fact-card";

const downIcon = symbol("expand-more");
const inboxIcon = symbol("inbox");

const BUNDLE = new Map(MAIL_BUNDLES.map((b) => [b.id as string, b]));

/** The bundled label that folds the thread, as the reader names it. */
export type SortedChipLabel = {
  name: string;
  color: string | null;
  /** The thread's labels under it: what a move takes off (a label's bundle wins over any sort). */
  ids: readonly string[];
};

type Sort = NonNullable<MailThreadSort["sort"]>;

/** The thread's sort as the reader reads it (one read, shared by the chip and the card). */
function useThreadSort(threadId: string) {
  return useLive(mailThreadSort, { id: threadId });
}

/**
 * Where the thread was sorted (the prototype's `sortedChip`, above the
 * messages beside its labels): its bundle's glyph and name — "· needs you"
 * when it stays an Inbox row of its own, "· label" when a bundled label
 * folds it — and, opened, "Sort into": every bundle (Direct, no bundle,
 * first), Needs you, and "Always for <sender>". A pick moves the message
 * (the user's own sort, never overwritten) with an Undo toast. Nothing is
 * marked Done. "sorting…" while it is not sorted yet.
 */
export function ReaderSortedChip({
  threadId,
  label,
}: {
  threadId: string;
  /** The bundled label folding the thread (its row's `bundle` is that label's); null: none. */
  label: SortedChipLabel | null;
}): ReactNode {
  const read = useThreadSort(threadId);
  if (read.status === "loading") return null;
  if (read.status === "error") {
    // The reader draws the thread's own refusal (gone, not connected).
    if (read.error.kind === "refused") return null;
    return (
      <ResourceErrorInline
        error={read.error}
        refetch={read.refetch}
        variant="inline"
        subject="where it was sorted"
      />
    );
  }
  const sort = read.data.sort;
  if (sort === null) return null;
  if (sort.state === "sorting" || sort.state === "held") return <SortingMark />;
  return <ChipMenu threadId={threadId} sort={sort} label={label} />;
}

function ChipMenu({
  threadId,
  sort,
  label,
}: {
  threadId: string;
  sort: Sort;
  label: SortedChipLabel | null;
}): ReactNode {
  const fetchEndpoint = useFetchEndpoint();
  const toast = useToast();
  const failed = (err: unknown) =>
    toast({
      type: "mail-sort-move-failed",
      title: "Mail could not move that",
      description: err instanceof Error ? err.message : String(err),
      category: "other",
      variant: "error",
    });
  const current =
    sort.state === "sorted" && sort.bundle !== null
      ? BUNDLE.get(sort.bundle)
      : undefined;
  const ruleOn =
    sort.userRule !== null &&
    sort.userRule.bundle === sort.bundle &&
    sort.userRule.needs === sort.needs;
  // Only a bundle pick moves the thread out of its bundled label ("Remove
  // <label> and sort into"): Needs you and Always keep the thread where it
  // is, so they never name a label to take off. Before, every pick took
  // the label off — unticking Needs you on a labelled thread dropped its
  // label (the user's Resignation thread, 2026-12-04).
  const move = (
    bundle: MailBundleId,
    needs: boolean,
    always: boolean,
    removeLabels: readonly string[],
  ) => {
    const name =
      removeLabels.length === 0 && label !== null
        ? label.name
        : (BUNDLE.get(bundle)?.label ?? bundle);
    fetchEndpoint(
      moveMailSort,
      {},
      {
        body: {
          threadId,
          bundle,
          needs,
          always,
          removeLabels: [...removeLabels],
        },
      },
    ).then(({ undo }) => {
      toast({
        type: "mail-sort-move",
        title:
          (needs ? `${name} · needs you` : `Moved to ${name}`) +
          (always && sort.sender !== null
            ? ` · always for ${sort.sender}`
            : ""),
        description: "",
        category: "confirmations",
        replaces: "mail-sort-move",
        liveAction: {
          label: "Undo",
          onClick: () => {
            fetchEndpoint(undoMailSortMove, {}, { body: undo }).catch(failed);
          },
        },
      });
    }, failed);
  };
  // A pick keeps the sender's rule in step: once "Always" is on, the
  // sender's rule follows the latest move.
  const always = sort.userRule !== null;
  const canNeed = current !== undefined;
  // The chip's glyph and words: a bundled label's colour, else the
  // bundle's icon (none once the model gave up).
  let glyph: ReactNode = null;
  let words: string;
  if (label !== null) {
    glyph = (
      <span
        aria-hidden
        className="size-2 rounded-xs"
        style={{ background: label.color ?? "var(--muted-foreground)" }}
      />
    );
    // A label's thread that needs you keeps its own Inbox row: say so,
    // or the row reads as left out of its label's bundle for no reason.
    words =
      `${label.name} · label` + (sort.needs === true ? " · needs you" : "");
  } else if (sort.state === "failed") {
    words = "Could not sort";
  } else if (current === undefined) {
    glyph = <Icon icon={inboxIcon} className="size-3" />;
    words = "Inbox";
  } else {
    glyph = <Icon icon={current.icon} className="size-3" />;
    words =
      (current.id === "direct" ? "Direct" : current.label) +
      (sort.needs === true ? " · needs you" : "");
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            title="Where this was sorted"
            className="rounded-full bg-muted px-xsm text-muted-foreground hover:bg-hover-fill hover:text-foreground"
          />
        }
      >
        <Line className="h-5.5 gap-xsm whitespace-nowrap">
          {glyph}
          <Text variant="caption">{words}</Text>
          <Icon icon={downIcon} className="size-3 text-faint-foreground" />
        </Line>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-58">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {label === null
              ? "Sort into"
              : `Remove ${label.name} and sort into`}
          </DropdownMenuLabel>
          {MAIL_BUNDLES.map((b) => (
            <DropdownMenuCheckboxItem
              closeOnClick
              key={b.id}
              checked={label === null && current?.id === b.id}
              onCheckedChange={() =>
                move(b.id, false, always, label === null ? [] : label.ids)
              }
            >
              <Icon icon={b.icon} />
              {b.id === "direct" ? "Direct, no bundle" : b.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          closeOnClick
          checked={sort.needs === true}
          disabled={!canNeed}
          onCheckedChange={(on) => {
            if (current !== undefined) move(current.id, on, always, []);
          }}
        >
          Needs you: its own Inbox row
        </DropdownMenuCheckboxItem>
        {sort.sender !== null ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              closeOnClick
              checked={ruleOn}
              disabled={ruleOn || current === undefined}
              onCheckedChange={() => {
                if (current !== undefined)
                  move(current.id, sort.needs === true, true, []);
              }}
            >
              <span className="truncate">Always for {sort.sender}</span>
            </DropdownMenuCheckboxItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The reader's card for the thread (see {@link FactCard}): its newest
 * sorted message's fact, with the links picked from that message. Nothing
 * while loading, failed (the chip beside it says so) or without a fact.
 */
export function ReaderFactCard({
  threadId,
  onDone,
  threadLink,
  openView,
}: {
  threadId: string;
  onDone?: () => void;
} & Pick<FactCardPlace, "threadLink" | "openView">): ReactNode {
  const read = useThreadSort(threadId);
  if (read.status !== "ready" || read.data.card === null) return null;
  const { card } = read.data;
  return (
    <FactCard
      fact={card.fact}
      links={card.links}
      place={{ threadId, messageId: card.messageId, threadLink, openView }}
      {...(onDone === undefined ? {} : { onDone })}
    />
  );
}
