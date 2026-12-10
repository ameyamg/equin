import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { buildMimeMessage } from "@plugins/packages/plugins/mime/core";
import {
  MailNotConnectedError,
  MailOutcomeUnknownError,
  MailRefusedError,
  MailUnreachableError,
  type MailProvider,
  type ThreadSummary,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import { senderKeyOf } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import {
  mailUnsubscribeIdKind,
  parseMailto,
  unsubscribeMethods,
  type MailUnsubscribeId,
} from "../../core";
import {
  bestMethod,
  newestReceived,
  oneClickRefusedUrls,
  oneClickUrlOf,
} from "./deriver";
import { _mailUnsubscribes } from "./tables";

/** The one-click POST or the unsubscribe mail was refused as asked: retrying would not help. */
export class UnsubscribeRefusedError extends Error {
  override name = "UnsubscribeRefusedError";
}

/** What the unsubscribe requests need from around them (the machine wires the real ones; tests a fake). */
export type UnsubscriberDeps = {
  /** The thread's current summary and its account (Mail cache's `threadSummary`). */
  threadSummary: (
    threadId: string,
  ) => Promise<{ accountId: string; summary: ThreadSummary } | null>;
  /** The undo window, read per request (compose's undo-send delay). */
  undoMs: () => number;
  /** Queues the job that makes it at `runAt`. */
  enqueue: (id: string, runAt: Date) => Promise<void>;
  /** The rows of every open window re-read (a request moved). */
  changed: () => void;
  /** RFC 8058's POST (`List-Unsubscribe=One-Click`), SSRF-guarded: the answer's status. */
  oneClickPost: (url: string) => Promise<number>;
  /** Whether this host can make a one-click POST at all (default: yes); no: a one-click sender is refused up front. */
  canOneClick?: () => boolean;
  /** The account the mail is sent from — refused when Mail has moved to another (`mailCache.sender`). */
  sender: (
    accountId: string,
  ) => Promise<{ address: string; provider: MailProvider }>;
  now?: () => Date;
  newId?: () => MailUnsubscribeId;
};

type Row = typeof _mailUnsubscribes.$inferSelect;

/**
 * What a run came to: `made` (unsubscribed), `nothing` (undone, re-made, or
 * already settled), or `open-page` — given up, the sender refused its own
 * one-click POST and offers no mail: the user must open their page (the row
 * offers it).
 */
export type RunOutcome =
  | { kind: "made" }
  | { kind: "nothing" }
  | { kind: "open-page"; threadId: string; error: string };

/** The Message-ID of a request's unsubscribe mail: one per request, so a lost answer is found, never sent twice. */
export function unsubscribeMessageId(id: string, address: string): string {
  const domain = address.slice(address.lastIndexOf("@") + 1) || "localhost";
  return `<unsubscribe.${id}@${domain}>`;
}

export function createUnsubscriber(deps: UnsubscriberDeps) {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => mailUnsubscribeIdKind.mint());

  async function load(id: MailUnsubscribeId): Promise<Row | null> {
    const [r] = await db
      .select()
      .from(_mailUnsubscribes)
      .where(eq(_mailUnsubscribes.id, id));
    return r ?? null;
  }

  /**
   * Leaves the sender of the thread's newest received message, after the
   * undo window. A request for that sender still standing (queued, being
   * made, made) is answered instead of a second one.
   */
  async function request(
    threadId: string,
  ): Promise<{ id: string; runAt: string }> {
    const read = await deps.threadSummary(threadId);
    if (read === null) throw new HttpError(404, `No thread ${threadId}`);
    const m = newestReceived(read.summary);
    const methods = m === null ? [] : unsubscribeMethods(m.list);
    const senderKey = m === null ? null : senderKeyOf(m);
    if (m === null || methods.length === 0 || senderKey === null)
      throw new HttpError(400, "This mail offers no way to unsubscribe.");
    // The best way this host can make: past the one-click POST when its URI
    // was refused once (never POSTed again), or when this host has no
    // transport — then the unsubscribe mail, when the message offers one.
    const url = oneClickUrlOf(methods);
    const refused =
      url !== null &&
      (await oneClickRefusedUrls(read.accountId, [url])).has(url);
    const canOneClick = deps.canOneClick?.() ?? true;
    const method = bestMethod(methods, refused || !canOneClick);
    if (method.via === "link")
      throw new HttpError(
        400,
        refused
          ? "This sender's one-click unsubscribe does not work: open their page to unsubscribe."
          : methods[0]!.via === "one-click"
            ? "One-click unsubscribe is sent from the equin app on your computer."
            : "This sender has no one-click unsubscribe: open their page to unsubscribe.",
      );
    const standing = async () => {
      const [r] = await db
        .select()
        .from(_mailUnsubscribes)
        .where(
          and(
            eq(_mailUnsubscribes.accountId, read.accountId),
            eq(_mailUnsubscribes.senderKey, senderKey),
            inArray(_mailUnsubscribes.state, ["queued", "sending", "done"]),
          ),
        )
        .orderBy(desc(_mailUnsubscribes.createdAt))
        .limit(1);
      return r === undefined
        ? null
        : { id: r.id, runAt: r.runAt.toISOString() };
    };
    const before = await standing();
    if (before !== null) return before;
    const id = newId();
    const runAt = new Date(now().getTime() + deps.undoMs());
    const inserted = await db
      .insert(_mailUnsubscribes)
      .values({
        id,
        accountId: read.accountId,
        senderKey,
        threadId,
        messageId: m.id as string,
        via: method.via,
        target: method.via === "one-click" ? method.url : method.uri,
        state: "queued",
        runAt,
      })
      // Another request for the sender went in meanwhile (the in-flight
      // unique index): that one answers.
      .onConflictDoNothing()
      .returning({ id: _mailUnsubscribes.id });
    if (inserted.length === 0) {
      const other = await standing();
      if (other === null)
        throw new Error(
          `unsubscribe: a request for ${senderKey} conflicted, yet none stands`,
        );
      return other;
    }
    await deps.enqueue(id, runAt);
    deps.changed();
    return { id, runAt: runAt.toISOString() };
  }

  /** Takes a queued request back; once it is being made, too late. */
  async function undo(raw: string): Promise<{ kind: "undone" | "too-late" }> {
    if (!mailUnsubscribeIdKind.is(raw))
      throw new HttpError(404, `No unsubscribe ${raw}`);
    const id = raw;
    const back = await db
      .update(_mailUnsubscribes)
      .set({ state: "undone" })
      .where(
        and(
          eq(_mailUnsubscribes.id, id),
          eq(_mailUnsubscribes.state, "queued"),
        ),
      )
      .returning({ id: _mailUnsubscribes.id });
    if (back.length > 0) {
      deps.changed();
      return { kind: "undone" };
    }
    if ((await load(id)) === null)
      throw new HttpError(404, `No unsubscribe ${id}`);
    return { kind: "too-late" };
  }

  async function setAttempt(
    id: MailUnsubscribeId,
    sendAttempt: "unknown" | "not-sent",
  ): Promise<void> {
    await db
      .update(_mailUnsubscribes)
      .set({ sendAttempt })
      .where(eq(_mailUnsubscribes.id, id));
  }

  /**
   * The unsubscribe mail, never twice (compose's outbox rule): an attempt
   * whose answer was lost (`unknown`) is settled by looking the mail up by
   * its Message-ID — found, done; not found yet, thrown so the job asks again
   * later — never by sending again. Only an attempt the provider never had
   * (`not-sent`: offline, not connected, refused) is sent again.
   */
  async function sendMail(r: Row, uri: string): Promise<void> {
    const mail = parseMailto(uri);
    if (mail === null)
      throw new UnsubscribeRefusedError(`Not a usable mailto: ${uri}`);
    const from = await deps.sender(r.accountId);
    const rfc822MessageId = unsubscribeMessageId(r.id, from.address);
    if (r.sendAttempt === "unknown") {
      const found = await from.provider.findMessage(rfc822MessageId);
      if (found.kind === "found") return;
      throw new MailOutcomeUnknownError(
        "the unsubscribe mail's earlier send may have gone and is not found yet",
        new Error(`looked up ${rfc822MessageId}`),
      );
    }
    const identity = await from.provider.sendIdentity(from.address);
    const bytes = buildMimeMessage({
      from: { name: identity.displayName, address: from.address },
      to: [{ name: null, address: mail.to }],
      subject: mail.subject,
      date: now(),
      messageId: rfc822MessageId,
      // No signature: a machine reads it.
      text: mail.body,
    });
    await setAttempt(r.id, "unknown");
    try {
      await from.provider.send({
        mime: bytes,
        threadId: null,
        rfc822MessageId,
      });
    } catch (err) {
      if (
        err instanceof MailUnreachableError ||
        err instanceof MailNotConnectedError ||
        err instanceof MailRefusedError
      )
        await setAttempt(r.id, "not-sent");
      if (err instanceof MailRefusedError)
        throw new UnsubscribeRefusedError(err.message);
      throw err;
    }
  }

  async function markDone(id: MailUnsubscribeId): Promise<void> {
    await db
      .update(_mailUnsubscribes)
      .set({ state: "done", doneAt: now(), error: null })
      .where(
        and(
          eq(_mailUnsubscribes.id, id),
          eq(_mailUnsubscribes.state, "sending"),
        ),
      );
    deps.changed();
  }

  /**
   * The sender refused its own one-click POST (`oneClickRefused`, recorded
   * already): that URI is never POSTed again. The message's unsubscribe mail is sent
   * instead when it offers one; otherwise the request is given up and the
   * row offers their page for the user to open (the server never visits a
   * page). A run that throws here is retried into this same path.
   */
  async function afterRefusal(r: Row, status: number): Promise<RunOutcome> {
    const read = await deps.threadSummary(r.threadId);
    const m =
      read === null || read.accountId !== r.accountId
        ? null
        : (read.summary.messages.find((x) => x.id === r.messageId) ?? null);
    const mail =
      m === null
        ? undefined
        : unsubscribeMethods(m.list).find((x) => x.via === "mailto");
    if (mail !== undefined) {
      // The row stays the refused one-click (its `target` is what the
      // refusal is keyed by); a retried run re-reads the same message
      // (headers never change) into this same mail, looked up before it is
      // sent again (`send_attempt`).
      await sendMail(r, mail.uri);
      await markDone(r.id);
      return { kind: "made" };
    }
    // The message is gone, but a mail was tried for it: asked again, never
    // given up as "open their page" while it may have gone (`failed` says so).
    if (r.sendAttempt === "unknown")
      throw new MailOutcomeUnknownError(
        "the unsubscribe mail's message is gone and its earlier send may have gone",
        new Error(`request ${r.id}`),
      );
    const error = `The sender's one-click unsubscribe answered ${status}: open their page to unsubscribe`;
    const [given] = await db
      .update(_mailUnsubscribes)
      .set({ state: "failed", error })
      .where(
        and(
          eq(_mailUnsubscribes.id, r.id),
          eq(_mailUnsubscribes.state, "sending"),
        ),
      )
      .returning({ id: _mailUnsubscribes.id });
    deps.changed();
    if (given === undefined) return { kind: "nothing" };
    return { kind: "open-page", threadId: r.threadId, error };
  }

  /**
   * Makes a request once its undo window is over (the job's run). A request
   * undone, or re-made since (another `runAt`), does nothing. Thrown: the
   * job retries — the POST is idempotent, a mail is looked up before it is
   * sent again. `open-page`: the sender refused its one-click POST and
   * offers no mail — given up, the user must open their page.
   */
  async function run(raw: string, runAt: string): Promise<RunOutcome> {
    const id = mailUnsubscribeIdKind.parse(raw);
    const r = await load(id);
    if (r === null || r.runAt.toISOString() !== runAt)
      return { kind: "nothing" };
    if (r.state !== "queued" && r.state !== "sending")
      return { kind: "nothing" };
    if (now() < r.runAt)
      throw new Error(`unsubscribe ${id} ran before its time (${runAt})`);
    if (r.state === "queued") {
      const claimed = await db
        .update(_mailUnsubscribes)
        .set({ state: "sending" })
        .where(
          and(
            eq(_mailUnsubscribes.id, id),
            eq(_mailUnsubscribes.state, "queued"),
          ),
        )
        .returning({ id: _mailUnsubscribes.id });
      // Undone in between.
      if (claimed.length === 0) return { kind: "nothing" };
      deps.changed();
    }
    if (r.via === "one-click") {
      let refused = r.oneClickRefused;
      if (refused === null) {
        const status = await deps.oneClickPost(r.target);
        if (status >= 500 || status === 429 || status === 408)
          throw new Error(`The sender's unsubscribe page answered ${status}`);
        if (status < 200 || status >= 300) {
          // Recorded alone, before anything that can throw: a retried run,
          // a new request and the row all skip the POST from now on.
          await db
            .update(_mailUnsubscribes)
            .set({ oneClickRefused: status })
            .where(eq(_mailUnsubscribes.id, id));
          deps.changed();
          refused = status;
        }
      }
      if (refused !== null) return afterRefusal(r, refused);
    } else {
      await sendMail(r, r.target);
    }
    await markDone(id);
    return { kind: "made" };
  }

  /**
   * Given up (the job's last attempt): the row shows why, and it can be asked
   * again. A mail whose last send's answer was lost says it may have gone.
   */
  async function failed(raw: string, error: string): Promise<Row | null> {
    const id = mailUnsubscribeIdKind.parse(raw);
    const r0 = await load(id);
    const reason =
      r0?.sendAttempt === "unknown"
        ? `${error} — the unsubscribe mail may have been sent: check Sent before trying again`
        : error;
    const [r] = await db
      .update(_mailUnsubscribes)
      .set({ state: "failed", error: reason })
      .where(
        and(
          eq(_mailUnsubscribes.id, id),
          inArray(_mailUnsubscribes.state, ["queued", "sending"]),
        ),
      )
      .returning();
    deps.changed();
    return r ?? null;
  }

  return { request, undo, run, failed };
}

export type Unsubscriber = ReturnType<typeof createUnsubscriber>;
