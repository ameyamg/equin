import { z } from "zod";
import { ensureDep, type Ready } from "@plugins/infra/plugins/deps/deps";
import {
  runPython,
  type PythonEnvSource,
} from "@plugins/infra/plugins/deps/plugins/python/deps";
import type { ExecContext } from "@plugins/infra/plugins/jobs/plugins/supervised-job/core";
import { VideoIdSchema } from "../../core";
import { ytDlpDep } from "../../deps";

/** The most ids one `readVideoLengths` call takes. */
export const VIDEO_LENGTHS_MAX_IDS = 50;

/** What YouTube says about one video's length. */
export const VideoLengthSchema = z.discriminatedUnion("kind", [
  z.object({
    videoId: VideoIdSchema,
    kind: z.literal("length"),
    /** Whole seconds, as YouTube gives them. */
    sec: z.number().positive(),
  }),
  /**
   * YouTube has no length to give: the video is unavailable (removed,
   * private, blocked) or a live stream. `reason` is YouTube's own words.
   */
  z.object({
    videoId: VideoIdSchema,
    kind: z.literal("none"),
    reason: z.string(),
  }),
  /**
   * No length now, but one may come: a premiere not started, a page with no
   * length, an error yt-dlp did not expect for this one video. Ask again later.
   */
  z.object({
    videoId: VideoIdSchema,
    kind: z.literal("retry"),
    reason: z.string(),
  }),
]);
export type VideoLength = z.infer<typeof VideoLengthSchema>;

const LengthsOutputSchema = z.object({
  lengths: z.array(VideoLengthSchema).max(VIDEO_LENGTHS_MAX_IDS),
  ytDlpVersion: z.string(),
});

/**
 * Bounds one batch: up to 50 ids, 4 in flight, each one results page (~1 s)
 * and, for the few the search does not list, one video page (~1 s).
 */
const LENGTHS_TIMEOUT_MS = 5 * 60_000;

export interface VideoLengthsOptions {
  /** yt-dlp's lines and the dep install's. */
  log?: (line: string) => void;
}

/**
 * The length of each video in `videoIds` (1–50), in their order, with an
 * installed yt-dlp (`ready` = `ytDlpDep`, ensured). Nothing is downloaded or
 * played: a flat search for the id lists it with its length; one it does not
 * list is read from its own page.
 *
 * Throws when yt-dlp fails for anything but the video itself (a network
 * error, a bot check, a session YouTube asks to try again later): an
 * unavailable video is a `none` answer, an odd one a `retry`; a failure of
 * the session is never an answer.
 */
export async function readVideoLengthsWith(
  ready: Ready<PythonEnvSource>,
  videoIds: readonly string[],
  opts: VideoLengthsOptions = {},
): Promise<VideoLength[]> {
  if (ready.dep.id !== ytDlpDep.id) {
    throw new Error(
      `readVideoLengthsWith needs the ${ytDlpDep.id} env, got ${ready.dep.id}`,
    );
  }
  const out = await runPython(ready, {
    module: "youtube_audio.lengths",
    input: { videoIds, bunPath: process.execPath },
    output: LengthsOutputSchema,
    timeoutMs: LENGTHS_TIMEOUT_MS,
    log: opts.log,
  });
  const answered = out.lengths.map((l) => l.videoId);
  if (
    answered.length !== videoIds.length ||
    answered.some((id, i) => id !== videoIds[i])
  ) {
    throw new Error(
      `youtube_audio.lengths answered ${answered.join(",")} for ${videoIds.join(",")}`,
    );
  }
  return out.lengths;
}

/**
 * `readVideoLengthsWith`, installing yt-dlp on first use — so it demands an
 * `ExecContext`: run it from a supervised job's `run` body.
 */
export async function readVideoLengths(
  videoIds: readonly string[],
  exec: ExecContext,
  opts: VideoLengthsOptions = {},
): Promise<VideoLength[]> {
  const ready = await ensureDep(ytDlpDep, exec, { log: opts.log });
  return readVideoLengthsWith(ready, videoIds, opts);
}
