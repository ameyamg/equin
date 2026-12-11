import type { ReactNode } from "react";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  TRIP_ICON_REFS,
  type MailTripRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { tripColor } from "../internal/trip-line";

/**
 * A trip's tile (the prototype's `.tile`): its kind of travel on a square of
 * its colour, deepening towards its corner. `md` leads its card (44px),
 * `sm` its reader note (24px).
 */
export function TripTile({
  trip,
  size,
}: {
  trip: MailTripRow;
  size: "md" | "sm";
}): ReactNode {
  const c = tripColor(trip.id);
  return (
    <Center
      axis="both"
      aria-hidden
      className={cn(
        "text-categorical-foreground",
        size === "md" ? "size-11 rounded-xl" : "size-6 rounded-md",
        rigidClass(),
      )}
      style={{
        background: `linear-gradient(140deg, ${c}, color-mix(in srgb, ${c} 55%, black))`,
      }}
    >
      <Icon
        icon={TRIP_ICON_REFS[trip.detail.icon]}
        className={size === "md" ? "size-5" : "size-3.5"}
      />
    </Center>
  );
}
