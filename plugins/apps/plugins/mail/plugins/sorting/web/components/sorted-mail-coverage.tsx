import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { mailSortingStatus } from "../../core";

/**
 * What a list read from the sorted mail covers (design §4, "honest about
 * coverage"): every new message, and older mail once a list loaded it (no
 * backfill) — so older mail is never all sorted. While some loaded mail
 * still waits for the model, how much. The footnote of every such list
 * (Upcoming, Deliveries); `found` says what of the older mail shows up
 * ("its dates", "its parcels").
 */
export function SortedMailCoverage({ found }: { found: string }): ReactNode {
  const status = useLive(mailSortingStatus);
  const waiting = foldResource(status, {
    loading: () => 0,
    error: () => 0,
    // Sorting not served here (no machine to sort): nothing waits.
    unavailable: () => 0,
    ready: (s) => (s.kind === "on" ? s.waiting : 0),
  });
  return (
    <Text variant="caption" tone="faint" className="block py-md">
      Older mail isn't sorted yet: {found} show up here once a list loads it.
      {waiting > 0 ? ` Sorting ${waiting} more…` : ""}
    </Text>
  );
}
