import { z } from "zod";
import { wholeList } from "@plugins/packages/plugins/list-bound/core";

/**
 * One song of an import file. Generic: it says nothing of where the songs
 * came from.
 */
export const ImportSongSchema = z.object({
  title: z.string().trim().min(1),
  url: z.string().trim().min(1),
  /**
   * The song's original free-form title, kept exactly as given (an exported
   * bookmark's whole title, nothing stripped); absent, null or blank: none.
   */
  originalTitle: z.string().nullable().optional(),
  /** The artist's name; songs whose names share a key share the artist. */
  artist: z.string().trim().min(1).nullable().optional(),
  /**
   * Tag PATHS, most specific first: `[["Electro", "Synthwave"]]` tags the
   * song Synthwave (under Electro), creating any missing tag.
   */
  tags: wholeList(
    wholeList(z.string().trim().min(1), {
      reason: "one tag path, root first — a few levels",
    }),
    { reason: "one song's tags" },
  ).default([]),
  /** When it was saved, ISO 8601. */
  addedAt: z.iso.datetime({ offset: true }).or(z.iso.date()),
  /** Not triaged yet. */
  inbox: z.boolean().default(false),
});
export type ImportSong = z.infer<typeof ImportSongSchema>;

/** `./equin jukebox import <file.json>`'s file. */
export const ImportFileSchema = z.object({
  songs: wholeList(ImportSongSchema, {
    reason: "an import file is read whole, once, by the CLI",
  }),
});
export type ImportFile = z.infer<typeof ImportFileSchema>;
