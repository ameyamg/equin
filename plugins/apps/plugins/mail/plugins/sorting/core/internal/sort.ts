import type {
  Mailbox,
  MessageFacts,
  ThreadSummary,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import { roleMailboxId } from "@plugins/apps/plugins/mail/plugins/provider/core";
import type { MailDerivedRow } from "@plugins/apps/plugins/mail/plugins/cache/core";

/** The derived columns sorting answers (the others are other derivers': pins, unsubscribe). */
export type SortingDerivedRow = Omit<
  MailDerivedRow,
  | "locked"
  | "pinned"
  | "unsubscribe"
  | "parcel"
  | "trip"
  | "fold"
  | "foldHead"
  | "foldSummary"
>;
import { labelBundle } from "./bundles";
import { matchRule, type MailSortRule } from "./rules";
import { factWhen, type MailFact } from "./fact";

// A message's SORT (Mail v2 design §1): its bundle and whether it needs you,
// decided once. This file is the pure half: what stage 1 decides for one
// message, and what a thread's row shows from its messages' sorts.

/**
 * `held`: new mail (learned by the change sync, under an hour old) stage 1
 * could not decide, inside its hold — its thread is hidden from every
 * window while stage 2 sorts it, so it never flashes in the Inbox and then
 * jumps into its bundle (design §2). At `held_until` (learned + 45 s) a
 * message still held turns `sorting`. `sorting`: not decided yet (stage 2 —
 * the full read and the model — is still to come; the row shows
 * "sorting…"). `sorted`: decided. `failed`: the model could not sort it (its
 * answers unusable, or it kept failing): its thread reads `failed` and stays
 * in the Inbox, with its `error`, until it is tried again (stage 2's
 * `requeueFailed`: when Claude Code turns ready, and once per change of what
 * the model is asked — the prompt, the answer schema, the model).
 */
export const MAIL_SORT_STATES = [
  "held",
  "sorting",
  "sorted",
  "failed",
] as const;
export type MailSortState = (typeof MAIL_SORT_STATES)[number];

/**
 * What decided: a rule (the user's "Always for this sender" — `rule` =
 * `user` — or a built-in one), the sender memo, the model (stage 2), the
 * user moving the message itself ("Move to another bundle"; `rule` =
 * `user` too, so a re-sort keeps it), or a sort GIVEN with the mail
 * (`mail_given_sorts`: a host with no model, the website's demo, whose
 * fixture says how each message is sorted).
 */
export const MAIL_SORT_BY = ["rule", "memo", "model", "user", "given"] as const;
export type MailSortBy = (typeof MAIL_SORT_BY)[number];

/** One message's sort, as stored. */
export type MailMessageSort = {
  messageId: string;
  state: MailSortState;
  /** The built-in bundle (a candidate while `sorting`); null: none decided. */
  bundle: string | null;
  /** Needs you (null while `sorting`). */
  needs: boolean | null;
  by: MailSortBy | null;
  /** The rule that decided (`user`, or a built-in rule's id). */
  rule: string | null;
  /** The fact stage 2 found (null: none, or not read yet). */
  fact?: MailFact | null;
  /** Until when it needs you (a code until it expires); null: no end. */
  needsUntil?: Date | null;
};

/** The user's rule for a sender ("Always for this sender"). */
export type MailSenderRule = { bundle: string; needs: boolean };

/**
 * What earlier sorts of a sender taught (stage 2 writes it): the bundle its
 * model sorts agreed on, how many agreed since the last disagreement, and
 * whether its mail ever needed you or carried a fact.
 */
export type MailSenderMemo = {
  bundle: string | null;
  agreeCount: number;
  everNeeds: boolean;
  everFact: boolean;
};

/** How long new mail is held (hidden) at most while it is sorted (design §2, the user's V7). */
export const MAIL_HOLD_MS = 45_000;

/**
 * New mail is mail the change sync learned that arrived less than this long
 * ago: a thread that moved for another reason (a label, a read flag) has no
 * new message, and a sync catching up after hours away holds nothing.
 */
export const MAIL_NEW_WITHIN_MS = 60 * 60 * 1000;

/**
 * Whether stage 1's undecided `sort` of `m` is held: the change sync saw it
 * for the first time (`arrived`: no summary the cache stored held it, so it
 * was never shown) and it is dated within {@link MAIL_NEW_WITHIN_MS} of
 * `now`. A message first seen through a fill, a re-list or an open (old
 * mail scrolled to) is never held: it shows at once, sorted best-effort (V5).
 */
export function heldOnArrival(
  sort: MailMessageSort,
  m: MessageFacts,
  arrived: boolean,
  now: Date,
): boolean {
  return (
    arrived &&
    sort.state === "sorting" &&
    now.getTime() - m.date.getTime() < MAIL_NEW_WITHIN_MS
  );
}

/** Model sorts of a sender that must agree before its memo decides alone. */
export const MEMO_AGREE_MIN = 2;

/**
 * Whether a message is sorted at all: received mail outside Spam and Trash.
 * Sent mail and drafts never are.
 */
export function isSortable(m: MessageFacts): boolean {
  if (m.isDraft) return false;
  const boxes = new Set<string>(m.mailboxes);
  return (
    !boxes.has(roleMailboxId("sent")) &&
    !boxes.has(roleMailboxId("spam")) &&
    !boxes.has(roleMailboxId("trash"))
  );
}

/**
 * Stage 1 for one message (no I/O): the user's rule for its sender, else
 * the most specific built-in rule, else a settled sender memo. Done here
 * when nothing more can be expected of it — a user rule; a built-in rule
 * with no fact to extract and relaying no person's message; a memo of a "plain" sender (no mail of it ever
 * needed you or carried a fact). Otherwise `sorting`, keeping the candidate
 * bundle for stage 2. A likely person (no list headers, a sender the memo
 * has not seen) is never decided here.
 *
 * A Gmail label acting as a bundle is NOT stage 1's: the bundle a label
 * gives is derived at read time from the thread's labels and the setting
 * (`threadDerived`), so a toggle re-folds every row with no write.
 */
export function stage1(
  m: MessageFacts,
  ctx: {
    userRule: MailSenderRule | null;
    memo: MailSenderMemo | null;
    rules: readonly MailSortRule[];
  },
): MailMessageSort {
  const id = m.id as string;
  if (ctx.userRule) {
    return {
      messageId: id,
      state: "sorted",
      bundle: ctx.userRule.bundle,
      needs: ctx.userRule.needs,
      by: "rule",
      rule: "user",
    };
  }
  const rule = matchRule(ctx.rules, m);
  if (rule) {
    const done = rule.extract === undefined && rule.relaysPeople !== true;
    return {
      messageId: id,
      state: done ? "sorted" : "sorting",
      bundle: rule.bundle,
      needs: done ? false : null,
      by: "rule",
      rule: rule.id,
    };
  }
  const memo = ctx.memo;
  if (memo && memo.bundle !== null && memo.agreeCount >= MEMO_AGREE_MIN) {
    const plain = !memo.everNeeds && !memo.everFact;
    return {
      messageId: id,
      state: plain ? "sorted" : "sorting",
      bundle: memo.bundle,
      needs: plain ? false : null,
      by: "memo",
      rule: null,
    };
  }
  return {
    messageId: id,
    state: "sorting",
    bundle: null,
    needs: null,
    by: null,
    rule: null,
  };
}

/** The `mail-bundles` setting: whether labels act as bundles, and per label. */
export type MailBundleSettings = {
  labelsAreBundles: boolean;
  labels: Readonly<Record<string, boolean>>;
};

/**
 * Whether a user label acts as a bundle: its own setting, else its nearest
 * ancestor's that has one, else `labelsAreBundles`.
 */
export function labelIsBundled(
  id: string,
  byId: ReadonlyMap<string, Mailbox>,
  settings: MailBundleSettings,
): boolean {
  for (
    let cur: Mailbox | undefined = byId.get(id);
    cur !== undefined;
    cur = cur.parentId === null ? undefined : byId.get(cur.parentId)
  ) {
    const own = settings.labels[cur.id];
    if (own !== undefined) return own;
  }
  return settings.labelsAreBundles;
}

/**
 * The bundle a thread's labels give (V13: a label wins over a built-in
 * bundle): for each of its user labels that acts as a bundle, the topmost
 * bundled label on its path (a mail under Work/Project A folds into Work
 * while Work is bundled); of those, the shallowest, then by name. Null: no
 * bundled label.
 */
export function threadLabelBundle(
  labelIds: readonly string[],
  byId: ReadonlyMap<string, Mailbox>,
  settings: MailBundleSettings,
): string | null {
  let best: { id: string; depth: number; name: string } | null = null;
  for (const id of labelIds) {
    const label = byId.get(id);
    if (!label || label.kind !== "user") continue;
    if (!labelIsBundled(id, byId, settings)) continue;
    // Walk up while the ancestor is bundled too.
    const path: Mailbox[] = [];
    for (
      let cur: Mailbox | undefined = label;
      cur !== undefined;
      cur = cur.parentId === null ? undefined : byId.get(cur.parentId)
    )
      path.push(cur);
    let top = label;
    for (const p of path) {
      if (p.kind === "user" && labelIsBundled(p.id, byId, settings)) top = p;
      else break;
    }
    const depth = path.length - 1 - path.indexOf(top);
    if (
      best === null ||
      depth < best.depth ||
      (depth === best.depth && top.name < best.name)
    )
      best = { id: top.id, depth, name: top.name };
  }
  return best === null ? null : labelBundle(best.id);
}

/**
 * A thread's derived columns from its messages' sorts (design §1.5), its
 * sortable messages (`isSortable`: received, outside Spam and Trash — the
 * ones stage 1 writes a sort for) read newest first:
 *
 * - `sortState`: `sorted` once the newest received message is sorted,
 *   `failed` while the model could not sort it (shown as such, never as
 *   "sorting…" for good), else `sorting` (no sort yet counts as sorting);
 * - `bundle`: a bundled label first, else the newest sorted message's;
 * - `needsYou`: the newest sorted message's, while its `needsUntil` (a
 *   code's expiry) is ahead of `now` — an expired code drops into its
 *   bundle (a re-filing, not Done);
 * - `kind`, `when`, `fact`: the newest sorted message's that has a fact
 *   (the latest delivery step, the latest PR state).
 *
 * A thread with no sortable message (only sent mail, drafts, spam or
 * trash) has none.
 *
 * **Held** messages (new mail inside its hold, design §2) are left out, as
 * if not arrived yet: a reply held in a thread already shown keeps the row
 * as its earlier messages make it (no "sorting…" flicker); a thread whose
 * messages are ALL held (nothing of it was ever a row) is `held` — hidden
 * from every window until one is sorted or its hold runs out. A thread with
 * other messages but no unheld received one (the user wrote first, the
 * reply is held) stays a row, reading "sorting…".
 */
export function threadDerived(
  s: ThreadSummary,
  sorts: ReadonlyMap<string, MailMessageSort>,
  labelBundleOf: (labelIds: readonly string[]) => string | null,
  now: Date,
): SortingDerivedRow {
  const sortable = s.messages.filter(isSortable);
  const received = sortable.filter(
    (m) => sorts.get(m.id as string)?.state !== "held",
  );
  if (received.length === 0) {
    const allHeld =
      sortable.length > 0 && sortable.length === s.messages.length;
    return {
      bundle: null,
      needsYou: null,
      // Held or shown: what it reads is the "sorting…" it turns into.
      sortState: sortable.length === 0 ? null : "sorting",
      kind: null,
      when: null,
      fact: null,
      held: allHeld,
    };
  }
  const newestFirst = [...received].sort(
    (a, b) => b.date.getTime() - a.date.getTime(),
  );
  const newest = sorts.get(newestFirst[0]!.id as string);
  const sortedFirst = newestFirst
    .map((m) => sorts.get(m.id as string))
    .filter((x) => x?.state === "sorted");
  const sorted = sortedFirst[0];
  const withFact = sortedFirst.find((x) => x?.fact != null)?.fact ?? null;
  const until = sorted?.needsUntil ?? null;
  return {
    sortState:
      newest?.state === "sorted"
        ? "sorted"
        : newest?.state === "failed"
          ? "failed"
          : "sorting",
    bundle: labelBundleOf(s.mailboxes) ?? sorted?.bundle ?? null,
    needsYou:
      sorted?.needs == null
        ? null
        : sorted.needs && (until === null || until > now),
    kind: withFact?.kind ?? null,
    when: withFact === null ? null : factWhen(withFact),
    fact: withFact,
    held: false,
  };
}
