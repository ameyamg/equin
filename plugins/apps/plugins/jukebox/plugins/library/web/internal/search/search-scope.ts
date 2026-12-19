import { and, clause } from "@plugins/network/plugins/live/plugins/filter/core";
import { tagDescendants } from "@plugins/tag-tree/plugins/engine/core";
import {
  isSavedViewId,
  SAVED_VIEWS,
  type JukeboxArtist,
  type JukeboxTag,
  type PlaylistScope,
  type SavedViewId,
  type SongsWhere,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";

/**
 * The page a search is narrowed to ("In Films"): a tag (its sub-tags too),
 * an artist or a saved view. Written in the search pane's URL as `in`
 * (`tag:<id>`, `artist:<id>`, `view:<id>`); absent, the whole library.
 */
export type SearchWithin =
  | { kind: "tag"; tagId: string }
  | { kind: "artist"; artistId: string }
  | { kind: "view"; viewId: SavedViewId };

/** `within` as the search pane's `in` param. */
export function encodeWithin(within: SearchWithin): string {
  switch (within.kind) {
    case "tag":
      return `tag:${within.tagId}`;
    case "artist":
      return `artist:${within.artistId}`;
    case "view":
      return `view:${within.viewId}`;
  }
}

/** The search pane's params: the query, and the page it is narrowed to. */
export type SearchPaneParams = { q: string; in?: string };

/** The search pane's params for `query` within `within` (null: everywhere). */
export function searchParams(
  query: string,
  within: SearchWithin | null,
): SearchPaneParams {
  return within === null
    ? { q: query }
    : { q: query, in: encodeWithin(within) };
}

/**
 * The search pane's `in` param read back: `none` for no param, `unreadable`
 * for one naming no tag, artist or saved view this build knows (a typed or
 * stale URL — a saved view since removed).
 */
export type DecodedWithin =
  | { kind: "none" }
  | { kind: "within"; within: SearchWithin }
  | { kind: "unreadable"; param: string };

export function decodeWithin(param: string | undefined): DecodedWithin {
  if (param === undefined || param === "") return { kind: "none" };
  const at = param.indexOf(":");
  const kind = param.slice(0, at);
  const id = param.slice(at + 1);
  if (at > 0 && id !== "") {
    if (kind === "tag") return { kind: "within", within: { kind, tagId: id } };
    if (kind === "artist") {
      return { kind: "within", within: { kind, artistId: id } };
    }
    if (kind === "view" && isSavedViewId(id)) {
      return { kind: "within", within: { kind, viewId: id } };
    }
  }
  return { kind: "unreadable", param };
}

/**
 * The page a decoded `in` narrows to: none for no param, and for one this
 * build cannot read — like a tag the library no longer holds, the search
 * then reads everywhere (readWithin's null).
 */
export function withinOf(decoded: DecodedWithin): SearchWithin | null {
  switch (decoded.kind) {
    case "none":
    case "unreadable":
      return null;
    case "within":
      return decoded.within;
  }
}

/** What a search within `within` reads: its scope, name and filter. */
export interface WithinRead {
  /** The playlist scope the search's songs are narrowed from. */
  scope: PlaylistScope;
  /** "Films", the artist's name, the view's short name. */
  name: string;
  /** The songs filter of the page itself; null for the whole library. */
  where: SongsWhere | null;
}

/**
 * `within` read against the library: null when it names a tag or artist the
 * library no longer holds (the caller searches everywhere then).
 */
export function readWithin(
  within: SearchWithin | null,
  {
    tags,
    artists,
    viewFilters,
  }: {
    tags: readonly JukeboxTag[];
    artists: readonly JukeboxArtist[];
    viewFilters: Record<SavedViewId, SongsWhere>;
  },
): WithinRead | null {
  if (within === null) return { scope: { kind: "all" }, name: "", where: null };
  switch (within.kind) {
    case "tag": {
      const tag = tags.find((t) => t.id === within.tagId);
      if (tag === undefined) return null;
      const ids = [tag.id, ...tagDescendants(tag.id, tags).map((t) => t.id)];
      return {
        scope: { kind: "tag", tagId: tag.id },
        name: tag.name,
        where: clause("tags", "hasAny", ids) as SongsWhere,
      };
    }
    case "artist": {
      const artist = artists.find((a) => a.id === within.artistId);
      if (artist === undefined) return null;
      return {
        scope: { kind: "artist", artistId: artist.id },
        name: artist.name,
        where: clause("artist", "eq", artist.name) as SongsWhere,
      };
    }
    case "view":
      return {
        scope: { kind: "view", viewId: within.viewId },
        name: SAVED_VIEWS[within.viewId].short,
        where: viewFilters[within.viewId],
      };
  }
}

/** The page's filter and the search's, both (either may be absent). */
export function bothWhere(
  page: SongsWhere | null,
  search: SongsWhere | null,
): SongsWhere | null {
  if (page === null) return search;
  if (search === null) return page;
  return and(page, search);
}
