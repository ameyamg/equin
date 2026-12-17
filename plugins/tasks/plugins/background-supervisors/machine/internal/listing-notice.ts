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
 * The event marks a decision, never a draft: a role's name and description
 * autosave as they are typed, and announce the change only once the edit is
 * committed (the field left — `publishBackgroundSupervisorListing`). A quiet
 * window cannot stand in for that: every pause longer than it sent a
 * half-typed description to every running agent (conv-1797528355-9ejgpv: five
 * notices for one description, one cut mid-sentence).
 *
 * Still settled on one key for the whole listing, so a name commit followed
 * by a description commit folds into one run; that run renders the section
 * from the roles as they are THEN — the event carries no text.
 */
export const onListingChangedJob = defineJob({
  name: LEGACY_LISTING_NOTICE_JOB_NAME,
  description:
    "When the listed background supervisors change (a listed one created or deleted, its name or description edit committed; one listed or unlisted), sends each live agent whose mandate may file into a backlog the Background supervisors system-prompt section, rendered again, as an informational turn — never for a draft still being typed.",
  hold: "instant",
  input: z.object({}),
  dedup: {
    key: () => "listing",
    settle: { quietMs: 1_000, maxWaitMs: 10_000 },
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
