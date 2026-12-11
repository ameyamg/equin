# Mail: Trips

## Context

The user reviewed a travel bundle in the Mail mockup (`proto-1795656296-rtsmk5`,
scenes `trips`, `trip-open`, `trip-in-inbox`, `trip-message`) and asked for it
in the real app (task-1796995924-dgo7ip). A trip is read out of the travel
reservation mails whose dates and places chain together, plus the mail people
sent about it; it is a card in a Trips view and one bundle row in the Inbox.

Selected features (nothing else): Trips view · trip bundle row in the Inbox ·
itinerary by day · booking reference and ticket on each reservation · the
trip's mail under the itinerary · trip link in an open mail · changed
reservations · people's mail in the trip.

Not wanted: gaps, "what the trip needs", day strip, not-yet-booked items,
check-in reminders, add to calendar, share, hide, Past section, photos, manual
editing.

Decided by the user: **new mail only**. Mail already sorted is not re-read
("Past sorts stay" holds); trips appear from mail sorted after this lands.

Decided here: a person's own mail (Direct) keeps its own Inbox row and shows
inside the trip only; "Whole trip" opens that exact trip; a trip's mail still
in the Inbox keeps folding under its trip row with no time limit.

## Design

Deliveries is the precedent (`research/2026-12-10-apps-mail-parcel-bundles-in-inbox.md`):
data in `mail/sorting`, a browser-only view plugin, a carried derived column
for the fold.

### 1. What the sorter reads (`sorting/core/internal/fact.ts`, `server/internal/model-input.ts`)

`booking` gains optional fields (old facts still parse):

```ts
type MailTravelType = "flight"|"train"|"bus"|"ferry"|"car"|"stay"|"table"|"activity"|"other";
// booking += type?, number? ("TP 446"), reference? (as written), from?, to?, city? (English city names),
//            previousStartsAt?: W (the mail says the time moved),
//            parts?: { type, title, startsAt: W, endsAt?: W, place?, from?, to?, city?, number? }[]  // max 6: return leg, connection
```

- `type` is required in the model's schema only (a `factSchemaOf` flag, like the code validity one).
- `mapFactWhen` maps `previousStartsAt` and every `parts[]` time.
- The prompt's booking line (`model-input.ts:328`) describes the new fields.
- `ModelSortSchema` gains `journey: { place, startsOn?, endsOn? } | null`: set on
  any mail about a journey of the reader's own. Stored in a new nullable jsonb
  column `mail_message_sorts.journey` (`tables.ts`; migration made by
  `./equin build`), written by `stage2.ts` and `given.ts`.
  `MailFixtureSort.journey?` in `fixtures/core/internal/mail-fixture.ts`.
- `mergeInviteFact` already spreads the rest of a booking, so the fields survive an invite.

### 2. Grouping (`sorting/core/internal/trips.ts`, pure, with tests)

Input: sorted booking mails (not Spam/Trash) and `journey` mails. Reservations
(a fact and its `parts`) merge into one trip when:

1. same mail, or same `reference`;
2. spans overlap or lie within 1 day (a stay spans check-in → check-out);
3. a leg to X is followed within 30 days by a leg leaving X (normalised city).

Then: a table / activity joins the trip whose span holds it (and whose cities
include its `city`, when it has one); a `journey` mail joins when its place
matches a trip city or its dates touch the span, and may extend the span and
name it. Only a group holding a transport leg or a stay is a trip.

Items: keyed by `number`, else (reference, type, from, to); the newest mail
wins; `was` = `previousStartsAt` ?? the older mail's time when it differs,
with who told and when. A stay adds a derived check-out item. Name: stay city
> journey place > first leg's `to`. Id `t:<oldest messageId>` (`isTripId`).
`threadTrips(mails)` maps thread → trip.

```ts
type TripItem = { key; type: MailTravelType | "checkout"; title; at; allDay; endsAt; from; to; place;
  number; reference; was; changedAt; changedBy; note; messageId; threadId };
type TripDetail = { icon: "flight"|"train"|"bus"|"ferry"|"car"|"stay"; nights: number; items: TripItem[];
  mails: { threadId; messageId; at }[]; news: { text; at; from; threadId } | null };
export const mailTrips = liveCollection("mail.trips", { fields: name (primary), startsAt, endsAt, lastAt;
  carry: id, detail: jsonField(TripDetailSchema); id: "id"; unbounded with a reason, budget 500 });
```

### 3. Serving and the fold

- `sorting/server/internal/trips.ts` mirrors `parcels.ts`: `loadTripMails`,
  `currentTrips()` (memo per generation, bumped by `onMailThreadsChanged`),
  `threadTripsOf(accountId)`, `mailTripsServed = serveCollection(mailTrips,
  { source: "external", changes: "notified", … })`. Every trip is served (a few
  a year), so the one collection also names Inbox rows; the view hides past ones.
- `MailDerivedRow.trip: string | null` beside `parcel` (carried, not stored:
  `cache/core/internal/threads.ts`, `engine.ts` `NOT_DERIVED`, `sort.ts` Omit,
  `deriver.ts` `rowsOf`).
- `mailInboxFoldOf` (`sorting/core/internal/fold.ts`): after the needs-you /
  pinned / sorting checks, `row.trip` wins when the bundle is not a label and
  `bundleFolds(bundle)` (so Direct stays out), before `parcel`.

### 4. Seams in shared code

- `data-view`: `DataViewFoldByConfig.renderOpen?: (group) => ReactNode | undefined`
  (`core/internal/types.ts`, `list/web/components/fold-row.tsx`): defined, it
  replaces the opened fold's members. A list option `openRowId?: string`: the
  detail opened and revealed on mount, for `detailExclusive` lists.
- `threads/web/slots.ts`: `MailFoldBody` (dispatch slot, props `{ value, host }`)
  drawn by `mail-screen.tsx`'s `renderOpen` for a trip id; `MailReaderNotes`
  (render slot, props `{ threadId, threadLink, openView }`) drawn after
  `<ReaderFactCard/>` in `panes.tsx`.
- Trip names are sorting's data, as parcels': `sort-fields.tsx` adds trip
  options from `mailTrips`; `bundle-row.tsx` adds "Open in Trips".
- View wiring as Deliveries: `MAIL_TRIPS_SOURCE` / `MAIL_TRIPS_VIEW` (locked
  rule `endsAt is-on-or-after Today`, sorted by `startsAt`) in
  `threads/core/internal/views.ts`, `mail-views-scope.tsx`, `mail-sidebar.tsx`
  + `internal/trips-count.ts`, `config/apps/mail/threads/*.jsonc`.

### 5. `mail/plugins/trips` (browser only, mirrors `deliveries`)

`web/index.ts`: `MailSources` (TripsSource), `MailFoldBody` (TripBody),
`MailReaderNotes` (TripNote). Components: `trips-source.tsx` (DataView list:
`renderRow`, `renderLeading`, `detail`, `detailOnActivate`, `detailExclusive`,
`openTint`, `frame: "section"`, Now / Upcoming from a clock field),
`trip-row.tsx` (tile, name, range · nights, "In N days", the news under it),
`trip-body.tsx` (days → items, then the trip's mail as `ThreadLine` rows over
`useLive(mailThreads, { ids })`), `trip-item.tsx` (struck-out old time, "Moved
by 45 min · TAP told you today", reference with `useCopyToClipboard`, the
message's first attachment as `MailFileChip`, press → `threadLink`),
`trip-note.tsx`. Clock: `useNow(60_000)` as deliveries. Pixel-true to the mock;
differences close with theme tokens, never by changing the mock.

### 6. Demo and docs

`DEMO_MAIL` (`website/.../story/core/internal/mail.ts`): the Lisbon flight (two
legs, reference, numbers), the stay, the fado table, a schedule-change mail,
`journey` on Ana's threads. CLAUDE.md prose for sorting, threads, cache, trips.

## Work packages

1. **Sorting** (§1–3) with tests: `trips.test.ts`, `fold.test.ts`, server filter.
2. **Web** (§4–5), against the types above.
3. **Demo, docs, verification** (§6).

Package 1's exported types land first; 2 and 3 then run in parallel.

## Verification

- `./equin test` on sorting, cache, threads, data-view, trips.
- `./equin build --composition website` (demo mailbox): the four scenes
  screenshotted beside the mock; `register_before_after`.
- `./equin check`.

## Risks

- Grouping quality rests on the model's city names and the 30-day pairing; a
  one-way leg with no return is its own short trip.
- An older mail arriving later changes a trip's id; an open row closes once (as parcels).
- With "new mail only", Trips starts empty for the user.
