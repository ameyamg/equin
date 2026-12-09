import type { ReactNode } from "react";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";
import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import type { TimelineEntry } from "../internal/parcel-line";

const readIcon = symbol("drafts");

/** The dot colour of a reached step: the parcel's tone (late, delivered, else the delivery colour). */
export type ParcelTone = "way" | "late" | "gone";

/**
 * A parcel's colour on its way: the Purchases bundle's amber (the
 * prototype's `--k5`), as the categorical palette's amber.
 */
export const PARCEL_COLOR = "var(--categorical-3)";

export const TONE_BG: Record<ParcelTone, string> = {
  way: "bg-categorical-3",
  late: "bg-warning",
  gone: "bg-success",
};

/**
 * A parcel's timeline (the prototype's `.tl`): one line per mail — when, the
 * step it reached and what it said — the whole line opening that mail in the
 * reader, its sender quietly on the right; then the steps still to come, as
 * hollow dots. The mail being read (`here`) says "This mail" and opens
 * nothing.
 */
export function ParcelTimeline({
  entries,
  tone,
  here,
  threadLink,
  whenWidth = "w-28",
}: {
  entries: readonly TimelineEntry[];
  tone: ParcelTone;
  /** The message open in the reader, if the timeline is drawn beside it. */
  here?: string;
  threadLink: (threadId: string) => Activation;
  /** The when column (narrower on the reader's card). */
  whenWidth?: string;
}): ReactNode {
  return (
    <Stack as="ol" gap="none">
      {entries.map((entry, i) => (
        <TimelineItem
          key={entry.kind === "event" ? entry.event.messageId : entry.what}
          entry={entry}
          tone={tone}
          first={i === 0}
          last={i === entries.length - 1}
          here={entry.kind === "event" && entry.event.messageId === here}
          threadLink={threadLink}
          whenWidth={whenWidth}
        />
      ))}
    </Stack>
  );
}

function TimelineItem({
  entry,
  tone,
  first,
  last,
  here,
  threadLink,
  whenWidth,
}: {
  entry: TimelineEntry;
  tone: ParcelTone;
  first: boolean;
  last: boolean;
  here: boolean;
  threadLink: (threadId: string) => Activation;
  whenWidth: string;
}): ReactNode {
  const reached = entry.kind === "event";
  const opens = reached && !here;
  const body = (
    <Stack direction="row" gap="md" align="stretch" className="px-sm">
      {/* The dot, joined to the ones before and after by a hairline. */}
      <Stack
        gap="none"
        align="center"
        aria-hidden
        className={cn("w-2", rigidClass())}
      >
        <span className={cn("h-2.5", first ? undefined : "w-px bg-border")} />
        <span
          className={cn(
            "size-[7px] rounded-full",
            rigidClass(),
            reached ? TONE_BG[tone] : "ring-[1.5px] ring-border ring-inset",
          )}
        />
        <Fill axis="y" className={last ? undefined : "w-px bg-border"}>
          {null}
        </Fill>
      </Stack>
      <Text
        variant="caption"
        tone="faint"
        className={cn("py-xs tabular-nums", rigidClass(), whenWidth)}
      >
        {entry.kind === "event" ? entry.when : ""}
      </Text>
      <Fill>
        {/* One caption line: the step, then what the mail said, quieter. */}
        <Text
          variant="caption"
          tone={reached ? "default" : "faint"}
          className="py-xs"
        >
          <span className="font-semibold">{entry.what}</span>
          {entry.kind === "event" && entry.note !== null ? (
            <span className="text-faint-foreground">{` · ${entry.note}`}</span>
          ) : null}
        </Text>
      </Fill>
      {entry.kind === "event" ? (
        <Line className={cn("gap-xs py-xs", rigidClass())}>
          {here ? (
            <Text variant="caption" tone="muted">
              This mail
            </Text>
          ) : (
            <>
              <Icon
                icon={readIcon}
                className="size-3 text-faint-foreground group-hover/tl:text-primary-text"
              />
              <Text
                variant="caption"
                tone="faint"
                className="group-hover/tl:text-primary-text"
              >
                {entry.event.from ?? "Open the mail"}
              </Text>
            </>
          )}
        </Line>
      ) : null}
    </Stack>
  );
  if (!opens) return <li>{body}</li>;
  return (
    <li>
      {/* The whole line opens its mail (the user's call: never a small button on the right). */}
      <button
        type="button"
        title="Open the mail"
        className="group/tl w-full rounded-md text-left hover:bg-accent"
        {...activationProps(threadLink(entry.event.threadId))}
      >
        {body}
      </button>
    </li>
  );
}
