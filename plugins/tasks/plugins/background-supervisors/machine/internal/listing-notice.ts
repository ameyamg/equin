import { z } from "zod";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { listActiveConversations } from "@plugins/tasks/plugins/tasks-core/server";
import { sendSectionNotice } from "@plugins/tasks/plugins/orchestration/plugins/mandate/plugins/change-notice/server";
import { BACKGROUND_SUPERVISORS_SECTION_ID } from "../../server";
import { LEGACY_LISTING_NOTICE_JOB_NAME } from "../../core";

const LEAD =
  "The list of background supervisors you can file into was just changed by the user. This is for your information only — it is NOT a request to act: route work to these background supervisors from now on, as you otherwise would.";

/**
 * The Background supervisors section is rendered at each spawn of an agent's
 * process, so a role listed (or renamed, or removed) after an agent started
 * never reached it — it kept filing to the roles it saw. On a listing change,
 * every live agent the section speaks to (one whose mandate may file into a
 * backlog), or spoke to at its spawn, is sent it again through the same path
 * as a mandate change (`sendSectionNotice`).
 *
 * Settled on one key for the whole listing: a role's description is saved as
 * it is typed, and each save emits a listing change, so a notice per event
 * would wake every running agent once per keystroke ("", "B", "Bu", …). The
 * burst folds into one run once edits stop for `quietMs` (the jobs queue's
 * settle window), and that run renders the section from the roles as they
 * are THEN — the event carries no text — so only the settled listing goes out.
 */
export const onListingChangedJob = defineJob({
  name: LEGACY_LISTING_NOTICE_JOB_NAME,
  description:
    "When the listed background supervisors change (a listed one created, deleted, renamed or re-described; one listed or unlisted), sends each live agent whose mandate may file into a backlog the Background supervisors system-prompt section, rendered again, as an informational turn — once the edits have settled (no change for 5 s), never per keystroke.",
  hold: "instant",
  input: z.object({}),
  dedup: {
    key: () => "listing",
    settle: { quietMs: 5_000, maxWaitMs: 60_000 },
  },
  event: z.object({ roleId: z.string() }).passthrough(),
  run: async () => {
    const live = await listActiveConversations();
    await Promise.all(
      live.map((c) =>
        sendSectionNotice(c, {
          lead: LEAD,
          pick: (s) => s.id === BACKGROUND_SUPERVISORS_SECTION_ID,
          onlyChanged: true,
          reconnectMcp: false,
        }),
      ),
    );
  },
});
