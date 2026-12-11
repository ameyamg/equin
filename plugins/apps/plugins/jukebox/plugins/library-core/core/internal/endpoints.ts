import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { JukeboxSongRecordSchema } from "./schema";
import { jukeboxTagIdKind } from "./id-kinds";

// Song writes. Every read is live (`./resources.ts`); tag writes are the
// tag-tree engine's endpoints (`jukeboxTagTree`).

/** A song's tag ids, most specific first (the first one gives its genre). */
const TagIdsSchema = cappedList(jukeboxTagIdKind.schema, { max: 50 });

export const AddSongBodySchema = z.object({
  url: z.string().trim().min(1),
  /** Absent: read from the link (a YouTube video's own title, else the link's last path part). */
  title: z.string().trim().min(1).optional(),
  /** The artist's name: found by its key, or created. */
  artist: z.string().trim().min(1).optional(),
  tags: TagIdsSchema.optional(),
});
export type AddSongBody = z.infer<typeof AddSongBodySchema>;

export const AddSongResultSchema = z.discriminatedUnion("kind", [
  /** Added, in the inbox. */
  z.object({ kind: z.literal("added"), song: JukeboxSongRecordSchema }),
  /** This link is a song already; nothing changed. */
  z.object({ kind: z.literal("already-saved"), song: JukeboxSongRecordSchema }),
]);
export type AddSongResult = z.infer<typeof AddSongResultSchema>;

/** Save a link as a song, into the inbox (dated now). */
export const addSong = defineEndpoint({
  route: "POST /api/jukebox/songs",
  body: AddSongBodySchema,
  response: AddSongResultSchema,
});

export const UpdateSongBodySchema = z.object({
  title: z.string().trim().min(1).optional(),
  /** The original free-form title; blank or null clears it. Kept as typed. */
  originalTitle: z.string().nullable().optional(),
  /** The artist's name (found by key, or created); null clears it. */
  artist: z.string().trim().min(1).nullable().optional(),
  /** The whole tag list, replacing the stored one. Every id must be a tag. */
  tags: TagIdsSchema.optional(),
  /** false files the song out of the inbox. */
  inbox: z.boolean().optional(),
});
export type UpdateSongBody = z.infer<typeof UpdateSongBodySchema>;

/** Edit a song. An artist left with no song by the edit is deleted. */
export const updateSong = defineEndpoint({
  route: "PATCH /api/jukebox/songs/:id",
  body: UpdateSongBodySchema,
  response: JukeboxSongRecordSchema,
});

/** Delete a song. An artist left with no song is deleted with it. */
export const deleteSong = defineEndpoint({
  route: "DELETE /api/jukebox/songs/:id",
});
