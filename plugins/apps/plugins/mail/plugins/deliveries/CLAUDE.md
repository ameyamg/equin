# mail/deliveries

Mail's Deliveries view: one row per **parcel**, merged from every mail
naming its order or tracking number.

## Where things live

- **The data** is `mail/sorting`'s: `mail.parcels` (core
  `internal/parcels.ts`: `groupParcels`, `parcelState`, the collection) and
  `mail.deliveries-suspicious`, served by `sorting/server/internal/parcels.ts`.
  They sit in sorting, not here, because `mail/threads` counts the parcels in
  progress beside the view in the sidebar, and this plugin imports
  `threads/web` (a `deliveries/core` read by threads would be a cycle).
- **The view** is `MAIL_DELIVERIES_VIEW` (threads core): a locked built-in
  view after Upcoming, its source this plugin's `DeliveriesSource`.
- **This plugin** draws: the source (rows, detail, timeline) and the reader card's timeline (`MailFactCard.Extra` for the
  `delivery` kind).

## Parcels (`groupParcels`)

- A delivery mail's keys are its tracking (`t:`) and order (`o:`) numbers,
  normalized to upper-case letters and digits, four or more. Mails sharing
  any key are one parcel (union-find). A mail with no key is a parcel of its
  own. **Never by subject**.
- Fields merge oldest first: the item and shop from the first mail that
  says, the carrier, tracking, ETA and pickup code from the newest; the step
  is the furthest reached; relay (a pickup point) when any mail names one.
- A mail the model marked `impostor` (it claims a shop or carrier its
  sender's domain is not) is **suspicious**, and still a parcel's mail like
  any other (the user's call, 2026-12-09: it was a footnote list under the
  view, drawn unlike every row; and naming a number a parcel already has is
  a good sign it is genuine). It joins the parcel it shares a number with,
  but tells only where the parcel is (step, ETA, status; its item and shop
  only when no confirmed mail names them), never what to
  do: no link, to-do or pickup point comes from it — a fake carrier's fee or
  link is the scam. A parcel only suspicious mails make is flagged
  (`detail.suspicious`) and sits in **Check the sender**. Open, a parcel
  says, per sender Mail could not confirm, why, with **Sender is genuine**
  (`components/suspicious.tsx`, from `mail.deliveries-suspicious`: who sent
  each and who it claims to be); the mail's reader card says it too, above
  the timeline. The model judges by the domain alone, so a carrier's real
  notification domain it does not know reads as an impostor (Colissimo's
  `notif-colissimo-laposte.info`, 2026-12-09).
- **Sender is genuine** (`POST /api/mail/sorting/senders/trust`, by message
  id) writes the mail's sender key (`from:<address>` / `list:<id>`, the
  sort's) to `mail_trusted_senders` (user data): every delivery mail of that
  sender, past and to come, is confirmed — no re-sort, no model call. Its
  toast offers Undo (`…/senders/trust/undo` deletes that key).

## Sections (`parcelState`, by the browser's day)

In order, the first that holds:

0. **Check the sender**: only suspicious mails tell of it (drawn after
   Running late, before Delivered; not counted in progress).
1. **Needs you**, its to-do: a pickup (at a pickup point, its last day not
   past), a slot to choose (before it is out), a payment (before it
   arrives), a receipt to confirm (delivered, its deadline not past).
2. **Delivered** (step 4).
3. **Running late**: its ETA's day is past.
4. **Today**: its ETA is today, or out for delivery.
5. **On the way**, by ETA.

The view groups by the `state` field and sorts by `due` (the to-do's day,
else the ETA; a delivered one by its last mail). Both are browser
`extraFields` read against the clock: the server serves no section.

## Clear

A parcel's Clear — any parcel, delivered or not, so one stuck with no news
need not wait out its 90 days (`POST /api/mail/sorting/parcels/clear`) writes
every key of the parcel, its mails' ids included, to `mail_parcel_clears`
(user data): a parcel any of whose keys is cleared is no longer served, so
it stays cleared whichever of its mails defines it. A delivered parcel
leaves on its own 30 days after its last mail, any other after 90.
Its toast offers Undo (`POST /api/mail/sorting/parcels/clear/undo` with the
keys the clear answered: a shown parcel had none cleared, so removing them
brings it back).

## Coverage: never a false empty

Sorting only sorts mail the cache has loaded, so the view covers that mail
alone. Like Upcoming, its footnote is sorting's `SortedMailCoverage` (older
mail not sorted yet, and how many wait), and the empty state says "sorted so
far", never "nothing on its way".

## Rows (`internal/parcel-line.ts`, pure, tested)

`parcelLine` is what a row says: the lead (a date tile within two weeks,
else a glyph for late, delivered, suspicious or undated), shop · carrier · N mails, the
four cells (the current one pulsing; none on a late one), the status under
the bar, and on the right what is next and by when.

**An open parcel lists its mails as an open bundle does** (the user's call,
2026-12-09: one row per mail, the bundle's own row plus the step):
`ParcelMails` reads the parcel's conversations by id (`mail.threads`' point
set) and draws each with `threads/web`'s `ThreadLine` — the thread list's
row (avatar, `ThreadRow`, the `ThreadItemActions` hover cluster), opening in
the reader — newest first, its fact replaced by the step its newest mail
told ("● Shipped · from Dourges"). A step no mail told shows only in the
four-step bar; a conversation gone from the cache has no row.

`timelineOf` is the reader card's timeline (`CardTimeline`): each mail (its
step and what it said), then the steps still to come as hollow dots, the
mail being read saying "This mail".

Look: the Purchases bundle's amber (`--categorical-3`, `PARCEL_COLOR`) for
the bar and dots; an open row wears the accent tint (the list's `openTint`);
under 35rem of row the bar drops to a line of its own (`@container`). The
detail lines up with the item column by `PARCEL_LEAD_WIDTH`, the tile's
width, beside the row's lead gap.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Mail's Deliveries, browser half: a source of the Mail surface (MailSources) over mail.parcels — one row per parcel, merged from every mail naming its order or tracking number (never by subject), grouped by what it needs from the user (Needs you: a pickup with its code, a slot to choose, a receipt to confirm; Today; On the way, by ETA; Running late: its ETA passed with no news; Check the sender; Delivered, faded); any parcel opened offers Clear. A row is the prototype's: a date tile (or a glyph when late, delivered or undated), the item over shop · carrier · N mails, a four-step bar with the current step pulsing over where it is, and on the right what is next and by when; it opens in place onto its pickup place and code, its action, Track on the carrier's site with the tracking number, its note and its timeline — every line opening its mail in the reader, the steps to come as hollow dots. A delivery mail from a suspicious sender (the model finds its address is not the claimed shop's or carrier's own) joins the parcel it names a number of like any mail, giving it no link, to-do or pickup point; a parcel only such mails make is its own section, Check the sender (a warning glyph). An open parcel says, per sender Mail could not confirm, why, with Sender is genuine (the sender trusted, with Undo), and the mail's reader card says it too. And the reader's delivery card gains the parcel's whole timeline (MailFactCard.Extra), this mail marked, with All deliveries →. Listed by Mail's Deliveries view, after Upcoming, while Mail sorting is on.
- Web:
  - Contributes:
    - `MailSources` "Deliveries" → `DeliveriesSource`
    - `MailFactCard.Extra` → `CardTimeline`
  - Uses: 31 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `apps/mail/threads` ×3
    - `primitives/data-view` ×3
    - `apps/mail/facts` ×2
    - `network/live/live-state` ×2
    - `primitives/css/rigid` ×2
    - `primitives/css/spacing` ×2
    - `primitives/css/ui-kit` ×2
    - `apps/mail/sorting.SortedMailCoverage`
    - `fields/date/format.useDateFormatter`
    - `infra/endpoints.useFetchEndpoint`
    - `network/live.useLive`
    - `primitives/css/center.Center`
    - `primitives/css/cluster.Cluster`
    - `primitives/css/fill.Fill`
    - `primitives/css/line.Line`
    - `primitives/css/text.Text`
    - `primitives/link-gesture/new-tab.NewTabButton`
    - `primitives/link-gesture.activationProps`
    - `primitives/loading.Loading`
    - `primitives/relative-time.useNow`
    - `shell/notifications.useToast`
    - `ui/icons.Icon`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/categorical --categorical-3`
    - `ui/tokens/color-palette --accent`
    - `ui/tokens/color-palette --border`
    - `ui/tokens/color-palette --destructive`
    - `ui/tokens/color-palette --faint-foreground`
    - `ui/tokens/color-palette --foreground`
    - `ui/tokens/color-palette --muted`
    - `ui/tokens/color-palette --muted-foreground`
    - `ui/tokens/color-palette --primary-text`
    - `ui/tokens/color-palette --success`
    - `ui/tokens/color-palette --warning`
    - `ui/tokens/density --space-2xl`
    - `ui/tokens/density --space-2xs`
    - `ui/tokens/density --space-md`
    - `ui/tokens/density --space-sm`
    - `ui/tokens/density --space-smd`
    - `ui/tokens/density --space-xs`
    - `ui/tokens/shape --radius`
    - `ui/tokens/shape --spacing`
    - `ui/tokens/type-scale --font-weight-semibold`

<!-- AUTOGENERATED:END -->
