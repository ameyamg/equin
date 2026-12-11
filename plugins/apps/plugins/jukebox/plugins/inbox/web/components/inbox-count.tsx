import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { jukeboxSongs } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";

/** The sidebar entry's trail: how many songs wait in the inbox (nothing at zero). */
export function InboxCount(): ReactNode {
  const count = useLive(jukeboxSongs, { count: true, where: { inbox: true } });
  return foldResource(count, {
    loading: () => null,
    error: () => null,
    ready: (n) =>
      n === 0 ? null : (
        <Text variant="count" tone="faint">
          {n.toLocaleString()}
        </Text>
      ),
  });
}
