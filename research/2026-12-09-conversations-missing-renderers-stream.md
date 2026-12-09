# Missing renderers — a supervisor event stream

## Context

Many transcript rows still fall back to the generic raw-JSON view: tool calls with
no `JsonlViewerTool.Renderer` (e.g. `mcp__equin__generate_image`), unknown event
kinds and attachment subtypes. Today the only way to get one fixed is to click the
row's "Add a renderer for …" action (`jsonl-viewer/plugins/investigate-event`).
The user wants these rows sent to a supervisor role instead, through the existing
supervisor event streams (`tasks/supervisor-roles/plugins/events`), so a role can
pick them up and file or fix them.

Scope (user's pick): **transcript rows only** — the three jsonl-viewer dispatch
slots with a stand-in fallback. Each event's `kind` is `tool` / `event` /
`attachment`, so a route can be narrowed to tools only.

Constraint: which renderers exist is known only in the browser (web contributions,
matched by string / RegExp / predicate). So a row is reported when somebody
**opens a conversation that contains it**, not when the transcript is written.
This is the same trade the `scoped-out-dispatch` report makes.

## Design

New plugin `plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/missing-renderers/`.

### core/
- `MISSING_RENDERER_KINDS = ["tool", "event", "attachment"] as const` and its type
  (a closed list: plain data, not a slot).
- `MISSING_RENDERERS_STREAM = "missing-renderers"`.
- `reportMissingRenderer = defineEndpoint({ route: "POST /api/missing-renderers",
  body: { kind, key, conversationId }, needsMachine: { feature: "Sending missing renderers to a supervisor" } })`
  — same shape as `flushRoleEvents` in `supervisor-roles/plugins/events/core/internal/endpoints.ts`.

### machine/
- `SupervisorEventStream({ id: "missing-renderers", label: "Missing renderers",
  icon: "auto-awesome", description: "Transcript rows that fall back to raw JSON: tools, events and attachments with no renderer", kinds: () => MISSING_RENDERER_KINDS })`
  — contributed from machine like `report-streams/machine/internal/streams.ts`.
- `implementMachine(reportMissingRenderer, …)` → `publishSupervisorEvent({
  stream, key: \`${kind}:${key}\`, kind, title: \`No renderer for ${key}\`,
  ref: conversationId, waited: false })`. `waited: false`: the row still shows,
  nobody waits on it. `publishSupervisorEvent` already ignores a stream routed
  nowhere and anything off the host's own backend (worktrees), and folds repeats
  of one key into one `×count` line per message.

### web/
- `useReportMissingRenderer(kind: MissingRendererKind)`: reads
  `useDispatchOutcome()` (slot-render) and `useJsonlConversationId()`; when the
  outcome is a fallback (`matched === false`), POSTs once per page per
  `(kind, key)` (module-level `Set`, like `emitScopedOutDispatch`) via
  `fetchEndpoint`, gated on `useMachineAvailability(reportMissingRenderer)`
  (no machine on the website demo → nothing sent, by design, not an error).
  A failed POST is not swallowed: `void` + the endpoint's own error reporting.
- Called from the three stand-in fallbacks the jsonl-viewer owns:
  - `UnknownEventRow` (`jsonl-viewer/web/slots.ts` → `EventRenderer` fallback) — kind `event`
  - `GenericToolView` (`tool-call/web/slots.ts` → `ToolRendererSlot` fallback) — kind `tool`.
    `GenericToolView` also draws a call whose input failed its schema
    (`· unexpected input`); that path is a *matched* dispatch, so the outcome gate
    keeps it out.
  - `GenericAttachmentView` (`attachment/web/slots.ts`) — kind `attachment`
- Why the fallbacks and not the row action: `investigate-event` is a
  `JsonlRowActions.Item`, and the row-action strip mounts only on hover/focus
  (`row-actions/web/internal/event-action-context.tsx`), so it would miss rows.
  The fallback component renders exactly when nothing handled the row.
- Boundary check: jsonl-viewer (parent), tool-call and attachment importing a
  child's web barrel — verify with `./equin check boundary-rules`; if refused,
  the hook moves into jsonl-viewer's own web barrel and only core/machine stay in
  the child.

### Routing
Nothing is routed by default (a stream routed nowhere is ignored). The user routes
"Missing renderers" to a role in the supervisor pane's event routing section
(`supervisor-roles/plugins/pane/web/components/event-routing-section.tsx`),
optionally narrowed to `tool`.

## Files
- new: `jsonl-viewer/plugins/missing-renderers/{core,machine,web}/index.ts` + internals, `package.json`
- edit: `jsonl-viewer/web/components/…UnknownEventRow`, `tool-call/web/components/…GenericToolView`,
  `attachment/web/components/…GenericAttachmentView` (one hook call each)
- edit: `investigate-event` description stays; no change to it.

## Verification
- `./equin test` on a jsdom test for the hook: fallback outcome posts once per
  (kind, key); matched outcome and the unexpected-input path post nothing.
- `./equin build`; on the worktree, the stream appears in a role's event routing
  section with kinds tool / event / attachment.
- Delivery only happens on main (`isHostSingleton`): on the worktree, confirm the
  POST lands (browser network) and the handler returns 200; after push, route the
  stream on main and open a conversation with a `generate_image` call — the role's
  next message carries `×1 tool · No renderer for mcp__equin__generate_image`.
