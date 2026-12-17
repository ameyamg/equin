# compose

Writing mail (design §6, step 7 of
[`research/2026-11-26-apps-mail-on-demand-cache-provider.md`](../../../../../../research/2026-11-26-apps-mail-on-demand-cache-provider.md)):
compose, reply, reply all, forward, drafts, attachments and the outbox with
undo send. It names no provider: it writes through the account the cache
serves (`mailCache.sender(writtenFrom)`: a draft's own account, refused when
Mail has moved to another), the bytes built by `packages/mime`.

## The draft is a server row (`mail_drafts`)

- **The working copy is the server's**, one row per draft under an id the
  browser mints (`mdraft-<uuid>`), so the first keystroke has somewhere to go
  with no round trip. The editor holds its own state while open and saves
  after 700 ms quiet, on close, on send and on unmount, one save at a time
  (`PUT /api/mail/drafts/:id`). A save bumps `revision`.
- **The provider's copy follows**: `mail.draft-mirror` (settled per draft:
  2 s quiet, 10 s at most) saves the draft at the provider when its
  `revision` moved past `mirroredRevision` — created the first time, then
  replaced (`saveDraft(…, providerDraftId)`, in the thread it lives in) — so
  a draft is on every device. A discarded draft is a row in state
  `discarded` until the mirror deletes the provider's draft, then the row.
  An empty draft is never mirrored. A create whose answer was lost
  (`draftCreateAttempt` unknown) is looked up by the draft's Message-ID
  (`findMessage` → `findDraft`) before anything is made again, and before a
  send or discard deletes it — a draft is never made twice nor orphaned.
- **Start** (`POST /api/mail/drafts`, idempotent under its id): blank;
  an answer to a message — `reply` / `reply-list` / `reply-all` / `forward`
  (`ANSWER_KINDS`; `core/internal/reply.ts`, `startFrom`: recipients by
  `answerRecipients` — the Reply-To, else the sender; your own message
  answers its recipients — to you again when it went to you alone; reply to
  list the message's `listPost` (its `List-Post`); reply all adds every
  other To and Cc, you left out — `Re:` / `Fwd:`, In-Reply-To and References
  (only the `<…@…>` ids a header holds: `messageIdsIn`, so an odd received
  header never blocks a reply), an empty body, the quote under it — a
  reply's "On … wrote:" or a forward's forwarded message (`forwardDocument`)
  — appended at build time, a forward's files attached by reference); or `continue` — a
  draft message a thread holds: the local draft mirroring it
  (`providerMessageId`), else the provider's draft found by its message
  (`findDraft`) and adopted (its files copied as uploads).
- **Switch** (`POST /api/mail/drafts/:id/kind`, `switchKind`): an answer
  changes kind in place from what the editor holds — the old kind's
  recipients give way to the new kind's, the ones added by hand (and text
  not yet an address) stay; body and uploads stay; quote, `replyingTo` and
  a forward's files are the new kind's; the subject follows only while it is
  the old kind's own. The body never holds the forwarded message, so nothing
  is cut out of what the person wrote. (A forward started before the switch
  existed holds it in its body and keeps it there.)
- Recipient fields are kept as typed and read by `recipientPieces` /
  `parseAddressList` (`core`) — the chips are a view of the text; the mirror
  sends the addresses that parse, a send refuses any that does not (the
  editor before asking, the server with a 400, named).
- **Files**: an upload goes to `infra/attachments` and is linked to the
  draft (`mail_drafts_attachments`, so the sweep keeps it); a forwarded
  file is fetched from the provider when the message is built and kept
  under a name-derived id. 25 MB together, at most.

## The outbox: undo send, never twice

- **Send** (`POST /api/mail/drafts/:id/send`) saves the content and queues
  the draft (`queued`, `sendAt` = now + the undo-send delay: Settings →
  Config `mail-compose`, 5 s, the user's call) with a `mail.send` job at
  `sendAt`. **Undo** (`…/undo-send`) takes a queued draft back to
  `editing` (`too-late` once it is being sent).
- **`mail.send`** (its job carries the `sendAt` it was queued for: the job
  of a send undone and made again sends nothing; one run before its time
  throws) claims the draft (`queued` → `sending`, only once its
  time has come), minting the send's own Message-ID, then marks the attempt
  `unknown` BEFORE the provider call. So a crash or a lost answer is
  settled on the next attempt by `findMessage(that id)`, never by sending
  again; only an attempt known not to have reached the provider (offline,
  not connected, refused: `not-sent`) is sent again. Sent: the provider's
  draft is deleted, the cache syncs. Given up (8 attempts): back to
  `editing` with the reason (an `unknown` one says "it may have been sent:
  check Sent") and a notification in the bell.
- A draft and its send carry different Message-IDs (the draft's would be
  found as the draft itself). Gmail renames a sent message anyway: see the
  Gmail provider's `findMessage`.
- **Left out of worktree forks** (declared by the `machine/` half, so the
  server half stays portable): a fork must never send main's queued mail
  or rewrite main's provider drafts. Backed up (user content). Sent drafts
  and reply boxes left untyped are cleared a day after (`mailDraftsRetention`).

## The UI (`web`)

- `ComposeSurface` (the Mail layout wraps the surface in it: the compose
  state is per Mail surface) draws the compose layer over the surface (a
  `SurfaceOverlay`): the compose windows
  (bottom right, the prototype's — minimise, To / Cc / Bcc, Subject, the
  body, Discard (far left), Attach, Send; closing saves, an empty one is discarded; at
  most three) and the outbox pill ("Sending…" with Undo, then "Message
  sent"; a send given up reopens its window with the reason). Key `c`.
  The pill holds its send's `revision` (the send endpoint answers it): a
  `mail.draft` read below it is from before the send — the open editor's,
  until the server's push lands — and reads as queued, never as the send
  undone (which emptied the pill on its first frame).
- **Every component that opens compose carries its scope** (`ComposeScope`
  around `ReplyBox` and `ComposeButton`): under a `ComposeSurface` it adds
  nothing; anywhere else (a Mail thread pane opened in the Agent Manager) it
  provides a compose of its own with its layer over that surface, no `c`
  key, lasting as long as the component. Mail's panes wrap themselves in
  `ComposeScope` too, so outside Mail the scope lasts as long as the pane
  (not the reply box, keyed per thread). A send whose pane closed before it
  landed loses its pill, not its report: one given up is in the bell. So a
  Mail pane works in any app's surface; nothing exported needs an ancestor
  to be put there by hand.
- **Recipients are chips** (`RecipientFields`, reply box and compose window
  alike; the prototype's, proto-1795656296-rtsmk5): avatar, name, address
  and remove; typing makes a chip on Enter, Tab, `,` / `;` or leaving the
  field; a click on any chip puts it back in the field to edit (what was
  being typed becomes chips first; what is not an address stays a red
  chip); Backspace takes the last back; past four, `+N more`; Cc / Bcc on
  demand. A chip says what is worth noticing: red for a Reply-To of another
  organisation than the sender's (`repliesGoElsewhere`, provider core),
  amber for an automated address (`isNoReplyAddress`), a group mark for the
  list. `RecipientNotes` under them, each with its one action: an address in
  red (Send refused), Reply all to a message you are not named on (Reply to
  the sender only), an automated address (Forward instead), Reply to list
  (Reply to the sender only).
- **Suggestions while typing**: the field is a combobox over two sources,
  merged by `mergeSuggestions` (`web/internal/suggestions.ts`): the cache's
  `mail.correspondents` (the people the cached threads name) and the
  avatars plugin's `mail.contacts` (the Google People directory) — the
  people the account wrote to in its mail first, then the contacts (saved
  ones first), then the rest of the mail's people; at most 8, each address
  once, ones already in the draft left out. ↑ / ↓ move,
  Enter or Tab picks the highlighted one (the first by default), Esc closes
  the list until the text changes; a row picks on mouse-down so the field
  never blurs (and commits the typed text) first. Built inline beside
  path-bar's combobox — the second one; see that plugin's "Combobox" note.
  The cache holds only the mail Mail has listed; the Google directory
  covers the rest once the contacts sync has run with consent.
- `ReplyBox`, the reading pane's foot (`ThreadReader`'s `footer`): Reply to
  the sender (Follow up on your own message), Reply all (when it reaches
  someone Reply does not: `answerKinds`), Forward, or Continue writing when
  the thread's last message is a draft. An answer is written in place, its
  head a segmented control — Reply · Reply to list · Reply all · Forward,
  the kinds `answerKinds` offers — switching it in place (Open in a window
  moves it). Keys `r`, `a`, `f`.
- `ComposeButton`: the sidebar's Compose.
- The body is one document field (`page/document-field`) over the draft's
  text in Mail's dialect (`MAIL_BODY_DIALECT`, see "The body" below), with
  the Markdown | Rich switch in the footer after Attach (Discard at the far left, Send at the far right). The view is the
  user's last choice for every editor (`mail-compose` `editorView`, written
  by the switch). Under the body, in one scroll area: the signature, then a
  reply's quote folded behind "…" (Show quoted text) or a forward's
  forwarded message shown open, drawn read-only in the same view.

## The body

Design: [`research/2026-11-27-apps-mail-compose-text-format.md`](../../../../../../research/2026-11-27-apps-mail-compose-text-format.md).

- `DraftContent.body` is a string in Pages' text format over Mail's block
  set (paragraphs, headings 1-3, lists, quote, code, divider; a blank line
  an empty paragraph — the first and last ones too: the dialect's
  `blankLines: "every-empty-block"`, so a forward opens on a line of its
  own above the header). `bodyFormat` says how it is written: `document`, or
  `text` for a draft saved before formatting, which the editor opens as
  plain paragraphs (`asDocumentContent` → `plainTextBody`, nothing in it
  read as markdown) and saves back as a document. A forward's forwarded
  message is read from its HTML part as drawn (`contentForest` →
  `page/document-field`'s `emailHtmlToForest`: bold, links, lists, quotes,
  a colour snapped to a text-colour token; tables, images and fonts as
  their text), else its text as plain paragraphs. An adopted provider
  draft (`plainTextOf`) starts as plain paragraphs (its own formatting is
  not read back).
- A message built (mirror and send alike) is `messageParts`:
  multipart/alternative of text/plain (`forestToEmailText`: markdown marks
  kept, underline and colour dropped, a quote as `> ` lines, then the
  signature under `-- ` and the reply's quote, as `messageText` always did)
  and HTML (`forestToEmailHtml`, then the signature as a `gmail_signature`
  and the quote under its header in a `gmail_quote`, so Gmail folds it). A
  `text` body still goes out as text alone.
- The quote stays outside the body (`mail_drafts.quote_document`,
  `MailDraft.quote`): a document in the same dialect (`quoteOf` →
  `quoteDocument`) — "On …, … wrote:", then the original read the way a
  forward is (`contentForest`, its HTML first), as ONE quote — so the editor
  draws it, and both parts send it, with the formatting the recipient saw.
  The text part writes it as `> ` lines (`forestToEmailText`). A draft
  started before the quote was a document holds it in `mail_drafts.quote`
  as `> ` lines, read through `legacyQuoteDocument`, never written.
- Blank lines at the end of a body go out with none (`messageParts`).

## Who it is written as

Every message built (a draft mirrored, a send) reads the send-as identity of
the account's address (`MailProvider.sendIdentity(address)`; Gmail:
`users.settings.sendAs`, 1 unit) — no Mail setting, no copy: a name or
signature changed in Gmail applies to the next save or send. From is the
account's address under that identity's display name (a primary address with
none of its own: the Google account's name, as Gmail does); sending from an
alias is not offered yet;
its signature, as plain text (`signatureText`), goes under `-- ` between the
body and a reply's quote (`messageText`, `core/internal/message-text.ts`), unless the body is signed already (a
line that is the `-- ` delimiter, `bodySigned`: a draft written in Gmail's
editor and adopted).

The editor shows the signature as a block of its own under the body
(`SignatureBlock`, compose window and reply box alike) — never as body text,
so an untouched compose stays empty (never mirrored, discarded on close). It
reads `mail.signature` (`load: "snapshot"`: the provider's settings have no
change signal, so it is read when an editor opens; the message built reads
it again). Removing it is this message's choice only: the draft's
`content.signature` (saved with the draft, `true` for a draft saved before
the choice existed) — false, its mirrored draft and its send go unsigned; the
footer's Add signature puts it back.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The Mail app's compose, web half: ComposeSurface — the compose state of a Mail surface and its layer, the compose windows drawn over the surface (the prototype's, bottom right: minimise, To / Cc / Bcc / Subject, the body with the account's signature as a block under it — removable for this message, Add signature puts it back — Discard (far left), Attach, Send; closing saves the draft, an empty one is discarded; the c key) and the outbox pill (Sending… with Undo for the undo-send delay, which reopens the draft, then Message sent; a send given up reopens it with its reason) — ComposeButton (the sidebar's Compose) and ReplyBox — each carrying a compose of its own where no ComposeSurface is above (a Mail pane opened in another app) — (the reading pane's foot: Reply / Follow up, Reply all, Forward, or Continue writing on a draft; a reply written in place, Open in a window; the r, a and f keys). Every editor saves into its server draft as it is typed (mail.draft), which the server mirrors to the provider's drafts; registers the undo-send delay for Settings → Config. The Mail app's compose, server half: mail_drafts — each draft's working copy (recipients as typed, subject, body, files, the thread it answers, In-Reply-To / References and the quote of what it answers) and the outbox — mail.draft (one draft, pushed on every save), mail.signature (the account's signature as the editor shows it, read from the provider when an editor opens), and the writes: start (blank, reply, reply all, forward — recipients, Re:/Fwd:, quote and threading derived from the message answered — or continue a draft message a thread holds, adopting a draft made elsewhere), save, send (queued for the undo-send delay, Settings → Config mail-compose, 5 s by default), undo send and discard; mail.draft-mirror (settled per draft) copies a draft to the provider's drafts and deletes it there on discard; mail.send sends a due draft through the provider, built by packages/mime, never twice (claimed before the call, its own Message-ID, a lost answer settled with findMessage), and a send given up reopens the draft with the reason and a notification. Left out of worktree forks.
- Web:
  - Contributes:
    - `IdKinds.Kind` "mdraft"
    - `ConfigV2.WebRegister` "mail-compose"
  - Uses: 46 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `primitives/css/ui-kit` ×6
    - `config_v2` ×3
    - `network/live/live-state` ×3
    - `page/document-field` ×3
    - `primitives/css/fill` ×2
    - `primitives/css/spacing` ×2
    - `apps/mail/avatars.SenderAvatar`
    - `ids.IdKinds`
    - `infra/attachments.uploadAttachment`
    - `infra/endpoints.useFetchEndpoint`
    - `network/live.useLive`
    - `primitives/css/center.Center`
    - `primitives/css/cluster.Cluster`
    - `primitives/css/grow.growClass`
    - `primitives/css/line.Line`
    - `primitives/css/overlay.Overlay`
    - `primitives/css/pin.Pin`
    - `primitives/css/rigid.rigidClass`
    - `primitives/css/row.Row`
    - `primitives/css/scroll.Scroll`
    - `primitives/css/spinner.Spinner`
    - `primitives/css/surface.Surface`
    - `primitives/css/text.Text`
    - `primitives/css/toggle-chip.SegmentedControl`
    - `primitives/dom/scroll-reveal.focusElement`
    - `primitives/icon-button.IconButton`
    - `primitives/loading.Loading`
    - `primitives/overlay/floating-surface.FloatingSurface`
    - `primitives/overlay/surface-overlay.SurfaceOverlay`
    - `primitives/scope/scoped-store.defineScopedStore`
    - `primitives/shortcuts.useSurfaceShortcuts`
    - `shell/notifications.useToast`
    - `ui/icons.Icon`
  - Exports (types):
    - `ReplyThread`
    - `ThreadOutbox`
  - Exports (values):
    - `ComposeButton`
    - `ComposeScope`
    - `ComposeSurface`
    - `ReplyBox`
    - `useThreadOutbox`
- Server:
  - Contributes:
    - `ids.kind` "mdraft"
    - `resource.declare` "mail.draft"
    - `resource.declare` "mail.draft-attachment-links"
    - `resource.declare` "mail.draft-attachment-links:rows"
    - `resource.declare` "mail.signature"
    - `resource.declare` "mail.thread-outbox"
    - `attachments.link` "mail_drafts"
    - `ConfigV2.Register` "mail-compose"
    - `fork-data-exclusion` "mail_drafts"
    - `fork-data-exclusion` "mail_drafts_attachments"
  - Uses: 24 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `infra/attachments` ×4
    - `config_v2` ×2
    - `database/derived-updated-at` ×2
    - `database/sql-column` ×2
    - `ids` ×2
    - `infra/endpoints` ×2
    - `infra/jobs` ×2
    - `infra/retention` ×2
    - `network/live` ×2
    - `apps/mail/cache.mailCache`
    - `database.db`
    - `fields/date/format.serverDateFormatter`
    - `shell/notifications.recordNotification`
  - DB schema:
    - `plugins/apps/plugins/mail/plugins/compose/server/internal/schema-attachments.ts`
    - `plugins/apps/plugins/mail/plugins/compose/server/internal/tables.ts`
  - Exports (values):
    - `_mailDraftAttachmentsTable`
    - `_mailDrafts`
  - Register:
    - `defineJob('mail.draft-mirror')`
    - `defineJob('mail.send')`
    - `defineJob('retention.mail_drafts')`
  - Resources:
    - `mail.draft` (push, capped: MAIL_DRAFT_ATTACHMENTS_MAX)
    - `mail.draft-attachment-links` (keyed)
    - `mail.draft-attachment-links:rows` (keyed, point)
    - `mail.signature` (invalidate, snapshot)
    - `mail.thread-outbox` (push, capped: MAIL_THREAD_OUTBOX_MAX)
  - Routes:
    - `POST /api/mail/drafts`
    - `PUT /api/mail/drafts/:id`
    - `POST /api/mail/drafts/:id/send`
    - `POST /api/mail/drafts/:id/undo-send`
    - `DELETE /api/mail/drafts/:id`
    - `POST /api/mail/drafts/:id/kind`
- Core:
  - Uses: 23 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `page/document-field` ×9
    - `ids` ×2
    - `infra/attachments` ×2
    - `network/live` ×2
    - `config_v2.defineConfig`
    - `fields/enum/config.enumField`
    - `fields/int/config.intField`
    - `infra/endpoints.defineEndpoint`
    - `infra/entities.entityRef`
    - `infra/html-decode.decodeHtmlText`
    - `network/live/query-resource.compositeKey`
    - `packages/list-bound.cappedList`
  - Exports (types):
    - `AddressListParse`
    - `AnswerKind`
    - `AnswerSource`
    - `DraftAttachment`
    - `DraftContent`
    - `DraftKind`
    - `DraftStart`
    - `DraftStartContent`
    - `DraftState`
    - `MailDraft`
    - `MailDraftId`
    - `MessageParts`
    - `RecipientPiece`
    - `ThreadSend`
  - Exports (values):
    - `ANSWER_KINDS`
    - `answerKinds`
    - `answerRecipients`
    - `asDocumentContent`
    - `bodySigned`
    - `bodyText`
    - `contentForest`
    - `discardMailDraft`
    - `DRAFT_KINDS`
    - `DRAFT_STATES`
    - `DraftAttachmentSchema`
    - `DraftContentSchema`
    - `DraftStartSchema`
    - `EMPTY_DRAFT_CONTENT`
    - `formatAddressList`
    - `formatRecipientPieces`
    - `forwardDocument`
    - `forwardedFiles`
    - `htmlToPlainText`
    - `isDraftEmpty`
    - `legacyQuoteDocument`
    - `MAIL_ATTACHMENTS_MAX_BYTES`
    - `MAIL_BODY_DIALECT`
    - `MAIL_DRAFT_ATTACHMENTS_MAX`
    - `MAIL_DRAFT_REFUSALS`
    - `MAIL_THREAD_OUTBOX_MAX`
    - `mailComposeConfig`
    - `mailDraft`
    - `mailDraftAttachmentLinks`
    - `mailDraftAttachmentLinksEntityRef`
    - `mailDraftIdKind`
    - `MailDraftSchema`
    - `mailSignature`
    - `mailThreadOutbox`
    - `messageIdsIn`
    - `messageParts`
    - `messageText`
    - `parseAddressList`
    - `plainTextBody`
    - `plainTextOf`
    - `prefixedSubject`
    - `quoteDocument`
    - `quoteOf`
    - `recipientPieces`
    - `saveMailDraft`
    - `sendMailDraft`
    - `signatureText`
    - `startFrom`
    - `startMailDraft`
    - `switchMailDraftKind`
    - `ThreadSendSchema`
    - `undoSendMailDraft`
- Cross-plugin:
  - Uses tokens: 23 vars — full list in [REFERENCE.md](./REFERENCE.md)
    - `ui/tokens/color-palette` ×12
    - `ui/tokens/density` ×6
    - `ui/tokens/shape` ×3
    - `ui/tokens/type-scale` ×2
  - Imported by:
    - `apps/mail/shell`
    - `apps/mail/threads`
    - `apps/mail/unsubscribe`
- Exemptions:
  - Exempts itself from: `no-db-backed-notify` — `server/internal/served.ts` (sanctioned)

<!-- AUTOGENERATED:END -->
