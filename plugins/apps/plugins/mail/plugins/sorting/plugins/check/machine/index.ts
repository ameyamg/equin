import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  implementMachine,
  machineHandler,
} from "@plugins/infra/plugins/endpoints/machine";
import { drawSortSample, replaySortSample, resortSortSample } from "../core";
import { mailCache } from "@plugins/apps/plugins/mail/plugins/cache/server";
import { startDraw, startResort } from "../server";
import { kickDraw, sortCheckDrawJob } from "./internal/draw-job";
import { startCheck } from "./internal/lifecycle";
import { replayResponse } from "./internal/replay";
import { kickResort, sortCheckResortJob } from "./internal/resort-job";
import { refusedAs409 } from "./internal/refusal";

export default {
  description:
    "Mail sorting's hand check, desktop half: drawing a sample (POST /api/mail/sorting-check/draw — the Inbox's newest 200 threads read in full by the mail-sorting-check.draw job, their messages handed to the sorter, and ~150 of them picked once none is still sorting: every one needing you, every one with a fact, up to 15 more per bundle) and the replay (POST /api/mail/sorting-check/replay, NDJSON — the checked messages sorted again with the current prompt, nothing written, the numbers beside the sample's own), and the re-sort (POST /api/mail/sorting-check/resort, the mail-sorting-check.resort job — every sampled message sorted the same way and the moved ones written into the sample, a checked one unchecked again unless its new sort is the answer given).",
  register: [sortCheckDrawJob, sortCheckResortJob],
  httpRoutes: {
    [drawSortSample.route]: implementMachine(drawSortSample, ({ body }) =>
      refusedAs409(async () => {
        // Mail's account row is made on its first read: reading the
        // mailboxes makes it, so a draw never waits on Mail being opened.
        await mailCache.mailboxes();
        await startDraw(body.replace);
        await kickDraw();
        return {};
      }),
    ),
    [replaySortSample.route]: machineHandler(replaySortSample, (req) =>
      replayResponse(req),
    ),
    [resortSortSample.route]: implementMachine(resortSortSample, () =>
      refusedAs409(async () => {
        // A failed enqueue leaves it `running`: the next boot resumes it.
        await kickResort(await startResort());
        return {};
      }),
    ),
  },
  onReady: startCheck,
} satisfies MachinePluginDefinition;
