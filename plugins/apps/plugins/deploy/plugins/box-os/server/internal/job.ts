import { z } from "zod";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { checkAllServersOs, checkServerOs } from "./probe";

/**
 * Probe every server's OS and record it (`checkAllServersOs`).
 *
 * Scheduled every six hours, on main only (the jobs default): the box sends
 * no signal when apt lists new updates or a package asks for a reboot, so a
 * scheduled read is the documented exception to no-polling. Six hours, not
 * one: every condition it watches has a grace of days, and each probe is an
 * audited command on the box (the site's Agent access tab lists it), so a
 * tighter cadence would only crowd agents' commands out of that window.
 * "Check now" on a row probes one server at once.
 */
export const boxOsCheckJob = defineJob({
  name: "deploy-box-os.check",
  description:
    "Reads each deployed server's operating system state (updates waiting, a reboot pending, Caddy behind, the release's end of support) and reports a server that stopped keeping up.",
  hold: "seconds",
  input: z.object({}),
  event: z.never(),
  dedup: "singleton",
  maxAttempts: 3,
  schedule: { cron: "17 */6 * * *" },
  run: () => checkAllServersOs(),
});

/**
 * Probe one server now — after a maintenance run on it ended
 * (`after-maintenance.ts`), so the row shows what it installed, the new
 * boot and kernel, and whether a reboot is still pending.
 */
export const boxOsCheckServerJob = defineJob({
  name: "deploy-box-os.check-server",
  description:
    "Reads one deployed server's operating system state right after its maintenance ran, so its health row shows the outcome.",
  hold: "seconds",
  input: z.object({ serverId: z.string() }),
  event: z.never(),
  dedup: "none",
  maxAttempts: 3,
  run: async ({ input: { serverId } }) => {
    // A server deleted since its run ended has nothing to show.
    await checkServerOs(serverId);
  },
});
