# Sub-supervisors via add_task; supervisor roles → background supervisors

## Context

The user asked for "a supervisor creating tasks can create supervisor tasks".
Commit 35b702a4bc5 (conv-1796846966-8pi1r1) misread "supervisor" as the
long-lived *supervisor roles* (Harness, Bug report watchers, …) and shipped
nested roles (`create_role`, `launch_role_session`, `parentRoleId`). In
conv-1796866859-wx47uy (a plain `supervisor` mandate, no role) none of it was
reachable: every lead the studio head filed with `add_task` ran as a worker.

Root cause of the misread: the word "supervisor" names two concepts — the
session mandate (`supervisor`) and the roles (pane "Supervisors", prompt
section "Supervisor roles", `add_task`'s `supervisor` param).

Three changes, landed as one push:

1. **Sub-supervisors** — a supervisor's `add_task` can file a child that runs as a supervisor.
2. **Remove nested roles** (create_role / launch_role_session / parentRoleId).
3. **Rename** supervisor roles → *background supervisors*; bare "supervisor" means only the mandate.

## 1. Sub-supervisors

Today (verified): `createTask` writes `mandate_ref` only for a top-level task
(`tasks-core/server/internal/mutations/tasks.ts:62-63,111`); a filed child
inherits the filer's mandate nearest-wins (`queries/tasks.ts:36-60`), and is
`below` the root → `report.required`, `exit.clean: when-done`, no powers.
The resolver already supports a nested root: a child stating its own
`mandate_ref` becomes `rootTaskId` for its subtree
(`orchestration/mandate/server/internal/resolve.ts:94`), and tree digest,
`message.tree`, ownership (`tasks/server/internal/task-ownership.ts`) all
scope by `rootTaskId`.

Design:

- **New mandate** `subSupervisorMandate` (`id: "sub-supervisor"`, label
  "Sub-supervisor", `extends: supervisorMandate`) in
  `tasks/plugins/mandate-presets/core/internal/presets.ts`; its definition
  registered in `mandate-presets/server`.
- **Policy** — refactor `mandate-presets/shared/policies.ts` so whole-tree and
  below-root grants are shared by `supervisorPolicy()` and a new
  `subSupervisorPolicy()`:
  - whole tree: same as supervisor (`watch.children`, `message.tree`, `flag.raise`, `context.compact`);
  - below: same as supervisor (workers);
  - root: `tasks.file` (`main: now/after/manual`, `sidequest: manual`,
    `defaultAfter: none`, `subSupervisor: true`), `tasks.manage`,
    `report.required`, `exit.clean: when-done`. **Not** `decisions.open`
    (only the top supervisor talks to the user), **not** `watch.tree`
    (`takeOverTreeWatch` would steal the parent's watch on the child), **not**
    `push.policy` (repo rule / workspace's land policy, as for workers).
  - Nesting is unbounded: a sub-supervisor may file sub-supervisors.
- **Filing grant** — `subSupervisor?: true` on `TasksFileGrantSchema`
  (`tasks-core/core/internal/tasks-file.ts:50`), granted at the supervisor and
  sub-supervisor roots; described by `describeFilingGrant` via a new prompt
  field in `taskFilingPromptsConfig`.
- **add_task** (`tasks/machine/internal/mcp-tools.ts`, `add-task-filing.ts`):
  new input `supervise: boolean`. `checkFiling` refuses it without the grant,
  with `start: "manual"`, or with a backlog target. `fileAddTask` passes
  `mandate: subSupervisorMandate` to `createTask`. Rewrite the "A task you
  file works under YOUR mandate…" paragraph to say how to file a supervisor.
- **createTask** — `CreateTaskInput` nested arm becomes
  `{ folderId; mandate?: MandateRef }`, `mandateRef: input.mandate?.id ?? null`,
  so the mandate lands in the insert's transaction (agent never starts as a worker).
- **Prompt** — the supervisor section (`supervisor-roles/server/internal/sections.ts:55`)
  gets a sub-supervisor variant (new prompt field): you lead a part of a
  larger effort for <parent task>; questions for the user go to your parent
  via your report / `flag_raise`; end with a report and close.
- **Side effects to handle**: the parent's done-count chip
  (`supervisor-done-count.tsx:75`, filters `mandateSource = root`) counts the
  sub-supervisor task but not its subtree — accepted, the sub-supervisor's
  report is the summary. Parent's ownership reaches the sub-supervisor task
  (filer rule) — edit/drop/message work.
- **Running conversations** get it without restart: grants are computed per
  resolution, and the MCP fingerprint sends `tools/list_changed` when
  `add_task`'s schema/description changes.

## 2. Remove nested background supervisors

Pure revert of the nesting from 35b702a4bc5 (keep: role `workspace` / Project
row, repo workspaces, land tool, `openRoleSession`, task-level workspace inheritance).

- Delete: `createRoleTool`, `launchRoleSessionTool` and registrations
  (`supervisor-roles/plugins/sessions/server/{internal/tools.ts,index.ts}`),
  `launch-refusal.ts(+test)`, `roleAncestors` / `isRoleAncestor` /
  `roleActsFor` (`core/internal/role-tree.ts`), the delete-refused-while-sub-roles
  path (`server/internal/roles.ts`, `routes.ts`), sub-role / parent-role prompt
  fields (`core/internal/config.ts`, `Supervisors.origin.jsonc`), pane tree
  attach + "Sub-role of" row, `role-create.test.ts`, related prompt tests.
- Simplify: owner claim and `route_task` back to "own role only"; listing
  flat; `effectiveRoleWorkspace` → `role.workspace ?? null`;
  `checkedRoleWorkspace` / `ProjectSelect` lose the "inherited" state;
  `createRole` keeps serving the HTTP route minus `parentRoleId`;
  `topmostRoleWithWorkspace` (project-runs failures) and `roleSharesProject`
  compare a role's own workspace.
- DB: drop the FK and `parent_role_id` column via the migration the build
  generates. Before push, check main: `SELECT id FROM supervisor_roles WHERE parent_role_id IS NOT NULL` — rows found → tell the user (they become top-level).

## 3. Rename → background supervisors

- **Plugin**: `./equin plugin move tasks/supervisor-roles tasks/background-supervisors`
  (moves sub-plugins, config dir, imports, package names; review its REVIEW list).
- **Agent-facing**: prompt section "Supervisor roles" → "Background
  supervisors"; `add_task` / `edit_task` param `supervisor` →
  `background_supervisor`; tools `backlog`, `adopt_task`, `route_task` keep
  names but descriptions say background supervisor; mandate label
  "Supervisor role" → "Background supervisor"; every prompt text and test fixture.
- **UI**: pane title "Supervisors" → "Background supervisors", task-list
  field label, spend "Supervisors" (adhoc) stays = the mandate.
- **Identifiers**: `supervisorRole*` → `backgroundSupervisor*` in code (mechanical, sonnet subagent).
- **Persisted ids, renamed only where easy**:
  - DB tables (`supervisor_roles`, `tasks_ext_supervisor`, `supervisor_event_*`,
    `supervisorRoles_*_triggers`) → `background_supervisors`, … via
    `ALTER TABLE … RENAME` (precedent: `20261201_001809` handoffs, `20261127_181508`
    trigger tables). Done only if the build's migration generate emits a rename
    cleanly; otherwise keep table names (invisible to users/agents) and note it.
  - Kept as-is (stored, invisible): `srole-` id prefix, mandate id
    `supervisor-role` stored in `tasks.mandate_ref`, user-config keys
    (`supervisor-roles.*` prompt ids), job name `supervisor-roles.icon`,
    live resource ids if renaming them churns the boot snapshot. Each kept
    one listed in the plugin's CLAUDE.md as a legacy name.

## Order

1 → 2 → 3 in one worktree (rename last so the first two diffs stay readable).
Opus subagent for the mechanical part of 3.

## Verification

- `./equin test` on mandate-presets, tasks (add-task-filing, mcp-tools),
  tasks-core mutations, supervisor-roles suites, orchestration/mandate resolve;
  new tests: filing with `supervise` (grant missing / manual / ok), the
  sub-supervisor's policy at root and below, `createTask` with a nested mandate
  → `tasks_ext_mandate` rows sourced at the child.
- `./equin check` (boundaries, relocate:moved-plugins-unnamed, migrations-in-sync).
- `./equin build`, then end to end on the worktree: start a Supervisor task,
  ask it to file a sub-supervisor; confirm (`query_db`) its `mandate_ref =
  'sub-supervisor'`, its session lists supervisor tools but no `open_decision`,
  it files its own workers, reports back and closes; the parent receives the report.
- Pane shows "Background supervisors", flat list, no "Sub-role of" row.
