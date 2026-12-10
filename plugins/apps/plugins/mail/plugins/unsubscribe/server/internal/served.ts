import { getConfig } from "@plugins/config_v2/server";
import {
  defineJob,
  NonRetryableError,
} from "@plugins/infra/plugins/jobs/server";
import { recordNotification } from "@plugins/shell/plugins/notifications/server";
import { mailCache } from "@plugins/apps/plugins/mail/plugins/cache/server";
import { mailComposeConfig } from "@plugins/apps/plugins/mail/plugins/compose/core";
import {
  mailApp,
  mailThreadRoute,
} from "@plugins/apps/plugins/mail/plugins/shell/core";
import { z } from "zod";
import { createUnsubscriber, UnsubscribeRefusedError } from "./requests";
import { oneClickTransport } from "./one-click";

export const unsubscriber = createUnsubscriber({
  threadSummary: (id) => mailCache.threadSummary(id),
  // The same undo window as a sent message (the user's one setting).
  undoMs: () => getConfig(mailComposeConfig).undoSendSeconds * 1000,
  enqueue: async (id, runAt) => {
    await mailUnsubscribeJob.enqueue(
      { id, runAt: runAt.toISOString() },
      { runAt },
    );
  },
  changed: () => mailCache.derivedChanged(),
  canOneClick: () => oneClickTransport() !== null,
  oneClickPost: (url) => {
    const t = oneClickTransport();
    // `request` refused it on a host with no transport; one queued on a host
    // that lost its transport since is refused as asked.
    if (t === null)
      throw new UnsubscribeRefusedError(
        "One-click unsubscribe is sent from the equin app on your computer.",
      );
    return t.post(url);
  },
  sender: (accountId) => mailCache.sender(accountId),
});

/**
 * Makes an unsubscribe once its undo window is over: the one-click POST, or
 * the unsubscribe mail. Retried through an outage (a POST is idempotent; a
 * mail is looked up before it is sent again); refused as asked, or given up,
 * the row says why and the bell has it.
 */
export const mailUnsubscribeJob = defineJob({
  name: "mail.unsubscribe",
  description:
    "Unsubscribes you from a mail sender once the undo window after your click is over: a one-click request to the sender, or an unsubscribe mail sent from your account.",
  hold: "seconds",
  input: z.object({ id: z.string(), runAt: z.string() }),
  event: z.never(),
  dedup: "none",
  maxAttempts: 6,
  run: async ({ input }) => {
    try {
      const r = await unsubscriber.run(input.id, input.runAt);
      // The sender refused its own one-click POST: not a fault of ours, and
      // not unsubscribed — the user is told to open their page (the row
      // opens it).
      if (r.kind === "open-page")
        await recordNotification({
          type: "mail.unsubscribe-failed",
          category: "other",
          title: "Couldn't unsubscribe: open their page",
          description: r.error,
          variant: "error",
          linkTo: mailThreadRoute.link(mailApp, { threadId: r.threadId }),
        });
    } catch (err) {
      if (err instanceof UnsubscribeRefusedError)
        throw new NonRetryableError(err.message, { cause: err });
      throw err;
    }
  },
  onDead: async ({ input, death }) => {
    const r = await unsubscriber.failed(input.id, death.error);
    if (r === null) return;
    await recordNotification({
      type: "mail.unsubscribe-failed",
      category: "other",
      title: "Couldn't unsubscribe",
      description: death.error,
      variant: "error",
      linkTo: mailThreadRoute.link(mailApp, { threadId: r.threadId }),
    });
  },
});
