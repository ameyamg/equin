import type {
  DataViewLockedView,
  FilterGroup,
  FilterNode,
  FilterRule,
  FoldByRule,
} from "@plugins/primitives/plugins/data-view/core";
import {
  MAIL_BUNDLES,
  type MailBundleId,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import {
  roleMailboxId,
  type Mailbox,
  type MailboxId,
  type MailboxRole,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  mailboxViewIds,
  mailInboxView,
  mailThreads,
} from "@plugins/apps/plugins/mail/plugins/cache/core";
import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";

/**
 * The name of the action that takes a thread out of the Inbox — and so of
 * the view of what it took out. "Done" until the user picks between Done and
 * Archive; spelled here only.
 */
export const DONE_LABEL = "Done";

/** The mailboxes field's id: the collection column every view filters. */
const MAILBOXES = "mailboxes";

/** Every built-in view groups by received day ("Today", "Yesterday", …). */
const BY_DAY = { fieldId: "date", groupingId: "smart" } as const;

function rule(
  id: string,
  operatorId: "contains-any-of" | "lacks-nested",
  value: readonly MailboxId[],
): FilterRule {
  return {
    kind: "rule",
    id,
    fieldId: MAILBOXES,
    operatorId,
    value: [...value],
  };
}

/**
 * The view's base rule leaving spam and trash out: LOCKED (`FilterRule.locked`)
 * — carried into every view saved from this one, shown in its Filter panel,
 * never removable, never a chip.
 */
function notBin(id: string): FilterRule {
  return { ...rule(id, "lacks-nested", BIN), locked: true };
}

function group(id: string, children: FilterNode[]): FilterGroup {
  return { kind: "group", id, conjunction: "and", children };
}

/**
 * The Inbox's mailboxes: the operand of the cache's ONE Inbox window
 * (`mailInboxView`, which the app's boot preload reads). The Inbox view is
 * that rule alone — nothing ANDed in (the inbox never holds spam or trash),
 * the collection's default order and limit, no search — so its first page IS
 * the preloaded tuple.
 */
export const MAIL_INBOX_MAILBOXES: readonly MailboxId[] =
  mailInboxView.where.operand;

/**
 * Spam and trash: the provider's query matches them like any mail (the
 * contract is over every message), so every view outside those two leaves
 * them out in its own filter.
 */
const BIN: readonly MailboxId[] = [
  roleMailboxId("spam"),
  roleMailboxId("trash"),
];

/** Which mailbox count a built-in view shows beside its name in the sidebar. */
export type MailViewCount = { mailbox: MailboxId; of: "unread" | "total" };

/** A built-in view: a locked DataView view, plus its sidebar count. */
export interface MailBuiltInView extends DataViewLockedView {
  count: MailViewCount | null;
}

function builtIn(
  id: string,
  name: string,
  icon: IconRef,
  filter: FilterGroup,
  count: MailViewCount | null,
): MailBuiltInView {
  return {
    id,
    name,
    icon,
    view: { type: "list", filter, groupBy: BY_DAY },
    count,
  };
}

function roleView(
  role: MailboxRole,
  name: string,
  icon: IconRef,
  count: MailViewCount["of"] | null,
  opts?: { keepBin: boolean },
): MailBuiltInView {
  const mailbox = roleMailboxId(role);
  const rules = [rule(`${role}-in`, "contains-any-of", [mailbox])];
  if (opts?.keepBin !== true) {
    rules.push(notBin(`${role}-not-bin`));
  }
  return builtIn(
    role,
    name,
    icon,
    group(`${role}-root`, rules),
    count === null ? null : { mailbox, of: count },
  );
}

/**
 * The Inbox's fold while Mail sorting is on (Mail v2 design §3, the user's
 * prototype `proto-1795656296-rtsmk5`): ONE row per bundle, at its newest
 * mail's place, standing for the WHOLE bundle — every thread of it Mail has
 * processed, however far the list has paged. The cache folds (a headed fold,
 * DataView's `FoldByHeadRule`): it answers the threads with no `fold` (mail
 * that needs you, is pinned or locked, still sorting or not sortable,
 * Direct — Mail sorting's `mailInboxFoldOf`) plus each bundle's head
 * (`foldHead`), whose `foldSummary` says what the bundle holds. A mail is
 * in the Inbox OR its bundle, never both. Opened, a bundle reads its own
 * threads (`fold = <bundle>`).
 */
export const MAIL_INBOX_FOLD: FoldByRule = { by: "fold", head: "foldHead" };

/** The Inbox view: {@link MAIL_INBOX_MAILBOXES}, and nothing else. */
export const MAIL_INBOX_VIEW: MailBuiltInView = builtIn(
  "inbox",
  "Inbox",
  symbol("inbox"),
  group("inbox-root", [
    rule("inbox-in", "contains-any-of", MAIL_INBOX_MAILBOXES),
  ]),
  { mailbox: roleMailboxId("inbox"), of: "unread" },
);

/**
 * The built-in views, in sidebar order: Inbox, Sent, Drafts, Done, Spam,
 * Trash. Locked (copy-only): editing one is a working copy saved as a NEW
 * view. Done is the mail taken out of the Inbox — received mail in no role
 * mailbox but the ones a thread may also sit in.
 */
export const MAIL_BUILT_IN_VIEWS: readonly MailBuiltInView[] = [
  MAIL_INBOX_VIEW,
  roleView("sent", "Sent", symbol("send"), null),
  roleView("drafts", "Drafts", symbol("draft"), "total"),
  builtIn(
    "done",
    DONE_LABEL,
    symbol("check"),
    group("done-root", [
      rule("done-out", "lacks-nested", [
        roleMailboxId("inbox"),
        roleMailboxId("sent"),
        roleMailboxId("drafts"),
      ]),
      notBin("done-not-bin"),
    ]),
    null,
  ),
  roleView("spam", "Spam", symbol("report"), "total", { keepBin: true }),
  roleView("trash", "Trash", symbol("delete"), null, { keepBin: true }),
];

/** The Mail surface's sources: the threads (every view naming none — a live
 *  source, so its id is its collection's key), Upcoming and Deliveries. */
export const MAIL_THREADS_SOURCE = mailThreads.key;
export const MAIL_UPCOMING_SOURCE = "upcoming";
export const MAIL_DELIVERIES_SOURCE = "deliveries";
export const MAIL_TRIPS_SOURCE = "trips";

/**
 * Upcoming (Mail v2 design §4): the dated things in the sorted mail, soonest
 * first, grouped by how near they are (the date field's Smart grouping:
 * Today, Tomorrow, Later this week, Next week, …) — a view of the
 * `upcoming` source, listed under the Inbox while Mail sorting is on. Its
 * rule "on or after Today" is the view's base (locked): the source holds a
 * day of the past, the view shows today on, re-read at midnight.
 */
export const MAIL_UPCOMING_VIEW: MailBuiltInView = {
  id: "upcoming",
  name: "Upcoming",
  icon: symbol("event"),
  source: MAIL_UPCOMING_SOURCE,
  view: {
    type: "list",
    filter: group("upcoming-root", [
      {
        kind: "rule",
        id: "upcoming-from-today",
        fieldId: "when",
        operatorId: "is-on-or-after",
        value: { kind: "relative", unit: "day", amount: 0 },
        locked: true,
      },
    ]),
    groupBy: { fieldId: "when", groupingId: "smart" },
    sort: [{ fieldId: "when", direction: "asc" }],
  },
  count: null,
};

/**
 * Deliveries (prototype proto-1795656296-rtsmk5, `parcelsView`): one row per
 * parcel, merged from every mail naming its order or tracking number — a view
 * of the `deliveries` source, listed under Upcoming while Mail sorting is on.
 * Grouped by `progress` (In progress, then Done — Done only by the user's
 * word, the row's Done action), each section newest news first (`lastAt`),
 * so a parcel that just moved comes to the top.
 */
export const MAIL_DELIVERIES_VIEW: MailBuiltInView = {
  id: "deliveries",
  name: "Deliveries",
  icon: symbol("local-shipping"),
  source: MAIL_DELIVERIES_SOURCE,
  view: {
    type: "list",
    groupBy: { fieldId: "progress", groupingId: "value" },
    sort: [{ fieldId: "lastAt", direction: "desc" }],
  },
  count: null,
};

/**
 * Trips (prototype proto-1795656296-rtsmk5, `tripsView`): one card per trip,
 * read out of its reservations' mails — a view of the `trips` source, listed
 * under Deliveries while Mail sorting is on. Its rule "ends on or after
 * Today" is the view's base (locked): the source serves every trip (the
 * Inbox names its trip rows from it), the view shows those not over, re-read
 * at midnight. Grouped by `state` (Now, Upcoming — decided in the browser
 * against its clock), soonest first.
 */
export const MAIL_TRIPS_VIEW: MailBuiltInView = {
  id: "trips",
  name: "Trips",
  icon: symbol("flight"),
  source: MAIL_TRIPS_SOURCE,
  view: {
    type: "list",
    filter: group("trips-root", [
      {
        kind: "rule",
        id: "trips-not-over",
        fieldId: "endsAt",
        operatorId: "is-on-or-after",
        value: { kind: "relative", unit: "day", amount: 0 },
        locked: true,
      },
    ]),
    groupBy: { fieldId: "state", groupingId: "value" },
    sort: [{ fieldId: "startsAt", direction: "asc" }],
  },
  count: null,
};

/**
 * Pending: every thread still in the sort queue — still being sorted
 * ("sorting…": waiting on the hold, the full read or the model) or that
 * could not be ("Could not sort") — wherever it is, never Spam or Trash
 * (the user's call, 2026-12-03: the queue, not the Inbox's part of it).
 * Listed under Upcoming while Mail sorting is on. Its filter is sorting's
 * `MAIL_PENDING_WHERE`: the cache answers it from sorting's candidates, the
 * read its sidebar count is, so the two always agree.
 */
export const MAIL_PENDING_VIEW: MailBuiltInView = builtIn(
  "pending",
  "Pending",
  symbol("hourglass-empty"),
  group("pending-root", [
    notBin("pending-not-bin"),
    {
      kind: "group",
      id: "pending-unsorted",
      conjunction: "or",
      children: (["sorting", "failed"] as const).map((state): FilterRule => ({
        kind: "rule",
        id: `pending-${state}`,
        fieldId: "sortState",
        operatorId: "is",
        value: state,
        locked: true,
      })),
    },
  ]),
  null,
);

/** The Inbox while Mail sorting is on: the same window, folded into bundles. */
export const MAIL_INBOX_VIEW_SORTED: MailBuiltInView = {
  ...MAIL_INBOX_VIEW,
  view: { ...MAIL_INBOX_VIEW.view, fold: MAIL_INBOX_FOLD },
};

/** The view id of a built-in bundle's view: `bundle-<id>`. */
export function bundleViewId(bundle: MailBundleId): string {
  return `bundle-${bundle}`;
}

/** The built-in bundle a view id names, or `null` for any other view. */
export function bundleOfView(viewId: string): MailBundleId | null {
  if (!viewId.startsWith("bundle-")) return null;
  const id = viewId.slice("bundle-".length);
  return MAIL_BUNDLES.some((b) => b.id === id) ? (id as MailBundleId) : null;
}

/**
 * One built-in bundle's view (the sidebar's Bundles; a bundle row's "Open as
 * a view"): ALL the mail in that bundle, Done included (the user's call,
 * 2026-12-09), never spam or trash. The provider part is the bin rule alone,
 * so the cache answers it from sorting's candidates (the threads with a
 * message sorted into the bundle), never a listing of the mailbox — as
 * Pending. Direct folds nothing, so it has none. Other is listed too: what no
 * bundle fits, to review.
 */
function bundleView(b: (typeof MAIL_BUNDLES)[number]): MailBuiltInView {
  return builtIn(
    bundleViewId(b.id),
    b.label,
    b.icon,
    group(`${b.id}-root`, [
      notBin(`${b.id}-not-bin`),
      {
        kind: "rule",
        id: `${b.id}-bundle`,
        fieldId: "bundle",
        operatorId: "is",
        value: b.id,
        locked: true,
      },
    ]),
    null,
  );
}

/** The built-in bundles' views, in the bundles' order (Direct has none). */
export const MAIL_BUNDLE_VIEWS: readonly MailBuiltInView[] =
  MAIL_BUNDLES.filter((b) => b.folds).map(bundleView);

/**
 * The built-ins the sidebar folds under More until asked for (Gmail's "More"):
 * Pending (hidden by default: the user's call — its mail keeps its own
 * "sorting…" row in the Inbox anyway), Spam and Trash — shown while one of
 * them is the active view.
 */
export const MAIL_TUCKED_VIEWS: ReadonlySet<string> = new Set([
  MAIL_PENDING_VIEW.id,
  "spam",
  "trash",
]);

/** The view id of a label's view: `label-<mailbox id>`. */
export function labelViewId(id: MailboxId): string {
  // A view id is part of the pane address, where `~` starts a working copy.
  if (id.includes("~")) {
    throw new Error(
      `mail: a mailbox id with "~" cannot name a view (${JSON.stringify(id)})`,
    );
  }
  return `label-${id}`;
}

/** The label a view id names, or `null` for any other view. */
export function labelOfView(viewId: string): MailboxId | null {
  return viewId.startsWith("label-")
    ? (viewId.slice("label-".length) as MailboxId)
    : null;
}

/**
 * One label's view: its threads (with its sub-labels' — `mailboxViewIds`,
 * the one place that choice is made), never spam or trash. Named by the
 * label's own name (a nested label's last segment); coloured by its colour or
 * its nearest coloured ancestor's.
 */
export function labelView(
  label: Mailbox,
  mailboxes: readonly Mailbox[],
): DataViewLockedView {
  const color = labelColor(label, mailboxes);
  return {
    id: labelViewId(label.id),
    name: label.name,
    ...(color !== null ? { color } : {}),
    view: {
      type: "list",
      groupBy: BY_DAY,
      filter: group(`${label.id}-root`, [
        rule(
          `${label.id}-in`,
          "contains-any-of",
          mailboxViewIds(label.id, mailboxes),
        ),
        notBin(`${label.id}-not-bin`),
      ]),
    },
  };
}

/** A label's colour: its own, else its nearest coloured ancestor's. */
export function labelColor(
  label: Mailbox,
  mailboxes: readonly Mailbox[],
): string | null {
  const byId = new Map(mailboxes.map((m) => [m.id, m]));
  const seen = new Set<MailboxId>();
  let at: Mailbox | undefined = label;
  while (at !== undefined && !seen.has(at.id)) {
    seen.add(at.id);
    if (at.color !== null) return at.color.background;
    at = at.parentId === null ? undefined : byId.get(at.parentId);
  }
  return null;
}
