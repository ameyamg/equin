import { useCallback, useMemo, type ReactNode } from "react";
import {
  DataView,
  defineDataView,
  fieldOverrides,
  isNoneSection,
  liveDataSource,
  useDataViewActiveState,
  type DataViewSection,
  type FieldOption,
} from "@plugins/primitives/plugins/data-view/web";
import type { FieldOptionsResult } from "@plugins/primitives/plugins/data-view/core";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { RelativeTime } from "@plugins/primitives/plugins/relative-time/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { youtubeThumbnailUrl } from "@plugins/integrations/plugins/youtube/core";
import { useCombinedResources } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useLive } from "@plugins/network/plugins/live/web";
import {
  isDeadVideo,
  jukeboxLibraryShape,
  jukeboxSongs,
  SAVED_VIEWS,
  songLengthClock,
  type JukeboxArtist,
  type JukeboxSong,
  type LibraryShape,
  type SavedViewId,
  type SongsWhere,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import {
  useJukeboxArtists,
  useUpdateSong,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/web";
import { useJukeboxPlayer } from "@plugins/apps/plugins/jukebox/plugins/player/web";
import { usePlayScope } from "./play";
import { SongActions } from "./song-actions";
import {
  sectionGroup,
  SongScopeProvider,
  useSongScope,
  useViewPlaylistQuery,
  type SongScope,
} from "./song-scope";

/**
 * The song view's three surfaces — all songs, one tag, one artist — each its
 * own saved views (a tag groups by artist, all songs by genre, an artist not
 * at all), over the one songs collection.
 */
export const ALL_SONGS_VIEW = defineDataView("jukebox.songs.all");
export const TAG_SONGS_VIEW = defineDataView("jukebox.songs.tag");
export const ARTIST_SONGS_VIEW = defineDataView("jukebox.songs.artist");
/** Each saved view its own surface: its own grouping and order, kept apart. */
export const MONTH_SONGS_VIEW = defineDataView("jukebox.songs.view.month");
export const FORGOTTEN_SONGS_VIEW = defineDataView(
  "jukebox.songs.view.forgotten",
);
export const RECENT_SONGS_VIEW = defineDataView("jukebox.songs.view.recent");
export const ELSEWHERE_SONGS_VIEW = defineDataView(
  "jukebox.songs.view.elsewhere",
);
export const DEAD_SONGS_VIEW = defineDataView("jukebox.songs.view.dead");
export const TWICE_SONGS_VIEW = defineDataView("jukebox.songs.view.twice");
export const MOST_SONGS_VIEW = defineDataView("jukebox.songs.view.most");
export const STALE_SONGS_VIEW = defineDataView("jukebox.songs.view.stale");
export const NEVER_SONGS_VIEW = defineDataView("jukebox.songs.view.never");
/** A search's songs (the search pane). */
export const SEARCH_SONGS_VIEW = defineDataView("jukebox.songs.search");

const UNSCOPED = {
  reason:
    "the Jukebox's song views have no custom columns: a song's own fields are its title, artist, tags and dates",
} as const;
/** No search box of their own: the app's top search finds songs. */
const SEARCHABLE = [] as const;

const allSongsSource = liveDataSource(jukeboxSongs, {
  surface: ALL_SONGS_VIEW,
  unscoped: UNSCOPED,
  searchable: SEARCHABLE,
});
const tagSongsSource = liveDataSource(jukeboxSongs, {
  surface: TAG_SONGS_VIEW,
  unscoped: UNSCOPED,
  searchable: SEARCHABLE,
});
const artistSongsSource = liveDataSource(jukeboxSongs, {
  surface: ARTIST_SONGS_VIEW,
  unscoped: UNSCOPED,
  searchable: SEARCHABLE,
});

const searchSongsSource = liveDataSource(jukeboxSongs, {
  surface: SEARCH_SONGS_VIEW,
  unscoped: UNSCOPED,
  searchable: SEARCHABLE,
});

const savedViewSources = {
  month: liveDataSource(jukeboxSongs, {
    surface: MONTH_SONGS_VIEW,
    unscoped: UNSCOPED,
    searchable: SEARCHABLE,
  }),
  forgotten: liveDataSource(jukeboxSongs, {
    surface: FORGOTTEN_SONGS_VIEW,
    unscoped: UNSCOPED,
    searchable: SEARCHABLE,
  }),
  recent: liveDataSource(jukeboxSongs, {
    surface: RECENT_SONGS_VIEW,
    unscoped: UNSCOPED,
    searchable: SEARCHABLE,
  }),
  elsewhere: liveDataSource(jukeboxSongs, {
    surface: ELSEWHERE_SONGS_VIEW,
    unscoped: UNSCOPED,
    searchable: SEARCHABLE,
  }),
  dead: liveDataSource(jukeboxSongs, {
    surface: DEAD_SONGS_VIEW,
    unscoped: UNSCOPED,
    searchable: SEARCHABLE,
  }),
  twice: liveDataSource(jukeboxSongs, {
    surface: TWICE_SONGS_VIEW,
    unscoped: UNSCOPED,
    searchable: SEARCHABLE,
  }),
  most: liveDataSource(jukeboxSongs, {
    surface: MOST_SONGS_VIEW,
    unscoped: UNSCOPED,
    searchable: SEARCHABLE,
  }),
  stale: liveDataSource(jukeboxSongs, {
    surface: STALE_SONGS_VIEW,
    unscoped: UNSCOPED,
    searchable: SEARCHABLE,
  }),
  never: liveDataSource(jukeboxSongs, {
    surface: NEVER_SONGS_VIEW,
    unscoped: UNSCOPED,
    searchable: SEARCHABLE,
  }),
} satisfies Record<SavedViewId, unknown>;

/** What the songs view narrows the collection to, for its scope. */
export type SongViewFilter =
  | { kind: "all" }
  /** The tag and every tag under it (`tags` holds the most specific ones). */
  | { kind: "tag"; tagIds: readonly string[] }
  /** The artist's songs, by name (an artist's name is unique: one per key). */
  | { kind: "artist"; artistName: string }
  /** A saved view: its filter (`savedViewFilter`), over its own surface. */
  | { kind: "view"; viewId: SavedViewId; where: SongsWhere }
  /** A search: the songs its words match, within its scope (`where` holds
   *  both; null — no word, no scope — every song). */
  | { kind: "search"; where: SongsWhere | null };

const playGroupIcon = symbol("play-arrow");

/**
 * The library's song view: a DataView over the live songs, scoped to the
 * sidebar's selection, with a header above it (the tag's or the artist's).
 * Not searched here: the app's top search finds songs (its Show all opens
 * the search pane, a song view of its own). Grouped by artist (with each
 * artist's picture, "Other artists" last), genre, year saved or source;
 * sorted; list or gallery, the YouTube thumbnail as cover; a song whose
 * video is gone dimmed. Each row plays, queues, goes to its artist and opens
 * its link; each group header plays the whole group.
 */
export function SongView({
  songScope,
  filter,
  header,
}: {
  songScope: SongScope;
  filter: SongViewFilter;
  header: ReactNode;
}): ReactNode {
  const source =
    filter.kind === "all"
      ? allSongsSource
      : filter.kind === "tag"
        ? tagSongsSource.scoped({
            where: { tags: { hasAny: [...filter.tagIds] } },
          })
        : filter.kind === "artist"
          ? artistSongsSource.scoped({
              where: { artist: filter.artistName },
            })
          : filter.kind === "search"
            ? filter.where === null
              ? searchSongsSource
              : searchSongsSource.scoped({ where: filter.where })
            : savedViewSources[filter.viewId].scoped({ where: filter.where });
  const overrides = useSongFieldOverrides();
  const { nowPlayingSongId } = useJukeboxPlayer();
  return (
    <SongScopeProvider value={songScope}>
      <DataView<JukeboxSong>
        source={source}
        overrides={overrides}
        views={["list", "gallery"]}
        defaultView="list"
        title={header}
        cover={songCover}
        rowTone={songTone}
        itemActions={SongActions}
        selectedRowId={nowPlayingSongId ?? undefined}
        headerActions={(section) => <PlayGroupAction section={section} />}
        emptyState={<>No songs match.</>}
      />
    </SongScopeProvider>
  );
}

/** A song's cover: its video's still; a song elsewhere shows its source's glyph. */
function songCover(song: JukeboxSong) {
  return song.youtubeId === null
    ? { kind: "icon" as const, icon: symbol("music-note") }
    : {
        kind: "image" as const,
        src: youtubeThumbnailUrl(song.youtubeId, "mq"),
        alt: "",
      };
}

/** A song whose video is gone (or closed to embedding) reads inactive. */
function songTone(song: JukeboxSong) {
  return isDeadVideo(song.videoStatus)
    ? ("muted" as const)
    : ("default" as const);
}

/** A read's answer as a field's option set: the read itself until it is ready. */
function fieldOptionsOf<T>(
  read:
    | Exclude<FieldOptionsResult, { status: "ready" }>
    | { status: "ready"; data: T },
  toOptions: (data: T) => readonly FieldOption[],
): FieldOptionsResult {
  return read.status === "ready"
    ? { status: "ready", options: toOptions(read.data) }
    : read;
}

/**
 * The artists as the artist field's options: each with its picture (its
 * most recent playable video's still), then "Other artists" for the songs
 * with no known artist.
 */
function artistFieldOptions({
  artists,
  shape,
}: {
  artists: readonly JukeboxArtist[];
  shape: LibraryShape;
}): FieldOption[] {
  const cover = new Map(shape.artists.map((a) => [a.id as string, a.cover]));
  const options: FieldOption[] = artists.map((a) => {
    const still = cover.get(a.id) ?? null;
    return {
      value: a.name,
      label: a.name,
      ...(still === null
        ? {}
        : { image: youtubeThumbnailUrl(still, "default") }),
    };
  });
  options.push({ value: "null", label: "Other artists" });
  return options;
}

/**
 * How the song fields present: the artist's values as options — each with
 * its picture (its most recent playable video's still), so a group by artist
 * wears the artist's avatar, and the songs with no known artist grouped as
 * "Other artists" (last, like every "None") — and a song's tags named. The
 * original title (the song's free-form text, hidden by default) is edited in
 * place; clearing it stores none.
 */
function useSongFieldOverrides() {
  const artists = useJukeboxArtists();
  const { mutateAsync: updateSong } = useUpdateSong();
  const shape = useLive(jukeboxLibraryShape);
  const artistReads = useCombinedResources({ artists, shape });
  const artistOptions = useMemo(
    () => fieldOptionsOf(artistReads, artistFieldOptions),
    [artistReads],
  );
  return useMemo(
    () =>
      fieldOverrides(jukeboxSongs, {
        artist: { optionsResult: artistOptions },
        // A row's listens in words: "3 plays", "played 2d ago" — beside the
        // date saved, a bare number and a second relative date read as noise.
        playCount: {
          cell: (song) =>
            song.playCount === null || song.playCount === 0 ? null : (
              <Text tone="muted">
                {song.playCount === 1 ? "1 play" : `${song.playCount} plays`}
              </Text>
            ),
        },
        // A song's length as a clock (3:07), as YouTube and players write it.
        length: {
          cell: (song) =>
            song.length === null ? null : (
              <Text tone="muted" className="tabular-nums">
                {songLengthClock(song.length)}
              </Text>
            ),
        },
        lastPlayedAt: {
          cell: (song) =>
            song.lastPlayedAt === null ? null : (
              <Text tone="muted">
                played <RelativeTime date={new Date(song.lastPlayedAt)} />
              </Text>
            ),
        },
        originalTitle: {
          onEdit: async (song, next) => {
            await updateSong({
              params: { id: song.id },
              body: { originalTitle: next === null ? null : String(next) },
            });
          },
        },
      }),
    [artistOptions, updateSong],
  );
}

/**
 * A group header's play: every playable song of the group the view shows —
 * read from the server, the whole group under the view's search and
 * filters, never just its loaded rows — in the view's order.
 * Absent where the view groups by something a playlist cannot narrow by.
 */
function PlayGroupAction({
  section,
}: {
  section: DataViewSection<unknown>;
}): ReactNode {
  const { scope, name, link } = useSongScope();
  const activeState = useDataViewActiveState();
  const playlistQuery = useViewPlaylistQuery();
  const play = usePlayScope();
  const group =
    section.key === null
      ? null
      : sectionGroup(activeState, {
          key: section.key,
          none: isNoneSection(section),
        });
  const label = typeof section.label === "string" ? section.label : name;
  // A view none of whose songs plays (Not on YouTube, Deleted) offers no play.
  const playable =
    scope.kind !== "view" || SAVED_VIEWS[scope.viewId].holds === "playable";
  const onPlay = useCallback(() => {
    if (group === null) return;
    return play({
      query: playlistQuery(group),
      name: `${name} · ${label}`,
      link,
    });
  }, [group, playlistQuery, play, name, label, link]);
  if (group === null || !playable) return null;
  return (
    <IconButton
      icon={playGroupIcon}
      label={`Play ${label}`}
      onClick={(e) => {
        e.stopPropagation();
        return onPlay();
      }}
    />
  );
}
