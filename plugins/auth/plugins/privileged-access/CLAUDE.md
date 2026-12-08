# privileged-access

Main's write gate and who may unlock it. Design:
[`research/2026-11-27-global-main-write-gate-privileged-access.md`](../../../../research/2026-11-27-global-main-write-gate-privileged-access.md).

## The gate (phase 2: enforceable, off by default)

On main's backend `infra/endpoints`' `agentWriteGate` asks
`mainWriteAuthority` (a request sink this plugin handles, `sinkHandlers`)
about every owner-only write no browser of the user's sent (`writeCallerOf`
says `tool` / `unknown`), on a route declaring no `agentWrite`, and about the
agent browser's write when it carries a window token. With no authority
attached the gate refuses (fails closed). `decideMainWrite`
(`server/internal/grants.ts`):

- **A token** (`x-equin-grant`): allowed while its window is open and
  unexpired — `writes` / `lastWriteAt` bumped, a `write.allowed` audit line
  (method, path, caller). A closed, expired or unknown token is refused saying
  why, even in watch mode.
- **No token**: listed in `main_write_watch` (as in phase 1), and refused
  (`403 main-write-refused`, `mainWriteRefusedMessage`) only while
  `main_write_gate.enforce` is on — the switch in Settings → Privileged access
  (`POST /api/privileged-access/enforce`). Off by default.
- `unknown` callers (an `Origin` without `Sec-Fetch-Site`) are treated as
  tools: refused under enforce. None seen in phase 1's four days.

## Windows

- `request_main_write({ reason, minutes? })` (MCP, any agent): one grant per
  conversation at a time (asking again answers the waiting / open one); 60
  min default, 12 h cap. A bell notification and the transcript's card
  (`tool-call/plugins/main-write`, drawing `GrantCard`) show it.
- **Approve** (`machine/`, `POST …/grants/:id/approve`): the browser builds
  the `main.write` statement (`core/internal/statement.ts`, JCS-narrowed
  canonical JSON; challenge = its sha256) and signs it with a primary passkey.
  The server rebuilds the statement from the grant and refuses any difference
  (reason, length, agent, site, a time more than 5 min off). It opens the
  window (only the token's sha256 is stored in the grant), enqueues
  `privileged-access.window-expire` for its expiry, then types the token into
  the conversation that asked (`tellAgent`: only while it is still its task's
  agent). A token that could not be delivered (or a delivery that threw)
  closes the window at once. The window ends at the statement's `expiresAt`
  or `minutes` from the server's own clock, whichever is first.
- **The token is in that conversation's transcript** (an event turn), which
  main's database and the session's JSONL keep: another agent reading main's
  transcripts could use it until the window closes. Accepted under the gate's
  threat model (accidents, not a hostile agent); a window is short and closes
  with its session.
- `request_main_write` answers only on main's backend (a worktree's gate asks
  nothing), and a conversation holds one waiting or open grant at a time (a
  partial unique index, so two racing requests cannot both open one).
- A **plain click** approves only while main has no approver passkey at all
  and the browser has no platform authenticator. Once one passkey exists,
  every approval is a signature (a narrowing of D11's option A: on a Mac
  without Touch ID, Chrome's passkey falls back to the Mac password).
- Closes: `release_main_write` (the agent), the conversation closing
  (`conversation.statusChanged` → `done`), the time running out, the user's
  **Close now** (`…/close`, the agent is told). Deny (`…/deny`) tells the
  agent, with the user's note.
- Approve / Deny / Close, the approvers and the switch answer only the user's
  own browser (`requireUserBrowser`: `Sec-Fetch-Site`, not the agent browser,
  no window token) — so a window never approves the next one.

## Approvers

`privileged_approvers`: WebAuthn ES256 passkeys (SPKI public key) for this
backend's own host (`expectedSite()`: `http://equin.localhost:<port>` on
main), role `primary` (signs grants) or `recovery` (signs only approver
changes — D6's Proton Pass passkey).

- **The first** is made by the first Approve (`bootstrapApprover`, allowed
  only while none exists; every change of the set holds one advisory lock):
  trusted on first use. Its registration is checked
  (type, origin, rpIdHash, UP/UV) but nothing binds it to the user — the same
  deliberate-fake bar as a tool faking `Sec-Fetch-Site`. Every addition is
  audited and shown.
- **Every later change** (`changeApprovers`): an `approvers.change` statement
  (`uses: "once"`, its `grantId` a nonce refused once seen) signed by an
  existing primary or recovery passkey, plus the new passkey's registration.
  The last primary cannot be removed without adding one; at most
  `APPROVERS_MAX` (20) are kept.

## Records

All five tables are main's own and excluded from forks (`machine/internal/fork.ts`):
a worktree starts empty, its passkeys made for its own host.

- `privileged_grants` — `requested → open | denied`, `open → closed`
  (`closeReason`); CHECKs hold `closed ⇔ closeReason` and `open ⇒ token +
  expiresAt`.
- `privileged_audit` — approvers added / removed, grants requested /
  approved / denied / closed, each write under a window, the switch. Complete,
  not tamper-proof (main's own database). Kept 365 days.
- `main_write_watch` — phase 1's list, kept 30 days by last seen.
- `main_write_gate` — the switch, one row.

## Kinds

- **`main.write`** — the above: a token main's gate checks.
- **`box.window`** (D6 tiers 2 and 3, `apps/deploy/box-access`): asked with
  `request_box_window` (box-access owns the tool, `requestGrant` here records
  it; one per conversation and kind — the live-grant index is on
  `(conversationId, kind)`). Its scope is columns (`boxServerId`, `boxSite`,
  `boxTier`; a CHECK holds them iff the kind). Approving needs a passkey
  signature, never a click; main stores the `assertion` beside the
  `statement` (no token) and the box verifies both itself. Every close emits
  `privilegedAccess.grantClosed` (`{ grantId, kind, reason, wasOpen }`), which
  box-access turns into a `close` on the box. `release_main_write` /
  `release_box_window` each close their own kind; the session's end closes all.

Not built yet: the server-side `approvers.change` consumer (a box applying a
signed approver change itself), `deploy.secret-approve`, the menu-bar panel's
card, and a write's HTTP status in the audit (the gate runs before the
handler).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Settings → Privileged access: main's write gate — the enforce switch (off by default: watch mode), agents' requests to change main and their windows (each a GrantCard: Approve with Touch ID — the first Approve makes the passkey — or Deny, then the window's writes and Close now), the approver passkeys (add a recovery or another approving passkey, remove one: each signed by an existing one), the audit, and the watch list of writes main would refuse. GrantCard is also what the transcript draws for request_main_write. Main's write gate, the authority (phase 2): decides every owner-only write on main no browser of the user's sent — allowed with an open window's token (x-equin-grant; counted and audited), else listed in main_write_watch and, once the user switched the gate to enforce (main_write_gate, off by default), refused. The privileged-access primitive: approver passkeys (privileged_approvers: the first trusted on first use, every later change an approvers.change statement signed by an existing primary or recovery passkey), grants (privileged_grants: the request_main_write / release_main_write MCP tools; a window closes on hand-back, the conversation closing, its time running out or the user's Close now) and the audit (privileged_audit), each served live; the switch and approver endpoints answer only the user's own browser.
- Web:
  - Slots: `privileged-access-pane.actions`
  - Slot contributors: `privileged-access-pane.actions` ← `primitives.pane`
  - Contributes:
    - `Pane.Register` "privileged-access"
    - `IdKinds.Kind` "pau"
    - `IdKinds.Kind` "pgr"
    - `Settings.Sidebar` "Privileged access"
  - Uses: 24 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `primitives/data-view` ×4
    - `primitives/pane` ×3
    - `primitives/css/ui-kit` ×2
    - `primitives/relative-time` ×2
    - `apps/settings/shell.Settings`
    - `fields/date/format.useDateFormatter`
    - `ids.IdKinds`
    - `infra/endpoints.useEndpointMutation`
    - `network/live/live-state.foldResource`
    - `network/live.useLive`
    - `primitives/css/badge.Badge`
    - `primitives/css/placeholder.Placeholder`
    - `primitives/css/spacing.Stack`
    - `primitives/css/switch.Switch`
    - `primitives/css/text.Text`
    - `primitives/loading.Loading`
    - `shell/notifications.useToast`
  - Exports (values): `GrantCard`
- Server:
  - Contributes: 23 contributions — full list in [REFERENCE.md](./REFERENCE.md)
    - `resource.declare` ×15
    - `fork-data-exclusion` ×5
    - `ids.kind` ×2
    - `trigger` "privileged-access.session-ended"
  - Uses:
    - `database.db`
    - `ids.IdKinds`
    - `infra/endpoints.HttpError`
    - `infra/endpoints.implement`
    - `infra/entities.defaultNow`
    - `infra/entities.defineEntity`
    - `infra/events.defineTriggerEvent`
    - `infra/events.Trigger`
    - `infra/jobs.defineJob`
    - `infra/mcp.Mcp`
    - `infra/retention.defineRetention`
    - `network/live.serveCollection`
    - `shell/notifications.recordNotification`
    - `tasks/tasks-core.conversationStatusChanged`
    - `tasks/tasks-core.getAttempt`
    - `tasks/tasks-core.getConversation`
  - DB schema:
    - `plugins/auth/plugins/privileged-access/server/internal/tables-events.ts`
    - `plugins/auth/plugins/privileged-access/server/internal/tables.ts`
  - Exports (types):
    - `ApprovePorts`
    - `GrantAsk`
    - `GrantClosedPayload`
    - `GrantRecord`
    - `OpenedWindow`
    - `RequestOutcome`
  - Exports (values):
    - `ApprovalRefused`
    - `approveGrant`
    - `closeConversationGrants`
    - `closeGrant`
    - `denyGrant`
    - `expectedSite`
    - `expireWindowJob`
    - `grantClosed`
    - `grantSubject`
    - `listApprovers`
    - `notifyGrantRequested`
    - `readBoxWindow`
    - `readGrant`
    - `refusedAs409`
    - `requestGrant`
    - `requireUserBrowser`
  - Register:
    - `defineTriggerEvent('privilegedAccess.grantClosed')`
    - `mcpTool('request_main_write')`
    - `mcpTool('release_main_write')`
    - `defineJob('privileged-access.window-expire')`
    - `defineJob('privileged-access.session-ended')`
    - `defineJob('retention.main_write_watch')`
    - `defineJob('retention.privileged_audit')`
  - Resources:
    - `privileged-access.approvers` (keyed, window)
    - `privileged-access.approvers:groups` (push)
    - `privileged-access.approvers:rows` (keyed, point)
    - `privileged-access.audit` (keyed, window)
    - `privileged-access.audit:groups` (push)
    - `privileged-access.audit:rows` (keyed, point)
    - `privileged-access.gate` (keyed, window)
    - `privileged-access.gate:groups` (push)
    - `privileged-access.gate:rows` (keyed, point)
    - `privileged-access.grants` (keyed, window)
    - `privileged-access.grants:groups` (push)
    - `privileged-access.grants:rows` (keyed, point)
    - `privileged-access.main-write-watch` (keyed, window)
    - `privileged-access.main-write-watch:groups` (push)
    - `privileged-access.main-write-watch:rows` (keyed, point)
  - Routes:
    - `POST /api/privileged-access/approvers/bootstrap`
    - `POST /api/privileged-access/approvers/change`
    - `POST /api/privileged-access/enforce`
- Machine:
  - Uses: `infra/endpoints.implementMachine`
  - Routes:
    - `POST /api/privileged-access/grants/:grantId/approve`
    - `POST /api/privileged-access/grants/:grantId/deny`
    - `POST /api/privileged-access/grants/:grantId/close`
- Core:
  - Uses:
    - `fields.FieldsRecord`
    - `fields.nullable`
    - `fields/bool/config.boolField`
    - `fields/date/config.dateField`
    - `fields/int/config.intField`
    - `fields/text/config.enumTextField`
    - `fields/text/config.textField`
    - `ids.defineIdKind`
    - `ids.idKindField`
    - `ids.IdOf`
    - `infra/endpoints.defineEndpoint`
    - `infra/entities.entityRef`
    - `network/live.liveCollection`
    - `network/live.LiveRowsCollection`
    - `tasks/task-ids.conversationIdKind`
    - `tasks/task-ids.taskIdKind`
  - Exports (types):
    - `ApproveGrantBody`
    - `ApproverRole`
    - `ApproversChangeStatement`
    - `AuditEvent`
    - `BoxWindowStatement`
    - `BoxWindowTier`
    - `CanonicalValue`
    - `GrantCloseReason`
    - `GrantKind`
    - `GrantState`
    - `MainWriteStatement`
    - `MainWriteWatchEvent`
    - `MainWriteWatchRow`
    - `PasskeyProof`
    - `PrivilegedApproverRow`
    - `PrivilegedGrantId`
    - `PrivilegedGrantRow`
    - `Statement`
  - Exports (values):
    - `APPROVAL_METHODS`
    - `approveGrant`
    - `ApproveGrantBodySchema`
    - `ApproveGrantResponseSchema`
    - `APPROVER_ROLES`
    - `approverFields`
    - `APPROVERS_MAX`
    - `ApproversChangeStatementSchema`
    - `AUDIT_EVENTS`
    - `auditFields`
    - `bootstrapApprover`
    - `BOX_WINDOW_TIERS`
    - `boxWindowStatement`
    - `BoxWindowStatementSchema`
    - `canonicalJson`
    - `changeApprovers`
    - `closeGrant`
    - `denyGrant`
    - `GATE_ROW_ID`
    - `gateFields`
    - `GRANT_CLOSE_REASONS`
    - `GRANT_KINDS`
    - `GRANT_REASON_MAX`
    - `GRANT_STATES`
    - `grantFields`
    - `MAIN_WRITE_DEFAULT_MINUTES`
    - `MAIN_WRITE_MAX_MINUTES`
    - `mainWriteGate`
    - `mainWriteGateEntityRef`
    - `mainWriteStatement`
    - `MainWriteStatementSchema`
    - `mainWriteWatch`
    - `mainWriteWatchEntityRef`
    - `mainWriteWatchFields`
    - `PasskeyProofSchema`
    - `privilegedApprovers`
    - `privilegedApproversEntityRef`
    - `privilegedAudit`
    - `privilegedAuditEntityRef`
    - `privilegedAuditIdKind`
    - `privilegedGrantIdKind`
    - `privilegedGrants`
    - `privilegedGrantsEntityRef`
    - `setMainWriteEnforce`
    - `statementTime`
    - `USER_AGENT_MAX`
    - `WATCHED_CALLERS`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/density --space-md`
    - `ui/tokens/font-family --font-mono`
    - `ui/tokens/shape --spacing`
  - Imported by:
    - `apps/deploy/box-access`
    - `conversations/conversation-view/jsonl-viewer/tool-call/main-write`
    - `framework/cli/box`
    - `framework/cli/deploy`
- Exemptions:
  - Exempts itself from: `ids:pk-declared` — `server/internal/tables-events.ts` (debt)

<!-- AUTOGENERATED:END -->
