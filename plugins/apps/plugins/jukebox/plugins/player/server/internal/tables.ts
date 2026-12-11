import { sql } from "drizzle-orm";
import { boolean, check, integer, pgTable } from "drizzle-orm/pg-core";
import {
  deriveUpdatedAt,
  derivedUpdatedAt,
} from "@plugins/database/plugins/derived-updated-at/server";
import { parsedJson } from "@plugins/database/plugins/sql-column/server";
import {
  ActivePlayerSchema,
  QueueStateSchema,
  type QueueState,
} from "../../core";

// The Jukebox's shared playback. A load-order leaf (no other plugin's
// tables, no top-level await): drizzle-kit's sync loader evaluates it.

/**
 * The one playback every tab and device shows and drives — a single row
 * (table-mirror's singleton idiom): the whole queue as the reducer holds it
 * (`QueueState`), and the page making sound as it last reported itself.
 * Written under a row lock by the queue and player endpoints.
 */
export const _jukeboxPlayback = deriveUpdatedAt(
  pgTable(
    "jukebox_playback",
    {
      /** Always true: the table holds one row. */
      singleton: boolean("singleton").primaryKey().default(true),
      queue: parsedJson<QueueState>("queue", QueueStateSchema).notNull(),
      /** The page making sound; null before any page played. */
      active: parsedJson("active", ActivePlayerSchema),
      /** Moves on every write. */
      revision: integer("revision").notNull().default(0),
      updatedAt: derivedUpdatedAt(),
    },
    (t) => [check("jukebox_playback_one_row", sql`${t.singleton}`)],
  ),
  // The revision moves on every write, so every write moves updated_at.
  {
    touchedBy: { singleton: false, queue: true, active: true, revision: true },
  },
);
