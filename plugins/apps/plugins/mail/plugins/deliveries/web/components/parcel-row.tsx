import type { ReactNode } from "react";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { RowIsland } from "@plugins/primitives/plugins/css/plugins/row/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import {
  parcelState,
  type MailParcelRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { deliveryStepsOf } from "@plugins/apps/plugins/mail/plugins/facts/core";
import { parcelLine, type ParcelLead } from "../internal/parcel-line";
import { ParcelFacts, ParcelTodoButton } from "./parcel-facts";
import { ParcelSuspiciousSenders } from "./suspicious";
import { PARCEL_COLOR, TONE_BG, type ParcelTone } from "./parcel-timeline";

const lateIcon = symbol("schedule");
const deliveredIcon = symbol("check");
const boxIcon = symbol("deployed-code");
const suspiciousIcon = symbol("warning");
const chevronIcon = symbol("chevron-right");

/** The row's tone: late in the warning colour, delivered in the success one, else the delivery colour. */
export function parcelTone(p: MailParcelRow, now: Date): ParcelTone {
  const { section } = parcelState(p, now);
  return section === "late" ? "late" : section === "gone" ? "gone" : "way";
}

function Glyph({ icon, tone }: { icon: IconRef; tone: string }): ReactNode {
  return (
    <Center
      axis="both"
      aria-hidden
      className={cn("size-[1.875rem] rounded-lg", rigidClass())}
      style={{
        color: tone,
        background: `color-mix(in srgb, ${tone} 18%, transparent)`,
      }}
    >
      <Icon icon={icon} className="size-4" />
    </Center>
  );
}

function Lead({ lead, now }: { lead: ParcelLead; now: Date }): ReactNode {
  const fmt = useDateFormatter();
  switch (lead.kind) {
    case "late":
      return <Glyph icon={lateIcon} tone="var(--warning)" />;
    case "delivered":
      return <Glyph icon={deliveredIcon} tone="var(--success)" />;
    case "undated":
      return <Glyph icon={boxIcon} tone={PARCEL_COLOR} />;
    case "suspicious":
      return <Glyph icon={suspiciousIcon} tone="var(--destructive)" />;
    case "date": {
      const today = lead.at.toDateString() === now.toDateString();
      return (
        <Stack gap="none" align="center" aria-hidden>
          <Text
            variant="eyebrow"
            className={today ? "text-primary-text" : "text-faint-foreground"}
          >
            {fmt.weekday(lead.at, "short")}
          </Text>
          <Text
            variant="heading"
            className={cn("tabular-nums", today && "text-primary-text")}
          >
            {lead.at.getDate()}
          </Text>
        </Stack>
      );
    }
  }
}

/** The width of a row's lead (its date tile or glyph). */
const PARCEL_LEAD_WIDTH = "w-8.5";

/** The row's lead (the prototype's `pLead`): a date tile, or a glyph for late, delivered, suspicious or undated. */
export function ParcelLeadTile({
  parcel,
  now,
}: {
  parcel: MailParcelRow;
  now: Date;
}): ReactNode {
  const fmt = useDateFormatter();
  const state = parcelState(parcel, now);
  const { lead } = parcelLine(parcel, state, now, fmt);
  return (
    <Center
      axis="both"
      className={cn(
        PARCEL_LEAD_WIDTH,
        rigidClass(),
        state.section === "gone" && "opacity-55",
      )}
    >
      <Lead lead={lead} now={now} />
    </Center>
  );
}

/**
 * One parcel (the prototype's `.pc`): its item over "shop · carrier · N
 * mails"; the four-step bar (the current step pulsing) over where it is; on
 * the right what is next and by when; a chevron, turned while the row is
 * open (the whole row opens its detail). Open, the row itself grows: under
 * its item what the user needs to know (`ParcelFacts`: where, the pickup
 * code, the tracking number), under its due date the one thing it waits on
 * them for (`ParcelTodoButton`) — the detail below holds only its mails.
 */
export function ParcelRow({
  parcel,
  now,
  open,
}: {
  parcel: MailParcelRow;
  now: Date;
  open: boolean;
}): ReactNode {
  const fmt = useDateFormatter();
  const state = parcelState(parcel, now);
  const line = parcelLine(parcel, state, now, fmt);
  const tone = parcelTone(parcel, now);
  const gone = state.section === "gone";
  const steps = deliveryStepsOf(parcel.detail.relay);
  const progress = (where: string) => (
    <Stack
      gap="xsm"
      className={cn(where, gone && "opacity-55")}
      title={steps[parcel.detail.step - 1]}
    >
      <Line className="gap-2xs" aria-hidden>
        {line.cells.map((cell, i) => (
          <Fill
            key={i}
            className={cn(
              "h-1 rounded-full",
              cell === "off" ? "bg-border" : TONE_BG[tone],
              cell === "now" && "motion-safe:animate-pulse",
            )}
          >
            {null}
          </Fill>
        ))}
      </Line>
      <Text variant="caption" tone="muted" className="truncate">
        {line.status}
      </Text>
    </Stack>
  );
  const facts = open ? (
    <Stack gap="sm">
      {/* Its Sender is genuine is a control of its own in the row's body. */}
      <RowIsland>
        <ParcelSuspiciousSenders parcel={parcel} />
      </RowIsland>
      <ParcelFacts parcel={parcel} />
    </Stack>
  ) : null;
  const todo = open ? (
    <ParcelTodoButton parcel={parcel} todo={state.todo} />
  ) : null;
  return (
    // Narrow (the prototype's `@container (max-width: 620px)`, less the
    // lead): the bar leaves the line for a second line of its own.
    <Stack gap="xsm" className="@container w-full">
      <Line className="w-full gap-md">
        <Fill className={cn(gone && "opacity-55")}>
          <Stack gap="none">
            <Text variant="label" className="truncate font-semibold">
              {parcel.item}
            </Text>
            {line.sub !== "" ? (
              <Text variant="caption" tone="faint" className="truncate">
                {line.sub}
              </Text>
            ) : null}
          </Stack>
        </Fill>
        {progress(cn("w-40 @max-[35rem]:hidden", rigidClass()))}
        <Stack
          gap="none"
          align="end"
          className={cn("min-w-30 tabular-nums", rigidClass())}
        >
          <Text
            variant="label"
            className={cn(
              "font-semibold whitespace-nowrap",
              state.section === "late" && "text-warning",
              state.section === "check" && "text-destructive",
              state.section === "need" && "text-primary-text",
            )}
          >
            {line.eta}
          </Text>
          {line.etaSub !== "" ? (
            <Text variant="caption" tone="faint" className="whitespace-nowrap">
              {line.etaSub}
            </Text>
          ) : null}
        </Stack>
        <Center axis="both" className={cn("w-5", rigidClass())} aria-hidden>
          <Icon
            icon={chevronIcon}
            className="size-3.5 text-faint-foreground transition-transform in-aria-expanded:rotate-90 in-aria-expanded:text-foreground"
          />
        </Center>
      </Line>
      {progress("hidden @max-[35rem]:flex")}
      {open ? (
        // Under the item's column and the due date's, the chevron's track
        // left empty, so both line up with the row above.
        <Stack direction="row" gap="md" align="start" className="pt-xs pb-2xs">
          <Fill>{facts}</Fill>
          {todo}
          <span className={cn("w-5", rigidClass())} />
        </Stack>
      ) : null}
    </Stack>
  );
}
