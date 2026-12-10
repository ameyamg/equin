# Mail: each parcel is its own bundle in the Inbox

## Context

The Deliveries view (`mail.parcels`) groups every delivery mail by order /
tracking number into one row per parcel. In the Inbox, those same mails fold
into the **Purchases** bundle row, mixed with receipts and rentals. The user
wants each parcel to be its own bundle row in the Inbox: a parcel's mails fold
under it instead of Purchases.

One system: a parcel bundle is an ordinary Inbox bundle row. Its members are
mail threads, and it has the same count, unread, senders, open in place, Done
all and Mark all read. Only the fold VALUE changes: `p:<parcelId>` instead of
`purchases`.

## Design

### 1. A thread's parcel: new sorting-derived column `parcel`

- `MailDerivedRow` (`plugins/apps/plugins/mail/plugins/cache/core/internal/threads.ts`)
  gains `parcel: string | null`, the id of the shown parcel the thread's mail
  belongs to. This also needs `NOT_DERIVED` and `rowOf`'s column list in
  `cache/server/internal/engine.ts`, and `SortingDerivedRow` in
  `sorting/core/internal/sort.ts`.
- The parcel grouping spans threads (union-find over `t:`/`o:` keys), so it
  cannot be derived from one thread. The sorting deriver's `rowsOf`
  (`sorting/server/internal/deriver.ts`) reads it from a new per-account
  **thread → parcel index** in `sorting/server/internal/parcels.ts`:
  - It is built from every sorted delivery mail of the account
    (`mail_message_sorts`, kind `delivery`) through the same `groupParcels`,
    with **no** Clear filter and **no** age window. In the Inbox a parcel
    lives as long as its mails do (the user's call, 2026-12-10): it leaves
    only when every mail in it is Done, and its mails never go back to
    Purchases. Clear and expiry stay rules of the Deliveries view only
    (`shownParcels` keeps filtering `mail.parcels`).
  - `loadParcels` (the `mail.parcels` loader) reads the same function, so
    there is one grouping.
  - It is memoized and dropped on the change signals `mail.parcels` already
    listens to: the cache's `onMailThreadsChanged`, a sort's
    `derivedChanged`, and Trust and its Undo (a name can change). A Trust
    also calls `mailCache.derivedChanged()` so the rows redraw. A Clear
    does not touch the index. This is not a cache
    hiding a slow path: `foldsOf` calls the deriver about once per 500
    members per scan, and rebuilding the grouping each time would repeat the
    same SQL read.
  - The deriver's `reads.reason` lists `mail_trusted_senders`, because a
    trusted sender changes a parcel's name.
  - `loadParcelMails` takes the window as a parameter: 180 days for the
    view, none for the index. The index is bounded by delivery mails (a few
    a week), declared `unbounded` with that reason.

### 2. The fold rule (`sorting/core/internal/fold.ts`)

`mailInboxFoldOf` keeps its guards: needs you, pinned, sorting/failed and no
bundle each keep the thread's own row, so a parcel waiting for pickup stays
visible as its own row. After the guards, `row.parcel ?? bundle` is the fold.
A thread with mail in a parcel therefore folds under the parcel whatever its
bundle (normally Purchases).

### 3. Drawing the row (`threads/web`)

- The row's name cannot come from `mail.parcels`: that collection drops
  cleared and expired parcels, but their rows remain in the Inbox. A new
  live collection, `mail.parcel-names` (sorting core, served beside
  `mail.parcels` from the same index), lists every parcel with an id, item,
  shop and carrier.
- `sort-fields.tsx`: the `fold` field's options also list
  `mail.parcel-names`, each as `{ value: p.id, label: p.item, icon:
  symbol("local-shipping"), hint: shop · carrier }`. `bundleName` names them
  too. While parcels are loading, the options are `loading`, never a raw
  `p:…` id.
- `bundle-row.tsx`: for a `p:` value, "Open as a view" opens the Deliveries
  view with that parcel selected. The built-in bundle branch
  (`bundleViewId`) is unchanged.
- `bundleFolds` (sorting core) treats a `p:` value as folding.

### Known limit

A parcel's id is its oldest mail's id. If an older mail of the parcel is
loaded later, or two parcels merge, the id changes, and an open parcel row
closes once. This is rare and harmless; it is noted in the deliveries
CLAUDE.md.

## Files

- `mail/plugins/cache/core/internal/threads.ts` and `cache/server/internal/engine.ts`: the column
- `mail/plugins/sorting/core/internal/{fold,sort,bundles}.ts`
- `mail/plugins/sorting/server/internal/{parcels,deriver}.ts`
- `mail/plugins/threads/web/internal/sort-fields.tsx`, `threads/web/components/bundle-row.tsx`
- CLAUDE.md of `threads` (Inbox's bundles), `deliveries` and `sorting`

## Verification

- Unit: `fold.test.ts`: a thread with a parcel folds under it; with needs-you or pinned it keeps its own row. `parcels.test.ts`: the thread → parcel index matches `groupParcels`, and a cleared parcel is absent.
- `./equin test` on the sorting, cache and threads suites; `./equin build`.
- In the browser on the worktree build: the Inbox shows one row per parcel whose mails are still in the Inbox, named by its item, and Purchases no longer counts those mails. Opening it lists the parcel's emails. Done all removes the row. A Clear in Deliveries leaves the Inbox row in place. Before/after via `register_before_after`.
