import type { ReactNode } from "react";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import {
  Row,
  RowIsland,
} from "@plugins/primitives/plugins/css/plugins/row/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button, cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { useCopyToClipboard } from "@plugins/primitives/plugins/copy-to-clipboard/web";
import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";
import {
  hoverRevealGroup,
  hoverRevealTarget,
} from "@plugins/primitives/plugins/hover-reveal/web";
import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import type { MailThreadRow } from "@plugins/apps/plugins/mail/plugins/cache/core";
import type { TripItem as TripItemData } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { MailFileChip } from "@plugins/apps/plugins/mail/plugins/reader/web";
import type { MailHostProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
import {
  itemNote,
  itemSub,
  itemTime,
  itemTitle,
  itemWas,
} from "../internal/trip-line";

const copyIcon = symbol("content-copy");
const copiedIcon = symbol("check");

/** Each kind of reservation's glyph (the prototype's `TICON`). */
const ITEM_ICON: Record<TripItemData["type"], IconRef> = {
  flight: symbol("flight"),
  train: symbol("train"),
  bus: symbol("directions-bus"),
  ferry: symbol("directions-boat"),
  car: symbol("directions-car"),
  stay: symbol("hotel"),
  checkout: symbol("hotel"),
  table: symbol("restaurant"),
  activity: symbol("local-activity"),
  other: symbol("event"),
};

/** The booking reference, copying itself on a click (the prototype's `.cp.mono`). */
function Reference({ value }: { value: string }): ReactNode {
  const { copy, copied } = useCopyToClipboard(value);
  const label = copied ? "Copied" : "Copy the booking reference";
  return (
    <RowIsland>
      <Button
        variant="ghost"
        aspect="inline"
        className={hoverRevealGroup}
        tooltip={label}
        aria-label={label}
        onClick={copy}
      >
        <Text
          variant="code"
          className="tracking-wide text-muted-foreground select-all"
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

/**
 * One reservation of the itinerary (the prototype's `tripItem`): its time —
 * the old one struck out above it when it moved —, its kind's glyph in the
 * trip's colour, what it is and its line (number, when it lands, where),
 * the amber "Moved by 45 min · TAP told you today"; on the right the mail's
 * ticket (its first file) and the booking reference, copying itself. A
 * press opens the mail it was read from, beside the list.
 */
export function TripItem({
  item,
  color,
  thread,
  host,
  now,
}: {
  item: TripItemData;
  /** The trip's colour (`tripColor`). */
  color: string;
  /** The item's thread as the cache holds it (its files); undefined: not read yet, or gone. */
  thread: MailThreadRow | undefined;
  host: Pick<MailHostProps, "openThreadId" | "threadLink">;
  now: Date;
}): ReactNode {
  const fmt = useDateFormatter();
  const was = itemWas(item, fmt);
  const note = itemNote(item, now, fmt);
  const sub = itemSub(item, fmt);
  const file = thread?.attachments.find((a) => a.messageId === item.messageId);
  return (
    <Row
      selected={host.openThreadId === item.threadId}
      {...activationProps(host.threadLink(item.threadId))}
      bodyControls
      lead={
        <Line className="gap-smd" aria-hidden>
          <Stack
            gap="none"
            align="end"
            className={cn("w-15 whitespace-nowrap tabular-nums", rigidClass())}
          >
            {was !== null ? (
              <Text variant="caption" tone="faint" className="line-through">
                {was}
              </Text>
            ) : null}
            <Text variant="label" className="font-medium">
              {itemTime(item, fmt)}
            </Text>
          </Stack>
          <Center
            axis="both"
            className={cn("size-6.5 rounded-lg", rigidClass())}
            style={{
              color,
              background: `color-mix(in srgb, ${color} 18%, transparent)`,
            }}
          >
            <Icon icon={ITEM_ICON[item.type]} className="size-3.5" />
          </Center>
        </Line>
      }
    >
      <Line className="w-full gap-md">
        <Fill>
          <Stack gap="none">
            <Text variant="label" className="truncate font-semibold">
              {itemTitle(item)}
            </Text>
            {sub !== "" ? (
              <Text variant="caption" tone="faint" className="truncate">
                {sub}
              </Text>
            ) : null}
            {note !== null ? (
              <Text
                variant="caption"
                className={cn(
                  "truncate",
                  note.warn ? "text-warning" : "text-muted-foreground",
                )}
              >
                {note.text}
              </Text>
            ) : null}
          </Stack>
        </Fill>
        {file !== undefined || item.reference !== null ? (
          <Line className={cn("gap-md", rigidClass())}>
            {file !== undefined && thread !== undefined ? (
              <RowIsland>
                <MailFileChip threadId={thread.id} attachment={file} />
              </RowIsland>
            ) : null}
            {item.reference !== null ? (
              <Reference value={item.reference} />
            ) : null}
          </Line>
        ) : null}
      </Line>
    </Row>
  );
}
