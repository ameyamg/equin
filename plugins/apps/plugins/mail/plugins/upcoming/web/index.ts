import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { MailSources } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { MAIL_UPCOMING_SOURCE } from "@plugins/apps/plugins/mail/plugins/threads/core";
import { UpcomingSource } from "./components/upcoming-source";
import { HideUpcomingAction } from "./components/hide-action";
import { UpcomingItemActions } from "./slots";

export default {
  description:
    "Mail's Upcoming, browser half: a source of the Mail surface (MailSources) over mail.upcoming — the dated things in the sorted mail (bookings, invitations, deadlines, bills and renewals with their date, deliveries with an ETA; never offers), filtered, grouped and sorted in memory by the date in the mail. Each row is the prototype's agenda row: a date tile (weekday, or month past two weeks, over the day; today in the accent), the title (bold while unread), under it the time, place and, for a booking, who it is with; on the right only what is to do (a balance due, a bill to pay, a deadline, a parcel's steps) and Done once its mail is out of the Inbox. Hide (a row action, apart from Done) takes a row off Upcoming for good, with Undo. A row opens its thread in the reader. Listed by Mail's Upcoming view, under the Inbox while Mail sorting is on.",
  contributions: [
    MailSources({
      id: MAIL_UPCOMING_SOURCE,
      title: "Upcoming",
      icon: symbol("event"),
      views: ["list", "table"],
      component: UpcomingSource,
    }),
    UpcomingItemActions({ id: "hide", component: HideUpcomingAction }),
  ],
  slots: {
    "item-actions": UpcomingItemActions,
  },
} satisfies PluginDefinition;
