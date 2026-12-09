import { reportServerError } from "@plugins/framework/plugins/server-core/core";
import { runInRootContext } from "@plugins/infra/plugins/runtime-profiler/core";
import { crashFieldsOf } from "@plugins/packages/plugins/error-subject/core";
import { db } from "@plugins/database/server";
import { isMain } from "@plugins/infra/plugins/runtime-identity/core";
import { serveCollection } from "@plugins/network/plugins/live/server";
import { MailProviders } from "@plugins/apps/plugins/mail/plugins/provider/server";
import type { MailProviderDefinition } from "@plugins/apps/plugins/mail/plugins/provider/core";
import { serveValue } from "@plugins/network/plugins/live/server";
import { getConfig, watchConfig } from "@plugins/config_v2/server";
import { z } from "zod";
import type { Filter } from "@plugins/network/plugins/live/plugins/filter/core";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import {
  mailAccountStatus,
  mailAccountConfig,
  mailCoverage,
  mailCorrespondents,
  mailCacheConfig,
  mailInboxView,
  mailMailboxes,
  mailThreads,
  mailThreadEnrichment,
  MailThreadOpSchema,
  type MailPushStatus,
} from "../../core";
import { mailChangeSignal, SYNC_IDLE_MS, SYNC_TICK_MS } from "./sync";
import { createMailCache } from "./engine";
import { mailCacheReads } from "./reads";
import { _mailAccounts } from "./tables";
import { MailEnrichers } from "./enrichment";
import { MailRowDerivers } from "./derivers";

/**
 * The registered provider kinds and the one chosen in Settings (empty:
 * automatic). The engine resolves the account's provider from them — the
 * cache never names one, and never assumes only one is registered.
 */
function providers(): {
  all: readonly MailProviderDefinition[];
  chosen: string | null;
} {
  const chosen = getConfig(mailAccountConfig).provider;
  return {
    all: MailProviders.Provider.getContributions(),
    chosen: chosen === "" ? null : chosen,
  };
}

/** Who hears that threads changed (the reader's `mail.thread` value): `undefined` is "maybe any". */
const threadListeners = new Set<(ids: readonly string[] | undefined) => void>();

/**
 * Hear every change the cache learns of a thread (a sync step, a fill, a
 * reset — `undefined`: any thread may have moved). The reader's served
 * `mail.thread` re-reads its subscribed threads on it. Returns the unsubscribe.
 */
export function onMailThreadsChanged(
  listener: (ids: readonly string[] | undefined) => void,
): () => void {
  threadListeners.add(listener);
  return () => threadListeners.delete(listener);
}

/**
 * Every subscribed `mail.coverage` tuple's own notify: the cache's change
 * may move any of them, and a bare `notify()` re-reads only the `{}` tuple.
 */
const coverageReaders = new Set<() => void>();

/** Every subscribed `mail.correspondents` prefix's own notify: a thread change may name new people. */
const correspondentReaders = new Set<() => void>();

export const mailCache = createMailCache({
  db,
  providers,
  refuse: (code, message) => mailThreads.refuse(code, message),
  notifyThreads: (ids) => {
    mailThreadsServed.notify(ids === undefined ? undefined : { ids: [...ids] });
    // Every listener hears the change in the ROOT context, never in the one
    // that happened to announce it: the cache announces from inside whatever
    // read moved a thread — often a loader's (`mail.thread` refetching a
    // summary) — and any work a listener starts there would be counted in
    // that loader's read set, a route drift for a table it never reads (the
    // sort check's pick and mail_sort_check_draws, report-1796214796-93tich).
    runInRootContext(() => {
      for (const l of threadListeners) l(ids);
      for (const notify of correspondentReaders) notify();
    });
  },
  notifyMailboxes: () => mailMailboxesServed.notify(),
  notifyStatus: () => mailAccountStatusServed.notify(),
  notifyCoverage: () => {
    for (const notify of coverageReaders) notify();
  },
  changeSignal: (definition) => ({
    push: pushStatusOf(definition),
    everyMs: SYNC_TICK_MS,
    idleEveryMs: isMain() ? SYNC_IDLE_MS : null,
    watching,
    ticking: mailSync.tick.running,
  }),
  // Settings → Config (`mail-cache`), read per use: a change applies at once.
  bodyBudgetBytes: () => getConfig(mailCacheConfig).bodyBudgetMb * 1024 * 1024,
  summaryCap: () => getConfig(mailCacheConfig).summaryCap,
  prefetch: { perRun: () => getConfig(mailCacheConfig).prefetchPerRun },
  enrichers: () => MailEnrichers.Enricher.getContributions(),
  derivers: () => MailRowDerivers.Deriver.getContributions(),
  foldRule: () => {
    const rules = MailRowDerivers.Fold.getContributions();
    if (rules.length > 1) {
      throw new Error(
        `mail cache: ${rules.length} fold rules registered (${rules.map((r) => r.id).join(", ")}); the Inbox folds by one`,
      );
    }
    return rules[0] ?? null;
  },
  notifyEnrichment: (ids) => {
    for (const threadId of ids) mailThreadEnrichmentServed.notify({ threadId });
  },
  onBackgroundError,
  enqueueOp: async (job) => {
    await mailApplyOpJob.enqueue(job);
  },
});

/**
 * The provider's half of a triage op (design §6): run after the cache holds
 * the op's prediction, one at a time in the order they were made (`serial`:
 * an undo lands after its op), retried through an outage. One that fails
 * for good re-reads its threads from the provider — the truth replaces the
 * prediction — and is reported.
 */
export const mailApplyOpJob = defineJob({
  name: "mail.apply-op",
  description:
    "Writes a mail action you took (Done, read or unread, labels, trash, spam) to your mail provider right after the app shows it, retrying through an outage; one that cannot be written puts the threads back as the provider holds them.",
  // One paced provider write (Gmail: a batchModify per 1,000 messages).
  hold: "seconds",
  input: z.object({
    accountId: z.string(),
    opId: z.string(),
    op: MailThreadOpSchema,
    targets: z
      .array(z.object({ thread: z.string(), messages: z.array(z.string()) }))
      .max(1000),
  }),
  event: z.never(),
  dedup: "none",
  serial: true,
  maxAttempts: 8,
  run: ({ input }) => mailCache.applyAtProvider(input),
  onDead: async ({ input }) => {
    onBackgroundError(
      `writing ${input.op.kind} on ${input.targets.length} thread(s) to the provider`,
      new Error(
        "gave up; its threads are marked stale and re-read from the provider on their next listing or open",
      ),
    );
    await mailCache.restoreThreads(input);
  },
});

function onBackgroundError(what: string, err: unknown): void {
  reportServerError({
    message: `mail cache ${what} failed: ${err instanceof Error ? err.message : String(err)}`,
    ...crashFieldsOf(err, "mail-cache"),
  });
}

/** The change signal: the fallback tick while a view is open, the idle job otherwise (`sync.ts`). */
export const mailSync = mailChangeSignal(() => mailCache.sync());

/** Whether any mail view is subscribed (`mail.threads`' one watcher). */
let watching = false;

function pushStatusOf(
  definition: MailProviderDefinition | null,
): MailPushStatus {
  const push = definition?.push ?? null;
  return push === null ? { kind: "none" } : push.state();
}

/** The push of the account's provider as last resolved (none before the first read: the tick runs). */
function pushStatus(): MailPushStatus {
  return pushStatusOf(mailCache.currentProvider());
}

/**
 * The fallback tick runs while a mail view is open AND the provider's push
 * is not live (none, not set up, starting or down). Push live, a view gets
 * its changes as they happen; the idle job still runs, catching a
 * notification Google dropped.
 */
function reconcileTick(): void {
  if (watching && pushStatus().kind !== "live") mailSync.tick.start();
  else mailSync.tick.stop();
  mailAccountStatusServed.notify();
}

/**
 * Listens to every registered provider's push (one without is skipped): a
 * change signalled by the account's provider runs a sync step (coalesced
 * with any other), and every move of a push's state re-decides the tick — the
 * account's push going live also syncs, catching up what moved while it was
 * not. Another provider's push is not the account's: its changes are not
 * synced once the account is known. Returns the unsubscribe.
 */
export function listenToPush(): () => void {
  const syncNow = () => {
    mailCache
      .sync()
      .catch((err: unknown) => onBackgroundError("push sync", err));
  };
  // Before the first read resolved the account (a restart), any push's
  // change syncs: the step resolves the account itself.
  const isAccounts = (definition: MailProviderDefinition) => {
    const current = mailCache.currentProvider();
    return current === null || current.id === definition.id;
  };
  const unlisten = MailProviders.Provider.getContributions().flatMap(
    (definition) => {
      const push = definition.push;
      if (push === null) return [];
      let wasLive = push.state().kind === "live";
      return [
        push.listen({
          changed: () => {
            if (isAccounts(definition)) syncNow();
          },
          state: () => {
            const live = push.state().kind === "live";
            if (live && !wasLive && isAccounts(definition)) syncNow();
            wasLive = live;
            reconcileTick();
          },
        }),
      ];
    },
  );
  // Push may have moved before this listener existed (plugins' onReady run
  // in no set order): decide the tick on its state now.
  reconcileTick();
  return () => {
    for (const u of unlisten) u();
  };
}

/**
 * A provider chosen in Settings → Config → Mail account applies at once:
 * every open view, the sidebar and the status re-read (the next read
 * resolves the account on the chosen provider, dropping the other's cache),
 * and the tick is re-decided on the provider the status now names.
 */
export function watchProviderChoice(): void {
  let chosen: string | undefined;
  watchConfig(mailAccountConfig, ({ provider }) => {
    // The watcher fires at once with the current value: nothing moved.
    if (chosen === undefined || chosen === provider) {
      chosen = provider;
      return;
    }
    chosen = provider;
    mailThreadsServed.notify();
    mailMailboxesServed.notify();
    mailAccountStatusServed.notify();
    reconcileTick();
  });
}

/**
 * Any window of the connected account's threads: from coverage when it
 * reaches, else filled from the provider (the window stays loading); refused,
 * typed, when it cannot be answered.
 */
export const mailThreadsServed = serveCollection(mailThreads, {
  source: "external",
  changes: "notified",
  reads: mailCacheReads,
  window: (q, read) => mailCache.window(q, read),
  // A thread's change re-reads only the windows it can reach: the one it was
  // in (the live layer's own check) and any it now lies in.
  touched: (ids, windows) => mailCache.touched(ids, windows),
  rows: (ids) => mailCache.rows(ids),
  keyText: { date: (d: Date) => d.toISOString() },
  // ONE watcher for every open mail view: the fallback tick runs while any
  // is, unless push is live (`reconcileTick`).
  whileSubscribed: () => {
    watching = true;
    reconcileTick();
    return () => {
      watching = false;
      reconcileTick();
    };
  },
  throttleMs: 500,
  // Opening Mail paints the Inbox from the cache: its first page rides Mail's
  // own boot snapshot (the app this plugin lies in, no other), answered from
  // coverage alone — nothing cached, no preload, never a wait on the provider.
  preloadWindows: {
    windows: () => [mailInboxView],
    held: (q) => mailCache.held(q),
  },
});

/** The account's mailboxes with the provider's counts, relisted by the cache. */
export const mailMailboxesServed = serveCollection(mailMailboxes, {
  source: "external",
  changes: "notified",
  reads: mailCacheReads,
  all: () => mailCache.mailboxes(),
  rows: async (ids) => {
    const want = new Set(ids);
    return (await mailCache.mailboxes()).filter((m) => want.has(m.id));
  },
  throttleMs: 500,
});

/** The account's connection, change signal and last sync, pushed on every sync step, tick start / stop and push move. */
export const mailAccountStatusServed = serveValue(mailAccountStatus, {
  source: "external",
  changes: "notified",
  reads: {
    tables: [],
    reason: "the cache's own account row, which only the cache writes",
    notified: {
      relations: [_mailAccounts],
      reason:
        "the account row's sync outcome, written only by the cache's sync step, which notifies this value itself",
    },
  },
  loader: () => mailCache.status(),
});

/**
 * How far back the cache has checked a view's question, for the thread
 * list's end line: re-read on every fill step and thread change (the cache
 * notifies it). Postgres only (`mailCache.coverage`).
 */
export const mailCoverageServed = serveValue(mailCoverage, {
  source: "external",
  changes: "notified",
  // The window's own reads: the coverage answers its question as a window
  // would place it (its candidates included).
  reads: mailCacheReads,
  throttleMs: 1000,
  whileSubscribed: (_params, notify) => {
    coverageReaders.add(notify);
    return () => coverageReaders.delete(notify);
  },
  loader: ({ where }) => mailCache.coverage(JSON.parse(where) as Filter),
});

/**
 * The people the cached mail names, per typed prefix: compose's recipient
 * suggestions. Postgres only (`mailCache.correspondents`); every thread
 * change the cache announces re-reads the subscribed prefixes.
 */
export const mailCorrespondentsServed = serveValue(mailCorrespondents, {
  source: "external",
  changes: "notified",
  reads: mailCacheReads,
  throttleMs: 1000,
  whileSubscribed: (_params, notify) => {
    correspondentReaders.add(notify);
    return () => correspondentReaders.delete(notify);
  },
  loader: ({ prefix }) => mailCache.correspondents(prefix),
});

/**
 * Where a thread's enrichment stands, per thread on screen. Its
 * subscriptions ARE the cache's "on screen": a DataView reads it per row on
 * screen (`rowRead`, released the moment the row leaves), so each tuple's
 * `whileSubscribed` marks its thread shown and the enrichment run reads the
 * shown threads first (`mailCache.shown`).
 */
export const mailThreadEnrichmentServed = serveValue(mailThreadEnrichment, {
  source: "external",
  changes: "notified",
  reads: {
    tables: [],
    reason:
      "the cache's in-memory enrichment queue, which only the cache moves and notifies this value on",
  },
  readCost: "memory",
  loader: ({ threadId }) => ({ state: mailCache.enrichmentState(threadId) }),
  whileSubscribed: ({ threadId }) => mailCache.shown(threadId),
});
