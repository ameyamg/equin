import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { MailSources } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { MAIL_DELIVERIES_SOURCE } from "@plugins/apps/plugins/mail/plugins/threads/core";
import { MailFactCard } from "@plugins/apps/plugins/mail/plugins/facts/web";
import { DeliveriesSource } from "./components/deliveries-source";
import { CardTimeline } from "./components/card-timeline";

export default {
  description:
    "Mail's Deliveries, browser half: a source of the Mail surface (MailSources) over mail.parcels — one row per parcel, merged from every mail naming its order or tracking number (never by subject), grouped by what it needs from the user (Needs you: a pickup with its code, a slot to choose, a receipt to confirm; Today; On the way, by ETA; Running late: its ETA passed with no news; Check the sender; Delivered, faded); any parcel opened offers Clear. A row is the prototype's: a date tile (or a glyph when late, delivered or undated), the item over shop · carrier · N mails, a four-step bar with the current step pulsing over where it is, and on the right what is next and by when; it opens in place onto its pickup place and code, its action, Track on the carrier's site with the tracking number, its note and its timeline — every line opening its mail in the reader, the steps to come as hollow dots. A delivery mail from a suspicious sender (the model finds its address is not the claimed shop's or carrier's own) joins the parcel it names a number of like any mail, giving it no link, to-do or pickup point; a parcel only such mails make is its own section, Check the sender (a warning glyph). An open parcel says, per sender Mail could not confirm, why, with Sender is genuine (the sender trusted, with Undo), and the mail's reader card says it too. And the reader's delivery card gains the parcel's whole timeline (MailFactCard.Extra), this mail marked, with All deliveries →. Listed by Mail's Deliveries view, after Upcoming, while Mail sorting is on.",
  contributions: [
    MailSources({
      id: MAIL_DELIVERIES_SOURCE,
      title: "Deliveries",
      icon: symbol("local-shipping"),
      views: ["list"],
      component: DeliveriesSource,
    }),
    MailFactCard.Extra({ match: "delivery", component: CardTimeline }),
  ],
} satisfies PluginDefinition;
