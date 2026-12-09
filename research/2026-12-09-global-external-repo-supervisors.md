# Supervisors on an external repo (a Godot game) and sub-supervisors

## Context

The user wants equin's supervisors to build a separate project: a 2D RPG in
**Godot 4 (typed GDScript)**, in its own git repo `~/__A__/dev/game`. The game's
supervisor must be able to **create sub-supervisors** (Battle, Overworld,
Animation/VFX, …). Decisions taken with the user:

- Agents **land their own work** by fast-forwarding the game repo's local
  `main` — no human review, no manual merge.
- A supervisor may **create sub-roles and launch their sessions freely**.
- The game repo is **created as part of this work**; Godot is installed with
  `brew install --cask godot`.

Today an agent can only run in a `worktree` (a checkout of equin itself, with a
DB fork and `./equin install`) or a `scratch` dir (no git). Roles are flat and
only the user creates them. This plan reuses equin's orchestration layer
(tasks, roles, mandates, decisions, handoff) and gives the game its own dev
loop (Godot CLI, gdUnit4, a declared check, a `land` tool).

## Design

### 1. Projects and the `repo` workspace kind

- **Registry** — `projectsConfig` (config_v2 `listField` of
  `{ id, name, path: dirPathField }`) in
  `plugins/conversations/plugins/workspace/core/projects.ts`, beside the kind
  set (the parent's `parse-spec` and catalog must read it; a child plugin cannot
  be imported by its parent). Edited in Settings → Config. Branch is `main`.
- **Kind** — `core/workspace.ts`: `"repo"` added to `WorkspaceKindSchema`; spec
  arm `{ kind: "repo", project: string }`; `WORKSPACE_KINDS.repo` claims **no
  capability** (`git` means "an equin checkout": review, commits-graph,
  explorer, attempt-work hide themselves cleanly) and a new
  `followsSubtasks: true` (false for the others — scratch stays not-inherited).
- **Impl** — new `plugins/conversations/plugins/workspace/plugins/repo/`
  (machine/ barrel if boundaries allow `Workspace.define` there; else server/
  with scratch's platform exemption + task):
  - `root()` = a declared data dir `repo-workspaces`; path stays
    `<root>/<attemptId>`.
  - `prepare` — trust the dir (scratch's `ensureDirTrusted`/`assertDirTrusted`,
    root trusted `onReady`), assert guards, then
    `checkoutAttempt(project.path, attemptId, path, …)` (infra/worktree,
    already repo-agnostic: cold add on `claude-web/<id>` from `main`, converges
    a cut-off add; now exported), then `filesReady()`.
  - `launch` — setting sources `user`/`project`/`local` (the **game's own
    CLAUDE.md** and settings load), `mcpServers.equin` (as scratch's
    `launch-fragment.ts`), `strictMcpConfig: false`, guards
    `{ from: "launch", root: REPO_ROOT }`.
  - `checkResumable` — `checkoutState(...) === "complete"`.
  - Reaper (daily, like `workspace.scratch-reap`): a checkout a week after its
    attempt finished / task dropped is removed with a new
    `removeCheckout(repoRoot, wtPath, { under })` in `infra/worktree` (the
    lint `worktree/no-raw-worktree-git` keeps raw `git worktree` there); a dirty
    checkout or unmerged branch is **kept and reported**, never deleted. Then
    `announceWorkspacesReclaimed`.
- **Catalog** — `workspace.catalog` lists one choice per project, served
  `notified` from `watchConfig` (no longer `fixed`). `WorkspaceChoice` gains a
  `key` from one `choiceKeyOf(spec)` in core; the web `catalog.ts`,
  `workspace-pill.tsx`, `workspace-control.tsx` key by it instead of branching
  on scratch/worktree.
- **Add a repository from the Workspace pill** (no trip to Settings) — the
  pill's menu (`workspace-pill.tsx`, and the task detail's
  `workspace-control.tsx`) ends with **Add a repository…**: a small popover
  with a folder picker (the `directory-path` field's editor) and a name
  (defaulted from the folder's basename). It posts a new endpoint
  `POST /api/workspace/projects` (`addProject({ path, name })`, workspace
  server), which **checks the folder before writing**: a git work tree's top
  level, with a `main` branch, not equin's own checkout, not already
  registered (each a loud 4xx the popover shows). It derives the id (slug of
  the name, de-duplicated), appends the record to `projectsConfig` through
  config_v2's server write (so Settings → Config still lists, edits and
  removes it), and answers the new choice's spec. The catalog is `notified`,
  so the new project appears in every pill at once, and the popover selects it
  for the draft/task it was opened from.

### 2. Landing (`land` tool)

`Mcp.tool({ name: "land", when: conversation's workspace is repo, input: { message } })`,
under a **host-wide flock per project** (`packages/flock`, lock file in a data
dir — main and worktree backends have separate DBs, so an advisory lock would
not serialize them):

1. stage everything; refuse an empty change;
2. rebase onto the project's `main`; on conflict abort and return it;
3. squash to one commit, `message` + `Conversation:` / `Attempt:` trailers;
4. run the check declared in the repo's versioned `.equin/project.json`
   (`{ "check": "scripts/check.sh" }`, zod-parsed), bounded;
5. refuse unless the project checkout is on `main` and clean, then
   `git -C <path> merge --ff-only <sha>`;
6. record the delivery.

Every refusal is returned to the agent loudly.

**Delivery** — tasks-core's `recordScratchDelivery` becomes
`recordDelivery(conv, { basis: "scratch" } | { basis: "landed", sha })`
(refused for a kind that has `git`); `attempt_deliveries` gains nullable
`sha`; one `LANDED_DELIVERY_BASES` used by `hasAttemptDelivery` and
attempt-work's `attemptFactsFrom` (both hardcode `"scratch"` today). Sonata's
transcription tool moves to `recordDelivery`.

**Never lose unlanded work** — an `ExitClean.Precondition` in the repo plugin
refuses `exit_clean` while the checkout is dirty or ahead of `main`
(pattern: `tasks/server/internal/open-sidequests-gate.ts`).

### 3. A role's project, inherited by its tree

- `resolveTaskWorkspace(taskId)` in launch-option `mutations.ts`: the task's own
  row, else the nearest ancestor's whose kind `followsSubtasks` (recursive CTE
  over `folder_id`, like `nearestMandate`). `lifecycle.ts:448` calls it. Every
  task in a session tree — filed children and adopted tasks — runs in the game
  with no write.
- Explicit copies only where a task is a root: the session root
  (`openRoleSession`, before `armTaskAutoStart`), backlog filings
  (`fileToBacklog`), and `add_task`'s `inherit` (copies the resolved spec when
  it `followsSubtasks`).
- Roles gain `workspace` (nullable decoded `WorkspaceSpec`, in fields + live
  collection `carry`); a role's effective workspace is the nearest set one up
  its parent chain. Role detail gets a **Project** row.

### 4. Sub-supervisors

- Roles gain `parentRoleId` (self-FK, `restrict`). Create logic is factored
  out of `routes.ts` into `createRole()`; delete answers 409 while child roles
  exist. Bound: the existing `SUPERVISOR_ROLES_MAX`.
- Role-session tools (`plugins/sessions/server/internal/tools.ts`, gated on the
  existing `granted(supervisorRole)` — no parallel permission flag):
  - `create_role({ name, description, prompt, workspace? })` — parent = the
    caller's role, `listed: true` (so `add_task supervisor:` can file to it),
    workspace inherited unless given;
  - `launch_role_session({ roleId, brief?, model? })` — descendants only, via
    `openRoleSession`.
- Owner claim and `routeRefusal`: an **ancestor** role owns a descendant
  role's tasks (edit, drop, route).
- Prompts: new `promptField`s in `supervisorPromptConfig` explain sub-roles
  (no guidance in code); `supervisorRolesBody` nests children under parents;
  `listingChanged` includes `parentRoleId`.
- Pane: the roles DataView nests by `parentRoleId` (in-memory hierarchy; the
  collection is whole and capped); role detail gets a **Parent** row.

### 5. The game repo (outside equin)

`~/__A__/dev/game`, `git init -b main`:

- `project.godot` (Godot 4.7, pinned) with `untyped_declaration` and the
  `unsafe_*` GDScript warnings as **errors**; `.gitignore` for `.godot/`.
- gdUnit4 vendored in `addons/`.
- `scripts/check.sh` — headless `--import`, then gdUnit4's CLI;
  `scripts/preview.sh` — renders a scene to frames with `--write-movie` (needs a
  real renderer, not `--headless`; verified on this Mac). Scripts resolve the
  Godot binary by absolute path (the agent env is allowlisted).
- `.equin/project.json` → `{ "check": "scripts/check.sh" }`.
- `CLAUDE.md` for agents: typed GDScript, tests for every system, look at
  previews for visual work, land with `land`, never edit the main checkout,
  never weaken the check to land (no reviewer catches it).
- Starter content: a minimal boot scene + one tested system so the loop is
  proven end to end.

After the push (by the user): pick **Add a repository…** in the Workspace pill
(or Settings → Config), create a **Game** role with Project = game.

## Implementation order

Each phase builds and is verified before the next; Opus subagents for B/C in
parallel once A's core types land.

- **A** — repo kind + catalog + `land` + deliveries + exit gate + reaper.
- **B** — `resolveTaskWorkspace`, role workspace, Project row.
- **C** — `parentRoleId`, `createRole`, two tools, owner claim, prompts, pane.
- **D** — install Godot, create the game repo (independent; can run first).

## Verification

- Unit: `addProject` (not a repo, no `main`, equin's checkout, duplicate,
  success appends + derives a unique id), `parse-spec` (unknown project),
  catalog choices/keys,
  `resolveTaskWorkspace` (nearest wins, scratch not followed), delivery bases,
  `createRole` + delete-with-children, ancestor owner claim, `land` against a
  temp repo (empty, conflict, failing check, dirty/off-main checkout, success,
  two concurrent lands serialize).
- Worktree build with a **throwaway** project repo (config is per worktree;
  never point a test build at the real game): add it with **Add a
  repository…** in the composer's Workspace pill (it appears and is selected;
  a non-repo folder is refused in the popover); launch a task in it — equin git
  surfaces hidden, the project's CLAUDE.md loaded; `land` fast-forwards and
  the task reads done; `exit_clean` with unlanded edits refused; reaper keeps a
  dirty checkout.
- End to end: a role with Project = throwaway; its session `create_role`s a
  sub-role (nested in the pane, Project inherited), `launch_role_session`s it,
  and that session's child task runs in the project checkout and lands.
- `./equin check boundary-rules plugin-boundaries`, lint, `./equin test` on
  touched paths.
