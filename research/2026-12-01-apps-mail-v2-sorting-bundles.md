# Mail v2: sorting mail into the Inbox and bundles, facts, Upcoming, unsubscribe

Attempt att-1796134811-xo7vsy, under the Mail rebuild task task-1795696085-h3dxle. Tasks 1
(att-1796136977-1447nn), 3 (att-1796138832-qopeop), 4 (att-1796141176-zzwoho) and 8 (att-1796141176-mtaq7y) are built; where they depart from this text,
the text below was corrected and says so ("Built:").

## Context

Mail v1 is live on main: there is no mailbox mirror, every DataView window is answered from a
per-query cache filled from Gmail on demand, rows are sorted by date only, and live sync and
push keep it fresh. Design: `research/2026-11-26-apps-mail-on-demand-cache-provider.md`.

v2 adds the smart layer the user approved in prototype proto-1795656296-rtsmk5, round 4
(ba-1796134572-e6hkpy). The decisions are on the session page block-f1f48a14 ("Decided": V1–V16
and the per-feature picks of Dec 1). The audit is on block-09968e82, and the AI rules are on the
Parking page ("Mail: every message processed once by an AI model").

**The experience:**

- **The Inbox shows only what needs you, and people's own mail:** a code in use, bills and
  deadlines to act on, a person asking something, real security alerts — and every message a
  person wrote to you (Direct: no bundle). Bookings and deliveries already confirmed live in
  Upcoming, not the Inbox (the user's hand check, V18).
- **Everything else sits in exactly one bundle.** Each bundle is shown as one row that opens in
  place, inside the date sections, at the time of its newest mail. The bundles are Code, Going
  out, Reading (newsletters), Promotional, Purchases, Money, Account & security, Social, Updates
  (service notices) and Other (fits nothing: the signal to refine the bundles). Every Gmail user
  label is a bundle too, unless switched off. (Split and extended after the hand check, V18:
  `plugins/apps/plugins/mail/plugins/sorting/CLAUDE.md`, "The bundles".)
- **Rows carry one plain grey fact**, and the reader shows one card.
- **Upcoming** lists dated things.
- **Unsubscribe** is a hover action.
- **New mail arrives already sorted** (held at most ~45 s), and old mail is sorted as it loads.

**What the build must keep from v1 and the user's rules:**

- **Each message is processed once.** Its full read is shared with the reader and the
  attachment chips.
- **No backfill.**
- **Rows are usable while pending.**
- **Nothing is ever marked Done automatically**, and there are no "Mark done" suggestions.
- **No phishing layer of our own (V15).** Spam never enters a bundle.
- **Bundles and "needs you" are DataView fields and filters**, so views stay arbitrary.
- **Sorting is still by date only**, except for Upcoming (below), which reads local data.

The prototype has two spots that predate the later decisions. The build follows the decisions:

- **V14 (needs you):** its `bundleKey` lets a label bundle swallow mail that needs you. In the
  build, mail that needs you keeps its own row even under a label.
- **V15 (no phishing layer):** it still draws "Suspicious sender" and the phishing card. Both
  are dropped.

## What the user writes, as code

The aspiration the pieces below serve:

```ts
// mail/sorting/core: the Inbox is a locked view like any other; folding is a view setting
const inbox: MailBuiltInView = {
  id: "inbox", name: "Inbox",
  view: {
    where: mailboxIs("INBOX"),
    groupBy: { fieldId: "date", groupingId: "smart" },
    fold: { by: "bundle", keep: or(eq("needsYou", true), eq("sortState", "sorting")) },
  },
};
// a bundle is a saved view over the Bundle field
const code = bundleView("code"); // where: mailbox INBOX AND bundle = "code"
// Upcoming is a view of another source: dated facts, sorted by their date (local data)
const upcoming = { source: "upcoming", view: { where: whenIs("upcoming"), groupBy: { fieldId: "when", groupingId: "agenda" } } };
```

```ts
// a stage-1 rule is data, contributed by a plugin (rules are an open set)
MailSorting.Rule({ id: "github", match: { fromDomain: ["github.com"] }, bundle: "code", extract: "pr" });
```

## 1. The sorting pipeline

### Units and words

- **A message is sorted once.** The result is a **sort** row: `(account, messageId)` to
  `{ state, bundle, needs, needsUntil, kind, fact, by, model }`.
  - The thread's row derives its fields from its messages' sorts (§1.5).
  - "Sort" is the one name used throughout: table `mail_message_sorts`, field `sortState`,
    plugin `mail/sorting`. "Classification" is not used.
- **States:**
  - `held`: new mail that is not sorted yet and still inside its hold.
  - `sorting`: not sorted yet, and shown with the "sorting…" mark.
  - `sorted`.
  - `failed`: the model answered something unusable twice. The message is shown as sorting
    with its reason, and the failure is reported.
- **`by`:**
  - `label`: a bundled Gmail label.
  - `rule`: a user rule ("Always for this sender") or a built-in rule.
  - `memo`: learned from earlier sorts of the same sender.
  - `model`: Haiku.
  - `user`: "Move to another bundle".
- **What gets sorted:** received messages that are not in Spam or Trash. Sent mail and drafts
  are never sorted. A message moved to Spam later keeps its sort, but Spam rows never show
  bundles: the Inbox filter excludes Spam, and bundle views carry the locked not-Spam/Trash
  rule.

### Stage 0: row data, at zero extra Gmail cost

The thread's metadata read (`threads.get format=metadata`, 40 units, already paid for every row
by v1) gains headers. `SUMMARY_HEADERS` in
`providers/plugins/gmail/server/internal/summary.ts` adds:

- `List-Unsubscribe`
- `List-Unsubscribe-Post`
- `List-Id`
- `Auto-Submitted`
- `Precedence`

A metadata read costs the same whatever headers it asks for.

These headers are carried **per message** in `ThreadSummary.messages[]`, together with each
message's `from` address. Today only the thread's participants are kept. The places to change
are `provider/core/internal/model.ts` (`ThreadSummary`), `cache/.../stored-summary.ts` and
`provider/core/internal/summary.ts` (`deriveThreadSummary`, for the fake and local providers).

Threads already in the cache lack these headers. They are re-read lazily: the summary schema
gets a version, and a summary older than it counts as stale on its next read. That is the
existing stale-summary path, so no backfill job is needed.

### Stage 1: label, rules and memo (synchronous, no I/O, in `upsertSummaries`)

> **Changed 2026-12-15 (the user's call):** Haiku sorts every mail. The
> built-in sender rules, the sender memo and "Always for this sender" are
> removed (stage 1 below now only writes the row and queues it; a move
> changes that one message only and is recorded as a correction). Cause: the
> `kessel.media → Reading` domain rule filed Kessel's own newsletter
> recommendations, a promotion, under Reading; on main 24% of sorted mail
> never reached the model and 29% more had its bundle fixed by a rule.

Built: stage 1 does not plug in as an enricher. The cache gained a second seam,
`MailRowDerivers.Deriver` (`summarized(account, summaries)` awaited in `upsertSummaries`,
`rows(account, summaries)` for the derived columns), because a sort is per message, lives in its
own table and reads no content. Stage 2 will still be the `sorting` enricher. Stage 1 does three
batched reads (sorts already made, user rules, memos) and one insert per summary write.

For each new message id in a summary (the one place new ids appear, per the cache survey:
`fetchSummaries` then `upsertSummaries`), the steps below run in order. The first one that
decides the bundle wins.

1. **Bundled label (V13).** The thread's topmost user label that acts as a bundle (it, or the
   nearest ancestor that has a setting). The bundle becomes `l:<labelId>`.
   - Built: "topmost" is the topmost bundled label on each label's path (Work/Project A folds into
     Work while Work is bundled); of several labels, the shallowest, then by name. Never stored:
     stage 1 stores the rule/memo decision, the label is laid over it at read time.
   - The label does not decide **needs** (V14). Needs still comes from the steps below, so mail
     from a person under "Work" stays in the Inbox.
2. **User rule** for the sender (`mail_sender_rules`, from "Always for this sender"). This sets
   both the bundle and needs.
3. **Built-in rules**, contributed as `MailSorting.Rule` data. Each rule matches on
   `fromDomain` / `fromAddress` / `listId` / header presence, and sets a bundle and the fact
   kind to extract (if any). Examples:
   - `github.com` and `npmjs.com` go to Code.
   - `accounts.google.com` "Security alert" goes to Account & security with kind `alert`.
   - A short list per bundle seeded from the audit's top senders.
   - Built (task 3): a domain rule must not hide a person whose message a platform relays.
     On the real account the `linkedin.com` rule sorted two intro emails sent through
     `hit-reply@linkedin.com` as Social, needing nothing. A rule can now say `relaysPeople`
     (bundle decided, needs left to the model); LinkedIn's relay addresses have one.
4. **Sender memo** (`mail_sender_memo`, keyed by `List-Id` else the sender address). After two
   model sorts of a sender agree on the bundle, and no user move disagreed, its bundle is
   reused without a model call.
   - The memo also records whether this sender's mail has **ever** carried needs or a fact.
     A sender that never has is "plain".

A message is **done at stage 1** when the bundle is decided **and** no fact or needs can be
expected. The cases are:

- the decision came from a user rule;
- it came from a plain memo;
- it came from a built-in rule with no fact kind.

Otherwise it goes to stage 2.

**Heuristics stage 1 never treats as final.** A message with neither `List-Unsubscribe` nor
`List-Id` nor `Auto-Submitted`, from an address the memo has not seen, is a likely person. It
goes to stage 2 because the model decides needs and extracts deadlines.

### Stage 2: full read and Haiku

- **The full read is the existing enricher read.** The pipeline is a `MailEnrichers.Enricher`
  (id `sorting`) whose `wants(summary)` is true when some message has a sort in `held` or
  `sorting`.
  - `enrichOne` already reuses a stored body when it still answers the summary. Otherwise it
    does the reader's own fetch and stores it in `mail_thread_bodies`, so the reader opens
    instantly later.
  - Change: a one-message thread (88% of mail) is read with `messages.get full` (60 units)
    instead of `threads.get full` (120). That is a provider method, `getMessageContent`,
    stored as the thread's content when the thread has one message. It halves the per-message
    cost.
  - The enricher contract gains a **priority** input, so the hold can use the sync tier
    (§2).
  - Built (task 1) — what task 3 must cover: a message gets a stage-1 sort only when the cache
    reads its summary fresh with sorting on. Mail cached before (its summary of an older schema,
    re-read only when a fill places it or the thread is opened — a locally maintained Inbox is not
    re-listed) or seen while sorting was off has **no sort row**, and its thread reads
    `sorting`. So `wants` must also be true for a sortable message with no sort row, and stage 2
    runs stage 1 first on it (the full read has every header).
- **Built (task 3): the enricher only reads and queues; the call is a job.** The enricher
  contract gained `wants(summary, derived)` (the thread's derived columns: stage 2 wants a
  thread whose `sortState` is `sorting`) and `derive(content, { accountId, summary })`. Its
  `derive` runs stage 1 on messages with no sort, sets `queued_at` on the ones still sorting and
  enqueues `mail-sorting.model` (serial, its enqueues settled 3 s so a batch fills); the call does not run inside `derive`, because
  `heldAtClaudeLimit` needs a job's `ctx.sleep` and a 5–30 s call would hold the one enrichment
  run every other enricher's rows wait on. The job (`seconds`) sorts one batch per
  run and enqueues the next while some are queued; it reads each body back through
  `mailCache.threadContent` (stored, else re-read at speculative priority). A summary of an
  older schema is re-read (40 units) before the enrichment run reads its thread in full, since
  a locally maintained Inbox is never re-listed. The **priority input** is not added yet: every
  stage-2 message today is old mail (the hold, task 4, brings sync-learned mail and needs it).
- **The model call.** It uses `runClaudePrint({ tier: "haiku" })` with no tools (as
  `conversation-category`'s classify job does), wrapped in `heldAtClaudeLimit`.
  - The input is:
    - From, To or Cc-me, Subject, Date, the list headers and the Gmail category label;
    - the message's text part, reduced to 6,000 characters (quoted history and signatures
      stripped by the reader's existing text extraction);
    - the user's corrections for this sender's domain (at most 10, as examples);
    - the bundle list with one line each.
  - The output is a JSON object validated by a zod schema: `{ bundle, needs, kind, fact }`
    (§4).
  - A generic piece is added here: `runClaudePrint` gains an `output: ZodType` option. It
    parses the reply, retries the parse once, and throws a typed `ClaudeOutputError`. The
    classify job and others hand-parse today.
    - Built: the schema is the session's `outputFormat` (as `runClaudeReadOnly` already did),
      so Claude Code itself makes the model answer through it; the result is parsed with the
      same schema and `ClaudeOutputError` thrown if it still does not fit. No retry of our own:
      the job counts an unusable answer per message, `failed` at the second.
  - Built: the model never writes an instant. It answers each time as a clock face
    (`{ date, time?, zone? }`) and `storedFactOf` turns it into one; the model's fact schema and
    the stored one are made by one factory over the time field's type. The user's zone is the
    backend's (it runs on their computer). The date it reads is the message's, as a clock face
    in that zone with its weekday. User corrections are not in the prompt yet (none exist before
    task 7).
- **Batching.**
  - New mail is sent **one message per call**, for latency.
  - Old mail is sent in batches of up to 8 messages per call: the prompt is a JSON array and
    the answer is a map by message id. This divides process spawns and system-prompt tokens
    by about 8.
- **Untrusted input.** The body is data inside a fenced block, the call has no tools, and the
  output is schema-checked enums and short strings.
  - A mail that talks the model into "needs you" only misfiles itself.
  - Card links (Track, Open on GitHub, Book) are taken from the message's own links, matched
    by the model's answer against the parsed link list, never typed by the model. They are
    shown with their domain.
- **After the answer.** The steps run in this order:
  1. Write the sort (`by: "model"`).
  2. Update the sender memo (counts, plain or not).
  3. Notify the thread.
  - Built: one transaction for 1 and 2. A message whose bundle a built-in rule chose (a rule
    expecting a fact) is given to the model as decided and keeps `by: "rule"`; it teaches the
    memo only `ever_needs` / `ever_fact`, never a bundle.
  - Built: failures. Claude Code not ready stops the drain with no attempt spent. A failed
    call counts an attempt on each message of the batch and throws (the job retries, 3
    attempts); `failed` at the third. An unusable answer (outside the schema, none for a
    message, a time that is no instant) is `failed` at the second.

### Cost per message (Gmail units, Claude calls)

| Message | Gmail | Claude |
|---|---|---|
| Any new message (row read by sync, already paid in v1) | +0 | 0 |
| Sorted at stage 1 (label, rule, plain memo) | +0 | 0 |
| Stage 2, one-message thread | +60 (`messages.get full`) | 1 Haiku call (~2.5k tokens in, ~150 out; about $0.003 at Haiku API prices, logged per call by the claude-cli call log) |
| Stage 2, longer thread | +120 (`threads.get full`), or +0 when the body is already cached | 1 call |
| Old mail in a batch of 8 | +60–120 each | 1/8 call each |

The audit's ~24 new messages a day give, at worst, ~24 × 120 ≈ 2,900 units a day (under 50 s
of one minute's budget) and ≤ 24 Haiku calls a day. Once memos settle (most senders are repeat
bulk senders), the expected figures are about 8–12 model calls and about 700 units a day.

Old mail is cheapest when rows are sorted from stage 1 alone, and the audit says 80% is bulk
from repeat senders. Only unknown senders and fact-bearing mail spend the idle tier (~5 full
reads a minute today, rows on screen first, as in v1).

### Corrections ("Move to another bundle", "Always for this sender")

> **Changed 2026-12-15 (the user's call):** Haiku sorts every mail. The
> built-in sender rules, the sender memo and "Always for this sender" are
> removed (stage 1 below now only writes the row and queues it; a move
> changes that one message only and is recorded as a correction). Cause: the
> `kessel.media → Reading` domain rule filed Kessel's own newsletter
> recommendations, a promotion, under Reading; on main 24% of sorted mail
> never reached the model and 29% more had its bundle fixed by a rule.

- **Move (reader chip menu).** This writes the message's sort with `by: "user"`. A user sort is
  never overwritten.
  - It sets `bundle`, and `needs` = whether the user picked "Inbox, on its own".
  - It records a correction row (`mail_sort_corrections`: sender key, from → to, at). Corrections
    feed the model's examples for that domain and reset the sender memo's agreement count.
- **"Always for this sender."** This also upserts `mail_sender_rules` (sender key → bundle and
  needs).
  - Stage 1 applies the rule to that sender's future mail.
  - **Already-sorted** messages from the sender are not re-run through the model. They are
    re-derived locally: one SQL update of their sorts where `by` ∈ {memo, model, rule}. This is
    exact and free.
- **Undo** reverts both writes through the existing triage undo (the write goes through the
  optimistic mutation layer like every v1 action).
- **Labels.**
  - A label-bundled message's bundle comes from the label, so moving it to a built-in bundle is
    offered as "Remove the label and move".
  - Switching a label's bundle mode is the per-label toggle (below).

### Labels as bundles

- **Setting.** Config `mail-bundles` (config_v2, user layer) holds:
  `{ labelsAreBundles: boolean (default true), labels: { [labelId]: boolean } }`.
  - A sub-label follows its nearest ancestor that has a setting (as in the prototype's
    `lBundled`).
  - It is toggled from the bundle row's ⋯ menu, the sidebar label's ⋯ menu, and Settings.
- **Not stored per message.** The bundle a label gives is derived at read time from the
  thread's current labels and the config, so a toggle re-folds every row at once with no
  writes.
- **Thread `bundle` field.** Its value is `l:<labelId>` when a bundled label applies, and is
  presented as "<Label name>" with the label's colour.

### 1.5 A thread's fields (what the row and filters see)

A row is a thread. Its v2 fields are derived in `rowOf()` from its **received messages' sorts**,
newest first (Built: all received messages, not only the Inbox's, so a thread keeps its bundle in
Done or a label view too; a received message with no sort yet reads as sorting):

- **`sortState`** is `sorting` when the newest received message is `sorting` or `failed`, and
  `sorted` otherwise.
  - A thread whose only new content is `held` is hidden (§2).
  - A **reply** that is held, in a thread already shown, keeps showing the thread as derived
    from its last sorted message. So there is no "sorting…" flicker on a thread already in
    view.
- **`bundle`**: a bundled label first, otherwise the newest sorted message's bundle.
- **`needsYou`**: the newest sorted message's `needs`, while `needsUntil` (codes: their expiry)
  is in the future.
  - An expired code drops out of the Inbox into its bundle, as in the prototype (c2,
    "Expired yesterday", under Account & security).
  - This is a re-filing, not Done. A scheduled job at `needsUntil` notifies the thread; there
    is no polling.
- **`kind`** and **`fact`**: the newest message's fact that has a kind (Built: the newest
  SORTED message with a fact; `fact` is carried opaque by the cache, parsed by `mail/sorting`). For example, the
  latest delivery step or the latest PR state.
- **`when`**: `fact.startsAt ?? fact.dueAt ?? fact.expiresAt`, used by Upcoming and the "Date in
  mail" filter.

These fields join `MAIL_THREAD_FIELDS` in `cache/core/internal/threads.ts` (Built in task 1:
`bundle`, `needsYou`, `sortState`; `kind` and `when` join with the facts in task 3, since nothing
can fill them before. `bundle` is a text column — its values are open, `l:<labelId>` — named by
the list):

| Field | Type |
|---|---|
| `bundle` | enum: the 8 built-ins plus one option per bundled label, with icons and colours |
| `needsYou` | bool |
| `sortState` | enum |
| `kind` | enum |
| `when` | date |

`fact` is a carried field, not filterable.

The enricher survey found that `rowOf` / `enrichmentsOf` hard-code the attachments enricher's
fields. This step makes them generic: each enricher declares the row columns it contributes, and
the attachments enricher becomes the first user. (Built: `MailEnricher.row(data | null)`; the
sort's columns come from the row deriver instead.)

## 2. The 45 s hold, live sync and push, Claude down

- **What counts as new.** A message is new when it first appears through **sync**
  (`applyThreadChanges` → `fetchSummaries`) and is less than 1 h old.
  - A message first seen through a fill or re-list (old mail scrolled into view) is never held.
    It starts at `sorting` (V5: old mail is shown at once, sorted best-effort).
- **Holding.** A new message's sort row is created in `held` with
  `heldUntil = learnedAt + 45 s`. The derivation (§1.5) hides a thread whose only unsorted
  Inbox content is held.
  - Hidden means its `mail_query_members` row exists but the window SQL filters it out (one
    `NOT EXISTS` on held sorts). The Inbox's member bookkeeping is unchanged.
  - Built (task 4): not SQL — the cache never names sorting's tables. The deriver answers a
    thread `held` (`MailDerivedRow.held`: its received messages are all held), and the window's
    `pick` skips it and reads on (as for a residual), `missing` counting through `pick`. "New" is
    known from the cache: `summarized` gets `arrived`, the message ids the change sync sees for the
    first time (no stored summary of the thread held them), so a message already shown is never
    held. A thread is hidden only when ALL its messages are held (one the user started stays a
    row). A held message is queued at once, its deadline run enqueued in the same transaction.
- **Sorting a held message.**
  - It first runs stage 1, synchronously inside the sync step. Most new mail is decided here
    and is never visible as held.
  - Otherwise the sorting enricher is asked at **background (sync) priority**, never the
    speculative tier, so new mail does not wait behind old mail. This reuses v1's tier order:
    foreground, then sync, then idle.
    - Built (task 4): not through the enricher (its queue is the rows on screen, and a held
      thread is on none; its one run would also finish a speculative read first). New mail has
      its own model lane, `mail-sorting.model-new` (rows still `held`; the drain takes `sorting`
      rows, so an expired hold joins it and a backlog never queues ahead of mail still held), no
      settle window, kicked by stage 1 itself, reading the body with
      `mailCache.threadContent(id, { priority: "background" })`.
  - Expected time: push about 1.3 s, plus the full read (about 0.3 s), plus Haiku (about 3–8 s).
    That is well inside 45 s.
- **The deadline.** When a message is held, one job `mail-sorting.hold-expired` is scheduled at
  `heldUntil` (a delayed run of `defineJob`, not a timer in memory, so a restart keeps it).
  - When the job runs, a message still `held` flips to `sorting`, and the thread is notified. It
    appears with "sorting…", then moves to its bundle once sorted.
  - If the message was sorted earlier, the job does nothing.
- **Without push.** v1's 30 s check while Mail is open (or 10 min in the background) decides
  when a message is learned. The hold counts from then, so it never adds more than 45 s to v1's
  delay.
- **Claude unavailable** (signed out, usage limit, CLI failing):
  - Stage 1 keeps working. Labels, rules and memos still sort most mail with no model.
  - Stage 2 messages pass their hold and show "sorting…".
    - A usage limit is waited out by `heldAtClaudeLimit` (no attempt spent).
    - Other failures are retried by the job's own attempts with backoff. That is a bound around
      a third party, not a fix.
    - After the last attempt a message is `failed`. It is still shown as "sorting…", with the
      reason in the tooltip.
    - When `onClaudeCodeReady` fires, `sorting` and `failed` messages are re-queued once.
  - The health report gains a **Mail sorting** row. It shows attention while any message has
    waited more than 5 min, or while Claude Code is not ready and messages wait. It names the
    count and the reason.
    - Built: also attention while any message is `failed`; in progress (blue) while messages
      wait; ok with the day's model sorts. Its value (`mail-sorting.status`) is served by the
      desktop half (`needsMachine`: it asks whether Claude Code can run), so a browser host
      draws no row.
  - Nothing is ever dropped into a bundle unseen. A message whose needs is unknown stays in the
    Inbox (`keep` includes `sorting`), so a person is never hidden by an outage.

## 3. The Inbox's "needs you OR one row per bundle" shape

**Data side (Mail cache).** The new fields are **local**: Gmail cannot filter on them.

- `compileQuery` today answers query / nothing / refused. The cache now splits a `where` into a
  **provider part** and a **local residual** over the derived columns.
  - The provider part compiles as today.
  - The residual is checked per row with `matchesFilter` (`network/live/filter/core`).
- **Coverage of a residual query is its base query's coverage.**
  - `Code` = (`in:inbox`) ∧ (`bundle = code`) reads the Inbox's members and filters them in SQL.
    Because the Inbox is the home view, its coverage is usually there already, so bundle views
    are mostly pure SQL.
  - When a fill is needed, it pages the base query until `limit` rows pass the residual or the
    base is exhausted.
- **Rows whose residual value is unknown** (`sorting`) do not match a positive residual (they
  are not in "Code" yet). They join through `notify` once sorted.
- **Whether a residual query is locally maintained.** It is, if its base is (the derived columns
  change only through sorts, which notify).
- **Cost of a cold bundle view.** Without an Inbox cache it costs as much as scrolling the Inbox.
  A later optimisation, not needed now: narrow the provider part with the memo's known senders
  for that bundle.
- **Built (task 1), and wrong above: "usually there" does not hold for a sparse bundle.** The
  Inbox's coverage is only as deep as it was scrolled (27 threads on a fresh cache), and a
  residual window of 25 rows fills until 25 pass. For a rare bundle (2 Money threads in the
  first 27 on the real account) that pages most of the 3,397-thread Inbox, ~1,085 units a page
  (leaving the view cancels it). An external window cannot answer "fewer than the limit, more may
  come" today: fewer rows read as complete. So **before task 6 offers bundle views**, either the
  live API gains a partial window answer (a bounded number of base pages per read, `canGrow`
  kept) or the memo-narrowed provider query lands. Not exercised on the real account.

- **Built (task 6): the bounded fill is by candidates, not a partial window.** A row
  deriver may name every thread its columns pass a residual for
  (`MailRowDeriver.candidates`; sorting: the threads with a sorted message in
  the bundle). The fill reads on only while a cached candidate may still lie
  below the base query's floor; otherwise the window answers short and
  whole. Exact for what a bundle can show (only sorted, so cached, mail is in
  one), with no change to the live protocol. A thread evicted from the cache
  is in no bundle view until a listing brings it back.

**View side (DataView): a generic primitive, "fold by a field".** This is the missing piece. It
generalises today's `fold` (`ViewState.fold = { keep, limit }`, which turns unkept rows into
"… N more" per section) and today's `aggregate` (×N, per section, no expansion):

```ts
ViewState.fold = { keep?: FilterGroup; by?: FieldId }   // `by` is new
```

- **Grouping.** When `by` is set, rows that fail `keep` are collected per value of `by` into one
  **fold row** per value.
- **Placement is window-wide, not per section.** A fold row sits at its first member in the
  view's order, inside that member's section.
  - With date-desc paging that is the bundle's newest mail (V16). It is exact because the date
    grouping is `monotone`.
  - Members loaded later (older pages) join the same fold row; they never start a second one.
- **Expansion.** A fold row expands in place to its loaded members, drawn as ordinary rows with
  the expand state kept in the view's expand map, like `attach`. It is allowed on live sources,
  since it works on loaded rows only.
  - When the window can still grow, the expanded fold ends with "Open <value> as a view". That
    opens the saved view `where ∧ by = value`, which pages its own members.
- **Content.** The fold row draws the value's option (icon, colour, name), its loaded member
  count, unread count and senders by default.
  - A source can pass `foldRow?: (value, members) => ReactNode` for more. Mail's peek ("Next: Sat
    · Salsa class", "1 PR waiting on you") is computed from the members' facts.
  - Bulk actions on the fold row (Done all, Mark all read) are the existing bulk-selection
    actions applied to the members.
- **Counts.** A fold row's counts are over loaded members, shown `N+` while the window can grow
  (D2's rule).
  - Sidebar badges for bundle views are local SQL counts over cached sorted threads, also `N+`
    unless the base (Inbox) coverage is exhausted.
  - Gmail's exact `threadsUnread` stays the count for label views.
- **Display popover.** "Bundles: One row each | Every mail" turns `fold.by` on and off.
- **Search.** Search disables folding (as in the prototype), since search results are a flat
  list.
- **Sparse pages.** The Inbox's 25-thread pages may show only ~10 rows once folded. DataView
  grows the window while its sentinel is visible, as today.
  - Scrolling deep into old mail therefore reads more pages per screen, at v1's ~1,085 units a
    page in the foreground tier. That is the accepted cost of "old mail stays in place" (V5 = B).
  - The page size counts source rows, so no single read grows unbounded.

**Missing generic pieces, to build as primitives:**

1. **DataView `fold.by`**, with window-wide placement, expansion and the `foldRow` hook, plus an
   exhibit. It lives in `primitives/data-view`. Places, Tasks or any feed can fold too, for
   example "Code" commits.
2. **Enricher-contributed row columns** (enricher contract → `rowOf`). This is Mail-generic, not
   app-generic.
3. **The cache's provider part / local residual split, checked by `matchesFilter`.**
   Mail-generic: any provider and any future derived column (AI tags) use it.
4. **`runClaudePrint({ output })`** structured output (`infra/claude-cli`).
5. **A date grouping for future dates** ("Today / Tomorrow / This week / Next week / Later /
   Past"), contributed as a date-field grouping `agenda` for Upcoming. Today's `smart` grouping
   is past-facing.

What is not needed: no union collection, no aggregate arm, no server-side bundle rows. The bundle
row is a view of loaded rows, which keeps "a mail is in the Inbox OR its bundle" true by
construction: one row set, folded or not.

## 4. Facts: schema, and how Upcoming reads them

Facts are stored in `mail_message_sorts.fact` as jsonb, decoded by a zod discriminated union on
`kind` (`parsedJson` column). Times are instants (UTC ISO). The model returns the wall time and
zone as written in the mail, and `packages/wall-clock` turns them into instants. When the mail
names no zone, the user's own zone is used.

```ts
type Money = { amount: number; currency: string };           // -84.20, "EUR"
type Fact =
  | { kind: "code"; code: string; expiresAt?: Instant }      // row: code + "8 min left" + Copy; needsUntil = expiresAt
  | { kind: "bill"; title: string; amount: Money; dueAt?: Instant; autopay: boolean } // row: amount + due unless autopay; overdraft is a negative amount
  | { kind: "renewal"; title: string; amount?: Money; renewsAt: Instant }             // drawn with the bill card
  | { kind: "deadline"; title: string; dueAt: Instant }       // "Sign by Tue 1 Dec"
  | { kind: "event"; title: string; startsAt: Instant; endsAt?: Instant; allDay: boolean; place?: string } // an invitation to you
  | { kind: "booking"; title: string; startsAt: Instant; endsAt?: Instant; allDay: boolean; place?: string;
      balanceDue?: { amount: Money; dueAt: Instant }; note?: string }                 // your own reservation or tickets
  | { kind: "offer"; title: string; startsAt?: Instant; place?: string; price?: string; deadline?: string } // card keeps price and deadline (V8); never a row fact
  | { kind: "delivery"; item: string; carrier?: string; step: 1 | 2 | 3 | 4; eta?: Instant } // Ordered, Shipped, Out for delivery, Delivered
  | { kind: "receipt"; amount: Money; text?: string }
  | { kind: "pr"; repo: string; number: number; title: string; isIssue: boolean;
      state: "open" | "changes" | "approved" | "merged" | "closed"; waitingOnYou: boolean }
  | { kind: "alert"; title: string; text: string };           // security alert
```

Each message also gets `links: { action: "track" | "open" | "book" | "manage" | "check"; url }[]`,
picked from the message's parsed links (§1, untrusted input).

**On the row** (plain grey), following the prototype's `factChip`:

- code in use;
- a bill's amount and due date, unless it is paid by direct debit;
- a deadline;
- a booking's date and its balance due;
- an event's date;
- delivery progress;
- a receipt's amount;
- "Changes requested" when a PR is waiting on you;
- "sorting…".

**In the reader:** one card of eight kinds: event or booking, offer, delivery, code, bill (and
renewal), deadline, security alert, pull request.

**Upcoming** is a second source over **local data only**: liveCollection `mail.upcoming`,
served with `serveCollection` from SQL over `mail_message_sorts` joined with `mail_threads`.

- Rows are messages whose fact has a `when`, with kinds event, booking, deadline, bill (with a
  due date), renewal and delivery (with an ETA). Offers are excluded, as in the prototype.
  Messages in Spam or Trash are excluded too.
- Because the data is local, it **is sortable by `when`**. Date-only sorting is a Gmail
  limitation, not a local one.
- It is presented as a DataView source in Mail's view list, using the `agenda` grouping. Rows are
  date-led, and a Done message is still listed with its ✓.
- It is honest about coverage: it lists what has been sorted (all new mail, plus old mail that
  was loaded), per "no backfill". A one-line foot says so while old mail is unsorted.
- **Built (task 8), where it differs:** `mail.upcoming` is an external `all` collection
  (`mail/sorting` server), not SQL over a join: `mail_threads` is outside the change feed and
  its summary is jsonb, so the sorts are read with their cached threads and joined in JS
  (`upcomingRows`), re-read on every `onMailThreadsChanged`. The DataView filters, groups and
  sorts it in memory. Rows are kept from a day before now; the view's locked rule "Date in mail
  on or after Today" (the browser's day, re-lowered at midnight) decides what shows, so the
  server needs no clock of the user's day. No `agenda` grouping: the date field's `smart`
  grouping already names the future (Today, Tomorrow, Later this week, Next week, Later this
  month, …). Mail's index became a `DataViewSwitcher` over `MailSources` (threads, the
  `defaultSource` every saved view naming none keeps; `upcoming` from `mail/upcoming`), and the
  Upcoming view is a locked view of the `upcoming` source shown while `mail-sorting` is on. Not
  built: the coverage foot and Upcoming's sidebar count.

## 5. Measuring whether the sorting is good

- **A sample, checked by hand.** A developer-only "Sorting check" view samples about 150 of the
  user's sorted messages:
  - up to 15 per bundle;
  - every message that needs you;
  - every message with a fact.

  For each, the user marks **Right**, or corrects it with the reader's own "Move to another
  bundle" plus a "fact wrong" toggle. Answers go to `mail_sort_reviews` (local DB only; like the
  audit, no mail text leaves the computer or lands on a page).
- **Numbers.**
  - Per bundle: precision and recall.
  - Needs you: recall and precision. Recall is the number that matters: a hidden person is the
    worst failure.
  - Facts: share exactly right (date, amount, code).
  - Split by `by` (label, rule, memo, model), so a bad memo or rule shows up as such.
  - **Targets:** needs-you recall ≥ 95%, needs-you precision ≥ 85%, bundle accuracy ≥ 90%, fact
    dates and amounts ≥ 95%.
- **Replay.** `mail/sorting/scripts/replay.ts` re-sorts the reviewed messages from their cached
  bodies with the current rules and prompt, and prints the same table. It is run before changing
  the prompt or rules. It costs Haiku calls only and no Gmail calls.
- **Ongoing.** The Mail health row's detail counts corrections ("moves") per bundle per week. A
  rising count names the bundle to look at.
- **Built (task 5)** — plugin `mail/sorting/check` (its CLAUDE.md), developer only, at
  `/mail/sorting-check`:
  - **The sample is drawn, not taken from sorts already there.** On main nothing is sorted while
    sorting is off, so a draw (a button; sorting must be on, the view offers to switch it on)
    reads the Inbox's newest 200 threads in full through the reader's body store (the job
    `mail-sorting-check.draw`, 10 threads a run) and hands them to the sorter (stage 1, then the
    drain's model calls). Once none of their newest received messages is still sorting, ~150 are
    picked: every one that needs you, every one with a fact, up to 15 more per bundle (by a hash
    of the id). Measured on the real account (worktree, read-only): 200 threads read and sorted
    in ~25 min, 168 picked (29 needs you, 53 with a fact, 86 for their bundle), 0 failed.
  - **The answer is the sort, corrected.** The reader's "Move to another bundle" does not exist
    before task 7, so the check pane shows the sort pre-filled (bundle, needs you, fact exactly
    right) above the mail; Right or Save correction opens the next unchecked message.
    `mail_sort_reviews` holds the sort as drawn (a snapshot) and the answer; the draw's pool and
    progress are `mail_sort_check_draws` / `mail_sort_check_pool`.
  - **Targets as numbers** (`check/core/internal/numbers.ts`): needs-you recall ≥ 95% (at most 5%
    of the mail that needs you hidden), precision ≥ 85%, bundle accuracy ≥ 90%, facts exactly
    right ≥ 95% (of the judged ones), per bundle and per decider. The sample is stratified, so
    bundle accuracy is the sample's, not the mailbox's share.
  - **Replay** is `check/e2e/replay.ts` (the design's `scripts/replay.ts`: a script reaching the
    app is an e2e tool here), over `POST /api/mail/sorting-check/replay` (NDJSON): stage 1 without
    the memo, then the drain's own `callModel`; it writes nothing and prints both tables. A
    replayed fact that differs from the judged one counts as unjudged. Seen on the first run: the
    same mail re-asked moved from Going out to Reading — the instability task 3 noted.

## 6. Storage summary

The new tables are **user data**: unlike the v1 cache tables, they are included in backups and
forks, because sorts are paid for once. Each is keyed by account (the provider's account id, no
foreign key: the cache's account row is dropped and re-made).

Built (task 1): only the columns task 1 uses. `mail_message_sorts` has thread_id, state
(`sorting` | `sorted`), bundle, needs, by (`rule` | `memo`), rule, sender_key, sorted_at;
`held_until` (task 4), `needs_until`, `kind`, `fact`, `links`, `model`, `error` (task 3) are added
with their tasks. `mail_sender_memo` has bundle, agree_count, ever_needs, ever_fact; `seen`,
`unread_seen`, `unsubscribed_at` come with task 9. `mail_sort_corrections` (task 7) is not created yet;
`mail_sort_reviews` is task 5's (see §5, "Built (task 5)").

| Table | Key | Holds |
|---|---|---|
| `mail_message_sorts` | (account, message_id) | thread_id, state, held_until, bundle, needs, needs_until, kind, fact (jsonb), links, by, model, sorted_at, error |
| `mail_sender_memo` | (account, sender_key) | bundle, agree_count, ever_needs, ever_fact, seen, unread_seen, unsubscribed_at |
| `mail_sender_rules` | (account, sender_key) | bundle, needs, created_at |
| `mail_sort_corrections` | id | sender_key, message_id, from, to, at |
| `mail_sort_reviews` | (account, message_id) | verdict, corrected bundle/needs, fact_ok, at |

Config `mail-bundles` holds the per-label toggles. `seen` / `unread_seen` on the memo count the
sender's messages the cache has seen and how many are still unread. They drive the
**rarely-opened hint**: ≥ 90% unread over ≥ 10 seen; the tooltip says "you opened 1 of 26".

## 7. Unsubscribe (hover action)

- **When the button shows.** The hover button appears on rows whose newest message has
  `List-Unsubscribe`. It is lit (`hot`) when the sender is rarely opened.
- **How it unsubscribes:**
  - **One-click (RFC 8058).** The message has `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
    and an `https:` URL. The server POSTs `List-Unsubscribe=One-Click` with `infra/safe-fetch`
    (SSRF-guarded).
  - **`mailto:` only.** An unsubscribe mail is sent through the provider (send path, no
    signature).
  - **`https:` without Post.** Not one-click. The row action opens the link in a new tab, and the
    tooltip says so.
- **Undo.** The write is **deferred by the undo window**: the same durable delayed job and 10 s
  setting as undo-send. Undo cancels it. A POST, once sent, cannot be taken back, which is why it
  waits.
- **Afterwards.** It sets `mail_sender_memo.unsubscribed_at`, and the button shows
  "Unsubscribed". Nothing is archived or marked Done.

Built (task 9, `mail/unsubscribe`): not on `mail_sender_memo` — that table is
sorting's and is written only while `mail-sorting` is on, and Unsubscribe is not
behind it. The plugin keeps its own `mail_unsubscribes` (each request and its
state: queued, sending, done, failed, undone) and `mail_sender_opens` (each
received message carrying `List-Unsubscribe`, read or not: the hint's `seen` /
`unread_seen`), and answers a carried `unsubscribe` thread column through its own
row deriver. The button shows on Inbox rows only and never on a code or alert
fact (the prototype's), and keyed by the sorting sender key, so a list left shows
on all its rows. See the plugin's CLAUDE.md.

## 8. Plugin layout

New plugins under `plugins/apps/plugins/mail/plugins/`:

- **`sorting/`**
  - `core/`: the `Fact` schema, the bundle list, the field options and the `MailSorting.Rule`
    contract.
  - `server/`: tables, stage 1, the sorting enricher, the hold job, corrections, rules, the
    memo, the health row, `mail.upcoming`.
  - `scripts/replay.ts`.
  - Sub-plugin `rules/`: the built-in rule data.
- **`smart-rows/`** (web): row fact chips, the bundle fold row and peek, reader cards, the
  reader's sorted chip with Move and Always.
- **`unsubscribe/`** (server and web): the hover action, the deferred send, the hint.
- **`upcoming/`** (web): the Upcoming source and agenda row.

Changed:

- `cache` (enricher row columns, residual filtering, held filtering);
- `provider` (per-message headers, `getMessageContent`);
- `providers/gmail` (headers, full read of a single message);
- `threads` (Inbox fold view, bundle views, fields);
- `primitives/data-view` (`fold.by`);
- `fields/date` (the `agenda` grouping);
- `infra/claude-cli` (`output` schema).

## 9. Build tasks (ordered; each ships on its own)

1. **Sort store and stage 1.**
   - Per-message list headers and senders in the summary (with the summary version for lazy
     re-reads).
   - The `mail/sorting` plugin with its tables, label-as-bundle config, built-in rules, sender
     rules and memo.
   - Stage 1 in `upsertSummaries`.
   - The thread fields `bundle` / `needsYou` / `sortState` exposed and filterable through the
     cache's provider/residual split (Built: `kind` / `when` move to task 3).
   - Enricher-contributed row columns (the attachments enricher migrated).
   - Behind config `mail-sorting.enabled` (off), so main's Inbox is unchanged.
   - Deps: none.
2. **DataView `fold.by`.** Window-wide placement at the first member, expansion in place, the
   `foldRow` hook, "Open as a view", a Display toggle, an exhibit, tests. Generic, no Mail code.
   - Deps: none (runs in parallel with 1).
3. **Stage 2: full read and Haiku.**
   - `runClaudePrint({ output })`.
   - The `sorting` enricher, with a priority input and `messages.get full` for one-message
     threads.
   - The Fact schema, the prompt, batched old-mail calls in the idle tier with rows on screen
     first, memo learning, `heldAtClaudeLimit`, failed state, re-queue on Claude ready.
   - The "Mail sorting" health row.
   - Deps: 1.
4. **The hold.** Held state for new sync-learned mail, sync-tier sorting, the
   `hold-expired` delayed job, hidden-while-held window SQL, reply-without-flicker derivation.
   Measure the arrival → sorted time on the user's account (target: median < 15 s, never > 45 s
   hidden).
   - Deps: 3.
5. **Measure.** The "Sorting check" view, `mail_sort_reviews`, the numbers table and the replay
   script. The user checks the first sample, before anything is hidden from the Inbox. Rules and
   prompt are tuned until the targets hold.
   - Deps: 3.
6. **The Inbox shape and bundles.**
   - The Inbox locked view with `fold: { by: "bundle", keep: needs ∨ sorting }`.
   - The bundle fold row (icon, count, peek, ⋯ menu: Mark all read, Open as a view, label
     toggle; Done all).
   - A Bundles section in the sidebar with saved bundle views, and label toggles in the sidebar
     and Settings.
   - Turn `mail-sorting.enabled` on.
   - Deps: 1, 2, 4, 5 (targets met).
   - Built: the Inbox's fold keeps needs you, sorting / failed, pinned and
     Direct rows (`MAIL_INBOX_FOLD`); a closed fold row holds every member's
     page live (data-view `HELD_ROW_KEYS_ATTR`); the bundle row's Done all is
     an `apply-span` over Inbox ∧ bundle; bundle views are locked views
     (`bundle-<id>`) in a sidebar Bundles section, Other included; sorts made
     under another `sortFingerprint` (prompt, schema, built-in rules) are
     re-done for cached mail at boot (`resortStale`); `mail-sorting` is on by
     default. The user waived the targets gate ("We can fine-tune after
     deployment").
7. **Facts on rows and cards in the reader.** Row fact chips (code with time left and Copy,
   amounts, dates, delivery steps, PR waiting), the 8 reader cards with their actions, the
   reader's sorted chip with Move to another bundle and Always for this sender (corrections,
   rules, local re-derive, Undo), and the `needsUntil` job for codes.
   - Deps: 3, 6.
8. **Upcoming.** The `mail.upcoming` local collection, the `agenda` date grouping, the Upcoming
   source and agenda rows in Mail's view list, and the coverage foot. (Built: no `agenda` grouping — `smart` serves; the coverage foot is not drawn yet.)
   - Deps: 3 (can run alongside 6 and 7).
9. **Unsubscribe.** The hover action (one-click POST via safe-fetch, mailto through the
   provider, link fallback), deferred by the undo window, the rarely-opened hint from the memo
   counts.
   - Deps: 1.

Order to run: **1 ∥ 2 → 3 → 4 ∥ 5 → 6 → 7 ∥ 8**. Task 9 can start any time after 1.

## Verification

- **Each task:** unit tests on the fake provider (stage 1 rules, residual filtering, hold and
  deadline, fold placement across pages, fact decoding), `./equin build`, and
  `register_before_after` against the prototype for the UI steps (6, 7, 8, 9).
- **On the user's account** (read-only except their own actions):
  - arrival → sorted time with push (task 4);
  - the sorting-check numbers (task 5);
  - Gmail units and Haiku calls per day from the quota meter and the claude-cli call log (tasks
    3 and 4; expected ≤ 3k units and ≤ 24 calls a day for new mail);
  - a cold scroll of old Inbox mail (units per screen).

## Open points for the user

- **A cold bundle view can read most of the Inbox from Gmail** (§3, "Built"): task 6 needs a
  bounded fill first.

- **Task 5 needs about 20 minutes of the user's time:** checking about 150 sorted messages in the
  "Sorting check" view before the Inbox starts hiding mail.
- **Old mail scrolled in the Inbox reads more Gmail pages per screen** once bundles fold (a
  25-thread page may show about 10 rows). This follows V5 = B. If it feels slow, the fix is the
  memo-narrowed provider query (§3), not a mirror.
