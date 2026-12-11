# Mail: one-click "Add to calendar", linked back to the email

Task: task-1796990129-gf3i3j.

## Context

Mail's fact cards offer "Add to calendar" / "Add a reminder", which opens Google Calendar's
prefilled new-event page (`googleCalendarEventUrl`, no calendar scope). The event this creates
has no link back to the email, and equin writes nothing itself.

We tested `events.insert` with `source: { title, url }` on 2026-12-11 (one event, since deleted):
- Calendar on the web shows the source as its own row: a link icon, the title, and
  "View source" under it.
- Google accepted an `http://equin.localhost:8700/mail/thread/<id>` URL.

The user picked this behaviour:
- **With calendar access:** one click creates the event through the API, with
  - `source` = the equin thread (title "<subject> — equin Mail");
  - a description holding the Gmail link
    `https://mail.google.com/mail/#search/rfc822msgid:<Message-ID>`, which opens on any device;
  - an Undo toast.
- **Without access:** keep today's prefilled page, with the Gmail link added to its
  description, plus a button on the card to grant calendar access.

Out of scope: detecting events that are already in the calendar (needs a read scope; a
separate decision).

## Design

### 1. `integrations/google-calendar` gains `server/` and `web/` halves (google-pubsub layout)

**core**
- `CALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar.events.owned"]`. This is
  the narrowest scope that can insert and delete events the app owns on the user's
  calendars.
- `calendarEventBody(event: GoogleCalendarEvent & { source? })` maps the existing
  `GoogleCalendarSpan` to the Calendar API's `start` / `end`:
  - `days` → `{ date }`, end exclusive;
  - `instants` → `{ dateTime }` in UTC;
  - `floating` → `{ dateTime, timeZone }`.

  It is the same span type as the URL builder, so the two paths cannot drift. Unit tests go
  beside `event-url.test.ts`.

**server**
- `getCalendarToken({ refused?, write? })` over `getTokenFromCentral`. Copy
  `integrations/gmail/server/internal/token.ts` and `google-pubsub/server/internal/token.ts`.
- `createCalendarClient({ accessToken, fetch? })` with `insertEvent(body)` → `{ id, htmlLink }`
  (the answer parsed with zod) and `deleteEvent(id)`.
  - On a 401, it gets one fresh token (`refused`) and tries once more, as Pub/Sub's client does.
  - Refusals go through `readGoogleApiError`. A disabled Calendar API surfaces its
    `activationUrl` (`GoogleServiceDisabledError`).
  - Host: `www.googleapis.com` is already declared on the `google-apis` external service, so
    no new host. The free-text comment there gains "Calendar".

**web**
- `useCalendarAccess()` returns granted / missing / disconnected, a copy of `usePubSubAccess`.
- `CalendarGrantButton` wraps `GrantAccessButton` from `@plugins/auth/web`.

**Docs:** rewrite the plugin's CLAUDE.md. "No calendar scope" becomes "a prefilled link,
or an API insert when the scope is granted".

### 2. auth

- **Coverage:** in `auth/core/internal/scope-coverage.ts` `GRANTS_ALSO`, both `calendar` and
  `calendar.events` cover `calendar.events.owned`. An account that already holds a broader
  calendar scope is not asked again.
- **Agent worktrees:** in `auth/plugins/google/central/internal/descriptor.ts`
  `GOOGLE_READ_ONLY_OF`, set `calendar.events.owned: null`. It has no read-only form, so a
  worktree needs a write window (`write`), like Gmail's sends. Update the comment above the
  map.

### 3. `apps/mail/facts` gains a `server/` half (it is web + core today)

Why `facts` and not `sorting`: sorting must not import facts' `calendarEntryOf`, because facts
already imports sorting core, so that would be a cycle.

**core**
- `addMailFactToCalendar = defineEndpoint({ route: "POST /api/mail/facts/calendar",
  body: { threadId, messageId, threadUrl }, response: { eventId, htmlLink } })`.
- `removeMailFactFromCalendar` (`body: { eventId }`) is for Undo.
- `calendar.ts`: `googleCalendarUrlOf(entry, details)` takes the Gmail link as `details`.
  `calendarEntryOf` stays the one entry builder for both paths. A new
  `gmailMessageLink(rfc822Id)` strips the `<>` and builds the search URL.

**server**
- Reads the thread's card fact on the server (the same reader as the `mail-sorting.thread`
  value, through the sorting server barrel). It never trusts a fact sent by the client.
- Reads the message's `rfc822MessageId` via `mailCache.thread(threadId)`, as
  `reader/server/internal/message.ts` does.
- Builds the entry with `calendarEntryOf`, then the body with `calendarEventBody`. The body
  holds: the description (the Gmail link), `source { title: "<fact title> — equin Mail",
  url: threadUrl }` and the location. Then it inserts.
- `threadUrl` comes from the page: `location.origin` + `mailThreadRoute.link(mailApp,
  { threadId })`. The server only has a loopback origin (`gatewayOriginFor`), not the
  `equin.localhost` host the user browses. It refuses a URL that is not that route's path.
- **Gmail link:** the prefilled-page path also needs it, but the web card has no
  `rfc822MessageId`. Add `rfc822MessageId` to the `mail-sorting.thread` card value. It is read
  from the cache when the card is computed; for the iCal UID it is already read once by the
  invites job. Then the web builds both the link path and the API path from one value.

**web, `fact-card.tsx` `CalendarButton`**
- `useCalendarAccess()` is `granted`: a `Button` (auto-pending) calls `addMailFactToCalendar`.
  The toast reads "Added to Google Calendar", with actions Open (`htmlLink`) and Undo
  (`removeMailFactFromCalendar`). A failure is an error toast with Google's message.
- `missing` / `disconnected`: today's `NewTabButton` to the prefilled page, now with the Gmail
  link in its description. Next to it, a small `CalendarGrantButton` ("Add in one click"),
  per the user's choice.
- Loading: the button renders pending, never the wrong variant first.
- `ReaderFactCard` already has `threadId`. It passes `threadId` and `card.messageId` down to
  `FactCard`, which passes them to `CalendarButton`.

**Not here:** mail's own `Auth.ScopeRequirement`. The scope is optional and offered at the
point of use, so it adds no Accounts or health row.

### Not in this change (follow-ups, ask after push)

- The .ics Event card (`primitives/file-viewer/calendar`) could use the same client.
- Inserting with the invite's `iCalUID`: a 409 would mean it is already in the calendar. This
  belongs to the duplicate-detection decision.

## Files

- `plugins/integrations/plugins/google-calendar/{core,server,web}/…` and its `CLAUDE.md`
- `plugins/auth/core/internal/scope-coverage.ts`
- `plugins/auth/plugins/google/central/internal/descriptor.ts`
- `plugins/auth/plugins/google/server/internal/service.ts` (comment)
- `plugins/apps/plugins/mail/plugins/facts/{core/internal/calendar.ts, core/index.ts,
  server/…, web/components/fact-card.tsx, web/components/sorted-chip.tsx, CLAUDE.md}`
- `plugins/apps/plugins/mail/plugins/sorting/core/internal/move.ts` and its server reader
  (`rfc822MessageId` on the card)

## Verification

- **Unit tests:**
  - `calendarEventBody` for all three span kinds (the `days` end exclusive), using the
    URL-builder cases;
  - `gmailMessageLink`;
  - the client's 401 retry and its refusal mapping with an injected `fetch`;
  - `missingScopes` coverage for the broader scopes.

  Run them with `./equin test <paths>`.
- **`./equin check`:** boundary-rules, plugin-boundaries and billing hosts.
- **Worktree build, by hand in the user's Chrome**, on the "Tout le bleu du ciel" thread:
  1. With no scope: the card shows the prefilled link, and the opened page's description
     holds the Gmail link.
  2. Grant through the card's button. The button becomes one-click, and a click creates the
     event.
  3. Open it in Calendar: the source row reads "… — equin Mail", and View source opens the
     thread.
  4. Undo removes the event.

  A grant on a worktree needs the account write window, so ask the user first.
