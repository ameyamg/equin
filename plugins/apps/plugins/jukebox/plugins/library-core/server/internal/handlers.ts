import { HttpError, implement } from "@plugins/infra/plugins/endpoints/server";
import { youtubeVideoId } from "@plugins/integrations/plugins/youtube/core";
import {
  addSong,
  deleteSong,
  reportVideoRefused,
  sweepVideos,
  updateSong,
} from "../../core";
import { recordVideoRefused, sweepVideosJob } from "./videos";
import { titleOfLink } from "./link-title";
import {
  addSong as saveSong,
  deleteSong as removeSong,
  updateSong as editSong,
} from "./songs-repo";

export const handleAddSong = implement(addSong, async ({ body }) =>
  saveSong({ ...body, title: body.title ?? (await titleOfLink(body.url)) }),
);

export const handleUpdateSong = implement(
  updateSong,
  async ({ params, body }) => editSong(params.id, body),
);

export const handleDeleteSong = implement(deleteSong, async ({ params }) => {
  await removeSong(params.id);
});

export const handleReportVideoRefused = implement(
  reportVideoRefused,
  async ({ params, body }) => {
    // A bare id only: a report never mints a row for something else.
    if (youtubeVideoId(params.videoId) !== params.videoId) {
      throw new HttpError(400, `not a YouTube video id: ${params.videoId}`);
    }
    return { status: await recordVideoRefused(params.videoId, body.code) };
  },
);

export const handleSweepVideos = implement(sweepVideos, async () => {
  await sweepVideosJob.enqueue({});
  return { queued: true as const };
});
