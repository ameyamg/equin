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
- **In the Inbox** each parcel is its own bundle row (threads' "The
  Inbox's bundles"): sorting's `threadParcelsOf` maps every thread with a
  delivery mail to its parcel — every delivery mail ever sorted, Done or
  not, no age window — read once per change and shared with `mail.parcels`.
  Its rows are named by `mail.parcel-names` (the parcels with a mail still
  in the Inbox, Done ones included). `mail.parcels` reads every delivery
  mail too (no window: a window would split an old parcel off its id) and
  keeps only what Deliveries shows (`shownParcels`).
- **This plugin** draws: the source (rows, their body and threads), the
  Inbox's parcel bundle (`MailBundle` for the `parcel` kind,
  `components/parcel-bundle.tsx`: the same `ParcelRow`, `ParcelLeadTile`
  and `ParcelBody`, read from `mail.parcels` by its `p:<id>` — loading
  while not read, a failed read thrown — and Done / Not done before the
  bundle's ⋯ and Done all) and the reader card's timeline
  (`MailFactCard.Extra` for the `delivery` kind).

## Parcels (`groupParcels`)

- A delivery mail's keys are its tracking (`t:`) numbers — the last-mile
  carrier's too (`lastMile`: a shop's notice naming "YunExpress YT…, last
  mile Colissimo 6A…" joins Colissimo's own updates) — and order (`o:`) numbers,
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
  (`detail.suspicious`), wears a warning glyph and is not counted in progress. Open, a parcel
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

## Sections: In progress, then Done

Two sections (the user's call, 2026-12-14, replacing Needs you / Today / On
the way / Running late / Check the sender / Delivered): **In progress** and
**Done**, each sorted by the newest news first (`lastAt` desc), so a parcel
that just moved comes to the top. The view groups by `progress`, a browser
`extraField` read from the row's `done`. A parcel is Done only by the user's
word — delivered or not; a delivered one stays In progress until marked.

`parcelState` (by the browser's day) still says where a parcel stands —
needs you, today, on the way, late, delivered, check the sender — for the
row's lead tile, tone and what is next; it no longer sections the view.
The sidebar count (`parcelInProgress`) is the In progress parcels, less
those only suspicious mails tell of.

## Done

A parcel's Done — a row action on hover (`DeliveriesItemActions`,
`components/done-action.tsx`), any parcel, delivered or not; on a Done
parcel the same place offers Not done. Both post
`POST /api/mail/sorting/parcels/done` (`{ parcelId, done }`): Done writes
every key of the parcel, its mails' ids included, to `mail_parcel_clears`
(user data; the table keeps its old name), so a parcel any of whose keys is
there is served `done: true` whichever of its mails defines it — its later
mails keep it Done. Not done deletes all its keys. The toast's Undo posts
the opposite. A Done parcel leaves on its own 30 days after its last mail,
any other (delivered included) after 90.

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

**An open parcel** (data-view list `members`, one open at a time) shows
`ParcelBody` under its row — `ParcelFacts`, label / value lines: Pick up at
(with Directions), Pickup code, Tracking (with Track), each value copying
itself on a click, the senders Mail could not confirm, and on the right
`ParcelTodoButton` (choose a slot, pay, confirm receipt) — then **its
threads as real rows of the list**: `threads/web`'s `useThreadMembers` (the
thread list's own row: avatar, `ThreadRow` with its Files, the
`ThreadItemActions` hover cluster, opening in the reader) over
`bundleThreadsRead("parcel", id)` — `mail.threads` where `parcel = p:<id>`,
never spam or trash, newest first, from the cache. Each says the step its
newest mail told in `ThreadRow`'s `column`, right after the sender (the
parcel's newest in full ink; `parcel-step.tsx`), so the steps line up down
the rows; what the mail said beyond the step is its tooltip; a thread that
told no step has no column. They are selectable with the thread list's
bottom bar (`threadSelection`: Done, Label, Mark as read, Delete), j / k
step through them (`mailThreadsStepper`, so the reader's Done moves on),
and the parcel of the thread open in the reader opens with it
(`selectedOwner`, from the parcel's events).

`timelineOf` is the reader card's timeline (`CardTimeline`): each mail (its
step and what it said), then the steps still to come as hollow dots, the
mail being read saying "This mail".

Look: the Purchases bundle's amber (`--categorical-3`, `PARCEL_COLOR`) for
the bar and dots; an open row wears the accent tint (the list's `openTint`);
under 35rem of row the bar drops to a line of its own (`@container`).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Mail's Deliveries, browser half: a source of the Mail surface (MailSources) over mail.parcels — one row per parcel, merged from every mail naming its order or tracking number (never by subject), in two sections — In progress, then Done — each newest news first. Done (a row action, on hover, any parcel, delivered or not) moves a parcel to Done for good (its later mails keep it there), with Undo; Not done moves it back. A row is the prototype's: a date tile (or a glyph when late, delivered or undated), the item over shop · carrier · N mails, a four-step bar with the current step pulsing over where it is, and on the right what is next and by when; opened, the row opens onto its pickup and to-do (ParcelBody: each sender Mail could not confirm with Sender is genuine, where to pick it up (with Directions), its pickup code and its tracking number (each copying itself on a click, Track linking to the carrier's site) and its note; on the right the one thing it waits on — choose a slot, pay, confirm receipt) and then its threads — the thread list's own rows (data-view list members over mail.threads where parcel = the parcel, never spam or trash), each with the step it told in a column after the sender: selectable with the thread list's bottom bar, stepped through with j / k, opening in the reader (the parcel of the thread open there opens with it). In the Inbox a parcel's bundle row is drawn the same way (MailBundle for the parcel kind: its row, tile, the same body above its threads, and Done / Not done before the bundle's own actions). A delivery mail from a suspicious sender (the model finds its address is not the claimed shop's or carrier's own) joins the parcel it names a number of like any mail, giving it no link, to-do or pickup point; a parcel only such mails make wears a warning glyph; the mail's reader card says why too. And the reader's delivery card gains the parcel's whole timeline (MailFactCard.Extra), this mail marked, with All deliveries →. Listed by Mail's Deliveries view, after Upcoming, while Mail sorting is on.
- Web:
  - Slots: `item-actions`
  - Slot contributors: `item-actions` ← `apps.mail.deliveries`
  - Contributes:
    - `MailSources` "Deliveries" → `DeliveriesSource`
    - `MailFactCard.Extra` → `CardTimeline`
    - `item-actions` "done" → `ParcelDoneAction`
    - `MailBundle` → `ParcelBundleRow`
  - Uses: 39 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `apps/mail/threads` ×7
    - `primitives/data-view` ×4
    - `primitives/css/spacing` ×2
    - `primitives/css/ui-kit` ×2
    - `primitives/hover-reveal` ×2
    - `primitives/link-gesture/new-tab` ×2
    - `apps/mail/facts.MailFactCard`
    - `apps/mail/sorting.SortedMailCoverage`
    - `fields/date/format.useDateFormatter`
    - `infra/endpoints.useFetchEndpoint`
    - `network/live/live-state.foldResource`
    - `network/live.useLive`
    - `primitives/copy-to-clipboard.useCopyToClipboard`
    - `primitives/css/center.Center`
    - `primitives/css/fill.Fill`
    - `primitives/css/line.Line`
    - `primitives/css/rigid.rigidClass`
    - `primitives/css/row.RowIsland`
    - `primitives/css/text.Text`
    - `primitives/data-view/list.listMembers`
    - `primitives/icon-button.IconButton`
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
    - `ui/tokens/color-palette --muted-foreground`
    - `ui/tokens/color-palette --primary-text`
    - `ui/tokens/color-palette --success`
    - `ui/tokens/color-palette --warning`
    - `ui/tokens/density --space-2xl`
    - `ui/tokens/density --space-2xs`
    - `ui/tokens/density --space-lg`
    - `ui/tokens/density --space-md`
    - `ui/tokens/density --space-sm`
    - `ui/tokens/density --space-smd`
    - `ui/tokens/density --space-xs`
    - `ui/tokens/shape --radius`
    - `ui/tokens/shape --spacing`
    - `ui/tokens/type-scale --font-weight-semibold`

<!-- AUTOGENERATED:END -->
