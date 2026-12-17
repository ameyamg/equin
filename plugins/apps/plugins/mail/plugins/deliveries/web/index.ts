import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  MailBundle,
  MailSources,
} from "@plugins/apps/plugins/mail/plugins/threads/web";
import { MAIL_DELIVERIES_SOURCE } from "@plugins/apps/plugins/mail/plugins/threads/core";
import { MailFactCard } from "@plugins/apps/plugins/mail/plugins/facts/web";
import { DeliveriesSource } from "./components/deliveries-source";
import { CardTimeline } from "./components/card-timeline";
import { ParcelDoneAction } from "./components/done-action";
import { DeliveriesItemActions } from "./slots";
import {
  ParcelBundleActions,
  ParcelBundleBody,
  ParcelBundleLeading,
  ParcelBundleRow,
} from "./components/parcel-bundle";

export default {
  description:
    "Mail's Deliveries, browser half: a source of the Mail surface (MailSources) over mail.parcels — one row per parcel, merged from every mail naming its order or tracking number (never by subject), in two sections — In progress, then Done — each newest news first. Done (a row action, on hover, any parcel, delivered or not) moves a parcel to Done for good (its later mails keep it there), with Undo; Not done moves it back. A row is the prototype's: a date tile (or a glyph when late, delivered or undated), the item over shop · carrier · N mails, a four-step bar with the current step pulsing over where it is, and on the right what is next and by when; opened, the row opens onto its pickup and to-do (ParcelBody: each sender Mail could not confirm with Sender is genuine, where to pick it up (with Directions), its pickup code and its tracking number (each copying itself on a click, Track linking to the carrier's site) and its note; on the right the one thing it waits on — choose a slot, pay, confirm receipt) and then its threads — the thread list's own rows (data-view list members over mail.threads where parcel = the parcel, never spam or trash), each with the step it told in a column after the sender: selectable with the thread list's bottom bar, stepped through with j / k, opening in the reader (the parcel of the thread open there opens with it). In the Inbox a parcel's bundle row is drawn the same way (MailBundle for the parcel kind: its row, tile, the same body above its threads, and Done / Not done before the bundle's own actions). A delivery mail from a suspicious sender (the model finds its address is not the claimed shop's or carrier's own) joins the parcel it names a number of like any mail, giving it no link, to-do or pickup point; a parcel only such mails make wears a warning glyph; the mail's reader card says why too. And the reader's delivery card gains the parcel's whole timeline (MailFactCard.Extra), this mail marked, with All deliveries →. Listed by Mail's Deliveries view, after Upcoming, while Mail sorting is on.",
  contributions: [
    MailSources({
      id: MAIL_DELIVERIES_SOURCE,
      title: "Deliveries",
      icon: symbol("local-shipping"),
      views: ["list"],
      component: DeliveriesSource,
    }),
    MailFactCard.Extra({ match: "delivery", component: CardTimeline }),
    DeliveriesItemActions({ id: "done", component: ParcelDoneAction }),
    MailBundle({
      match: "parcel",
      component: ParcelBundleRow,
      Leading: ParcelBundleLeading,
      Body: ParcelBundleBody,
      Actions: ParcelBundleActions,
    }),
  ],
  slots: {
    "item-actions": DeliveriesItemActions,
  },
} satisfies PluginDefinition;
