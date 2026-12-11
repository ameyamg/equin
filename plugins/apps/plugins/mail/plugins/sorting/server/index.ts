import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import {
  defineMailFoldRule,
  MailEnrichers,
  MailRowDerivers,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import { mailBundlesConfig, mailInboxFoldOf, mailSortingConfig } from "../core";
import { sortingDeriver } from "./internal/deriver";
import { watchSortingSettings } from "./internal/watch";
import {
  hideUpcoming,
  mailUpcomingServed,
  undoHideUpcoming,
} from "./internal/upcoming";
import {
  clearParcel,
  undoClearParcel,
  trustSender,
  undoTrustSender,
  mailParcelsServed,
  mailParcelNamesServed,
  mailSuspiciousDeliveriesServed,
} from "./internal/parcels";
import { mailTripsServed } from "./internal/trips";
import { mailPendingCountServed } from "./internal/pending";
import { mailSortingHoldExpiredJob } from "./internal/hold";
import { resortStaleWarmup } from "./internal/resort";
import { inviteEnricher, mailSortingInvitesJob } from "./internal/invites";
import { implement } from "@plugins/infra/plugins/endpoints/server";
import {
  clearMailParcel,
  undoClearMailParcel,
  hideMailUpcoming,
  undoHideMailUpcoming,
  trustMailSender,
  undoTrustMailSender,
  mailSortCorrectionIdKind,
  moveMailSort,
  resortMailThread,
  undoMailSortMove,
} from "../core";
import { IdKinds } from "@plugins/ids/server";
import {
  mailSortingNeedsUntilJob,
  mailThreadSortServed,
  moveSort,
  undoMove,
} from "./internal/move";
import { resortThread } from "./internal/resort-thread";

export { MailSorting } from "./internal/rules-slot";
export { replayStage1, sortingEnabled } from "./internal/deriver";
export {
  accountAddress,
  batchItems,
  outcomeOf,
  queueForModel,
  type BatchItem,
  type QueuedSort,
  type SortOutcome,
} from "./internal/stage2";
export { MODEL_BATCH_MAX } from "./internal/model-input";
export { giveSorts, type MailGivenSort } from "./internal/given";
export {
  _mailGivenSorts,
  _mailInvites,
  _mailMessageSorts,
  _mailParcelClears,
  _mailUpcomingHides,
  _mailSenderMemo,
  _mailSenderRules,
  _mailSortCorrections,
  _mailTrustedSenders,
} from "./internal/tables";

export default {
  description:
    "Mail v2 sorting, server half: the mail_message_sorts, mail_sender_memo and mail_sender_rules tables (user data, kept in backups and forks), the MailSorting.Rule slot for built-in sender rules (data), and the Mail cache's row deriver — stage 1 on every summary the cache reads (each received message outside Spam and Trash sorted once from the user's rule for its sender, the most specific built-in rule or a settled sender memo; otherwise left sorting for stage 2) and the Bundle / Needs you / Sorting columns of every thread row (a bundled Gmail label first, else the newest sorted message's bundle). And mail.upcoming: the dated things in the sorted mail (a booking, an invitation, a deadline, a bill or renewal with its date, a delivery with its ETA — never an offer), each with its cached message's sender and whether it is Done, soonest first, re-read on every change the Mail cache announces, less the rows the user hid (POST /api/mail/sorting/upcoming/hide and its undo, the mail_upcoming_hides table; apart from Done). And mail.parcels: the parcels in the sorted mail — every delivery mail naming the same order or tracking number (the shop's confirmation, its shipping notice, the carrier's updates) merged into one, its steps, ETA, pickup point and code, what it asks of the user and its timeline; an impostor's delivery mail (its sender not the shop or carrier it claims) joins the parcel it names a number of, never giving it a link, a to-do or a pickup point, and a parcel only such mails make is flagged suspicious (its own Check the sender section); mail.deliveries-suspicious lists who sent each and who it claims to be; a delivered parcel kept 30 days, any other 90, unless cleared — any parcel, delivered or not (POST /api/mail/sorting/parcels/clear, the mail_parcel_clears table); an impostor's mail is confirmed once the user says its sender is genuine (POST /api/mail/sorting/senders/trust, the mail_trusted_senders table). And mail-sorting.thread: one thread's sort as the reader shows it — the message it is sorted by (its bundle, needs-you, who decided, its sender and the user's rule for them) and its newest fact with the links picked from that message. POST /api/mail/sorting/move (Move to another bundle: the thread's newest received message sorted by the user, never overwritten; with Always for this sender, the sender's rule and the sender's mail re-sorted to it locally, no model call; a bundled label taken off first; the correction recorded and the sender's memo started over), answered with its undo, and POST /api/mail/sorting/move/undo. POST /api/mail/sorting/resort (Sort again: every received message of a thread asked of the model afresh, its old sort dropped back to sorting and queued; held mail and a sort given with the mail left alone). A code's expiry re-files its thread out of the Inbox on time (mail-sorting.needs-until, a delayed job; never Done). Calendar invites: a received message's iCalendar attachment (text/calendar or application/ics, from a sender whose DKIM signature is aligned with its From, outside Spam and Trash, ≤ 64 KB) is read by the mail-sorting.invites job once its thread is read in full, and its event — start, end, zone, title, place, organizer — is the message's fact instead of the model's guess (a booking stays a booking); a later SEQUENCE of the same UID moves it to the newer message and a cancellation clears it. Shown in Mail only (the card, Upcoming): never written to a calendar. All behind Settings → Config → mail-sorting (off), with the mail-bundles setting for which labels act as bundles.",
  contributions: [
    IdKinds.Kind({ kind: mailSortCorrectionIdKind }),
    ConfigV2.Register({ descriptor: mailSortingConfig }),
    ConfigV2.Register({ descriptor: mailBundlesConfig }),
    MailRowDerivers.Deriver(sortingDeriver),
    MailEnrichers.Enricher(inviteEnricher),
    // The Inbox's fold: the bundle a thread folds under, or its own row.
    MailRowDerivers.Fold(
      defineMailFoldRule({
        id: "sorting",
        label: "Inbox bundles",
        foldOf: mailInboxFoldOf,
      }),
    ),
    ...mailUpcomingServed.declare,
    ...mailParcelsServed.declare,
    ...mailParcelNamesServed.declare,
    ...mailSuspiciousDeliveriesServed.declare,
    ...mailTripsServed.declare,
    ...mailThreadSortServed.declare,
    ...mailPendingCountServed.declare,
  ],
  httpRoutes: {
    [moveMailSort.route]: implement(moveMailSort, async ({ body }) => ({
      undo: await moveSort(body),
    })),
    [undoMailSortMove.route]: implement(undoMailSortMove, async ({ body }) => {
      await undoMove(body);
    }),
    [resortMailThread.route]: implement(resortMailThread, async ({ body }) => ({
      queued: await resortThread(body.threadId),
    })),
    [clearMailParcel.route]: implement(clearMailParcel, async ({ body }) => ({
      undo: await clearParcel(body.parcelId),
    })),
    [undoClearMailParcel.route]: implement(
      undoClearMailParcel,
      async ({ body }) => {
        await undoClearParcel(body);
      },
    ),
    [hideMailUpcoming.route]: implement(hideMailUpcoming, async ({ body }) => ({
      undo: await hideUpcoming(body.id),
    })),
    [undoHideMailUpcoming.route]: implement(
      undoHideMailUpcoming,
      async ({ body }) => {
        await undoHideUpcoming(body);
      },
    ),
    [trustMailSender.route]: implement(trustMailSender, async ({ body }) => ({
      undo: await trustSender(body.messageId),
    })),
    [undoTrustMailSender.route]: implement(
      undoTrustMailSender,
      async ({ body }) => {
        await undoTrustSender(body);
      },
    ),
  },
  register: [
    mailSortingInvitesJob,
    mailSortingHoldExpiredJob,
    resortStaleWarmup,
    mailSortingNeedsUntilJob,
  ],
  onReady: watchSortingSettings,
} satisfies ServerPluginDefinition;
