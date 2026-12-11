import { and, eq, inArray, sql } from "drizzle-orm";
import { db, type DbExecutor } from "@plugins/database/server";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import {
  artistKey,
  jukeboxArtistIdKind,
  jukeboxSongIdKind,
  songSourceOf,
  type AddSongBody,
  type JukeboxArtistId,
  type JukeboxTagId,
  type AddSongResult,
  type JukeboxSongRecord,
  type UpdateSongBody,
} from "../../core";
import { _jukeboxArtists, _jukeboxSongs, _jukeboxTags } from "./tables";

// Song and artist writes. Rows reach the UI through the live collections
// (`jukebox.songs`, `jukebox.artists.all`); these return the written row for
// the caller's own use.

/** A link's source and video id; a link that is no URL is refused. */
export function linkOf(url: string): {
  url: string;
  source: string;
  youtubeId: string | null;
} {
  const parsed = songSourceOf(url);
  if (parsed === null) throw new HttpError(400, `Not a link: ${url}`);
  return { url, ...parsed };
}

/**
 * The artist named `name`: the one whose key matches, else a new one under
 * this spelling. A name with no letter or digit names no one: refused.
 */
export async function findOrCreateArtist(
  exec: DbExecutor,
  name: string,
): Promise<JukeboxArtistId> {
  const nameKey = artistKey(name);
  if (nameKey === "") {
    throw new HttpError(400, `"${name}" is not an artist name`);
  }
  const [inserted] = await exec
    .insert(_jukeboxArtists)
    .values({ id: jukeboxArtistIdKind.mint(), name: name.trim(), nameKey })
    .onConflictDoNothing({ target: _jukeboxArtists.nameKey })
    .returning({ id: _jukeboxArtists.id });
  if (inserted) return inserted.id;
  const [existing] = await exec
    .select({ id: _jukeboxArtists.id })
    .from(_jukeboxArtists)
    .where(eq(_jukeboxArtists.nameKey, nameKey));
  if (!existing) {
    throw new Error(`artist key "${nameKey}" conflicted but is not stored`);
  }
  return existing.id;
}

/** Deletes the artist when no song names it any more. */
async function deleteArtistIfOrphaned(
  exec: DbExecutor,
  artistId: JukeboxArtistId | null,
): Promise<void> {
  if (artistId === null) return;
  await exec
    .delete(_jukeboxArtists)
    .where(
      and(
        eq(_jukeboxArtists.id, artistId),
        sql`NOT EXISTS (SELECT 1 FROM ${_jukeboxSongs} WHERE ${_jukeboxSongs.artistId} = ${artistId})`,
      ),
    );
}

/** Refuses a tag list naming a tag that does not exist, or one tag twice. */
async function assertTags(
  exec: DbExecutor,
  tags: readonly JukeboxTagId[],
): Promise<void> {
  if (new Set(tags).size !== tags.length) {
    throw new HttpError(400, "A song holds each tag once");
  }
  if (tags.length === 0) return;
  const found = await exec
    .select({ id: _jukeboxTags.id })
    .from(_jukeboxTags)
    .where(inArray(_jukeboxTags.id, [...tags]));
  if (found.length !== tags.length) {
    const known = new Set(found.map((t) => t.id));
    throw new HttpError(
      400,
      `Unknown tags: ${tags.filter((t) => !known.has(t)).join(", ")}`,
    );
  }
}

async function requireSong(
  exec: DbExecutor,
  id: string,
): Promise<JukeboxSongRecord> {
  const [song] = await exec
    .select()
    .from(_jukeboxSongs)
    .where(eq(_jukeboxSongs.id, jukeboxSongIdKind.key(id)));
  if (!song) throw new HttpError(404, `Unknown song: ${id}`);
  return song;
}

/** Saves a link as a song, into the inbox, dated now. */
export async function addSong(
  body: AddSongBody & { title: string },
): Promise<AddSongResult> {
  const link = linkOf(body.url);
  return db.transaction(async (tx) => {
    const tags = body.tags ?? [];
    await assertTags(tx, tags);
    const artistId =
      body.artist === undefined
        ? null
        : await findOrCreateArtist(tx, body.artist);
    const [inserted] = await tx
      .insert(_jukeboxSongs)
      .values({
        id: jukeboxSongIdKind.mint(),
        title: body.title,
        ...link,
        artistId,
        tags,
        inbox: true,
      })
      .onConflictDoNothing({ target: _jukeboxSongs.url })
      .returning();
    if (inserted) return { kind: "added", song: inserted };
    const [existing] = await tx
      .select()
      .from(_jukeboxSongs)
      .where(eq(_jukeboxSongs.url, link.url));
    if (!existing)
      throw new Error(`song ${link.url} conflicted but is not stored`);
    // The artist found or created for nothing: gone again if it was new.
    await deleteArtistIfOrphaned(tx, artistId);
    return { kind: "already-saved", song: existing };
  });
}

/** A free-form text left blank is no text. */
export function blankToNull(text: string | null): string | null {
  return text === null || text.trim() === "" ? null : text;
}

/** Edits a song; an artist the edit leaves with no song is deleted. */
export async function updateSong(
  id: string,
  body: UpdateSongBody,
): Promise<JukeboxSongRecord> {
  return db.transaction(async (tx) => {
    const song = await requireSong(tx, id);
    if (body.tags !== undefined) await assertTags(tx, body.tags);
    const artistId =
      body.artist === undefined
        ? song.artistId
        : body.artist === null
          ? null
          : await findOrCreateArtist(tx, body.artist);
    const [updated] = await tx
      .update(_jukeboxSongs)
      .set({
        ...(body.title === undefined ? {} : { title: body.title }),
        ...(body.originalTitle === undefined
          ? {}
          : { originalTitle: blankToNull(body.originalTitle) }),
        ...(body.tags === undefined ? {} : { tags: body.tags }),
        ...(body.inbox === undefined ? {} : { inbox: body.inbox }),
        artistId,
      })
      .where(eq(_jukeboxSongs.id, song.id))
      .returning();
    if (!updated) throw new Error(`song ${song.id} vanished mid-update`);
    if (song.artistId !== artistId) {
      await deleteArtistIfOrphaned(tx, song.artistId);
    }
    return updated;
  });
}

/** Deletes a song; its artist goes too when it was the artist's last. */
export async function deleteSong(id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const song = await requireSong(tx, id);
    await tx.delete(_jukeboxSongs).where(eq(_jukeboxSongs.id, song.id));
    await deleteArtistIfOrphaned(tx, song.artistId);
  });
}
