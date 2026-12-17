# Mail: one thread → bundle model across views

**Status (2026-12-15): implemented, steps 1–5, in one worktree, not pushed.**
As built, differing from the design below: the members option is
`listMembers({ read, rowKey, renderRow, fields?, …, body?, selectedOwner? })`
(`read(row)` a `membersRead(collection, { where })`; `fields` drawn by
`cell`, a `rowRead` one read for the open row's members; `selectedOwner` —
the row holding the selected member, given by the surface — opens it);
an open headed fold's members (its value's own read) are selectable and
stepped through like a row's; `MailBundle` props are `{ group, open, host }`
and a kind's `Actions` are drawn BEFORE the bundle's own ⋯ / Done all (so a
parcel in the Inbox keeps Open in Deliveries and Done all); the members'
read leaves spam and trash out (`bundleThreadsRead`).

## Context

The user expects every Mail view to read as

```
<DataView>
  <Bundle kind=…>   # a trip, a parcel, a label, a built-in bundle
    <thread/> <thread/> …
```

Today three different shapes draw it:

| View | Rows | Bundle | Threads under it |
|---|---|---|---|
| Inbox (sorting on) | `mail.threads` | synthetic fold row (`foldBy` on `fold`/`foldHead`), generic `BundleRow` | real DataView rows (selection, triage, j/k) — except a trip, whose `MailFoldBody` replaces them |
| Deliveries | `mail.parcels` | a real row (`ParcelRow`) | `ParcelMails`: `useLive(mailThreads,{ids})` + `.map(ThreadLine)` — no selection, no j/k, no bulk bar |
| Trips | `mail.trips` | a real row (`TripRow`) | `TripBody` → `TripMails`: same `.map(ThreadLine)` |
| Upcoming | `mail.upcoming` | — | flat (stays so: rows are dated items, not threads) |

Symptoms: threads can be selected in the Inbox but not in Deliveries/Trips; the same parcel draws two
different headers (BundleRow in the Inbox, ParcelRow in Deliveries); a `.map()` of domain records
breaks the "lists are DataViews" rule.

**Decision (user):** bundles stay rows where the bundle has its own data and order (Deliveries:
`mail.parcels`, sections In progress / Done; Trips: `mail.trips`, soonest first). `mail.threads` can only
be read newest-first, so those views cannot be pure rules over threads. What unifies them is:
**one bundle presentation per kind, and the threads under any bundle always being real DataView rows.**

## Design

### 1. DataView primitive: a row's members (`list.members`)

A list row may hold **members** read from another live collection, drawn exactly as an open fold row
draws its own: real list entries under the row, opened in place.

```ts
// data-view list options (list/core types)
members?: DataViewMembers<TRow, TMember>;

interface DataViewMembers<TRow, TMember> {
  /** The members' read: a live collection + the where for this row (a window, paged by "Show more"). */
  source: (row: TRow) => DataViewFoldMembersSource extends … // collection + query(row)
  rowKey: (m: TMember) => string;
  /** How a member draws — the same option shape the list's own rows take. */
  list: Pick<ListViewOptions<TMember>, "renderRow" | "renderLeading" | "lines" | "bodyControls" | "leadAlign">;
  itemActions?: ItemActions<TMember>;
  rowActivation?: (m: TMember) => Activation;
  /** Drawn above the members while open (a trip's itinerary, a parcel's pickup and tracking). */
  body?: (row: TRow) => ReactNode;
}
```

- Generalise, don't duplicate: the open fold row and the open member row share one member renderer
  (`fold-members.tsx` / `useFoldMembersRead` in `primitives/data-view`), which becomes
  "members of an entry" with two callers (synthetic fold group, real row).
- Selection, the bulk bar, `selectedRowId` and `stepKeys` walk members of the open row, as they already
  walk an open fold's children (`paintedKeys`, `use-step-keys.ts` `stepOrder`, `list-view.tsx:1223/1241`).
  A row with members is itself not selectable (as a fold row is not) — the view's `selection` is the
  members' selection.
- Fold `renderOpen` gains the same split: `{ body?, members: true }` instead of "a body *replaces* the
  members" (`fold-row.tsx:151`), so a trip in the Inbox shows its itinerary **and** its real thread rows.
- Opening: `detailOnActivate` / `detailExclusive` / `openRowId` / `openTint` keep their meaning for a
  row with members (one open at a time).

### 2. Threads: one thread-row config, exported

`plugins/apps/plugins/mail/plugins/threads/web` exports `useThreadMembers(host)` → the
`DataViewMembers<_, MailThreadRow>` half shared by every view: `ThreadRow` / `ThreadAvatar`
(`mail-screen.tsx` `viewOptions.list`), `ThreadItemActions` (triage + unsubscribe), `rowActivation`
(`threadLink`), plus `threadSelection(inTrash)` (`MailBulkActions`, bar bottom) and
`mailThreadsStepper`. `ThreadsSource` uses the same pieces for its own rows, so a thread draws
identically everywhere. `ThreadLine` is deleted once its two callers are gone.

### 3. Bundle kinds: one slot, replacing `MailFoldBody`

`MailBundle` (dispatch slot keyed by `mailFoldKind`: trip | parcel | label | bundle) contributes per kind:

- `Row` — the header (ParcelRow, TripRow; default BundleRow for label / built-in)
- `Leading` — the tile (ParcelLeadTile, TripTile; default BundleGlyph)
- `Body?` — drawn above the threads while open (TripBody's itinerary without its mails; the parcel's
  pickup / tracking / to-do, today inside `ParcelRow`'s open state)
- `Actions?` — hover cluster (parcel Done / Not done)

Consumers: the Inbox fold (`foldBy.renderRow/renderLeading/renderActions/renderOpen` dispatch on the
value's kind — the Inbox parcel row becomes the rich ParcelRow, reading its parcel from
`mail.parcels` by id), and the Deliveries / Trips sources (their row = the kind's Row/Leading/Body,
members = `useThreadMembers`). `MailFoldBody` is removed (its only user is trips).

### 4. Cache: threads filterable by parcel / trip

Members of a bundle row read `mail.threads where parcel eq <p:id>` (resp. `trip eq <t:id>`), newest
first — the same live window the Inbox fold's members read (`fold eq value`). Today `parcel` / `trip`
are carried, not columns (`sorting/server/internal/deriver.ts` `rowsOf`): declare them as derived
columns on `mail.threads` (`cache/core/internal/threads.ts`, ops `eq`/`in`/`isEmpty`), evaluated as a
residual like `fold`/`bundle`. Fold-member reads never trigger provider fill (`engine.ts` ~1303) — the
same holds here: a parcel's threads are already cached (they are what made the parcel).
Retires `ParcelMails`' / `TripMails`' by-ids point read.

### Out of scope

- Upcoming stays flat (user decision).
- Making Deliveries / Trips pure rules over `mail.threads` (rejected: needs bundle-ordered folds).
- Bulk actions on parcels (Done on several parcels): a separate follow-up if wanted.

## Files

- `plugins/primitives/plugins/data-view/core/internal/types.ts` — `DataViewMembers`, fold `renderOpen` shape.
- `plugins/primitives/plugins/data-view/plugins/list/web/components/{list-view,fold-row,fold-members}.tsx`, `use-step-keys.ts` — members of a real row; body + members.
- `plugins/primitives/plugins/data-view/web/internal/fold-members-read.ts` — read keyed by row.
- `plugins/apps/plugins/mail/plugins/threads/web/{slots.ts,components/mail-screen.tsx,components/bundle-row.tsx,index.ts}` — `useThreadMembers`, `MailBundle`, Inbox fold via the slot.
- `plugins/apps/plugins/mail/plugins/cache/core/internal/threads.ts`, `sorting/server/internal/deriver.ts` — `parcel`, `trip` columns.
- `plugins/apps/plugins/mail/plugins/deliveries/web/components/{deliveries-source,parcel-row,parcel-mails}.tsx` — row + members; ParcelMails' step column becomes a member-row column (`extraFields`/`cell`).
- `plugins/apps/plugins/mail/plugins/trips/web/components/{trips-source,trip-body,trip-mails,trip-fold-body}.tsx` — row + body + members.

## Order of work

1. Primitive: `members` on a list row + fold body-and-members; tests beside `fold-by-headed.test.tsx` /
   `multi-select.test.tsx` (members selectable, bulk bar, j/k steps into an open row's members, row itself not selectable).
2. Cache columns `parcel` / `trip` + a cache test of the residual filter.
3. Threads: `useThreadMembers`, `MailBundle` slot, Inbox fold through it.
4. Deliveries, then Trips: switch to members; delete `ParcelMails`/`TripMails` `.map` and `ThreadLine`.
5. Update the plugins' descriptions / CLAUDE.md.

## Verification

- `./equin test` on the data-view list tests, mail cache, threads, deliveries and trips.
- `./equin check` (boundaries: deliveries/trips import only threads' web barrel).
- `./equin build`, then on the worktree build (needs a Mail cache with parcels and a trip — the last
  push noted the worktree DB answered empty `mail.parcels`; fork or sync first):
  - Deliveries: open a parcel → its threads show checkboxes; select two → bottom bar (Done, Label, …) acts on them; j/k steps through them.
  - Trips: open a trip → itinerary, then selectable thread rows.
  - Inbox: a parcel bundle draws the ParcelRow header; a trip bundle shows itinerary + real thread rows.
- `register_before_after` for Inbox parcel row, Deliveries open parcel, Trips open trip.
