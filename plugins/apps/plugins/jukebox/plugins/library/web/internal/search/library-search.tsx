import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { encodeFilter } from "@plugins/network/plugins/live/plugins/filter/core";
import {
  combineResources,
  foldResource,
  mapResource,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  Highlight,
  TopSearch,
  TopSearchEmpty,
  type TopSearchFound,
  type TopSearchItem,
  type TopSearchResults,
  type TopSearchSection,
} from "@plugins/primitives/plugins/app-shell/plugins/top-search/web";
import {
  Button,
  ControlSizeProvider,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { ToggleChip } from "@plugins/primitives/plugins/css/plugins/toggle-chip/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { tagPath } from "@plugins/tag-tree/plugins/engine/core";
import {
  isDeadVideo,
  jukeboxRecentSearches,
  jukeboxSongs,
  type JukeboxArtist,
  type JukeboxSong,
  type JukeboxTag,
  type LibraryShape,
  type SavedViewId,
  type SongsWhere,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { useRecordSearch } from "@plugins/apps/plugins/jukebox/plugins/library-core/web";
import { playableOf } from "@plugins/apps/plugins/jukebox/plugins/player/core";
import { useJukeboxPlayer } from "@plugins/apps/plugins/jukebox/plugins/player/web";
import { useLibraryReads } from "../library-reads";
import { usePlayScope } from "../play";
import { savedViewPane, useSavedViewFilters } from "../saved-views";
import { artistPane, tagPane, useLibraryLinks } from "../panes";
import { namesAll, rankSongs, searchWhere, searchWords } from "./search-terms";
import {
  bothWhere,
  decodeWithin,
  withinOf,
  searchParams,
  type SearchPaneParams,
  readWithin,
  type SearchWithin,
  type WithinRead,
} from "./search-scope";
import { searchPane } from "./search-pane";
import { ArtistMark, SongMark, TagMark } from "./marks";

/** Rows of each kind the panel shows; the rest are the search pane's. */
const SONGS_SHOWN = 6;
const ARTISTS_SHOWN = 3;
const TAGS_SHOWN = 3;
/**
 * The matching songs read to rank (newest first): the panel's six are the
 * best-ranked of them. The count is the whole library's.
 */
const SONGS_RANKED = 100;

const recentIcon = symbol("history");
const allIcon = symbol("format-list-bulleted");
const playNextIcon = symbol("playlist-play");
const queueIcon = symbol("playlist-add");
const shuffleIcon = symbol("shuffle");
const noteIcon = symbol("music-note");

/**
 * The Jukebox's one search, in the app shell's top strip: songs, artists
 * and tags as you type, recent searches before, Everywhere / In <the open
 * tag, artist or saved view> while a page is open, and Show all N songs —
 * the search pane.
 */
export function LibrarySearch(): ReactNode {
  const searched = searchPane.useRouteEntry();
  // The field holds the open search pane's query: opening one (Show all, a
  // link) writes it, leaving it for another page clears it.
  const routeQuery = searched?.params.q ?? "";
  const [query, setQuery] = useState(routeQuery);
  const [shownQuery, setShownQuery] = useState(routeQuery);
  if (shownQuery !== routeQuery) {
    setShownQuery(routeQuery);
    setQuery(routeQuery);
  }
  const here = useOpenPage();
  const [inHere, setInHere] = useState(false);
  const total = useLive(jukeboxSongs, { count: true });
  const reads = useLibraryReads();
  const viewFilters = useSavedViewFilters();
  const library = useMemo(
    () => combineResources({ reads, viewFilters }),
    [reads, viewFilters],
  );
  const deferred = useDeferredValue(query);
  const words = useMemo(() => searchWords(deferred), [deferred]);
  // The page open under the strip, once the library can name it.
  const page = foldResource(library, {
    loading: () => null,
    error: () => null,
    ready: ({ reads: data, viewFilters: filters }) =>
      here === null
        ? null
        : readWithin(here, { ...data, viewFilters: filters }),
  });
  const narrowed = inHere && page !== null;
  const results = useSearchResults({
    words,
    query: deferred.trim(),
    library,
    page: narrowed ? page : null,
    within: narrowed ? here : null,
    onSearchEverywhere: () => setInHere(false),
    onQuery: setQuery,
  });
  const placeholder = foldResource(total, {
    loading: () => "Search songs, artists and tags",
    error: () => "Search songs, artists and tags",
    ready: (n) => `Search ${n.toLocaleString()} songs, artists and tags`,
  });
  return (
    <TopSearch
      label="Search the library"
      placeholder={placeholder}
      query={query}
      onQueryChange={setQuery}
      results={results}
      scope={
        page === null ? undefined : (
          <Cluster gap="xs">
            <ToggleChip
              variant="tinted"
              active={!inHere}
              onClick={() => setInHere(false)}
            >
              Everywhere
            </ToggleChip>
            <ToggleChip
              variant="tinted"
              active={inHere}
              onClick={() => setInHere(true)}
            >
              In {page.name}
            </ToggleChip>
          </Cluster>
        )
      }
    />
  );
}

/**
 * The page open under the strip a search can be narrowed to: a tag, an
 * artist, a saved view, or the page a search pane is itself narrowed to.
 */
function useOpenPage(): SearchWithin | null {
  const tag = tagPane.useRouteEntry();
  const artist = artistPane.useRouteEntry();
  const view = savedViewPane.useRouteEntry();
  const search = searchPane.useRouteEntry();
  if (tag !== null) return { kind: "tag", tagId: tag.params.tagId };
  if (artist !== null) {
    return { kind: "artist", artistId: artist.params.artistId };
  }
  if (view !== null) {
    return withinOf(decodeWithin(`view:${view.params.viewId}`));
  }
  return search === null ? null : withinOf(decodeWithin(search.params.in));
}

type LibraryRead = ResourceResult<{
  reads: {
    tags: JukeboxTag[];
    artists: JukeboxArtist[];
    shape: LibraryShape;
  };
  viewFilters: Record<SavedViewId, SongsWhere>;
}>;

/** The panel's rows for `words`: recent searches with none. */
function useSearchResults({
  words,
  query,
  library,
  page,
  within,
  onSearchEverywhere,
  onQuery,
}: {
  words: readonly string[];
  query: string;
  library: LibraryRead;
  page: WithinRead | null;
  within: SearchWithin | null;
  onSearchEverywhere: () => void;
  onQuery: (query: string) => void;
}): TopSearchResults {
  const recent = useLive(jukeboxRecentSearches);
  const tags = foldResource(library, {
    loading: () => null,
    error: () => null,
    ready: (l) => l.reads.tags,
  });
  const narrow = useMemo(
    () => (tags === null ? null : searchWhere(words, tags)),
    [words, tags],
  );
  const where: SongsWhere | null =
    narrow === null ? null : bothWhere(page?.where ?? null, narrow);
  // With no word the window read is the songs' default one (shared with the
  // song views): a rows read cannot be skipped, and the panel shows recent
  // searches then.
  const songs = useLive(
    jukeboxSongs,
    where === null ? undefined : { where, limit: SONGS_RANKED },
  );
  const count = useLive(
    where === null ? null : jukeboxSongs,
    where === null ? null : { where, count: true },
  );
  const rows = useRows(onQuery);

  if (where === null) {
    return mapResource(recent, (r) => ({
      sections: [
        {
          key: "recent",
          label: "Recent searches",
          items: r.queries.map((q) => rows.recent(q)),
        },
      ],
    }));
  }
  return mapResource(
    combineResources({ library, songs, count }),
    ({ library: lib, songs: read, count: n }) =>
      foundOf({
        words,
        query,
        where,
        page,
        within,
        rows,
        songs: read,
        count: n,
        tags: lib.reads.tags,
        artists: lib.reads.artists,
        shape: lib.reads.shape,
        onSearchEverywhere,
      }),
  );
}

/** The panel for a search whose reads all landed. */
function foundOf({
  words,
  query,
  where,
  page,
  within,
  rows,
  songs,
  count,
  tags: allTags,
  artists,
  shape,
  onSearchEverywhere,
}: {
  words: readonly string[];
  query: string;
  where: SongsWhere;
  page: WithinRead | null;
  within: SearchWithin | null;
  rows: ReturnType<typeof useRows>;
  songs: readonly JukeboxSong[];
  count: number;
  tags: readonly JukeboxTag[];
  artists: readonly JukeboxArtist[];
  shape: LibraryShape;
  onSearchEverywhere: () => void;
}): TopSearchFound {
  const ranked = rankSongs(songs, words);
  const tagName = new Map(allTags.map((t) => [t.id as string, t.name]));
  const artistStats = new Map(shape.artists.map((a) => [a.id as string, a]));
  const tagSongs = new Map(shape.tags.map((t) => [t.id as string, t.songs]));
  const play = {
    scope: page?.scope ?? { kind: "all" as const },
    where,
    name: `Search “${query}”${page === null ? "" : ` in ${page.name}`}`,
    params: searchParams(query, within),
  };
  // Narrowed to a page, the search names its songs alone.
  const matchedArtists =
    page !== null
      ? []
      : artists.filter((a) => artistStats.has(a.id) && namesAll(a.name, words));
  const matchedTags =
    page !== null
      ? []
      : allTags.filter((t) => tagSongs.has(t.id) && namesAll(t.name, words));
  const sections: TopSearchSection[] = [
    {
      key: "songs",
      label: "Songs",
      count,
      items: ranked
        .slice(0, SONGS_SHOWN)
        .map((s) => rows.song(s, query, tagName, play)),
    },
    {
      key: "artists",
      label: "Artists",
      count: matchedArtists.length,
      items: matchedArtists
        .slice(0, ARTISTS_SHOWN)
        .map((a) => rows.artist(a, artistStats.get(a.id)!, query)),
    },
    {
      key: "tags",
      label: "Tags",
      count: matchedTags.length,
      items: matchedTags
        .slice(0, TAGS_SHOWN)
        .map((t) => rows.tag(t, allTags, tagSongs.get(t.id)!, query)),
    },
  ];
  if (count > SONGS_SHOWN) {
    sections.push({
      key: "all",
      ruled: true,
      items: [rows.showAll(query, count, within)],
    });
  }
  return {
    sections: sections.filter((s) => s.items.length > 0),
    empty: (
      <TopSearchEmpty
        glyph={<Icon icon={noteIcon} />}
        title={`Nothing matches “${query}”`}
        detail={
          page === null
            ? "No song, artist or tag in your library."
            : `No song in ${page.name}.`
        }
        remedies={
          <ControlSizeProvider size="sm">
            {page !== null && (
              <Button variant="outline" onClick={onSearchEverywhere}>
                Search everywhere
              </Button>
            )}
            <Button
              variant="outline"
              render={
                <a
                  href={`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              Search YouTube ↗
            </Button>
          </ControlSizeProvider>
        }
      />
    ),
  };
}

/** How each kind of result reads as a row of the panel. */
function useRows(onQuery: (query: string) => void) {
  const openPane = useOpenPane();
  const { tagLink, artistLink } = useLibraryLinks();
  const playScope = usePlayScope();
  const player = useJukeboxPlayer();
  const record = useRecordSearch();
  const remember = (query: string) => {
    void record.mutateAsync({ body: { query } });
  };
  const stop =
    (f: () => Promise<void> | void) => (e: { stopPropagation(): void }) => {
      e.stopPropagation();
      return f();
    };
  return {
    recent: (q: string): TopSearchItem => ({
      key: `recent:${q}`,
      lead: <Icon icon={recentIcon} />,
      title: q,
      hint: "Search",
      look: "compact",
      keepsOpen: true,
      onPick: () => onQuery(q),
    }),
    song: (
      song: JukeboxSong,
      query: string,
      tagName: Map<string, string>,
      play: {
        scope: WithinRead["scope"];
        where: SongsWhere;
        name: string;
        params: SearchPaneParams;
      },
    ): TopSearchItem => {
      const playable = playableOf(song);
      const dead = isDeadVideo(song.videoStatus);
      const lastTag = song.tags.at(-1);
      const meta = [
        song.artist === null ? null : (
          <Highlight key="a" text={song.artist} query={query} />
        ),
        lastTag === undefined ? null : (
          <Highlight key="t" text={tagName.get(lastTag) ?? ""} query={query} />
        ),
        dead ? "Removed from YouTube" : null,
      ].filter((x) => x !== null);
      return {
        key: `song:${song.id}`,
        lead: <SongMark youtubeId={song.youtubeId} />,
        title: <Highlight text={song.title} query={query} />,
        meta: meta.flatMap((m, i) => (i === 0 ? [m] : [" · ", m])),
        look:
          player.nowPlayingSongId === song.id
            ? "current"
            : dead
              ? "faded"
              : undefined,
        actions:
          playable.kind === "playable" ? (
            <>
              <IconButton
                icon={playNextIcon}
                label="Play next"
                onClick={stop(() => player.playNext(playable.song))}
              />
              <IconButton
                icon={queueIcon}
                label="Add to queue"
                onClick={stop(() => player.addToQueue(playable.song))}
              />
            </>
          ) : undefined,
        hint:
          playable.kind === "playable"
            ? "Play"
            : playable.kind === "not-youtube"
              ? "Open"
              : "Broken links",
        onPick: (gesture) => {
          remember(query);
          if (playable.kind === "not-youtube") {
            window.open(playable.url, "_blank", "noopener");
            return;
          }
          if (playable.kind === "dead") {
            openPane
              .to(savedViewPane, { viewId: "dead" }, { mode: "root" })
              .open(gesture);
            return;
          }
          void playScope({
            query: {
              scope: play.scope,
              where: encodeFilter(play.where, jukeboxSongs.filterable),
            },
            name: play.name,
            link: openPane.to(searchPane, play.params, { mode: "root" }),
            startSongId: song.id,
          });
        },
      };
    },
    artist: (
      artist: JukeboxArtist,
      stats: LibraryShape["artists"][number],
      query: string,
    ): TopSearchItem => ({
      key: `artist:${artist.id}`,
      lead: <ArtistMark cover={stats.cover} />,
      title: <Highlight text={artist.name} query={query} />,
      meta: `Artist · ${plural(stats.songs, "song")}`,
      actions: (
        <IconButton
          icon={shuffleIcon}
          label={`Shuffle ${artist.name}`}
          onClick={stop(() =>
            playScope({
              query: { scope: { kind: "artist", artistId: artist.id } },
              name: artist.name,
              link: artistLink(artist.id),
              mode: "shuffled",
            }),
          )}
        />
      ),
      hint: "Open",
      onPick: (gesture) => {
        remember(query);
        artistLink(artist.id).open(gesture);
      },
    }),
    tag: (
      tag: JukeboxTag,
      tags: readonly JukeboxTag[],
      songs: number,
      query: string,
    ): TopSearchItem => {
      const path = tagPath(tag.id, tags)
        .slice(0, -1)
        .map((t) => t.name)
        .join(" › ");
      return {
        key: `tag:${tag.id}`,
        lead: <TagMark />,
        title: <Highlight text={tag.name} query={query} />,
        meta: `Tag${path === "" ? "" : ` in ${path}`} · ${plural(songs, "song")}`,
        actions: (
          <IconButton
            icon={shuffleIcon}
            label={`Shuffle ${tag.name}`}
            onClick={stop(() =>
              playScope({
                query: { scope: { kind: "tag", tagId: tag.id } },
                name: tag.name,
                link: tagLink(tag.id),
                mode: "shuffled",
              }),
            )}
          />
        ),
        hint: "Open",
        onPick: (gesture) => {
          remember(query);
          tagLink(tag.id).open(gesture);
        },
      };
    },
    showAll: (
      query: string,
      songs: number,
      within: SearchWithin | null,
    ): TopSearchItem => ({
      key: "all",
      lead: <Icon icon={allIcon} />,
      title: `Show all ${songs.toLocaleString()} songs`,
      hint: "Open",
      look: "compact",
      onPick: (gesture) => {
        remember(query);
        openPane
          .to(searchPane, searchParams(query, within), { mode: "root" })
          .open(gesture);
      },
    }),
  };
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}
