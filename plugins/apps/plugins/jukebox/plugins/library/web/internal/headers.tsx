import type { ReactNode } from "react";
import {
  Button,
  cn,
  ControlSizeProvider,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Clip } from "@plugins/primitives/plugins/css/plugins/clip/web";
import { Grid } from "@plugins/primitives/plugins/css/plugins/grid/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { youtubeThumbnailUrl } from "@plugins/integrations/plugins/youtube/core";
import type { LinkTarget } from "@plugins/primitives/plugins/link-gesture/core";
import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";
import type {
  LibraryShapeArtist,
  LibraryShapeTag,
  SavedView,
  SongsWhere,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { usePlayScope } from "./play";
import { SavedViewActions } from "./saved-view-slots";
import { useSongScope, useViewPlaylistQuery } from "./song-scope";

const shuffleIcon = symbol("shuffle");
const randomSongIcon = symbol("casino");
const playIcon = symbol("play-arrow");
const noteIcon = symbol("music-note");

function plural(n: number, word: string): string {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

/** The scope's header: its picture beside its kind, name, counts and actions. */
function ScopeHeader({
  art,
  kind,
  name,
  sub,
  children,
  above,
}: {
  art: ReactNode;
  kind: string;
  name: string;
  sub: string;
  /** Its buttons (Play, Shuffle, …), in one wrapping line. */
  children: ReactNode;
  above?: ReactNode;
}): ReactNode {
  return (
    <Stack gap="sm">
      {above}
      <Stack direction="row" gap="lg" align="end">
        {art}
        <Fill>
          <Stack gap="xs">
            <Text variant="eyebrow" tone="faint">
              {kind}
            </Text>
            <Text as="h1" variant="display" className="truncate">
              {name}
            </Text>
            <Text variant="body" tone="muted">
              {sub}
            </Text>
            <Cluster gap="sm">{children}</Cluster>
          </Stack>
        </Fill>
      </Stack>
    </Stack>
  );
}

/** Up to four stills in a square: a tag's cover. One still fills it; none, a note. */
export function Mosaic({
  covers,
  size = "lg",
}: {
  covers: readonly string[];
  /** `lg`: a header's square; `fill`: the width of its box (a station card). */
  size?: "lg" | "fill";
}): ReactNode {
  const box = cn(
    size === "lg" ? "size-32" : "aspect-square w-full",
    "rounded-lg bg-muted",
    rigidClass(),
  );
  if (covers.length === 0) {
    return (
      <Center axis="both" className={box}>
        <Icon icon={noteIcon} className="size-8 text-muted-foreground" />
      </Center>
    );
  }
  const still = (id: string) => (
    <img
      key={id}
      src={youtubeThumbnailUrl(id, "mq")}
      alt=""
      className="size-full object-cover"
    />
  );
  return (
    <Clip className={box}>
      {covers.length >= 4 ? (
        <Grid cols={2} gap="none" className="size-full">
          {covers.slice(0, 4).map(still)}
        </Grid>
      ) : (
        still(covers[0]!)
      )}
    </Clip>
  );
}

/**
 * The tag's header: its path, its cover, its counts, Shuffle and Random
 * song (one of its songs, queued alone) — no
 * sub-tags (the sidebar lists them). Drawn as its song view's title: its
 * Shuffle, like every header's Play / Shuffle, plays what the view shows
 * (`useViewPlaylistQuery`).
 */
export function TagHeader({
  name,
  path,
  isRoot,
  stats,
}: {
  name: string;
  /** Its ancestors, root first, each a link to its own view. */
  path: readonly { id: string; name: string; link: LinkTarget }[];
  isRoot: boolean;
  /** Absent: the tag holds no song. */
  stats: LibraryShapeTag | undefined;
}): ReactNode {
  const play = usePlayScope();
  const playlistQuery = useViewPlaylistQuery();
  const { link } = useSongScope();
  const songs = stats?.songs ?? 0;
  return (
    <ScopeHeader
      above={
        path.length === 0 ? null : (
          <ControlSizeProvider size="sm">
            <Cluster gap="xs">
              {path.map((p) => (
                <Button key={p.id} variant="link" {...activationProps(p.link)}>
                  {p.name} ›
                </Button>
              ))}
            </Cluster>
          </ControlSizeProvider>
        )
      }
      art={<Mosaic covers={stats?.covers ?? []} />}
      kind={isRoot ? "Genre" : "Tag"}
      name={name}
      sub={`${plural(songs, "song")} · ${plural(stats?.artists ?? 0, "artist")}`}
    >
      <Button
        disabled={songs === 0}
        onClick={() =>
          play({ query: playlistQuery(), name, link, mode: "shuffled" })
        }
      >
        <Icon icon={shuffleIcon} />
        Shuffle
      </Button>
      <Button
        variant="outline"
        disabled={songs === 0}
        onClick={() =>
          play({ query: playlistQuery(), name, link, mode: "one-random" })
        }
      >
        <Icon icon={randomSongIcon} />
        Random song
      </Button>
    </ScopeHeader>
  );
}

/** The artist's header: their picture, counts, Play / Shuffle, and the tags their songs are under. */
export function ArtistHeader({
  name,
  stats,
  tags,
}: {
  name: string;
  /** Absent: the artist has no song left. */
  stats: LibraryShapeArtist | undefined;
  /** The tags their songs carry, each a link to its view. */
  tags: readonly { id: string; name: string; link: LinkTarget }[];
}): ReactNode {
  const play = usePlayScope();
  const playlistQuery = useViewPlaylistQuery();
  const { link } = useSongScope();
  const songs = stats?.songs ?? 0;
  const inbox = stats?.inbox ?? 0;
  const cover = stats?.cover ?? null;
  return (
    <ScopeHeader
      art={
        cover === null ? (
          <Center
            axis="both"
            className={cn("size-32 rounded-full bg-muted", rigidClass())}
          >
            <Icon
              icon={symbol("person")}
              className="size-8 text-muted-foreground"
            />
          </Center>
        ) : (
          <img
            src={youtubeThumbnailUrl(cover, "mq")}
            alt=""
            className={cn("size-32 rounded-full object-cover", rigidClass())}
          />
        )
      }
      kind="Artist"
      name={name}
      sub={
        plural(songs, "song") +
        (inbox > 0 ? ` · ${inbox.toLocaleString()} still in the inbox` : "")
      }
    >
      <Button
        disabled={songs === 0}
        onClick={() => play({ query: playlistQuery(), name, link })}
      >
        <Icon icon={playIcon} />
        Play
      </Button>
      <Button
        variant="outline"
        disabled={songs === 0}
        onClick={() =>
          play({ query: playlistQuery(), name, link, mode: "shuffled" })
        }
      >
        <Icon icon={shuffleIcon} />
        Shuffle
      </Button>
      <ControlSizeProvider size="sm">
        {tags.map((t) => (
          <Button
            key={t.id}
            variant="secondary"
            className="rounded-full"
            {...activationProps(t.link)}
          >
            {t.name}
          </Button>
        ))}
      </ControlSizeProvider>
    </ScopeHeader>
  );
}

/**
 * A saved view's header: its mark, its title and what it holds, Play /
 * Shuffle (on a view that plays), then what `SavedViewActions` contributes.
 */
export function SavedViewHeader({
  view,
  now,
  where,
  songs,
}: {
  view: SavedView;
  now: number;
  where: SongsWhere;
  /** How many songs it holds; undefined while counted. */
  songs: number | undefined;
}): ReactNode {
  const play = usePlayScope();
  const playlistQuery = useViewPlaylistQuery();
  const { link } = useSongScope();
  const name = view.title(now);
  const counted = songs === undefined ? "…" : plural(songs, "song");
  return (
    <ScopeHeader
      art={
        <Center
          axis="both"
          className={cn("size-32 rounded-lg bg-muted", rigidClass())}
        >
          <Icon icon={view.icon} className="size-10 text-muted-foreground" />
        </Center>
      }
      kind="View"
      name={name}
      sub={view.note === undefined ? counted : `${counted} · ${view.note}`}
    >
      {view.holds === "playable" ? (
        <>
          <Button
            disabled={songs === 0}
            onClick={() => play({ query: playlistQuery(), name, link })}
          >
            <Icon icon={playIcon} />
            Play
          </Button>
          <Button
            variant="outline"
            disabled={songs === 0}
            onClick={() =>
              play({ query: playlistQuery(), name, link, mode: "shuffled" })
            }
          >
            <Icon icon={shuffleIcon} />
            Shuffle
          </Button>
        </>
      ) : null}
      <SavedViewActions.Render>
        {(item) => <item.component view={view} where={where} songs={songs} />}
      </SavedViewActions.Render>
    </ScopeHeader>
  );
}
