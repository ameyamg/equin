# workspace/repo/project-runs

**The project runner**: a registered external repository's commands run under
equin's machinery — the host CPU grants, the op log, a run record — instead of
as a bare spawn. Design: the wiki page "Layer A design: foreign project
protocol" (block-1d402271-d3b7-4b0d-94ee-448d83435a07), phase 1.

- **The manifest** (`core/internal/project-file.ts`) — `.equin/project.json`
  in the repository. v2: `{ "commands": { "<name>": <decl> } }`, a decl being a
  path (`"scripts/check.sh"`), an argv (`["godot", "--headless", …]`) or
  `{ argv, units?: 1-4, timeoutMinutes?: 1-180 }` — executed directly, no
  shell, from the checkout's root (a relative executable resolves against
  it). `app` (the project as an app — `apps/projects`) is part of the same
  schema: its `build` NAMES a declared command (refused otherwise), and a
  v1 `check` beside v2 keys is refused rather than dropped. v1
  (`{ "check": "<shell command>" }`) still parses, normalized to
  `commands.check = ["/bin/sh", "-c", <command>]` — the semantics it always
  had. `check` is the command a land runs.
- **The structured result** (`core/internal/run-result.ts`) — a command MAY
  write JSON to `$EQUIN_RESULT`: `{ summary, steps?, tests?, artifacts? }`
  (strict; lists capped at 50). The exit code stays the verdict; a file that
  is not a result fails the run, naming the parse error.
- **A run** — `startProjectRun` (`machine/internal/runs.ts`) reads the
  checkout's manifest, writes `<data>/state/project-runs/<runId>/run.json`,
  inserts the `project_runs` row and enqueues `workspace.project-run`, a
  built-in-ledger supervised job (`lock: runId`, one attempt, `finish` across
  a switch) whose child is `./equin project-exec <runId>` from equin's own
  checkout (`cli/run.ts`). That command runs `withForeignOp("project", …)`
  (op-runtime): the host `cpu` grant (`HolderWork` `project`, the units the
  manifest declares), the op marker and op-log record under the slug
  `repo-<project>-<attemptId|main>`, then the command in its own process
  group with the grant's env plus `$EQUIN_RESULT`, its output to the run's
  `log`, killed at its timeout. It writes `outcome.json` and always exits 0 —
  the command's verdict is data. The job's `onEnded` closes the row from the
  run dir (`passed` / `failed` / `timed-out` / `canceled`; `crashed` when the
  runner left no outcome).
- **One unfinished run per (project, command, checkout)**
  (`project_runs_inflight_uniq`, the claiming INSERT): an agent's request
  joins the running one; a land waits it out and starts its own (its tree
  must be the one checked).
- **Waiting** — `awaitProjectRun(runId, until: AbortSignal | null)`: woken in process
  by `onEnded`, and in any process by the run dir changing (the runner's
  `outcome.json`, its last write) — so a land's child (`workspace.repo-land`)
  or a call resumed on another backend sees the end at once and closes the row
  itself from the run dir (`settleIfEnded`: the outcome file is there, or the
  supervised run ended; the same close as `onEnded`, first writer wins). Once
  a minute the row is re-checked — the bound on a runner that died without an
  outcome, not a poll for the result.
- **`run_project_command`** (MCP, repo conversations only) — runs a declared
  command (default `check`) as `agent` and answers the verdict (the
  structured result, else the log's tail), or its run id: called again with
  `runId`, it resumes the wait. Declared with `Mcp.runTool` (`infra/mcp`):
  the framework owns the wait — at most 9 minutes, and at once when the
  gateway swaps the backend out (a main switch), so a call never holds the
  old backend's drain; the run is a supervised job and goes on either way.
- **The land** (`repo/machine/internal/land-tool.ts`) waits out any run still
  in the checkout, runs `check` through this runner (`purpose: land`) and,
  once landed, stamps the run's `landedSha`.
- **Runs surface** — the `project` arm of `runs` (label `<project> ·
  <command>`; a row opens its log in a file preview) lists a project's
  RELEASES only: its app's builds on its own main (`target = main`, purpose
  in `PROJECT_BUILD_PURPOSES` — `app`, a person's Build; `auto`, main's
  auto-build, `apps/projects/auto-build`), as `build_runs` holds only equin's
  builds. A land's check, an agent's `run_project_command` and a person's
  Run of another command are its conversation's business: their `project`
  op shows in its op status, as `./equin check` does. The arm's `where`
  is the one place this is decided. Rows kept 90 days, run dirs 30.
- **`latestMainBuild(projectId)`** — the latest build on main, finished or
  running: what the auto-build decides from.

- **A person's Run** — `POST /api/projects/:project/commands/:command/run`
  (`machine/internal/run-endpoint.ts`): the command on the project's own
  checkout (target `main`), interactive lane, purpose `manual` — `app` when
  the command is the one the manifest's `app.build` names — joining one
  already running there (main's auto-build included). Drawn as the Run on main row action on every project
  run in every list of runs (`web/internal/run-again.tsx`); the project's app
  (`apps/projects`: Build, and Run on each declared command) calls the same
  endpoint.
- **Failures on main reach the project's role** — every run on a project's
  main that closes (`closeRun`) calls `syncProjectFailures`
  (`machine/internal/failures.ts`): each (project, command)'s latest finished
  main run (canceled left out) that did not pass is a STANDING
  `project-run-failed` report (`syncStandingReports`: filed when it starts
  failing, not again while it keeps failing, closed by the next pass unless a
  task took it up; an unregistered project's clears too). Its category is
  `project` (`reports/core`): no equin stream carries it. A newly filed one
  is published on the addressed `project-runs` supervisor event stream to
  the project's role — the role whose workspace is the project, the
  smallest id when several (`roleWithWorkspace`, background-supervisors core); no such role, it
  stays in Reports. Addressed streams: `SupervisorEventStream({ addressed:
  true })`, each event naming its role (`publishSupervisorEvent`'s `to`,
  asserted against the stream), never routed. Only main's backend delivers
  (a worktree's roles are main's), as for every stream.
- **Investigate** on a failed run files an equin task under System (it
  launches in equin's worktree); the project's own fix is the role's work.

The op slug is a namespace no backend, database or gateway entry ever has, so
nothing that reads a slug as an equin checkout acts on it; the Gantt and
timeline show it as an unnamed checkout. `cli/run.ts` removes its op dirs
once empty.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Registered projects' command runs on the merged run surface: a row opens the run's log (its command's stdout and stderr) in a file preview, and the project / command / purpose / status / commit columns only a project run has (the landed commit shown by default), and a Run on main action on each (the same command again on the project's own checkout, POST /api/projects/:project/commands/:command/run). Registers the prun id kind and the Project protocol instructions config (Settings → Config). Registered projects' command runs, portable half: the project_runs ledger (one row per run of a project's declared command — project, command, who asked, checkout and commit, status, exit code, structured result, log, op, landed commit; one unfinished run per project, command and checkout; kept 90 days), its arm of the merged run space (label `<project> · <command>`, outcome from its status), the prun id kind, the Project protocol instructions config (Settings → Config), the project-run-failed report kind (category project: a command failing on a project's main, one row per project and command, its task naming the run's result or output) and the addressed `project-runs` supervisor event stream it is sent to the project's role on.
- Web:
  - Contributes:
    - `DataViewSlots.CollectionRowActivation` "runs:open"
    - `FieldPresentation.Register` "arm:runs:project"
    - `DataViewSlots.CollectionItemAction` "runs:runs:run-on-main:project" → `RunOnMain`
    - `DataViewSlots.CollectionItemAction` "runs:investigate:project" → `CollectionInvestigate`
    - `Reports.KindView` → `ProjectRunFailedSummary`
    - `IdKinds.Kind` "prun"
    - `ConfigV2.WebRegister` "agent-instructions"
  - Uses:
    - `apps/file-explorer/browser.filePreviewBesidePane`
    - `config_v2.ConfigV2`
    - `ids.IdKinds`
    - `infra/endpoints.useFetchEndpoint`
    - `infra/endpoints.useMachineAvailability`
    - `network/live.FieldPresentation`
    - `primitives/css/badge.Badge`
    - `primitives/data-view.DataViewSlots`
    - `primitives/data-view.ItemActionProps`
    - `primitives/icon-button.IconButton`
    - `reports.Reports`
    - `runs.investigateRuns`
    - `runs.runLinks`
- Server:
  - Contributes:
    - `ids.kind` "prun"
    - `ConfigV2.Register` "agent-instructions"
    - `report-kind` "project-run-failed"
    - `supervisor-event-stream` "project-runs"
  - Uses:
    - `config_v2.ConfigV2`
    - `database/sql-projection.parsed`
    - `ids.IdKinds`
    - `infra/entities.defineEntity`
    - `infra/retention.defineRetention`
    - `reports.ReportKind`
    - `reports.ReportRow`
    - `runs.runsServed`
    - `tasks/background-supervisors/events.SupervisorEventStream`
  - DB schema: `plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/server/internal/tables.ts`
  - Exports (values): `_projectRuns`
  - Register:
    - `serveArm('runs:project')`
    - `defineJob('retention.project_runs')`
- Machine:
  - Uses:
    - `infra/endpoints.implementMachine`
    - `tasks/background-supervisors/events.publishSupervisorEvent`
  - Exports (types):
    - `ProjectFileRead`
    - `StartProjectRun`
    - `StartProjectRunRequest`
  - Exports (values):
    - `awaitProjectRun`
    - `describeFinishedRun`
    - `inflightRunsIn`
    - `latestMainBuild`
    - `logTail`
    - `projectOf`
    - `readProjectFile`
    - `runProjectCommandTool`
    - `stampLandedSha`
    - `startProjectRun`
  - Register:
    - `defineSupervisedJob('workspace.project-run')`
    - `mcpTool('run_project_command')`
  - Routes: `POST /api/projects/:project/commands/:command/run`
- Core:
  - Uses: 24 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `fields` ×3
    - `ids` ×3
    - `fields/text/config` ×2
    - `infra/mcp` ×2
    - `infra/namespace` ×2
    - `config_v2/prompts.promptField`
    - `config_v2.defineConfig`
    - `fields/date/config.dateField`
    - `fields/int/config.intField`
    - `fields/json/config.jsonField`
    - `infra/endpoints.defineEndpoint`
    - `infra/entities.entityRef`
    - `infra/launcher/env-names.envName`
    - `network/live.liveArm`
    - `packages/list-bound.cappedList`
    - `packages/string-hash.hash53`
    - `runs.runs`
  - Exports (types):
    - `ProjectAppManifest`
    - `ProjectCommand`
    - `ProjectCommandAnswer`
    - `ProjectCommandDetail`
    - `ProjectFileParse`
    - `ProjectManifest`
    - `ProjectRun`
    - `ProjectRunFailedPayload`
    - `ProjectRunId`
    - `ProjectRunOutcomeFile`
    - `ProjectRunPurpose`
    - `ProjectRunResult`
    - `ProjectRunResultParse`
    - `ProjectRunSpec`
    - `ProjectRunStatus`
    - `ProjectRunTarget`
    - `ReadProjectCommandAnswer`
    - `RunProjectCommandResponse`
  - Exports (values):
    - `commandLine`
    - `describeProjectRunResult`
    - `FAILING_STATUSES`
    - `formatProjectCommandAnswer`
    - `parseProjectFile`
    - `parseProjectRunResult`
    - `PROJECT_BUILD_PURPOSES`
    - `PROJECT_COMMAND_DEFAULT_TIMEOUT_MINUTES`
    - `PROJECT_COMMAND_MAX_UNITS`
    - `PROJECT_FILE`
    - `PROJECT_RUN_FAILED_KIND`
    - `PROJECT_RUN_KIND`
    - `PROJECT_RUN_PURPOSES`
    - `PROJECT_RUN_STATUSES`
    - `PROJECT_RUN_TARGETS`
    - `PROJECT_RUNS_STREAM`
    - `ProjectAppManifestSchema`
    - `ProjectCommandNameSchema`
    - `projectOpSlug`
    - `projectProtocolPromptsConfig`
    - `projectRunArm`
    - `projectRunFailedFingerprint`
    - `projectRunFailedMessage`
    - `ProjectRunFailedPayloadSchema`
    - `projectRunFields`
    - `projectRunIdKind`
    - `ProjectRunOutcomeFileSchema`
    - `ProjectRunResultSchema`
    - `ProjectRunSchema`
    - `projectRunsEntityRef`
    - `ProjectRunSpecSchema`
    - `readProjectCommandAnswer`
    - `renderProjectRunFailedTask`
    - `RESULT_ENV`
    - `RUN_FILES`
    - `runProjectCommandEndpoint`
    - `RunProjectCommandResponseSchema`
    - `standingFailures`
- Cli:
  - Uses: `framework/cli/op-runtime.withForeignOp`
- Cross-plugin:
  - Imported by:
    - `apps/projects/auto-build`
    - `apps/projects/commands`
    - `apps/projects/family`
    - `apps/projects/play`
    - `conversations/conversation-view/jsonl-viewer/tool-call/project-tools`
    - `conversations/conversation-view/op-status`
    - `conversations/workspace/repo`
  - Endpoint callers:
    - `commands`
    - `play`

<!-- AUTOGENERATED:END -->
