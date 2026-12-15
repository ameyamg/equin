import { z } from "zod";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { endResort, runningResorts, type DrawKey } from "../../server";
import { resortSample } from "./replay";

// The re-sort (core `resort.ts`): a job, so it outlives the page that asked
// for it; its state rides on the draw row (`resort`), read by the status.

export const sortCheckResortJob = defineJob({
  name: "mail-sorting-check.resort",
  description:
    "Sorts the Mail sorting check's sample again with the current prompt and writes the moved sorts into it.",
  hold: "minutes",
  inProcess:
    "one run sorts the whole sample (a model call per 8 messages) and writes each moved message as it ends; a run killed by a restart is enqueued again at boot (a message already written is no longer moved)",
  input: z.object({ accountId: z.string(), startedAt: z.iso.datetime() }),
  event: z.never(),
  dedup: { key: (i) => `${i.accountId}@${i.startedAt}` },
  serial: true,
  maxAttempts: 1,
  run: async ({ input }) => {
    const k: DrawKey = {
      accountId: input.accountId,
      startedAt: new Date(input.startedAt),
    };
    try {
      await endResort(k, await resortSample(k));
    } catch (err) {
      // Shown on the check, which offers the re-sort again: never left running.
      await endResort(k, {
        state: "failed",
        at: new Date().toISOString(),
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  },
});

/** Runs draw `k`'s re-sort. */
export async function kickResort(k: DrawKey): Promise<void> {
  await sortCheckResortJob.enqueue({
    accountId: k.accountId,
    startedAt: k.startedAt.toISOString(),
  });
}

/** At boot: a re-sort a restart killed (still `running`) goes on. */
export async function resumeResorts(): Promise<void> {
  for (const k of await runningResorts()) await kickResort(k);
}
