# workspace/repo

The `repo` workspace: a conversation runs in its own git worktree of a
**registered external repository** — a project (`projectsConfig`, in the
parent's `core`), not equin. Design:
[`research/2026-12-09-global-external-repo-supervisors.md`](../../../../../../research/2026-12-09-global-external-repo-supervisors.md).

Everything is in `machine/` (git, the disk, spawns): the kind registers from
there (`Workspace.define` — a machine barrel may import the parent's
`server`), so on a host without the computer the kind is simply absent.

- **Registering a project** — `POST /api/workspace/projects`
  (`addProjectEndpoint`, core, `needsMachine`; `projects.ts`) checks the
  folder before writing: absolute, the top level of a git work tree, with a
  local `main`, not this app's own repository (same git common dir — so none
  of its worktrees either), not registered already (by real path). Each
  refusal is a 400 / 409 naming why; the Workspace pill's form shows it. The
  id is the name's slug, de-duplicated; the name defaults to the folder's.
  Appended through config_v2's `setConfig`, so Settings → Config lists, edits
  and removes it, and the `workspace.catalog` (notified from `watchConfig`)
  shows it at once.
- **The checkout** — `<data>/state/repo-workspaces/<attemptId>`, made by
  `infra/worktree`'s `ensureAttemptCheckout` (the same claim / cold add /
  crash convergence as an equin checkout, on `claude-web/<attemptId>` from the
  repository's `main`, minus everything equin-specific: no install, no DB
  fork, no namespace). Its admin entry lives in the repository's own
  `.git/worktrees/`. The root is trusted in Claude Code's config on boot
  (scratch's `ensureDirTrusted`), and `prepare` asserts it.
- **Launch** (`launch-fragment.ts`): setting sources `user` + `project` +
  `local` — the repository's own `CLAUDE.md` and settings are the agent's
  project context; the app's MCP server, not strictly (the repository's
  `.mcp.json` servers stay); guards from the launch, rooted at the launching
  backend's checkout (the repository has no copy of the agent policy).
- **`land`** (MCP tool, visible only to a repo conversation; `land.ts`):
  under a host-wide flock per project (`locks/repo-land/<projectId>.lock` —
  main and worktree backends have separate databases, so only a kernel lock
  serializes them): stage everything, squash the branch to ONE commit on its
  merge-base (the message + `Equin-Conversation` / `Equin-Attempt` trailers;
  nothing to commit → refused), rebase onto `main` (a conflict is aborted and
  returned — the squashed commit stays on the branch), run the `check`
  `.equin/project.json` declares through the project runner
  ([`project-runs`](plugins/project-runs/CLAUDE.md): a host CPU grant, a
  `project` op, a run row; missing or failing → refused with its result or
  output), stage what the check wrote (a Godot import's `.uid` files for new
  scripts; gitignored files stay out) and amend the squashed commit with it —
  the tree the check verified is the tree that lands, and the checkout is clean
  after (else the exit gate would refuse) — then refuse unless the project's own checkout is on `main` with no
  uncommitted change to a tracked file, and `git merge --ff-only` it there.
  Squashing before the rebase (the design said after) replays one commit
  instead of many. A run the agent started that still runs in the checkout is
  waited out first. Landed (the check's run stamped with the landed sha) → tasks-core's `recordDelivery(conv, { basis:
  "landed", sha })`, which completes the attempt. Every refusal reaches the
  agent as `Refused: …`; nothing is ever half-landed.
  - **The land is a run of its own, not the request** (`land-run.ts`): the
    tool (`Mcp.runTool`) writes the request to `state/repo-lands/<landId>/request.json`
    and enqueues `workspace.repo-land`, a supervised job whose `run` child
    does all of the above and writes `outcome.json`; the call only waits on
    it. So a backend switch neither waits on a land (a 27 s land held a main
    switch's drain 18 s, 2026-12-10) nor cuts it: the call answers the land
    id at once, the child goes on in its slot (`acrossSwitch: finish`), and
    the agent's call with `runId` answers from the outcome. Runs once
    (`runAttempts: 1`; a body finding its outcome written throws), and the
    fast-forward follows a passed check inside the one `land` call, so a
    land never fast-forwards twice or without its check. The child writes
    its outcome first; what follows a land in the database (`finishLand`:
    the check's run stamped, the `landed` delivery) runs in a serving
    backend — the job's `onEnded` and the tool's wait before it answers
    Landed, idempotent — so a child failing after main moved cannot leave the
    land unrecorded. A child that dies without an outcome answers as such,
    naming main to look at.
- **Project protocol** — the `project-protocol` system-prompt section
  (`protocol-section.ts`): what a repo conversation's agent is told about the
  manifest, the commands its checkout declares, `run_project_command`, the
  `$EQUIN_RESULT` contract and `land` (the prompt lives in project-runs'
  config, editable in Settings → Config).
- **Exit gate** — `workspace.repo-unlanded` (`ExitClean.Precondition`):
  `exit_clean` is refused while the checkout holds work `main` lacks — an
  uncommitted or untracked change, or a commit not on `main` (`unlanded.ts`).
- **Reaper** — `workspace.repo-reap` (daily, main): a checkout a week after
  its task was dropped or its attempt finished (or, with no row here, a week
  untouched) is removed with `infra/worktree`'s `removeCheckout` (the branch
  is kept) — unless it holds unlanded work or is not a readable checkout:
  then it is KEPT and logged on `workspace-repo-reap`, every run. Then
  `announceWorkspacesReclaimed`.
- The `git` capability, none of equin's own (`equin-source`, `db-fork`,
  `build`): review (code review, not plugin changes), the commits chip and
  graph, edited files, the explorer and op status read THIS repository —
  ahead / behind its `main`, its landed commits one per `land` (the
  conversation + attempt trailers; no push trailer), the land's recorded
  delivery as corroboration (attempt-work's `repositoryOf`). Its refs are not
  git-watcher's: they are heard through the checkout while a standing or
  graph follows it (`attempt-work.repository-refs`). The code reads (a file
  at a ref, a diff, a commit chip and the commit pane) read this repository —
  a commit sha in the conversation resolves in the project's object store.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The repo workspace: a conversation runs in its own git worktree of a registered external repository (`state/repo-workspaces/<attemptId>`, on claude-web/<attemptId> from the repository's main) — no DB fork, install or equin build; launched with the repository's own CLAUDE.md and settings, the app's MCP server and the launch's guards. The land MCP tool (repo conversations only, an Mcp.runTool: it waits on the land's own supervised run, workspace.repo-land, answering its land id to wait on again while it runs or when the backend switches) squashes the checkout into one commit, rebases it onto main, runs the repository's declared `check` (.equin/project.json) through the project runner (project-runs) and fast-forwards main, one land per repository at a time (a host-wide lock), recording the attempt's landed delivery and stamping the check's run with the landed commit. The project-protocol system-prompt section tells a repo conversation's agent the manifest, its declared commands, run_project_command, the structured-result contract and land. exit_clean is refused while the checkout holds unlanded work; the workspace.repo-reap job removes a checkout a week after its task is done or dropped, keeping (and logging) one with unlanded work. POST /api/workspace/projects registers a repository after checking it (a git work tree's top level with a main branch, not this app's own, not registered yet).
- Server:
  - Contributes:
    - `exitCleanPrecondition` "workspace.repo-unlanded"
    - `conversations.system-prompt.section` "project-protocol"
- Machine:
  - Uses:
    - `conversations/workspace/repo/project-runs.awaitProjectRun`
    - `conversations/workspace/repo/project-runs.describeFinishedRun`
    - `conversations/workspace/repo/project-runs.inflightRunsIn`
    - `conversations/workspace/repo/project-runs.projectOf`
    - `conversations/workspace/repo/project-runs.readProjectFile`
    - `conversations/workspace/repo/project-runs.runProjectCommandTool`
    - `conversations/workspace/repo/project-runs.stampLandedSha`
    - `conversations/workspace/repo/project-runs.startProjectRun`
    - `infra/endpoints.implementMachine`
  - Register:
    - `mcpTool('land')`
    - `defineSupervisedJob('workspace.repo-land')`
    - `defineJob('workspace.repo-reap')`
  - Routes: `POST /api/workspace/projects`
- Core:
  - Uses:
    - `conversations/workspace.WorkspaceSpecSchema`
    - `ids.defineIdKind`
    - `ids.IdOf`
    - `infra/endpoints.defineEndpoint`
    - `infra/mcp.readRunStillRunning`
    - `infra/mcp.RunStillRunning`
  - Exports (types):
    - `AddProjectBody`
    - `LandAnswer`
    - `ReadLandAnswer`
    - `RepoLandId`
  - Exports (values):
    - `AddProjectBodySchema`
    - `addProjectEndpoint`
    - `AddProjectResponseSchema`
    - `formatLandAnswer`
    - `LAND_CHECK_FAILED`
    - `readLandAnswer`
    - `repoLandIdKind`
- Cross-plugin:
  - Imported by:
    - `conversations/conversation-view/jsonl-viewer/tool-call/project-tools`
    - `conversations/workspace/launch-option`
- Sub-plugins:
  - **`project-runs`** — Registered projects' command runs on the merged run surface: a row opens the run's log (its command's stdout and stderr) in a file preview, and the project / command / purpose / status / commit…

<!-- AUTOGENERATED:END -->
