import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { MailSources } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { MAIL_DELIVERIES_SOURCE } from "@plugins/apps/plugins/mail/plugins/threads/core";
import { MailFactCard } from "@plugins/apps/plugins/mail/plugins/facts/web";
import { DeliveriesSource } from "./components/deliveries-source";
import { CardTimeline } from "./components/card-timeline";
import { HideParcelAction } from "./components/hide-action";
import { DeliveriesItemActions } from "./slots";

export default {
  description:
    "Mail's Deliveries, browser half: a source of the Mail surface (MailSources) over mail.parcels — one row per parcel, merged from every mail naming its order or tracking number (never by subject), grouped by what it needs from the user (Needs you: a pickup with its code, a slot to choose, a receipt to confirm; Today; On the way, by ETA; Running late: its ETA passed with no news; Check the sender; Delivered, faded). Hide (a row action, on hover, any parcel, delivered or not) takes a parcel off Deliveries for good, with Undo. A row is the prototype's: a date tile (or a glyph when late, delivered or undated), the item over shop · carrier · N mails, a four-step bar with the current step pulsing over where it is, and on the right what is next and by when; opened, the row itself grows: under the item, each sender Mail could not confirm with Sender is genuine, where to pick it up (with Directions), its pickup code and its tracking number (each copying itself on a click, Track linking to the carrier's site) and its note; under the due date the one thing it waits on (choose a slot, pay, confirm receipt); under the row its mails, each the row an open bundle shows with the step it told in a column after the sender, opening in the reader. A delivery mail from a suspicious sender (the model finds its address is not the claimed shop's or carrier's own) joins the parcel it names a number of like any mail, giving it no link, to-do or pickup point; a parcel only such mails make is its own section, Check the sender (a warning glyph); the mail's reader card says why too. And the reader's delivery card gains the parcel's whole timeline (MailFactCard.Extra), this mail marked, with All deliveries →. Listed by Mail's Deliveries view, after Upcoming, while Mail sorting is on.",
  contributions: [
    MailSources({
      id: MAIL_DELIVERIES_SOURCE,
      title: "Deliveries",
      icon: symbol("local-shipping"),
      views: ["list"],
      component: DeliveriesSource,
    }),
    MailFactCard.Extra({ match: "delivery", component: CardTimeline }),
    DeliveriesItemActions({ id: "hide", component: HideParcelAction }),
  ],
  slots: {
    "item-actions": DeliveriesItemActions,
  },
} satisfies PluginDefinition;
