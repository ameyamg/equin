import { ndjsonResponse } from "@plugins/infra/plugins/ndjson-stream/server";
import {
  ClaudeCliError,
  ClaudeOutputError,
} from "@plugins/infra/plugins/claude-cli/server";
import {
  mailCache,
  MailThreadUnavailableError,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import type {
  MessageContent,
  ThreadSummary,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import type {
  MailBundleId,
  MailFact,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import {
  accountAddress,
  batchItems,
  MODEL_BATCH_MAX,
  outcomeOf,
  type QueuedSort,
} from "@plugins/apps/plugins/mail/plugins/sorting/server";
import {
  callModel,
  userZone,
} from "@plugins/apps/plugins/mail/plugins/sorting/machine";
import {
  checkedReviews,
  mailAccountId,
  sampleReviews,
  writeResort,
  type DrawKey,
  type ResortedSample,
} from "../../server";
import {
  checkNumbers,
  type CheckedSort,
  type ReplayFrame,
  type ReplayResult,
  type ResortState,
} from "../../core";

// The replay (design §5): every checked message sorted again by the model
// with the current prompt, in the drain's own batches (every bundle is the
// model's: no sender rule or memo since 2026-12-15) —
// from the bodies the draw stored (a body the cache evicted is read again).
// Nothing is written: the numbers come back beside the sample's own.

/** Model calls in flight at once (each a batch of up to 8 messages). */
const PARALLEL_CALLS = 4;

/** A fact as canonical JSON (keys sorted), to tell whether the replay found the same one. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v !== null && typeof v === "object")
    return `{${Object.keys(v)
      // An optional field written as `undefined` is the same as one absent
      // (a stored fact comes back from JSON without it).
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map(
        (k) =>
          `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`,
      )
      .join(",")}}`;
  return JSON.stringify(v);
}

type Replayed = {
  bundle: MailBundleId;
  needs: boolean;
  fact: MailFact | null;
};

type SampleRow = Awaited<ReturnType<typeof sampleReviews>>[number];

/**
 * Sorts `rows` again with the current prompt (the drain's own model call),
 * streaming the model calls' progress. A string: why nothing could be sorted (Mail cannot read).
 */
async function sortAgain(
  accountId: string,
  rows: readonly SampleRow[],
  zone: string,
  progress: (p: { done: number; of: number }) => void,
  reading: (p: { done: number; of: number }) => void,
): Promise<
  { replayed: Map<string, Replayed>; skipped: number; calls: number } | string
> {
  const me = (await accountAddress(accountId)) ?? "";
  const replayed = new Map<string, Replayed>();
  const toModel: {
    sort: QueuedSort;
    content: MessageContent;
    summary: ThreadSummary;
  }[] = [];
  let skipped = 0;
  for (const [i, r] of rows.entries()) {
    reading({ done: i, of: rows.length });
    let read;
    try {
      read = await mailCache.threadContent(r.threadId);
    } catch (err) {
      if (!(err instanceof MailThreadUnavailableError)) throw err;
      if (err.reason !== "gone")
        return `Mail cannot read mail now: ${err.message}`;
      skipped++;
      continue;
    }
    const facts = read.summary.messages.find((m) => m.id === r.id);
    const content = read.content.messages.find((m) => m.id === r.id);
    if (facts === undefined || content === undefined) {
      skipped++;
      continue;
    }
    toModel.push({
      sort: {
        accountId,
        messageId: r.id,
        threadId: r.threadId,
        senderKey: null,
        by: null,
        attempts: 0,
      },
      content,
      summary: read.summary,
    });
  }
  reading({ done: rows.length, of: rows.length });
  const batches: (typeof toModel)[] = [];
  for (let i = 0; i < toModel.length; i += MODEL_BATCH_MAX)
    batches.push(toModel.slice(i, i + MODEL_BATCH_MAX));
  let done = 0;
  let calls = 0;
  progress({ done, of: batches.length });
  for (let i = 0; i < batches.length; i += PARALLEL_CALLS) {
    await Promise.all(
      batches.slice(i, i + PARALLEL_CALLS).map(async (batch) => {
        const items = batchItems(batch, { me, zone });
        let answer;
        try {
          answer = await callModel(items, "mail-sorting-replay");
        } catch (err) {
          if (!(err instanceof ClaudeOutputError)) throw err;
          skipped += batch.length;
          return;
        } finally {
          calls++;
        }
        const bySort = new Map(answer.sorts.map((s) => [s.ref, s]));
        for (const item of items) {
          const o = outcomeOf(item, bySort.get(item.message.ref), zone);
          if (!o.ok) skipped++;
          else
            replayed.set(item.sort.messageId, {
              bundle: o.bundle,
              needs: o.needs,
              fact: o.fact,
            });
        }
        done++;
        progress({ done, of: batches.length });
      }),
    ).catch((err: unknown) => {
      if (err instanceof ClaudeCliError)
        throw new Error(`the model call failed: ${err.message}`, {
          cause: err,
        });
      throw err;
    });
  }
  return { replayed, skipped, calls };
}

export function replayResponse(req: Request): Response {
  return ndjsonResponse(
    async (emit) => {
      const send = (f: ReplayFrame) => emit(f);
      const accountId = await mailAccountId();
      if (accountId === null) {
        send({ error: "Mail has no account: nothing to replay." });
        return;
      }
      const reviews = await checkedReviews(accountId);
      if (reviews.length === 0) {
        send({ error: "No message of the sample is checked yet." });
        return;
      }
      const zone = userZone();
      const sorted = await sortAgain(
        accountId,
        reviews,
        zone,
        (progress) => send({ progress }),
        (reading) => send({ reading }),
      );
      if (typeof sorted === "string") {
        send({ error: sorted });
        return;
      }
      const { replayed, skipped, calls } = sorted;
      // Both sides over the same messages: those the replay sorted.
      const before: CheckedSort[] = [];
      const after: CheckedSort[] = [];
      const changed: ReplayResult["changed"] = [];
      for (const r of reviews) {
        const again = replayed.get(r.id);
        if (again === undefined || r.bundle === null || r.needs === null)
          continue;
        const truth = { bundle: r.bundle, needs: r.needs };
        before.push({
          sortBundle: r.sortBundle,
          sortNeeds: r.sortNeeds,
          sortBy: r.sortBy,
          hasFact: r.fact !== null,
          ...truth,
          factOk: r.factOk,
        });
        const sameFact = canonical(again.fact) === canonical(r.fact);
        after.push({
          sortBundle: again.bundle,
          sortNeeds: again.needs,
          sortBy: "model",
          hasFact: again.fact !== null,
          ...truth,
          // A fact the user did not judge counts as neither right nor wrong.
          factOk: sameFact ? r.factOk : null,
        });
        if (
          again.bundle !== r.sortBundle ||
          again.needs !== r.sortNeeds ||
          !sameFact
        )
          changed.push({
            id: r.id,
            before: { bundle: r.sortBundle, needs: r.sortNeeds },
            after: { bundle: again.bundle, needs: again.needs },
            factChanged: !sameFact,
            factKind: {
              before: r.fact?.kind ?? null,
              after: again.fact?.kind ?? null,
            },
          });
      }
      send({
        result: {
          before: checkNumbers(before),
          after: checkNumbers(after),
          changed,
          skipped,
          calls,
        },
      });
    },
    { signal: req.signal },
  );
}

/**
 * The re-sort: every sampled message sorted again, and the moved ones
 * written into the sample (`writeResort`) — a checked one unchecked again
 * unless its new sort is the answer the user gave. Answers how it ended.
 */
export async function resortSample(k: DrawKey): Promise<ResortState> {
  const { accountId } = k;
  const at = () => new Date().toISOString();
  const rows = (await sampleReviews(accountId)).filter(
    (r) => r.drawnAt.getTime() === k.startedAt.getTime(),
  );
  const zone = userZone();
  const again = await sortAgain(
    accountId,
    rows,
    zone,
    () => {},
    () => {},
  );
  if (typeof again === "string")
    return { state: "failed", at: at(), error: again };
  const moved: ResortedSample[] = [];
  for (const r of rows) {
    const now = again.replayed.get(r.id);
    if (now === undefined) continue;
    const sameFact = canonical(now.fact) === canonical(r.fact);
    if (now.bundle === r.sortBundle && now.needs === r.sortNeeds && sameFact)
      continue;
    const answerHolds =
      r.bundle === now.bundle && r.needs === now.needs && sameFact;
    moved.push({
      id: r.id,
      bundle: now.bundle,
      needs: now.needs,
      by: "model",
      rule: null,
      fact: now.fact,
      reopen: r.reviewedAt !== null && !answerHolds,
      reviewedAt: r.reviewedAt,
    });
  }
  await writeResort(k, moved, zone);
  return {
    state: "done",
    at: at(),
    moved: moved.length,
    reopened: moved.filter((m) => m.reopen).length,
    skipped: again.skipped,
  };
}
