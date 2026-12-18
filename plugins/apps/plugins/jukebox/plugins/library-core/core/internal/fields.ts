import { idKindField } from "@plugins/ids/core";
import { nullable, type FieldsRecord } from "@plugins/fields/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { tagsField } from "@plugins/fields/plugins/tags/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { jukeboxArtistIdKind, jukeboxSongIdKind } from "./id-kinds";

// Web-safe field records for the Jukebox tables (the tag tree's are
// `tagTreeFields`, `./entity-refs.ts`) — the single source of truth for both
// the Drizzle pgTable (`defineEntity`, `server/internal/tables.ts`) and the
// wire schema (`fieldsToZodObject`, `./schema.ts`). Keys are in column order;
// DDL (defaults, unique indexes, the generated column) lives in the
// `defineEntity` meta.

/**
 * One song: a link that plays (a YouTube video for most), what it is called,
 * who made it and how it is tagged. `source` and `youtubeId` are derived from
 * `url` on every write (`songSourceOf`), never set by hand.
 */
export const jukeboxSongFields = {
  id: idKindField(jukeboxSongIdKind),
  title: textField({ label: "Title" }),
  /**
   * The song's original free-form text, as the user wrote or saved it — an
   * imported bookmark's whole title, nothing stripped ("Porter Robinson &
   * Madeon - Shelter - YouTube"), where `title` is the cleaned name. Null when
   * there is none (a song added by its link).
   */
  originalTitle: nullable(textField({ label: "Original title" })),
  /** The link that plays it. Unique: a link is one song, and an import re-run skips it. */
  url: textField({ label: "Link" }),
  /** The YouTube video id when `url` is a YouTube video; null otherwise. */
  youtubeId: nullable(textField({ label: "YouTube video" })),
  /**
   * The link the song held before its YouTube video was replaced (the removed
   * video's), kept as its history; null for a song never given a new video.
   * Only the last replacement is kept.
   */
  replacedUrl: nullable(textField({ label: "Replaced link" })),
  /** When its video was last replaced (`replacedUrl`); null when never. */
  videoReplacedAt: nullable(dateField({ label: "Video replaced" })),
  /** Where it plays: `youtube`, else the site's name (`soundcloud`, `bandcamp`, …). */
  source: textField({ label: "Source" }),
  /** Its artist (person, band, composer, franchise); null when unknown. */
  artistId: nullable(idKindField(jukeboxArtistIdKind)),
  /**
   * Tag ids (`jtag-…`), most specific first: a song filed under Electro ›
   * Synthwave holds Synthwave alone (its ancestors are implied). The FIRST is
   * the one its genre — the root of that tag — is read from.
   */
  tags: tagsField({ label: "Tags" }),
  /**
   * The first tag id (`tags->>0`), a STORED generated column the genre's
   * lookups join on; null for an untagged song. Server-only, never written.
   */
  primaryTagId: nullable(textField()),
  /** Not triaged yet: a new find waiting to be filed under an artist or a tag. */
  inbox: boolField({ label: "Inbox" }),
  /** When it was saved (the bookmark's date for an imported song). */
  addedAt: dateField({ label: "Added" }),
  /**
   * The calendar month `addedAt` falls in (1–12, read in UTC — an imported
   * bookmark is dated at UTC midnight), a STORED generated column: what
   * "This month, years ago" filters on. Never written.
   */
  addedMonth: nullable(intField({ label: "Month saved" })),
  createdAt: dateField(),
  updatedAt: dateField(),
} satisfies FieldsRecord;

/** One artist: a display name, and the key names are matched by (`artistKey`). */
export const jukeboxArtistFields = {
  id: idKindField(jukeboxArtistIdKind),
  name: textField({ label: "Artist" }),
  /** `artistKey(name)` — unique: one artist per normalised name. */
  nameKey: textField(),
  createdAt: dateField({ label: "Added" }),
} satisfies FieldsRecord;
