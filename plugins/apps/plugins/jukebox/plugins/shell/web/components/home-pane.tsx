import type { ReactElement, ReactNode } from "react";
import {
  Pane,
  PaneChrome,
  defineRoute,
} from "@plugins/primitives/plugins/pane/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { jukeboxApp } from "@plugins/apps/plugins/jukebox/plugins/shell/core";
import {
  jukeboxSongs,
  jukeboxArtists,
  jukeboxTags,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";

/**
 * The Jukebox app's index pane — a placeholder until the library step: what
 * the library holds, counted live (songs per genre too).
 */
export const homePane = Pane.define({
  title: jukeboxApp.name,
  route: defineRoute({ id: "jukebox-home", segment: "" }),
  app: jukeboxApp,
  appIndex: true,
  component: HomePane,
});

function HomePane(): ReactElement {
  return (
    <PaneChrome pane={homePane} layout="page">
      <LibraryCounts />
    </PaneChrome>
  );
}

const countText = {
  loading: () => "…",
  error: () => "could not be read",
} as const;

function LibraryCounts(): ReactElement {
  const songs = useLive(jukeboxSongs, { count: true });
  const inbox = useLive(jukeboxSongs, { count: true, where: { inbox: true } });
  const artists = useLive(jukeboxArtists);
  const tags = useLive(jukeboxTags);
  const genres = useLive(jukeboxSongs, { groupBy: "genre" });
  return (
    <Stack gap="xs">
      <Count label="Songs">
        {foldResource(songs, {
          ...countText,
          ready: (n) => n.toLocaleString(),
        })}
      </Count>
      <Count label="Inbox">
        {foldResource(inbox, {
          ...countText,
          ready: (n) => n.toLocaleString(),
        })}
      </Count>
      <Count label="Artists">
        {foldResource(artists, {
          ...countText,
          ready: (rows) => rows.length.toLocaleString(),
        })}
      </Count>
      <Count label="Tags">
        {foldResource(tags, {
          ...countText,
          ready: (rows) => rows.length.toLocaleString(),
        })}
      </Count>
      <Count label="Genres">
        {foldResource(genres, {
          ...countText,
          ready: (groups) =>
            groups
              .map(
                (g) => `${g.value ?? "untagged"} ${g.count.toLocaleString()}`,
              )
              .join(" · "),
        })}
      </Count>
    </Stack>
  );
}

function Count({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactElement {
  return (
    <Text variant="body">
      {label}: {children}
    </Text>
  );
}
