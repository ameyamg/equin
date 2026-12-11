import type { MailDerivedRow } from "@plugins/apps/plugins/mail/plugins/cache/core";
import { bundleFolds, labelOfBundle } from "./bundles";

/**
 * The Inbox's fold rule (Mail v2 design §3, the user's prototype
 * `proto-1795656296-rtsmk5`): the bundle a thread folds under in the Inbox,
 * or null when it keeps a row of its own there — it needs you, the user
 * pinned it (`mail/pins`), it is still being sorted or could not be, or its
 * bundle does not fold (Direct: a person's own mail). A locked thread stays
 * in its bundle: Lock only turns its Done off (a bundle's Done all leaves it
 * there), only Pin takes a thread out of its bundle. A
 * bundled label folds like a built-in bundle (the thread's `bundle`). A
 * thread whose mail belongs to a delivery parcel folds under the parcel
 * (`p:<id>`, `parcel`) instead of its built-in bundle (Purchases, mostly):
 * each parcel is a bundle of its own, there as long as any of its mail is
 * in the Inbox — a Clear or the parcel's age in Deliveries changes nothing
 * here (the user's call, 2026-12-10). A thread whose mail belongs to a trip
 * (`t:<id>`, `trip`: its bookings and the mail about it) folds under the
 * trip first, a parcel's too — but a person's own mail (Direct) keeps its
 * own row and shows inside the trip only (research/2026-12-11-apps-mail-trips.md).
 * A bundled label still wins: it is the user's own filing. The cache composes it as the `fold` column after every deriver, so a bundle
 * row's count, its members and its Done all read one rule.
 */
export function mailInboxFoldOf(
  row: Pick<
    MailDerivedRow,
    "bundle" | "needsYou" | "sortState" | "pinned" | "parcel" | "trip"
  >,
): string | null {
  if (row.bundle === null) return null;
  if (row.needsYou === true || row.pinned === true) return null;
  if (row.sortState === "sorting" || row.sortState === "failed") return null;
  const label = labelOfBundle(row.bundle) !== null;
  if (row.trip !== null && !label && bundleFolds(row.bundle)) return row.trip;
  if (row.parcel !== null && !label) return row.parcel;
  return bundleFolds(row.bundle) ? row.bundle : null;
}
