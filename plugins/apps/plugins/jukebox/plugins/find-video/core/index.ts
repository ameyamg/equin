// Finding a Jukebox song a new YouTube video: the search's live state, the
// endpoint that starts one, and how a match is labelled.
export {
  jukeboxVideoSearch,
  searchSongVideos,
  SearchSongVideosBodySchema,
  type SearchSongVideosBody,
  VIDEO_SEARCH_FRESH_MS,
  VIDEO_SEARCH_MAX,
  VIDEO_SEARCH_STALE_MS,
  VIDEO_SEARCH_WORDS_MAX,
  VideoMatchSchema,
  type VideoMatch,
  VideoMatchesSchema,
  VideoSearchQuerySchema,
  type VideoSearchQuery,
  VideoSearchStateSchema,
  type VideoSearchState,
  videoSearchKey,
} from "./internal/search";
export { isArtistChannel, matchLabels } from "./internal/labels";
export { videoMatchRow, type VideoMatchRow } from "./internal/match-row";
