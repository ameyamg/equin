import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";

// The built-in bundles (Mail v2 design, "Decided": per-feature picks of
// Dec 1, split and extended by the user's hand check of Dec 1, V18): every
// received message has exactly one. All fold into one Inbox row each
// except Direct, which is "no bundle": a person's own mail stays its own
// row. A Gmail user label acting as a bundle is one too (`l:<labelId>`,
// `labelBundle`). Adding one here adds it to the model's list, the sorting
// check's choices and the thread list's Bundle field: no other code names
// the set.

export const MAIL_BUNDLE_IDS = [
  "direct",
  "code",
  "going-out",
  "reading",
  "promotional",
  "purchases",
  "money",
  "account",
  "social",
  "updates",
  "other",
] as const;
export type MailBundleId = (typeof MAIL_BUNDLE_IDS)[number];
// A bundle's id is stable: a sort, a sender memo and a move name it for
// good. Adding a bundle (or rewording the prompt) re-sorts nothing — it
// applies to the mail sorted from then on. Only a sort whose bundle is gone
// from this list is re-done (`resortStale`); a memo naming one is not read.

export type MailBundle = {
  id: MailBundleId;
  label: string;
  /** One line for the model's bundle list (stage 2) and the bundle's tooltip. */
  description: string;
  icon: IconRef;
  /**
   * Whether its mail folds into the bundle's one Inbox row. False for
   * Direct only: "no bundle", each message its own row whether or not it
   * needs the user.
   */
  folds: boolean;
};

export const MAIL_BUNDLES: readonly MailBundle[] = [
  {
    id: "direct",
    label: "Direct",
    description:
      "No bundle: mail a real person wrote to the user themselves (a friend, family, a colleague, someone contacting them, also through a website's contact form). Stays its own Inbox row.",
    icon: symbol("person"),
    folds: false,
  },
  {
    id: "code",
    label: "Code",
    description:
      "Code hosting and packages: pull requests, issues, CI, releases, package publishes.",
    icon: symbol("code"),
    folds: true,
  },
  {
    id: "going-out",
    label: "Going out",
    description:
      "Outings in person: shows, exhibitions, visits, classes, activities, bars and restaurants, ticketing and social events, including promotions, programmes, offers and reminders presenting specific outings, whoever sends them.",
    icon: symbol("celebration"),
    folds: true,
  },
  {
    id: "reading",
    label: "Reading",
    description:
      "Newsletters and news to read for their own content: articles, analysis, essays, digests.",
    icon: symbol("article"),
    folds: true,
  },
  {
    id: "promotional",
    label: "Promotional",
    description:
      "Marketing and ads: a brand or organisation selling, promoting a sale, a trip or a product, or asking for donations or sign-ups, even when written as a story. A promotion presenting specific outings is Going out; a generic one from a venue or an outings app (a gift card, a membership) is Promotional.",
    icon: symbol("campaign"),
    folds: true,
  },
  {
    id: "purchases",
    label: "Purchases",
    description: "Orders, receipts, deliveries, rentals and trips paid for.",
    icon: symbol("shopping-bag"),
    folds: true,
  },
  {
    id: "money",
    label: "Money",
    description:
      "Bank, brokerage, budgeting, insurance and health accounts: statements and summaries.",
    icon: symbol("account-balance"),
    folds: true,
  },
  {
    id: "account",
    label: "Account & security",
    description:
      "Account notices: sign-ins, security, subscriptions renewing, terms and privacy updates.",
    icon: symbol("shield"),
    folds: true,
  },
  {
    id: "social",
    label: "Social",
    description: "Social networks and communities: notifications and digests.",
    icon: symbol("group"),
    folds: true,
  },
  {
    id: "updates",
    label: "Updates",
    description:
      "Automated notices from a tool or service the user uses, about their own use of it, selling nothing: reminders, invitations and confirmations sent by a calendar or booking tool, reports, product changes.",
    icon: symbol("notifications"),
    folds: true,
  },
  {
    id: "other",
    label: "Other",
    description:
      "Fits no bundle above. A sign the bundles miss a kind of mail: reviewed to refine them.",
    icon: symbol("help"),
    folds: true,
  },
];

const BY_ID = new Map(MAIL_BUNDLES.map((b) => [b.id, b]));

/**
 * Whether a thread's bundle value folds it away into a bundle's one Inbox
 * row: a built-in bundle's `folds`, a bundled label always. Mail that is
 * not folded stays its own row (Direct).
 */
export function bundleFolds(bundle: string): boolean {
  return labelOfBundle(bundle) !== null
    ? true
    : (BY_ID.get(bundle as MailBundleId)?.folds ?? true);
}

const LABEL_PREFIX = "l:";

/** The bundle a bundled Gmail label gives: `l:<labelId>`. */
export function labelBundle(labelId: string): string {
  return `${LABEL_PREFIX}${labelId}`;
}

/** The label a bundle value names, or null for a built-in bundle. */
export function labelOfBundle(bundle: string): string | null {
  return bundle.startsWith(LABEL_PREFIX)
    ? bundle.slice(LABEL_PREFIX.length)
    : null;
}
