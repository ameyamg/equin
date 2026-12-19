import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { Trigger } from "@plugins/infra/plugins/events/server";
import { isMain } from "@plugins/infra/plugins/runtime-identity/core";
import { jukeboxVideoLinked, videosWithoutLength } from "../server";
import { videoLengthsJob } from "./internal/lengths-job";

export default {
  description:
    "Contract layer for the Jukebox app, desktop half: the jukebox.videos.lengths supervised job, which reads from YouTube (yt-dlp, nothing played) how long every video a song links to is and records it in the video ledger — started by jukebox.videoLinked (an add, an import, a replaced video) and at a boot of main while any video's length is due (never read, or a retry whose day of rest is over).",
  register: [videoLengthsJob],
  contributions: [
    Trigger({
      on: jukeboxVideoLinked,
      do: videoLengthsJob,
      with: {},
      oneShot: false,
    }),
  ],
  // The backfill: videos linked before lengths were read (or while no
  // machine ran the job), and `retry` answers whose rest is over, are read
  // on the next boot — of main only. A worktree's database is a copy of
  // main's: each reading the whole library again would multiply the
  // requests YouTube rate-limits, and its answers never reach main. A
  // worktree still reads the videos its own writes link (the Trigger).
  onReady: async () => {
    if (!isMain()) return;
    if ((await videosWithoutLength(1)).length > 0) {
      await videoLengthsJob.enqueue({});
    }
  },
} satisfies MachinePluginDefinition;
