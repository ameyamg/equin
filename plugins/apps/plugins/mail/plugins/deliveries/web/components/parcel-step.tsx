import type { ReactNode } from "react";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { RowIsland } from "@plugins/primitives/plugins/css/plugins/row/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type { MailParcelRow } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { deliveryStepsOf } from "@plugins/apps/plugins/mail/plugins/facts/core";
import { TONE_BG, type ParcelTone } from "./parcel-timeline";

/**
 * The step a parcel's thread told, as its row says it in a column after the
 * sender (the prototype's `parcelMails`): a dot in the parcel's colour, the
 * step — the parcel's newest mail's in full ink — so the steps read down the
 * parcel's thread rows as a timeline; what the mail said beyond the step is
 * the tooltip. `undefined`: the thread told no step (a mail about the
 * parcel that is no delivery update) — its row says what it would anyway.
 */
export function parcelStepColumn(
  parcel: MailParcelRow,
  tone: ParcelTone,
  threadId: string,
): ReactNode | undefined {
  const events = parcel.detail.events;
  // The thread's newest mail (events are oldest first).
  const event = [...events].reverse().find((e) => e.threadId === threadId);
  if (event === undefined) return undefined;
  const step = deliveryStepsOf(parcel.detail.relay)[event.step - 1]!;
  const latest = events.at(-1)?.threadId === threadId;
  return (
    // A press opens the thread, as on the rest of its row.
    <RowIsland presses="row">
      <Line
        className="gap-xs"
        title={event.status === null ? step : `${step} · ${event.status}`}
      >
        <span
          aria-hidden
          className={cn(
            "size-[7px] rounded-full",
            rigidClass(),
            TONE_BG[tone],
            !latest && "opacity-55",
          )}
        />
        <Text
          variant="caption"
          className={
            latest ? "font-semibold text-foreground" : "text-muted-foreground"
          }
        >
          {step}
        </Text>
      </Line>
    </RowIsland>
  );
}
