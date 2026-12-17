import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  MailBundle,
  MailReaderNotes,
  MailSources,
} from "@plugins/apps/plugins/mail/plugins/threads/web";
import { MAIL_TRIPS_SOURCE } from "@plugins/apps/plugins/mail/plugins/threads/core";
import { TripsSource } from "./components/trips-source";
import {
  TripBundleBody,
  TripBundleLeading,
  TripBundleRow,
} from "./components/trip-bundle";
import { TripNote } from "./components/trip-note";

export default {
  description:
    "Mail's Trips, browser half: a source of the Mail surface (MailSources) over mail.trips — one card per trip, read out of the travel reservation mails whose dates and places chain together plus the mail people sent about it, in Now and Upcoming, soonest first (the view's locked rule leaves out trips that ended). A card is the prototype's: the trip's tile (its kind of travel on its colour), its name over its dates and nights, on the right how far off it is and under it the latest change to one of its reservations; opened, the itinerary day by day — each reservation's time (the old one struck out when it moved), glyph, title and line (its number, when it lands, where), the amber 'Moved by 45 min · TAP told you today', its mail's ticket and its booking reference (copying itself), a press opening its mail — then 'Mail N' over every thread of the trip, wherever it is filed but spam and trash: the thread list's own rows (data-view list members over mail.threads where trip = the trip), selectable with the thread list's bottom bar, stepped through with j / k, opening in the reader (the trip of the thread open there opens with it). In the Inbox a trip's bundle row is drawn the same way (MailBundle for the trip kind: its card, its tile, the itinerary above the Inbox threads it holds), and an open mail of a trip says which trip it belongs to, with Whole trip › opening Trips on it (MailReaderNotes). Listed by Mail's Trips view, after Deliveries, while Mail sorting is on.",
  contributions: [
    MailSources({
      id: MAIL_TRIPS_SOURCE,
      title: "Trips",
      icon: symbol("flight"),
      views: ["list"],
      component: TripsSource,
    }),
    MailBundle({
      match: "trip",
      component: TripBundleRow,
      Leading: TripBundleLeading,
      Body: TripBundleBody,
    }),
    MailReaderNotes({ id: "trip", component: TripNote }),
  ],
} satisfies PluginDefinition;
