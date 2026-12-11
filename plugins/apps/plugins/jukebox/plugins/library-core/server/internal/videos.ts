import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { checkOembed } from "@plugins/integrations/plugins/youtube/server";
import {
  statusFromPlayerCode,
  type EmbedStatus,
} from "@plugins/integrations/plugins/youtube/core";
import { defineLogSink } from "@plugins/primitives/plugins/log-channels/server";
import { resolveVideoStatus } from "../../core";
import { _jukeboxVideos } from "./tables";

const videoCheckLog = defineLogSink({
  id: "jukebox-video-check",
  description:
    "Jukebox dead videos: the oEmbed checks run when the player refuses a video that got no answer, or a code that says nothing about the video.",
});

/**
 * The player refused `videoId` with `code`: record the player's evidence,
 * ask oEmbed, record its answer, and resolve the verdict from both — one
 * upsert, so the songs window sees one change.
 *
 * oEmbed giving no answer is not a failure (the player's evidence stands);
 * a failing write throws.
 */
export async function recordVideoRefused(
  videoId: string,
  code: number,
): Promise<EmbedStatus | null> {
  const playerVerdict = statusFromPlayerCode(code);
  const player = playerVerdict.kind === "decided" ? playerVerdict.status : null;
  const check = await checkOembed(videoId);
  let oembed: EmbedStatus | null = null;
  let oembedCode: number | null = null;
  if (check.kind === "unreachable") {
    videoCheckLog.publish(`${videoId}: no answer (${check.reason})`, "stderr");
  } else {
    oembedCode = check.code;
    if (check.verdict.kind === "decided") oembed = check.verdict.status;
    else {
      videoCheckLog.publish(
        `${videoId}: oEmbed answered ${check.code}, which says nothing about the video`,
        "stderr",
      );
    }
  }
  const answered = check.kind === "answered";
  // No answer now keeps oEmbed's last one, which the verdict still reads.
  // An undecided code (2, 5) keeps the player's last verdict, as no answer
  // from oEmbed keeps its last one.
  const [prev] = await db
    .select({
      oembedStatus: _jukeboxVideos.oembedStatus,
      playerStatus: _jukeboxVideos.playerStatus,
    })
    .from(_jukeboxVideos)
    .where(eq(_jukeboxVideos.videoId, videoId));
  const status = resolveVideoStatus({
    player: player ?? prev?.playerStatus ?? null,
    oembed: answered ? oembed : (prev?.oembedStatus ?? null),
  });
  const now = new Date();
  const playerCols =
    player !== null
      ? { status, playerStatus: player, playerCode: code, playerCheckedAt: now }
      : { status };
  const oembedCols = answered
    ? { oembedStatus: oembed, oembedCode, oembedCheckedAt: now }
    : {};
  await db
    .insert(_jukeboxVideos)
    .values({ videoId, ...playerCols, ...oembedCols })
    .onConflictDoUpdate({
      target: _jukeboxVideos.videoId,
      set: { ...playerCols, ...oembedCols },
    });
  return status;
}
