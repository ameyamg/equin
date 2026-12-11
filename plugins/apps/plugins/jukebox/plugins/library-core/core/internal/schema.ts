import { z } from "zod";
import { fieldsToZodObject } from "@plugins/fields/core";
import { jukeboxArtistFields, jukeboxSongFields } from "./fields";
import { jukeboxTagsEntityRef } from "./entity-refs";

// Wire schemas, derived from the field records.

export const JukeboxSongRecordSchema = fieldsToZodObject(jukeboxSongFields);
export type JukeboxSongRecord = z.infer<typeof JukeboxSongRecordSchema>;

export const JukeboxArtistSchema = fieldsToZodObject(jukeboxArtistFields);
export type JukeboxArtist = z.infer<typeof JukeboxArtistSchema>;

export const JukeboxTagSchema = fieldsToZodObject(jukeboxTagsEntityRef.fields);
export type JukeboxTag = z.infer<typeof JukeboxTagSchema>;
