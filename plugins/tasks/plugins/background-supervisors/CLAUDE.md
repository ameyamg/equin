# background-supervisors

User-defined, long-lived areas of responsibility (Harness, App perf, Bug
reports, Misc…), each with a backlog its sessions work through.
Design: the wiki page "Background supervisors — design" (under Harness › Dark factory
(orchestration)); this plugin is its server/data half. The UI is
`plugins/pane` (the Background supervisors sidebar entry and pane, the task
detail's Background supervisor pill); sessions — launch, the pane's Adopt and
the session tools — are `plugins/sessions`.

## Names

Bare **supervisor** means one thing only: the session mandate — a task
launched with the Supervisor option (or switched by `become_supervisor`),
one job, no backlog, ending with its task (`supervisorMandate`, and
`sub-supervisor` for one it spawns). What this plugin defines is a
**background supervisor**: always on, its own backlog, one live session at a
time. A person reads "Background supervisor(s)" in the pane, sidebar, task
pill, task-list field and mandate label; an agent reads it in the system
prompt section (`## Background supervisors`), the prompt defaults and the
tool texts, and files with `add_task` / `edit_task`'s `background_supervisor:
"<id>"` (never confused with `add_task`'s `supervise`, which makes the filed
task a sub-supervisor in your own tree). The code says `backgroundSupervisor*`
(or `role` inside the plugin: `roleBacklogSql`, `openRoleSession`…). The spend
breakdown's **Background** group is automations and background calls, not
background supervisors; its **Supervisors** group is ad-hoc supervisor tasks.

**Legacy ids, stored — kept on purpose.** Each is persisted (in ids, task
rows, job/trigger tables, user config or agents' change-notice records), so
renaming it would orphan data. Each is ONE named constant in
`core/internal/legacy-names.ts`; never spell them anywhere else:

| Constant | Value | Stored in |
|---|---|---|
| `LEGACY_ID_PREFIX` | `srole` | every role id (`srole-…`), task owner rows |
| `LEGACY_MANDATE_ID` | `supervisor-role` | the mandate tasks state (`task_mandates`) |
| `LEGACY_CAPABILITY_ID` | `supervisor-roles.role` | granted under the legacy mandate id |
| `LEGACY_LISTING_SECTION_ID` | `supervisor-roles` | change-notice's per-section versions |
| `LEGACY_ICON_JOB_NAME` | `supervisor-roles.icon` | the job queue |
| `LEGACY_LISTING_NOTICE_JOB_NAME` | `supervisor-roles.listing-notice` | the job queue |
| `LEGACY_ICON_CALL_SOURCE` | `supervisor-role-icon` | background-call usage rows |
| `LEGACY_ICONS_SOURCE_ID` | `supervisor-roles.icons` | saved icons |
| `LEGACY_TRIGGER_EVENT_NAMES` | `supervisorRoles.iconStale` / `.backlogArrived` / `.listingChanged` | their `<name>_triggers` tables |
| `LEGACY_KEEP_FIELDS` | `supervisor-roles.*` | the pane's draft fields (kept work) |
| `LEGACY_PROMPT_NAMESPACES` | `supervisor-role-prompt`, `supervisor-role-session-prompt`, `supervisor-roles-prompt` | prompt fields' kept drafts |

Also kept, outside that file: the config's name `Supervisors` and its field
keys (a user's saved overrides), the task field `supervisor` and its side
table `tasks_ext_supervisor` (saved task-list views name the field), and the
events child's `supervisor-events.*` ids, jobs and routes. A transcript's old
`add_task` input `supervisor` is still read by the jsonl viewer.

## Model

- **Roles** — `background_supervisors` (`core/internal/roles.ts`): `name` (unique,
  case-insensitive), `icon` (Haiku's pick from name + description, re-picked
  when either changes, unless `iconByUser`; null until the first pick),
  `listed`, `description`, `prompt` and `workspace` (where its work runs —
  its project, a `repo` workspace; `null`: the worktree). Read whole as
  `background-supervisors.all` (capped at `BACKGROUND_SUPERVISORS_MAX`, the create
  endpoint refuses one more). Written through `POST /api/background-supervisors`,
  `PATCH /api/background-supervisors/:id` (`icon: null` hands the icon back to
  Haiku; `workspace` parsed through the workspace kinds, 400 for one no task
  could launch in) and `DELETE …/:id`
  (`deleteRoleReleasing`: 409 while the role has a live session or a
  backlog; otherwise it RELEASES what it
  owned — each ended session root states the interactive mandate instead,
  every owner row goes, then the role; no task is deleted).
- **Create** — ONE `createRole()` (`server/internal/roles.ts`), behind the
  endpoint: under the roles table's lock it refuses a taken name, one past
  the cap or an unlaunchable workspace (a discriminated result, never a
  throw), then emits the icon pick and the listing change.
- **Workspace** — a role's session roots (`openRoleSession`, before the arm)
  and backlog filings (`insertBacklogTask`) get the role's workspace,
  written with the owner (`writeTaskOwner`); every task below a root resolves it
  (workspace/launch-option's `resolveTaskWorkspace`). A hand-off
  (`handOffToBacklog`) keeps the task's own workspace.
- **Who owns a task** — `tasks_ext_supervisor` (`taskId → supervisor`, plus
  `filedFromTaskId`: the task whose agent filed it into a backlog), exposed
  as the `supervisor` field of every task list (options: the roles, by
  name). The role is a FK, ON DELETE RESTRICT (the delete releases the rows
  first). The row sits on the tasks a role owns — its backlog tasks (any
  depth) and its session roots; an adopted task's row is deleted (the
  session tree's root carries the role). Routing is just setting it, on any
  task no agent has run: `PUT /api/tasks/:taskId/supervisor` (the task
  detail's Background supervisor pill, shown on every task), or the session tool
  `route_task` — both behind `routeRefusal`: a session root's role is fixed
  (the session works for it), a task inside a session's tree belongs to it
  (the pill shows the root's role, `InheritedTaskSupervisor`), and a task that ran (`in_progress` /
  `attempted` / `done` / `dropped`) cannot enter a backlog (409; the pill is
  read-only there). Not the task category (the surface that filed it).
- **Backlog** of role R (`roleBacklogWhere(R)` in `core/internal/where.ts`,
  the ONE definition the server and the pane share, over tasks-core's
  `taskWindow`): every task owned by R, at any depth, that is not one of its
  session roots and has not run (`new` / `blocked` / `held`). A task FILED
  into a backlog is a root stating the **interactive** mandate (a person
  launching it by hand gets an ordinary agent); a task a person ROUTED there
  stays where it sits in its tree until adopted. A backlog task is never
  armed. Adopt moves it under the session's root (from wherever it sits).
  Server side every read of it (the backlog read, the arrival notice's
  check, adopt) uses ONE predicate, `roleBacklogSql(R)`, whose "not a
  session root" clause is the filter language's `ne` (NULL kept) — a routed
  nested task states no mandate, and a plain SQL `<>` dropped it.
- **Sessions** of role R (`roleSessionsWhere(R)`): root tasks owned by R that
  state the `supervisor-role` mandate (`LEGACY_MANDATE_ID`). Live until `attempted` / `done` /
  `dropped` (`isLiveSessionStatus`); one live session per role (the launch
  endpoint, `plugins/sessions`, serializes on an advisory lock and answers the
  live one instead of launching a second).
- **Mandate** — ONE named mandate, `supervisor-role` (`backgroundSupervisorMandate`, labelled "Background supervisor",
  a kind of `supervisor`: `extends: supervisorMandate`):
  `supervisorPolicy({ root: [backgroundSupervisor.grant(true)] })`, computed at each
  resolution. It is OWNED (`owned: { refiledAs: interactiveMandate }` on its
  definition — orchestration/mandate/definitions): a task states it only with
  an owner row beside it, so no path leaves a role-less session root. Only the
  launch states it; the Mandate select does not offer it and its endpoints
  refuse to state or unstate it; a task re-filed out of a session's tree to the
  root states the interactive mandate instead of copying it (tasks-core's
  `prepareRefile`), leaving the role; a session root's owner row is fixed
  (`isSessionRoot` — any task stating the mandate, nested or not). WHICH role a session works for is its root task's `supervisor`
  field (`roleOfConversation`), never encoded in the mandate id — two sources
  of truth that could disagree. The role powers (`backgroundSupervisor`, root only):
  the session tools (`plugins/sessions`) and a `TaskOwnerClaim`
  (`server/internal/owner-claim.ts`) — the role OWNS every task it owns
  itself or whose tree root it owns (its backlog and its session trees), so
  its live session's root manages them (edit_task / drop_task) and nobody
  else does — not the agent that filed a backlog task, never another role.
  Outside its own tree, edit and drop only: `edit_task` never ARMS a task outside the caller's tree (a
  backlog task is adopted, so it runs in the session's tree; an ended session
  is relaunched only through the launch endpoint).
- **Hand-off** — `edit_task` with `background_supervisor: "<role id>"` passes a task
  the caller owns to a listed role (`handOffToBacklog`, on the edit's
  transaction, the task disarmed first): it ends as a filing would — a root
  stating the interactive mandate, its dependencies removed, owned by the
  role, `filedFromTaskId` the caller's task, the arrival emitted. Refused
  (nothing written) for an unlisted role, a task `routeRefusal` keeps, or one
  other tasks run after. This is how an agent clears the sidequests it filed
  before `exit_clean` (tasks' open-sidequests exit gate).
- **Filing** — `add_task` with `background_supervisor: "<role id>"` (tasks'
  `machine/`) calls `fileToBacklog`: needs the `tasks.file` grant's
  `backlog` (granted by the interactive and supervisor presets), `start:
  "manual"`, no `after` / `relation` / `model`. Only a LISTED role may be
  named. There is no catch-all ref: work no specific role fits goes to a
  listed general-purpose role, named like any other.
- **Arrival notice** — a task entering role R's backlog (`fileToBacklog`, or
  `setTaskBackgroundSupervisor` giving it a new owner: `route_task`, the pane's Background supervisor pill) emits `backgroundSupervisorBacklogArrived` (stored name `supervisorRoles.backlogArrived`), on the write's
  transaction. The desktop's watch source (`machine/`) turns it into one
  `backlog` event about the task, routed (`routeTaskId`) to R's live session
  root — its tree watch delivers it as an event turn once the agent is idle,
  batched with whatever else arrived. Checked when ingested: a task no longer
  in the backlog, or a role with no live session, says nothing (the next
  session reads its backlog). The filing agent never hears its own filing.
- **System prompt** — the `## Background supervisors` section (id `supervisor-roles`, legacy): the listed roles (name, id,
  description) and how to file, for a conversation whose grant has
  `backlog`. Only the roles of the conversation's own project
  (`roleSharesProject`: the role's workspace and the conversation's
  name the same `repo` project, or neither is a `repo`) — an agent in an
  external repository never sees equin's roles, nor an equin agent theirs. Rendered at each spawn, so a running agent would keep the list
  it started with (2026-11: long-lived supervisor sessions never saw roles
  listed after they started and ran that work themselves): a listed role
  created or deleted, or a role listed or unlisted, emits
  `backgroundSupervisorsListingChanged` on its transaction; a name or
  description edit emits it only once COMMITTED — the pane's field calls
  `POST …/:id/publish-listing` when it is left (blur or unmount) after a
  save, never on the autosaves while typing. The desktop's
  `supervisor-roles.listing-notice` job (`machine/`) re-sends the section to
  every live agent it speaks to, through the mandate change notice's path
  (change-notice's `sendSectionNotice`, only to agents whose rendered section
  changed). History: notices first fired per keystroke (2026-11-25), then per
  pause longer than a 5 s settle window — five notices for one description,
  one cut mid-sentence (2026-12-17); a timer cannot tell thinking from done.
  The job is still settled on one key (1 s), so a name and a description
  commit fold into one notice, rendered from the roles as they are when it
  runs. An unknown role id is answered with
  the listed roles as they are now (`add_task`, `edit_task`'s hand-off,
  `route_task` — `unknownRoleMessage`). `supervisor-prompt` section: for the conversation at the ROOT of
  a mandate that is a kind of `supervisor` (`mandateIsKindOf` over the
  definitions' lineage — `supervisor-role` among them; never a worker), a role
  session's role line plus the shared supervisor prompt and, for a root
  granted `decisions.open`, the decisions prompt
  (`supervisorPromptConfig` in `core/`, so the pane edits it too — Settings
  → Config → Supervisors, or the pane's Supervisor instructions entry). The bodies
  are built by the pure `server/internal/prompt-bodies.ts` from the config's
  values; the composer writes each section's `## {heading}`. Order seen by a
  role session: its system prompt (preprompt, then these sections), then its
  first turn — the role's prompt, snapshotted into the session task's
  description at launch.
- **Icon** — server emits `backgroundSupervisorIconStale` (create, or a name /
  description edit while the icon is Haiku's, or `icon: null`); the desktop
  `machine/` job `supervisor-roles.icon` (keyed, settled) asks Haiku and
  writes only while the role is unchanged and not hand-picked. A host without
  a model hears nobody.
- **Every instruction a supervisor reads is a prompt field** of
  `supervisorPromptConfig` (`config_v2/prompts`' `promptField`): the shared
  prompt, the decisions prompt, the role session line and the background supervisors listing's words — edited in the Supervisors pane (Supervisor instructions) or
  Settings → Config → Supervisors. Code supplies only whether a part applies
  and the data it is filled with (role name and id, the listed roles, the root
  task id). Never write supervisor guidance in code (0b44ce62fa did, reverted
  in 3735a2e1aa, on the false belief that an override hides a new default): a
  changed default reaches a user with an override through the config's
  conflict / auto-merge flow, and guidance every user must get is a new
  prompt field.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Background supervisors, web half: registers the srole id kind, the shared supervisor prompt config (Settings → Config) and the exposed `supervisor` field of every task list, its options the live roles by name. Background supervisors, data half: the background_supervisors table (name, Haiku-picked icon with a person's override, listed, description, prompt, the queue section its sessions land in — contributed as Queue.LaunchSection, and its workspace, given to its session roots and backlog filings) served whole as background-supervisors.all with its create / edit / delete endpoints; the per-task owner (tasks_ext_supervisor, a background supervisor's id, exposed as the `supervisor` field — labelled Background supervisor — of every task list, routed by PUT /api/tasks/:taskId/supervisor); filing into a background supervisor's backlog (fileToBacklog — a root task it owns, never armed) and handing an existing task to one (handOffToBacklog — the same end state); the background-supervisor mandate (the supervisor preset plus the background supervisor powers on the root) and its ownership claim (a background supervisor owns its backlog and session trees, so its session manages them); the system-prompt sections listing the listed background supervisors to agents that may file into a backlog (creating, deleting, listing or unlisting a role emits the listing-changed event, a name or description edit only once committed — POST …/publish-listing, never per autosave; the desktop half re-sends the section to running agents), and the shared supervisor prompt (a config) for every supervisor root.
- Web:
  - Contributes:
    - `IdKinds.Kind` "srole"
    - `ConfigV2.WebRegister` "Supervisors"
    - `FieldPresentation.Register` "exposure:tasks_ext_supervisor"
  - Uses:
    - `config_v2.ConfigV2`
    - `ids.IdKinds`
    - `network/live.FieldPresentation`
    - `network/live.LiveFieldOption`
    - `network/live.LiveFieldOptionsRead`
    - `network/live.useLive`
    - `network/live/live-state.mapResource`
- Server:
  - Contributes:
    - `ids.kind` "srole"
    - `ConfigV2.Register` "Supervisors"
    - `resource.declare` "background-supervisors.all"
    - `resource.declare` "background-supervisors.all:rows"
    - `resource.declare` "task-supervisors.by-id:rows"
    - `live.columns.expose` "tasks ← tasks_ext_supervisor"
    - `mandateDefinition` "supervisor-role"
    - `conversations.conversations-view.queue.launch-section` "background-supervisor-session"
    - `mandateCapability` "supervisor-roles.role"
    - `taskOwnerClaim` "background-supervisors"
    - `conversations.system-prompt.section` "supervisor-prompt"
    - `conversations.system-prompt.section` "supervisor-roles"
    - `watchSource` "background-supervisors.backlog"
    - `trigger` "supervisor-roles.icon"
    - `trigger` "supervisor-roles.listing-notice"
    - `trigger` "watch.ingest"
  - Uses: 41 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `tasks/tasks-core` ×10
    - `tasks/orchestration/mandate` ×4
    - `config_v2` ×2
    - `conversations/conversations-view/queue` ×2
    - `conversations/workspace/launch-option` ×2
    - `conversations/workspace` ×2
    - `database` ×2
    - `infra/endpoints` ×2
    - `infra/entities` ×2
    - `network/live/filter` ×2
    - `network/live` ×2
    - `tasks/orchestration/mandate/definitions` ×2
    - `conversations/system-prompt.SystemPrompt`
    - `ids.IdKinds`
    - `infra/entity-extensions.defineExtension`
    - `infra/events.defineTriggerEvent`
    - `tasks/mandate-presets.supervisorPolicy`
    - `tasks/task-track.setTaskTrack`
    - `ui/icons/saved-sources.defineSavedIconSource`
  - DB schema:
    - `plugins/tasks/plugins/background-supervisors/server/internal/tables-events.ts`
    - `plugins/tasks/plugins/background-supervisors/server/internal/tables.ts`
  - Entity extension of: `tasks/tasks-core` (table `tasks_ext_supervisor`)
  - Exports (types):
    - `BackgroundSupervisorBacklogArrivedPayload`
    - `BackgroundSupervisorIconStalePayload`
    - `BacklogFiling`
    - `CreateRoleInput`
    - `RoleTaskRow`
    - `RouteRefusal`
  - Exports (values):
    - `_backgroundSupervisors`
    - `BACKGROUND_SUPERVISORS_SECTION_ID`
    - `backgroundSupervisorBacklogArrived`
    - `backgroundSupervisorIconStale`
    - `backgroundSupervisorsListingChanged`
    - `BACKLOG_READ_LIMIT`
    - `createRole`
    - `fileSystemBacklogTask`
    - `fileToBacklog`
    - `getBackgroundSupervisor`
    - `handOffToBacklog`
    - `isInRoleBacklog`
    - `isSessionRoot`
    - `listBackgroundSupervisors`
    - `liveSessionOf`
    - `lockRoleSessions`
    - `newestEndedSessionOf`
    - `roleBacklog`
    - `roleBacklogSql`
    - `roleOfConversation`
    - `routeRefusal`
    - `setTaskBackgroundSupervisor`
    - `supervisorOfTask`
    - `tasksSupervisor`
    - `unknownRoleMessage`
  - Register:
    - `defineTriggerEvent('supervisorRoles.iconStale')`
    - `defineTriggerEvent('supervisorRoles.backlogArrived')`
    - `defineTriggerEvent('supervisorRoles.listingChanged')`
  - Resources:
    - `background-supervisors.all` (keyed)
    - `background-supervisors.all:rows` (keyed, point)
    - `task-supervisors.by-id:rows` (keyed, point)
  - Routes:
    - `POST /api/background-supervisors`
    - `PATCH /api/background-supervisors/:id`
    - `DELETE /api/background-supervisors/:id`
    - `POST /api/background-supervisors/:id/publish-listing`
    - `PUT /api/tasks/:taskId/supervisor`
- Machine:
  - Uses:
    - `conversations/runtime-sdk.heldAtClaudeLimit`
    - `tasks/orchestration/watch.watchSource`
  - Register:
    - `defineJob('supervisor-roles.icon')`
    - `defineJob('supervisor-roles.listing-notice')`
- Core:
  - Uses: 30 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `tasks/tasks-core` ×4
    - `fields` ×3
    - `ids` ×3
    - `network/live` ×3
    - `fields/text/config` ×2
    - `tasks/orchestration/mandate/policy` ×2
    - `ui/icons/saved-names` ×2
    - `config_v2/prompts.promptField`
    - `config_v2.defineConfig`
    - `conversations/conversations-view/queue.conversationSectionIdKind`
    - `conversations/workspace.WorkspaceSpecSchema`
    - `fields/bool/config.boolField`
    - `fields/date/config.dateField`
    - `fields/json/config.jsonField`
    - `infra/endpoints.defineEndpoint`
    - `infra/entities.entityRef`
    - `infra/entity-extensions.defineExtensionShape`
    - `tasks/mandate-presets.supervisorMandate`
  - Exports (types):
    - `BackgroundSupervisor`
    - `BackgroundSupervisorId`
    - `CreateBackgroundSupervisorBody`
    - `SetTaskSupervisorBody`
    - `TaskSupervisorRow`
    - `UpdateBackgroundSupervisorBody`
  - Exports (values):
    - `BACKGROUND_SUPERVISORS_MAX`
    - `backgroundSupervisor`
    - `backgroundSupervisorFields`
    - `backgroundSupervisorIdKind`
    - `backgroundSupervisorMandate`
    - `backgroundSupervisors`
    - `BackgroundSupervisorSchema`
    - `backgroundSupervisorsEntityRef`
    - `BACKLOG_STATUSES`
    - `createBackgroundSupervisor`
    - `CreateBackgroundSupervisorBodySchema`
    - `deleteBackgroundSupervisor`
    - `ENDED_SESSION_STATUSES`
    - `isLiveSessionStatus`
    - `LEGACY_CAPABILITY_ID`
    - `LEGACY_ICON_CALL_SOURCE`
    - `LEGACY_ICON_JOB_NAME`
    - `LEGACY_ICONS_SOURCE_ID`
    - `LEGACY_ID_PREFIX`
    - `LEGACY_KEEP_FIELDS`
    - `LEGACY_LISTING_NOTICE_JOB_NAME`
    - `LEGACY_LISTING_SECTION_ID`
    - `LEGACY_MANDATE_ID`
    - `LEGACY_PROMPT_NAMESPACES`
    - `LEGACY_TRIGGER_EVENT_NAMES`
    - `publishBackgroundSupervisorListing`
    - `roleBacklogWhere`
    - `roleSessionsWhere`
    - `roleSharesProject`
    - `roleWithWorkspace`
    - `setTaskSupervisor`
    - `SetTaskSupervisorBodySchema`
    - `supervisorPromptConfig`
    - `TaskSupervisorRowSchema`
    - `taskSupervisors`
    - `taskSupervisorShape`
    - `updateBackgroundSupervisor`
    - `UpdateBackgroundSupervisorBodySchema`
- Cross-plugin:
  - Imported by:
    - `apps/projects/overview`
    - `conversations/workspace/repo/project-runs`
    - `tasks`
    - `tasks/background-supervisors/events`
    - `tasks/background-supervisors/events/report-streams`
    - `tasks/background-supervisors/pane`
    - `tasks/background-supervisors/sessions`
    - `tasks/background-supervisors/sessions/handoff`
    - `tasks/background-supervisors/spend`
  - Endpoint callers:
    - `events`
    - `sessions`
- Exemptions:
  - Exempts itself from: `ids:pk-declared` — `server/internal/tables-events.ts` (debt)
- Sub-plugins:
  - **`events`** [1 sub-plugin] — Supervisor event streams, web half: registers the supervisor event message and gathered event id kinds, so their ids are recognised in the browser as on the server. Supervisor event streams, data…
  - **`pane`** — The Supervisors pane, in the agent manager: one sidebar entry (live sessions and the tasks waiting in every backlog at its edge) opening the list — the pinned Supervisor instructions entry (the…
  - **`sessions`** [1 sub-plugin] — Background supervisor sessions: POST /api/background-supervisors/:id/sessions opens the role's live session or launches one (one live session per role — a root task stating the supervisor-role…
  - **`spend`** [exempt] — The supervisors spend breakdown, web half: the Spent this week glance atop the Supervisors list (the total, the categories as a thin bar and a legend; a segment or an entry opens its category) and…

<!-- AUTOGENERATED:END -->
