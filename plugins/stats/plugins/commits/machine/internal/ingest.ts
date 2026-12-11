import { rm } from "node:fs/promises";
import { defineWarmup } from "@plugins/infra/plugins/warmup/server";
import { commitHistoryDir } from "../../data-dirs";
import { ensureCommitLinesFresh } from "./commit-log";

/**
 * Main's boot: every push restarts main, so its boot is where each new tip is
 * first served — the stored line stats are brought to it here, off any read a
 * person waits on, at background priority. One DB read when nothing moved;
 * the new commits' diffs otherwise (one push: tens of ms of git); the whole
 * history (~36 s of git) on the boot that first runs this code.
 */
export const commitLinesAtBoot = defineWarmup({
  name: "stats.commit-lines",
  description:
    "Diffs the commits main gained since its last boot, so the Stats app's lines-changed charts open from the database.",
  scope: "host",
  run: async () => {
    await ensureCommitLinesFresh("background");
    // The files the line stats were kept in before they moved to the
    // database: nothing reads or writes them any more.
    await rm(commitHistoryDir.path, { recursive: true, force: true });
  },
});
