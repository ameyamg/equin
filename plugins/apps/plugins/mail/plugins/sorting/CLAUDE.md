# mail/sorting

Mail v2 sorting: each received message is sorted ONCE into a bundle (Direct,
Code, Going out, Reading, Promotional, Purchases, Money, Account & security,
Social, Updates, Other — or a Gmail label acting as one) and whether it
needs you. Design:
[`research/2026-12-01-apps-mail-v2-sorting-bundles.md`](../../../../../../research/2026-12-01-apps-mail-v2-sorting-bundles.md).
Built so far: design tasks 1 (the sort store and stage 1), 3 (stage 2:
the full read, the Haiku call, the facts, the health row), 4 (the 45 s
hold), 6 (the Inbox fold, `mail/threads`) and 8's data (`mail.upcoming`).
The cards are a later task.

**Behind a switch**: Settings → Config → `mail-sorting` › enabled (on by
default since the Inbox's bundles, design task 6). Off, nothing is sorted,
the thread fields are null and not offered by the list, and the Inbox lists
every conversation.

## Past sorts stay (`server/internal/resort.ts`)

A sort, once made, is kept. Rewording the prompt, changing the answer
schema or a built-in rule, and **adding a bundle** never re-sort past mail:
they apply to the mail sorted from then on (the user's call, 2026-12-02 —
a prompt tweak had made 1,012 sorts stale under the old `sorted_under`
fingerprint, and ~900 already-sorted threads read "sorting…" for as long as
the model drain took to re-do them). Bundle ids are stable
(`MAIL_BUNDLE_IDS`).

The one exception is a sort whose bundle is GONE from `MAIL_BUNDLE_IDS`: it
would fold the Inbox into a bundle that no longer exists. Once per boot (the
`mail-sorting.resort-stale` warm-up, after the restart replay settled) and
when the switch turns on, `resortStale` drops those (the user's own rule's
and moves kept) and puts their CACHED threads through stage 1 and the model
drain, ≤ 200 at a time — only mail that was loaded, never a backfill.
Meanwhile such a thread reads `sorting` and keeps its own Inbox row. In the
normal course it finds nothing.

## Sort again (`server/internal/resort-thread.ts`)

The one way a past sort is redone by hand: the thread's ⋯ menu (`mail/threads`,
a sorted or failed thread) posts `POST /api/mail/sorting/resort`. Every
received message of the thread is dropped back to `sorting` with nothing
decided (no move, no rule's bundle given to the model, attempts and failure
reset) and queued on the `old` lane; a message with no sort row goes through
stage 1 first (`queueForModel`). Held new mail and a `given` sort are left
alone. The answer overwrites the sort, fact and links, and teaches the memo
like any answer. No undo: the old answer is not kept.

## Candidates of a residual (the deriver's `candidates`)

A `bundle = X` / `bundle in […]` (built-in bundles) or `needsYou = true`
conjunct names its candidates: the threads with a SORTED message saying so;
a `sortState` = sorting / failed one (the Pending view: `eq`, `eqCi`, `in`
or an `or` of them) the threads with a message in that state (stage 1
writes a row for every sortable message).
Over local columns only (the Inbox, Pending's "not Spam or Trash"), the
cache answers the window from these candidates alone, the read its count is
too (cache CLAUDE.md, "A residual over local columns is answered from its
candidates") — so a bundle view never pages the Inbox, and Pending (every
thread still sorting or failed, wherever it is) never pages the mailbox.

## The bundles (`core/internal/bundles.ts`)

`MAIL_BUNDLES` is the one list: the model's bundle list, the sorting
check's choices and the thread list's Bundle field all read it, so a new
bundle is one entry. Set by the user's hand check (V18, 2026-12-01):

- **Direct** is "no bundle" (`folds: false`, `bundleFolds`): mail a real
  person wrote to the user themselves (a contact form's relayed message
  too). It is WHO wrote it; **needs you** is WHAT it asks — a person's mail
  that only informs is Direct and needs nothing, a bill in Money needs you
  and is still Money. Both stay their own Inbox row; Direct needing nothing
  never folds either.
- **Promotional** (marketing, sales, trips for sale, charities' and
  organisations' promoting newsletters) is split from **Reading**
  (newsletters read for their content). A promotion presenting specific
  outings (a theatre's plays, an exhibition, a named show or event: a
  programme, a selection, an offer, dated or not) is Going out whoever
  sends it — a venue, an organiser, a ticketing site or an outings app.
  A generic promotion presenting no specific outing (a gift card, a
  membership, a seasonal sale) is Promotional, even from one of those.
- **Updates** is no longer the catch-all: automated notices from a tool or
  service the user uses, about their use of it, selling nothing.
- **Other** is the catch-all: mail no bundle fits. It is the signal that
  the bundles miss a kind of mail; its view is what the user reviews to
  refine them.

The prompt's tie-breaks keep their order (c3db4435d0); new bundles are
inserted (direct after code, promotional after going-out, other last).

## The sort (`core/internal/sort.ts`, tables in `server/internal/tables.ts`)

- **`mail_message_sorts`** (account, message): `state` (`held` | `sorting` |
  `sorted` | `failed`), `bundle` (a candidate while sorting), `needs` (null
  while sorting), `by` (`rule` | `memo` | `model` | `user` | `given`), `rule` (`user` or a
  built-in rule id), `sender_key`, `sorted_at`; stage 2's `queued_at`,
  `attempts`, `error`, `model`, `kind`, `fact` (`MailFact`), `links`,
  `needs_until`; the hold's `held_until` (set once: it also marks new mail).
- **User data**, unlike the Mail cache: kept in backups and forks, keyed by
  the provider's account id with no foreign key (the cache's account row is
  dropped and re-made).
- **What is sorted** (`isSortable`): received mail outside Spam and Trash.
  Sent mail and drafts never.
- **Sender key** (`senderKeyOf`): `list:<List-Id's id>`, else
  `from:<address>` — what the memo and the user's rules are keyed by.

## Stage 1 (`stage1`, run by the deriver's `summarized`)

The cache calls every `MailRowDerivers.Deriver` with each summary it writes
(cache `upsertSummaries`: where new message ids first appear). For each
sortable message with no sort yet, in order, the first that decides:

0. a sort GIVEN with the mail (`mail_given_sorts`, `server/internal/given.ts`,
   written by `giveSorts` — `apps/mail/fixtures` for a message's `sort`):
   how a host with no model (the website's demo) sorts its mail — sorted,
   `by: given`, its bundle, needs-you, fact and card links. The fact's times
   are days after the message's own day (`MailGivenFact`, `factOfGiven`),
   made instants in the user's zone when it is sorted: a demo snapshot's
   time shift moves the message, and its dates move with it (a jsonb instant
   would not). A code's expiry schedules its re-filing as stage 2's does.
   Never stale (`resortStale` re-does rule, memo and model sorts only).
   Nothing on the computer writes these;
1. the user's rule for its sender (`mail_sender_rules`, "Always for this
   sender", written by a later step) — sorted, bundle and needs;
2. the most specific built-in rule (`MailSorting.Rule`, data; an address
   beats a list beats a longer domain, ties by id) — sorted needing nothing,
   unless it expects a fact (`extract`) or relays people's messages
   (`relaysPeople`), then left `sorting` for stage 2 with its bundle as
   candidate;
3. the sender memo (`mail_sender_memo`, written by stage 2) once
   `MEMO_AGREE_MIN` (2) model sorts agreed — sorted if the sender is plain
   (never needed you, never carried a fact), else a candidate. A memo naming
   a bundle that is gone is not read, and the next answer starts it over;
   a prompt change or a new bundle keeps every memo;
4. otherwise `sorting`, no candidate. A likely person is never decided here.

**What stage 1 leaves `sorting` is queued for the model at once**
(`queued_at` set in the same insert; the drain kicked). The queue is that
column — durable, unbounded, independent of what is on screen — and the
model's lanes read each body themselves (`mailCache.threadContent`).
Until 2026-12-03 only the enricher queued (below), for a row a view had on
screen; its want-queue is memory-only and capped at 200, refilled only by
window reads, so a row whose view moved on before its idle-paced read was
dropped and read "sorting…" for good (the user's `auto-archived-2026-12-02`
label: 68 threads, some for 5 hours). The boot warm-up and the switch
turning on also queue any `sorting` row left unqueued (`queueUnqueued`).

A **label** is not stage 1's: the bundle a label gives is derived at read
time (`threadLabelBundle`) from the thread's labels and the `mail-bundles`
setting (labels are bundles by default; a label's own switch, else its
nearest ancestor's), so a toggle re-folds every row with no write. The
bundle is the topmost bundled label on the path (Work/Project A folds into
Work); of several labels, the shallowest, then by name.

## The thread fields (`threadDerived`, the deriver's `rows`)

`mail.threads` rows carry `bundle`, `needsYou`, `sortState` (cache
`MAIL_DERIVED_COLUMNS`), from the thread's received messages, newest first:
`sortState` sorted once the newest is sorted, failed while the model could
not sort it (the Inbox keeps it, marked so — never "sorting…" for good),
else sorting; `bundle` a bundled
label first, else the newest sorted message's; `needsYou` the newest sorted
message's. A thread with only sent mail or drafts has none. A filter on them
is the cache's local residual (cache CLAUDE.md, "Derived columns").

Settings changes (`mail-sorting`, `mail-bundles`) re-read every open window
(`mailCache.derivedChanged`).

## Stage 2: the full read and the model (`machine/`, `server/internal/stage2.ts`)

- **The full read is the cache's enricher** `sorting` (`machine/internal/enricher.ts`):
  wanted by a thread whose `sortState` is `sorting` (the enricher contract's
  `wants(summary, derived)`), so it is read in full ONCE, in the cache's
  order (rows on screen first, speculative priority), into the reader's body
  store — which makes the rows on screen readable, so they lead the drain
  (`readableNow`). It is an order, not the queue: stage 1 already queued the
  message. Its `derive` runs stage 1 on any message with no sort yet (read
  before sorting was on), then sets `queued_at` on each sortable message
  still `sorting` and unqueued, and kicks the job. Its stored result (`{ queued }`) is what
  keeps the thread from being read again; a reply re-derives it.
- **The model call is the job `mail-sorting.model`** (`machine/internal/model-job.ts`,
  `seconds`, one settled key — 3 s quiet, 15 s at most — and `serial`: a
  batch fills while the enrichment run queues threads, and two runs never
  take the same messages; before, an enqueue per thread ran in parallel and
  sent one message up to 6 times): one batch per run, up to
  `MODEL_BATCH_MAX` (8) messages of one account — those whose content is
  stored first (`readableNow`: the message is in its thread's stored body),
  then the longest-queued (a readable head takes only readable
  batch-mates); a run that left some queued enqueues the next.
  Readable first because an evicted body is read again at speculative
  priority (Gmail admits ≤ 6 such reads a minute, while it is otherwise
  idle): on main (2026-12-02) a re-sort of 1,012 messages drained 451 in 8
  minutes, then wrote nothing for 15 while one batch waited on its reads —
  with 322 queued threads' bodies stored behind it. A read held by the
  provider's limit is shown (`waiting` → the status's `readWait`, below). Each message's content comes from
  `mailCache.threadContent` (the stored body; re-read at speculative
  priority if the byte budget evicted it); a thread gone drops its sorts,
  Mail unable to read (offline, not connected) stops the drain until its
  next kick. Only the account Mail serves is taken (`nextBatch`): another
  account's queue waits for it. Haiku, no tools,
  `runClaudePrint({ output: ModelAnswerSchema })`.
- **What the model reads** (`server/internal/model-input.ts`, pure): From,
  whether the mail was sent to / cc'd to the user, Subject, the date as a
  clock face in the user's zone with its weekday, the list headers, Gmail's
  tab, the body (`messageBody`, below), and the message's own https
  links by number. The mail is
  data in a fenced JSON block; a card's link is picked by number from that
  list, never typed. A rule's bundle (a built-in rule expecting a fact) is
  given as decided.
- **The body: both versions, deduplicated** (`messageBody`). The text part
  whole (quoted history and signature cut), then `alsoInHtml`: each line of
  the HTML as a reader sees it (`html-decode`'s `htmlVisibleText`: hidden
  preheaders dropped, a link split across spans kept whole, `<blockquote>`
  quotes left out) whose words the text does not already hold, footer lines
  left out (`FOOTER`) — the text first within 6,000 characters; one version
  alone when there is one. Until 2026-12-04 the model read the text part
  only (the HTML when there was none), and either version can lack what
  the other holds: Cal.com's text has no date (its booking got no event),
  a clinic's text was "update your email client", while GitHub's text holds
  a run's finish time and link its HTML does not. Measured on main's 2,205
  two-version messages: the model's input grows 5.8%, mostly GitHub
  notifications (~200 characters each).
- **Facts** (`core/internal/fact.ts`): one discriminated union on `kind`
  (code, bill, renewal, deadline, event, booking, offer, delivery, receipt,
  pr, alert), made by ONE factory over the time field's type — the model
  answers clock faces (`{ date, time?, offset? }`), the store holds instants
  (`storedFactOf`, through `packages/wall-clock`, the user's own zone when
  the mail names none — the backend runs on their computer). A zone the mail
  names is answered as its UTC offset (`±HH:MM`, a pattern in the answer
  schema), never its name: mail writes "12pm SAST", "CEST", "PT", which no
  time-zone database reads, so a free-text zone made the same message
  unusable on every try (the real Inbox's AfrikaBurn mail, 2026-12-01). A
  time that is no instant (a 31 April) makes the answer unusable, never
  stored half-right.
  A code's expiry is never a clock face: the model answers `validMinutes`
  ("expires after 30 minutes" → 30) and the expiry is the message's own
  date plus that (Haiku answered a date with no time for 3 of 5 identical
  Binance codes, each stored as expired before it arrived and never shown).
  `needs_until` is a code's expiry, and a code with one needs the user until
  then whatever the model said of needs (it cannot tell "in use right now"):
  the thread's `needsYou` turns false past it (read at read time; the job
  that re-files it on time is task 7).
- **A place is somewhere to go** (`inPersonPlace`, on every stored fact —
  the model's, a given one, an invite's LOCATION — and on read by the card
  and the calendar link for sorts stored before): a video call (a URL, or a
  service named as the whole place, "Google Meet") is none. The call's link
  is the card's `join` link instead, picked like any other. The message's
  links (`messageLinks`) are its HTML anchors, then the URLs written as words
  in its HTML, then those in its text part: Cal.com's HTML-only reminder
  writes "Location: Google Meet https://meet.google.com/…" as plain text
  (thread 1a25664827523856, 2026-12-08: its card read "Google Meet" with a
  Maps search for Directions and nothing to join by).
- **After an answer** (`writeOutcomes`, one transaction): the sort
  (`by: model`, or `rule` when a rule chose the bundle), then the sender
  memo — the same bundle adds one to `agree_count`, another starts it over
  at 1; `ever_needs` / `ever_fact` OR in. A rule's sort teaches only those
  two. Then the threads are notified (`mailCache.derivedChanged`).
- **Claude unavailable**: stage 1 keeps sorting. Claude Code not ready
  (`checkLaunchReadiness`) stops the drain with no attempt spent. A usage
  limit is waited out by `heldAtClaudeLimit`. A call that fails counts an
  attempt on each message and throws (the job's own retries, a bound around
  a third party): `failed` after `CALL_FAILURES_MAX` (3). An unusable answer
  (outside the schema, `ClaudeOutputError`, or none for a message) is not
  retried by the job: `failed` after `OUTPUT_FAILURES_MAX` (2) — a whole
  batch's unusable answer counts toward it only for a message that was
  alone in the call.
- **A message that failed once goes alone** (`nextBatch`: a head with
  attempts > 0 is its own batch; a batch of fresh messages never carries
  one), so what failed it is its own and one bad message never fails seven
  others.
- **A `failed` message** keeps `error`, `failure` (`call` | `output`) and
  `failed_ask` — `askFingerprint`: the system prompt, the answer schema and
  the Haiku id. Its thread reads `failed` ("Could not sort", the health row
  counts it) and stays in the Inbox. Asked again (`requeueFailed`, attempts
  reset) only when that can change the answer:
  - **another ask**: at boot (a build that changed the prompt or the
    schema) and by the daily job `mail-sorting.retry-failed` (a model the
    catalog swapped) — once per ask; one that failed under today's ask
    stays failed (the same input gets the same unusable answer);
  - **a failing call** (nothing in the message caused it): when Claude Code
    turns ready (`onClaudeCodeReady`) and by the daily job (no signal says
    when Claude Code answers again while it stays signed in).
- **The health row "Mail sorting"** (web, `mail-sorting.status` — served
  from the counts and the drain's own last reading of Claude Code (the job
  asks before each call; a probe answering ready clears it — the loader
  never probes: it re-runs on every probe, so a probe from it looped while
  signed out), notified by every run of the job, a reading that moved and
  the switch): absent while off; attention
  while Claude Code cannot run and mail waits, while a message has waited
  over 5 minutes, or while some failed; in progress while mail waits; ok
  with the day's model sorts. While a drain's mail read waits on the
  provider's limit (`readWait`, from `MailCallOptions.waiting`: "Waiting on
  Gmail's per-minute quota"), the waiting rows say so — a drain crawling
  behind the quota never reads as stuck.
- **The thread fields** gain `kind`, `when` (`factWhen`: a start, a due
  date, an expiry, an ETA) and `fact` (carried) from the newest sorted
  message with a fact.

## Calendar invites (`core/internal/invite.ts`, `server/internal/invites.ts`, `invite-facts.ts`)

A received message carrying an iCalendar file gets its event fact FROM THE
FILE, never the model's guess: the model reads the text part (its HTML only
when there is no text part), and a booking tool's text can carry no date
(Cal.com, thread 1a241fefefc5d7b3, 2026-12-04: What / Who / Where in the
text, the date only in the HTML and in `Invitation.ics` / `event.ics`). On
main that day 57 messages carried an .ics; 4 had no fact and 1 only a receipt.

- **Found** by the cache enricher `invites` (wanted by a thread with files,
  which the attachments enricher reads anyway — no extra body read), so a
  thread is looked at once when read in full: new mail, and already-sorted
  mail the next time a view loads it (no backfill). A message qualifies
  (`inviteCandidates`) when it is sortable (received, not Spam or Trash), its
  From is **DKIM-aligned** (`dkimAligned`: a verified signing domain equal to
  the From's or one inside the other — an unaligned invite could be anyone's,
  so the model's reading of the text stands; Cal.com is signed `cal.com`) and
  it has a calendar attachment (`text/calendar`, `application/ics`, or an
  `.ics` / `.ical` name) of at most `MAIL_INVITE_BYTES_MAX` (64 KB; real ones
  are ~1 KB).
- **Read** by the job `mail-sorting.invites` (`mailCache.attachmentBytes`,
  speculative priority): never in the enricher — the cache awaits enrichers
  inside a thread's read, an open too. Parsed by the file viewer's reader
  (`primitives/file-viewer/calendar`'s `parseIcs`: times pinned by UTC,
  TZID or the file's VTIMEZONE, never guessed); `inviteOfIcs` makes the
  event: title (SUMMARY), start / end (an all-day end is the last day),
  place (LOCATION, not a video link), organizer. A REPLY or COUNTER, a file
  with no event, or a start in a zone the file does not pin down stores
  nothing (the model's fact stands). Stored in `mail_invites` (user data).
- **Revisions** (`inviteFacts`): per UID across all messages, the highest
  SEQUENCE wins (a cancellation over an invite of the same one, then the
  newer message). Only the winner's message carries the event; a
  cancellation (METHOD:CANCEL or STATUS:CANCELLED) leaves none.
- **On the sort** (`applyInvites`, under the sort rows' lock): the fact and
  `kind`, `fact_by = invite`. Over the model's booking it stays a booking
  (its note and balance kept: `mergeInviteFact`); any other fact gives way.
  Called by the job, after every model answer (`writeOutcomes`) and by stage
  1's insert (a re-sort), so whichever lands last the invite wins.
- **Shown in Mail only** (the card, with Add to calendar, and Upcoming).
  Nothing is ever written to a calendar: invite spam is a known attack, so
  adding it stays the user's click.

## Upcoming's data (`mail.upcoming`, `server/internal/upcoming.ts`)

Design task 8. `mailUpcoming` (core) is an external `all` collection: every
`sorted` sort whose fact is dated and of an Upcoming kind (`UPCOMING_KINDS`:
event, booking, deadline, bill, renewal, delivery — never an offer, a code, a
receipt), of an account the Mail cache holds, joined in JS with its cached
thread (`upcomingRows`, pure): its sender, whether it is out of the Inbox
(`done`), unread; a message in Spam or Trash, or gone from its cached thread,
is left out; an evicted thread leaves the row with no sender and `done` null.
Kept from a day before now (`UPCOMING_PAST_MS`): the view's locked rule (on
or after Today, in the browser's day) decides what shows. Re-read on every
`onMailThreadsChanged` (a sort's answer notifies its threads; a triage op, a
sync step) — no clock on the server. Drawn by `mail/upcoming`.

## Parcels (`mail.parcels`, `server/internal/parcels.ts`)

Deliveries' data (drawn by `mail/deliveries`, whose CLAUDE.md has the
rules): every `sorted` delivery sort of the last 180 days, joined with its
cached thread like Upcoming's (`parcelMails`: Spam, Trash and gone messages
left out), grouped per account into parcels by shared order / tracking
numbers (`groupParcels`, core), less the cleared ones (`mail_parcel_clears`,
user data) and those past their keep window (`shownParcels`). A delivery
fact the model marked `impostor` is suspicious unless the user trusts its
sender (`mail_trusted_senders`, by the sort's sender key — Deliveries' Sender
is genuine, `POST /api/mail/sorting/senders/trust` and its undo; `parcelMails`'
`suspicious`): it joins its parcel without giving it links, a to-do or a
pickup point, a parcel only such mails make is flagged, and
`mail.deliveries-suspicious` lists who sent each. Both re-read on every `onMailThreadsChanged`; `parcels` also on a
Clear and its undo (the clear answers the keys it wrote; `POST
/api/mail/sorting/parcels/clear/undo` deletes exactly those). Any parcel
clears, delivered or not. Upcoming leaves out the messages the user hid
(`mail_upcoming_hides`, user data; `POST /api/mail/sorting/upcoming/hide`
and its undo), apart from Done. The section a parcel is in is the browser's (`parcelState`, by day).

## Trips (`mail.trips`, `core/internal/trips.ts`, `server/internal/trips.ts`)

Trips' data (drawn by `mail/trips`; design
`research/2026-12-11-apps-mail-trips.md`).

- **What the sorter reads**: a booking also has `type` (flight, train,
  bus, ferry, car, stay, table, activity, other — required in the model's
  answer, optional when stored, so older facts parse), `number`,
  `reference`, `from` / `to` / `city` (English city names),
  `previousStartsAt` (the mail says the time moved) and `parts` (the other
  legs one mail books: a return, a connection; ≤ 6). Every sort may carry a
  `journey` (`mail_message_sorts.journey`: a place and its days): any mail
  about a journey of the user's own, a friend's as much as a hotel's.
- **Grouping** (`groupTrips`, pure): reservations (a booking and each part)
  are one trip when they share a mail or a reference, their spans overlap or
  lie within a day (a stay spans check-in → check-out), or a leg to X is
  followed within 30 days by a leg leaving X. A table or activity then joins
  the trip whose span holds it (in its city, when it names one); a journey
  mail joins by its place and days and may widen the span. Only a group
  with a leg or a stay is a trip. Named by the stay's city, else the
  journey's place, else the first leg's `to`; id `t:<oldest booking
  message>`.
- **Items**: one per reservation, keyed by `number`, else by reference,
  type and route; the newest mail wins. A **changed reservation** keeps
  `was` (the mail's `previousStartsAt`, else the older mail's other start),
  who told and when; the newest change is the trip's `news`. A stay adds a
  check-out item.
- **Served** like parcels: every booking or journey sort of an account the
  cache holds, joined with its cached message (Spam, Trash and gone ones
  out), every trip (a few a year; the view hides past ones), re-read on
  every `onMailThreadsChanged`. `threadTrips` gives the deriver each
  thread's `trip`: the Inbox folds a trip's mail under one row (`mail/threads`).
- **New mail only**: past sorts stay (above), so trips come only from mail
  sorted after 2026-12-11.

## The hold: new mail is sorted before it shows (`server/internal/hold.ts`, design §2)

- **What is new**: a message the cache's change sync saw for the first
  time (`summarized`'s `arrived`: no stored summary of its thread held it,
  so it was never a row) dated less than an hour ago (`heldOnArrival`).
  Mail first seen through a fill, a re-list (a catch-up one included) or an
  open is never held.
- **Held**: stage 1 decides most new mail on the spot (never visible as
  held). What it leaves undecided is written `held`, `held_until` = learned
  + `MAIL_HOLD_MS` (45 s), queued at once, in one transaction with its
  deadline run. `threadDerived` leaves held messages out: a thread whose
  messages are ALL held is `held` (the cache's `MailDerivedRow.held`: no row
  of any window); a held reply in a thread already shown keeps its row as
  its earlier messages make it (no "sorting…" flicker).
- **Sorted in the sync tier**: `notifySortsQueued("new")` (heard by the
  desktop half) kicks `mail-sorting.model-new` — new mail's own lane (rows
  still `held`; the drain `mail-sorting.model` takes `sorting` rows), no
  settle window, serial, its bodies read by `mailCache.threadContent(id,
  { priority: "background" })` so it never waits behind old mail's
  speculative reads or batches. A held message's answer sorts it like any
  other.
- **The deadline** is a durable delayed job, `mail-sorting.hold-expired`
  (server, `runAt` = `held_until`, so a restart keeps it): every message
  still `held` past its deadline turns `sorting` and its thread is
  notified — it appears with "sorting…" and joins the drain (kicked), so a
  backlog of expired holds never queues ahead of mail still held. A held
  message that fails is `failed`, shown at once (and asked again on the
  schedule above).
- **Claude down**: held mail waits out its 45 s, then shows sorting; the
  health row counts held messages as waiting.

## The sorting check (`plugins/check`)

Design task 5: a developer-only view (`/mail/sorting-check`) that draws a
sample of the user's Inbox, sorts it, and has the user confirm or correct
each sort by hand; the numbers against the targets, and a replay of the
checked messages with the current rules and prompt (`check/e2e/replay.ts`).
Run the replay before changing the prompt or the rules. Its CLAUDE.md.

## Built-in rules (`plugins/rules`)

`MAIL_BUILT_IN_RULES` (core), contributed as `MailSorting.Rule`s: senders
seeded from the 90-day audit's top domains, only those whose mail is one
kind every time. Its test keeps ids unique and no domain or address claimed
twice. A rule for a sender that relays people's messages (LinkedIn's
`hit-reply@`) says `relaysPeople`: its bundle is decided, whether it needs you
is the model's — a rule never hides a person (the linkedin.com domain rule
sorted two relayed intro emails as Social on the real account, 2026-12-01).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Mail v2 sorting, browser half: registers the mail-sorting switch (on by default) and the mail-bundles setting (labels as bundles, per label) for Settings → Config, and the health report's Mail sorting row (absent while off; attention while Claude Code cannot run and mail waits, a message has waited over 5 minutes, or some could not be sorted; in progress while the model sorts). SortedMailCoverage: the footnote of a list read from the sorted mail (Upcoming, Deliveries) — older mail shows up once a list loads it, and how much loaded mail still waits for the model. Mail v2 sorting, server half: the mail_message_sorts, mail_sender_memo and mail_sender_rules tables (user data, kept in backups and forks), the MailSorting.Rule slot for built-in sender rules (data), and the Mail cache's row deriver — stage 1 on every summary the cache reads (each received message outside Spam and Trash sorted once from the user's rule for its sender, the most specific built-in rule or a settled sender memo; otherwise left sorting for stage 2) and the Bundle / Needs you / Sorting columns of every thread row (a bundled Gmail label first, else the newest sorted message's bundle). And mail.upcoming: the dated things in the sorted mail (a booking, an invitation, a deadline, a bill or renewal with its date, a delivery with its ETA — never an offer), each with its cached message's sender and whether it is Done, soonest first, re-read on every change the Mail cache announces, less the rows the user hid (POST /api/mail/sorting/upcoming/hide and its undo, the mail_upcoming_hides table; apart from Done). And mail.parcels: the parcels in the sorted mail — every delivery mail naming the same order or tracking number (the shop's confirmation, its shipping notice, the carrier's updates) merged into one, its steps, ETA, pickup point and code, what it asks of the user and its timeline; an impostor's delivery mail (its sender not the shop or carrier it claims) joins the parcel it names a number of, never giving it a link, a to-do or a pickup point, and a parcel only such mails make is flagged suspicious (its own Check the sender section); mail.deliveries-suspicious lists who sent each and who it claims to be; a delivered parcel kept 30 days, any other 90, unless cleared — any parcel, delivered or not (POST /api/mail/sorting/parcels/clear, the mail_parcel_clears table); an impostor's mail is confirmed once the user says its sender is genuine (POST /api/mail/sorting/senders/trust, the mail_trusted_senders table). And mail-sorting.thread: one thread's sort as the reader shows it — the message it is sorted by (its bundle, needs-you, who decided, its sender and the user's rule for them) and its newest fact with the links picked from that message. POST /api/mail/sorting/move (Move to another bundle: the thread's newest received message sorted by the user, never overwritten; with Always for this sender, the sender's rule and the sender's mail re-sorted to it locally, no model call; a bundled label taken off first; the correction recorded and the sender's memo started over), answered with its undo, and POST /api/mail/sorting/move/undo. POST /api/mail/sorting/resort (Sort again: every received message of a thread asked of the model afresh, its old sort dropped back to sorting and queued; held mail and a sort given with the mail left alone). A code's expiry re-files its thread out of the Inbox on time (mail-sorting.needs-until, a delayed job; never Done). Calendar invites: a received message's iCalendar attachment (text/calendar or application/ics, from a sender whose DKIM signature is aligned with its From, outside Spam and Trash, ≤ 64 KB) is read by the mail-sorting.invites job once its thread is read in full, and its event — start, end, zone, title, place, organizer — is the message's fact instead of the model's guess (a booking stays a booking); a later SEQUENCE of the same UID moves it to the newer message and a cancellation clears it. Shown in Mail only (the card, Upcoming): never written to a calendar. All behind Settings → Config → mail-sorting (off), with the mail-bundles setting for which labels act as bundles.
- Web:
  - Contributes:
    - `IdKinds.Kind` "msortfix"
    - `ConfigV2.WebRegister` "mail-bundles"
    - `ConfigV2.WebRegister` "mail-sorting"
    - `HealthReport.Row` "Mail sorting"
  - Uses:
    - `config_v2.ConfigV2`
    - `ids.IdKinds`
    - `network/live.useLive`
    - `network/live/live-state.foldResource`
    - `primitives/css/text.Text`
    - `primitives/relative-time.useNow`
    - `shell/health-report.HealthReport`
  - Exports (values): `SortedMailCoverage`
- Server:
  - Contributes:
    - `ids.kind` "msortfix"
    - `ConfigV2.Register` "mail-bundles"
    - `ConfigV2.Register` "mail-sorting"
    - `mail.row-deriver` "Sorting"
    - `mail.enricher` "Calendar invites"
    - `mail.enricher` "Sorting"
    - `mail.fold-rule` "Inbox bundles"
    - `resource.declare` "mail-sorting.pending-count"
    - `resource.declare` "mail-sorting.status"
    - `resource.declare` "mail-sorting.thread"
    - `resource.declare` "mail.deliveries-suspicious"
    - `resource.declare` "mail.parcel-names"
    - `resource.declare` "mail.parcel-names:rows"
    - `resource.declare` "mail.parcels"
    - `resource.declare` "mail.parcels:rows"
    - `resource.declare` "mail.trips"
    - `resource.declare` "mail.trips:rows"
    - `resource.declare` "mail.upcoming"
    - `resource.declare` "mail.upcoming:rows"
  - Uses: 33 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `apps/mail/cache` ×14
    - `config_v2` ×3
    - `database/derived-updated-at` ×2
    - `database/sql-column` ×2
    - `database` ×2
    - `ids` ×2
    - `infra/endpoints` ×2
    - `infra/jobs` ×2
    - `network/live` ×2
    - `database/sql-projection.nullable`
    - `infra/warmup.defineWarmup`
  - DB schema: `plugins/apps/plugins/mail/plugins/sorting/server/internal/tables.ts`
  - Exports (types):
    - `BatchItem`
    - `MailGivenSort`
    - `QueuedSort`
    - `SortOutcome`
  - Exports (values):
    - `_mailGivenSorts`
    - `_mailInvites`
    - `_mailMessageSorts`
    - `_mailParcelClears`
    - `_mailSenderMemo`
    - `_mailSenderRules`
    - `_mailSortCorrections`
    - `_mailTrustedSenders`
    - `_mailUpcomingHides`
    - `accountAddress`
    - `batchItems`
    - `giveSorts`
    - `MailSorting`
    - `MODEL_BATCH_MAX`
    - `outcomeOf`
    - `queueForModel`
    - `replayStage1`
    - `sortingEnabled`
  - Register:
    - `defineJob('mail-sorting.invites')`
    - `defineJob('mail-sorting.hold-expired')`
    - `defineWarmup('mail-sorting.resort-stale')`
    - `defineJob('mail-sorting.needs-until')`
  - Resources:
    - `mail-sorting.pending-count` (push, notified)
    - `mail-sorting.status` (push, notified)
    - `mail-sorting.thread` (push, notified)
    - `mail.deliveries-suspicious` (push, notified, capped: SUSPICIOUS_DELIVERIES_MAX)
    - `mail.parcel-names` (keyed)
    - `mail.parcel-names:rows` (keyed, point)
    - `mail.parcels` (keyed)
    - `mail.parcels:rows` (keyed, point)
    - `mail.trips` (keyed)
    - `mail.trips:rows` (keyed, point)
    - `mail.upcoming` (keyed)
    - `mail.upcoming:rows` (keyed, point)
  - Routes:
    - `POST /api/mail/sorting/move`
    - `POST /api/mail/sorting/move/undo`
    - `POST /api/mail/sorting/resort`
    - `POST /api/mail/sorting/parcels/clear`
    - `POST /api/mail/sorting/parcels/clear/undo`
    - `POST /api/mail/sorting/upcoming/hide`
    - `POST /api/mail/sorting/upcoming/hide/undo`
    - `POST /api/mail/sorting/senders/trust`
    - `POST /api/mail/sorting/senders/trust/undo`
- Machine:
  - Uses:
    - `conversations/runtime-sdk.heldAtClaudeLimit`
    - `network/live.serveValue`
  - Exports (values):
    - `callModel`
    - `kickModel`
    - `userZone`
  - Register:
    - `defineJob('mail-sorting.model')`
    - `defineJob('mail-sorting.model-new')`
    - `defineJob('mail-sorting.retry-failed')`
- Core:
  - Uses: 26 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `network/live` ×4
    - `primitives/file-viewer/calendar` ×4
    - `apps/mail/cache` ×2
    - `fields/text/config` ×2
    - `ids` ×2
    - `packages/wall-clock` ×2
    - `ui/icons` ×2
    - `apps/mail/provider.roleMailboxId`
    - `config_v2.defineConfig`
    - `fields/bool/config.boolField`
    - `fields/date/config.dateField`
    - `fields/json/config.jsonField`
    - `fields.nullable`
    - `infra/endpoints.defineEndpoint`
    - `packages/list-bound.cappedList`
  - Exports (types):
    - `GivenWhen`
    - `MailBookingFact`
    - `MailBundle`
    - `MailBundleId`
    - `MailBundleSettings`
    - `MailDeliveryFact`
    - `MailDeliveryTodo`
    - `MailFact`
    - `MailFactKind`
    - `MailFactLink`
    - `MailGivenFact`
    - `MailGivenJourney`
    - `MailInvite`
    - `MailInviteFact`
    - `MailInviteReading`
    - `MailInviteRow`
    - `MailJourney`
    - `MailLinkAction`
    - `MailMessageSort`
    - `MailMoney`
    - `MailParcelNameRow`
    - `MailParcelRow`
    - `MailPendingCount`
    - `MailSenderMemo`
    - `MailSenderRule`
    - `MailSenderTrustUndo`
    - `MailSortBy`
    - `MailSortCorrectionId`
    - `MailSortingStatus`
    - `MailSortRule`
    - `MailSortRuleMatch`
    - `MailSortState`
    - `MailSortUndo`
    - `MailThreadSort`
    - `MailTravelType`
    - `MailTripRow`
    - `MailUpcomingRow`
    - `ModelFact`
    - `ModelWhen`
    - `ParcelClearUndo`
    - `ParcelDetail`
    - `ParcelEvent`
    - `ParcelKey`
    - `ParcelMail`
    - `ParcelSection`
    - `ParcelState`
    - `ParcelTodo`
    - `SuspiciousDelivery`
    - `TripDetail`
    - `TripIcon`
    - `TripItem`
    - `TripMail`
    - `UpcomingHideUndo`
    - `UpcomingKind`
  - Exports (values):
    - `addressDomain`
    - `bundleFolds`
    - `clearMailParcel`
    - `dkimAligned`
    - `factNeedsUntil`
    - `factOfGiven`
    - `factWhen`
    - `GivenJourneySchema`
    - `GivenWhenSchema`
    - `groupParcels`
    - `groupTrips`
    - `heldOnArrival`
    - `hideMailUpcoming`
    - `inPersonPlace`
    - `instantOfWhen`
    - `inviteFacts`
    - `inviteOfIcs`
    - `isCalendarAttachment`
    - `isParcelId`
    - `isSortable`
    - `isTripId`
    - `isUpcomingFact`
    - `journeyOfGiven`
    - `JourneySchema`
    - `labelBundle`
    - `labelIsBundled`
    - `labelOfBundle`
    - `listIdOf`
    - `MAIL_BOOKING_PARTS_MAX`
    - `MAIL_BUNDLE_IDS`
    - `MAIL_BUNDLES`
    - `MAIL_DELIVERY_TODOS`
    - `MAIL_FACT_KINDS`
    - `MAIL_FACT_LINKS_MAX`
    - `MAIL_HOLD_MS`
    - `MAIL_INVITE_BYTES_MAX`
    - `MAIL_LINK_ACTIONS`
    - `MAIL_NEW_WITHIN_MS`
    - `MAIL_PENDING_WHERE`
    - `MAIL_SORT_BY`
    - `MAIL_SORT_STATES`
    - `MAIL_THREAD_SORT_REFUSALS`
    - `MAIL_TRAVEL_TYPES`
    - `mailBundlesConfig`
    - `MailFactLinkSchema`
    - `MailFactSchema`
    - `MailFactTimeError`
    - `MailGivenFactSchema`
    - `mailInboxFoldOf`
    - `mailParcelNames`
    - `mailParcels`
    - `mailPendingCount`
    - `MailPendingCountSchema`
    - `MailSenderTrustUndoSchema`
    - `mailSortCorrectionIdKind`
    - `mailSortingConfig`
    - `mailSortingStatus`
    - `MailSortingStatusSchema`
    - `MailSortUndoSchema`
    - `mailSuspiciousDeliveries`
    - `mailThreadSort`
    - `MailThreadSortSchema`
    - `mailTrips`
    - `mailUpcoming`
    - `matchRule`
    - `MEMO_AGREE_MIN`
    - `mergeInviteFact`
    - `ModelFactSchema`
    - `ModelWhenSchema`
    - `moveMailSort`
    - `PARCEL_EVENTS_MAX`
    - `PARCEL_ID_PREFIX`
    - `PARCEL_KEEP_DELIVERED_MS`
    - `PARCEL_KEEP_MS`
    - `PARCEL_SECTIONS`
    - `ParcelClearUndoSchema`
    - `ParcelDetailSchema`
    - `parcelDue`
    - `parcelInProgress`
    - `parcelKeysOf`
    - `parcelState`
    - `resortMailThread`
    - `ruleMatches`
    - `senderKeyOf`
    - `senderOfKey`
    - `SORT_WAIT_ATTENTION_MS`
    - `stage1`
    - `storedFactOf`
    - `SUSPICIOUS_DELIVERIES_MAX`
    - `suspiciousDeliveries`
    - `threadDerived`
    - `threadLabelBundle`
    - `threadParcels`
    - `threadTrips`
    - `TRIP_ICON_REFS`
    - `TRIP_ICONS`
    - `TRIP_ID_PREFIX`
    - `TRIP_ITEMS_MAX`
    - `TRIP_MAILS_MAX`
    - `TripDetailSchema`
    - `trustMailSender`
    - `undoClearMailParcel`
    - `undoHideMailUpcoming`
    - `undoMailSortMove`
    - `undoTrustMailSender`
    - `UPCOMING_KINDS`
    - `UPCOMING_PAST_MS`
    - `UpcomingHideUndoSchema`
    - `upcomingTitle`
- Cross-plugin:
  - Uses tokens: `ui/tokens/density --space-md`
  - Imported by:
    - `apps/mail/deliveries`
    - `apps/mail/facts`
    - `apps/mail/fixtures`
    - `apps/mail/sorting/check`
    - `apps/mail/sorting/rules`
    - `apps/mail/threads`
    - `apps/mail/trips`
    - `apps/mail/unsubscribe`
    - `apps/mail/upcoming`
- Sub-plugins:
  - **`check`** — Mail sorting's hand check, browser half (developer only): the Sorting check pane at /mail/sorting-check — switch sorting on, draw a sample (the Inbox's newest 200 conversations read and sorted…
  - **`rules`** — Mail sorting's built-in sender rules, as MailSorting.Rule data: well-known senders (GitHub and npm to Code, social networks to Social, banks to Money, ticketing to Going out, Google's sign-in alerts…

<!-- AUTOGENERATED:END -->
