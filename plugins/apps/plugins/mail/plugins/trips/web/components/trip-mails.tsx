import type { ReactNode } from "react";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import type { MailThreadRow } from "@plugins/apps/plugins/mail/plugins/cache/core";
import { ThreadLine } from "@plugins/apps/plugins/mail/plugins/threads/web";
import type { TripBodyHost } from "./trip-body";

/**
 * A trip's mails (the prototype's `.tkids`): one ordinary thread row per
 * conversation (`ThreadLine`: the sender, the subject, the time, the hover
 * triage), newest first, opening in the reader. A conversation that has left
 * the Mail cache has no row.
 */
export function TripMails({
  threads,
  host,
}: {
  threads: readonly MailThreadRow[];
  host: TripBodyHost;
}): ReactNode {
  const sorted = [...threads].sort(
    (a, b) => b.date.getTime() - a.date.getTime(),
  );
  return (
    <Stack gap="none">
      {sorted.map((thread) => (
        <ThreadLine key={thread.id} thread={thread} host={host} />
      ))}
    </Stack>
  );
}
