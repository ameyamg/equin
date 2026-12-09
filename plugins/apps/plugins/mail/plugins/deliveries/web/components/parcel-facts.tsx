import type { ReactNode } from "react";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { RowIsland } from "@plugins/primitives/plugins/css/plugins/row/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button, cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { useCopyToClipboard } from "@plugins/primitives/plugins/copy-to-clipboard/web";
import {
  hoverRevealGroup,
  hoverRevealTarget,
} from "@plugins/primitives/plugins/hover-reveal/web";
import {
  NewTabButton,
  NewTabLink,
} from "@plugins/primitives/plugins/link-gesture/plugins/new-tab/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import type {
  MailParcelRow,
  ParcelTodo,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";

const copyIcon = symbol("content-copy");
const copiedIcon = symbol("check");

function directionsUrl(place: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
}

/** A value that copies itself on a click: its words, the copy glyph on hover (the prototype's `.cp`). */
function CopyValue({
  value,
  what,
  strong = false,
}: {
  value: string;
  /** What is copied, for the tooltip ("the pickup code"). */
  what: string;
  /** The pickup code: bolder and wider, the thing read out at the counter. */
  strong?: boolean;
}): ReactNode {
  const { copy, copied } = useCopyToClipboard(value);
  return (
    <RowIsland>
      <Button
        variant="ghost"
        aspect="inline"
        className={hoverRevealGroup}
        tooltip={copied ? "Copied" : `Copy ${what}`}
        aria-label={copied ? "Copied" : `Copy ${what}`}
        onClick={copy}
      >
        <Text
          variant="code"
          className={cn(
            "select-all",
            strong
              ? "font-semibold tracking-widest text-foreground"
              : "tracking-wide text-muted-foreground",
          )}
        >
          {value}
        </Text>
        <Icon
          icon={copied ? copiedIcon : copyIcon}
          className={cn(
            "icon-auto",
            copied
              ? "text-success"
              : cn("text-faint-foreground", hoverRevealTarget),
          )}
        />
      </Button>
    </RowIsland>
  );
}

/** A place the parcel links out to, in words (Directions, Track), the new-tab glyph after. */
function OutLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}): ReactNode {
  return (
    <RowIsland>
      <Text variant="caption" className="text-primary-text">
        <NewTabLink
          href={href}
          className="hover:underline hover:underline-offset-3"
        >
          {children}
        </NewTabLink>
      </Text>
    </RowIsland>
  );
}

/** One label / value line, the label in a column of its own. */
function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactNode {
  return (
    <Line className="min-h-6 gap-md">
      <Text variant="caption" tone="faint" className={cn("w-24", rigidClass())}>
        {label}
      </Text>
      <Line className="gap-lg">{children}</Line>
    </Line>
  );
}

/**
 * What an open parcel's row shows under its title (the prototype's `.kv`):
 * where to pick it up (with Directions), its pickup code, its tracking number
 * (with Track on the carrier's site) — each value copying itself on a click —
 * and its note. Null when it has none of them.
 */
export function ParcelFacts({ parcel }: { parcel: MailParcelRow }): ReactNode {
  const { pickup, trackUrl, note } = parcel.detail;
  if (pickup === null && parcel.tracking === null && note === null) return null;
  return (
    <Stack gap="2xs">
      {pickup !== null ? (
        <Fact label="Pick up at">
          <Text variant="caption">{pickup.place}</Text>
          <OutLink href={directionsUrl(pickup.place)}>Directions</OutLink>
        </Fact>
      ) : null}
      {pickup !== null && pickup.code !== null ? (
        <Fact label="Pickup code">
          <CopyValue value={pickup.code} what="the pickup code" strong />
        </Fact>
      ) : null}
      {parcel.tracking !== null ? (
        <Fact label="Tracking">
          <CopyValue value={parcel.tracking} what="the tracking number" />
          {trackUrl !== null ? <OutLink href={trackUrl}>Track</OutLink> : null}
        </Fact>
      ) : null}
      {note !== null ? (
        <Line className="gap-md">
          <span className={cn("w-24", rigidClass())} />
          <Text variant="caption" tone="faint" className="whitespace-normal">
            {note}
          </Text>
        </Line>
      ) : null}
    </Stack>
  );
}

/**
 * The one thing an open parcel waits on the user for, as a button under its
 * due date: its mail's own link to choose a slot, pay or confirm receipt. A
 * pickup has none (its Directions is on its place's line); a to-do whose mail
 * gave no link has none either.
 */
export function ParcelTodoButton({
  parcel,
  todo,
}: {
  parcel: MailParcelRow;
  todo: ParcelTodo | null;
}): ReactNode {
  const { todoUrl } = parcel.detail;
  if (todo === null || todo.kind === "pickup" || todoUrl === null) return null;
  const label = {
    slot: "Choose a slot",
    pay: "Pay",
    confirm: "Confirm receipt",
  }[todo.kind];
  return (
    <RowIsland>
      <NewTabButton variant="outline" href={todoUrl}>
        {label}
      </NewTabButton>
    </RowIsland>
  );
}
