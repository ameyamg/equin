# Project runs: releases only on the runs surface, checks in the conversation, auto-build on main

## Context

The global runs surface (action-bar Build popover, Debug → Builds, the
project's Runs card) lists every `project_runs` row. On main today: 117 agent
`check`s, 105 land `check`s, 24 `playthrough`s, 1 agent `build` — and only
**2** builds of the game's app. Equin itself never shows its `./equin check` /
`test` there: those are ops in the op log, shown in the conversation's
op-status banner and chip; `build_runs` only holds builds.

Second gap: the game's tile (Home, rail, …) opens whatever `build/web` holds in
the project's own checkout. Main advanced ~105 times, but nothing rebuilds it
unless a person presses Build. Equin's main auto-builds on every advance
(`build/` convergence). The project should too.

Outcome:
1. The runs surface lists a project's **builds of its app on main** only
   (a person's Build, and the new automatic ones).
2. A repo conversation's checks, playthroughs and land checks show in **its**
   op-status banner and sidebar chip, as `./equin check` does for an equin
   worktree.
3. Every advance of a project's `main` builds its app automatically, so the
   tile always opens the latest game.

## Design

### 1. Runs surface = releases (project-runs server arm)

- `PROJECT_RUN_PURPOSES` gains `auto` (the convergence build). `app` stays
  (a person's Build / Run on the build command).
- The arm's binding (`project-runs/server`, `runsServed.arm(projectRunArm,
  { …, where })`) serves only `target = 'main' AND purpose IN ('app','auto')`.
  One place, so every runs surface (Build popover, Debug → Builds, Deploy
  Activity, the project's Runs card) agrees; no consumer names the arm.
- `project_runs` itself is unchanged: lands, `run_project_command`, failure
  reports (`syncProjectFailures`) still read every row.
- Runs card copy (`apps/projects/runs`) and CLAUDE.md docs: "its builds".
- A person's Run on a non-build command from the Commands card (`manual`)
  is no longer listed (decided below).

### 2. Checks in the conversation (op-status)

The ops already exist (`withForeignOp("project")`, slug
`repo-<project>-<attemptId>`); two things hide them from the conversation:

- `OP_KINDS.project.readsAsWorking: false` → set `true` (the comment's reason —
  the slug names no equin checkout — is exactly what changes below; main's
  `repo-<project>-main` slug still matches no conversation).
- op-status matches by `slugOf(worktreePath)` = the attempt id for a repo
  checkout. Replace the hand-derived slug with **one** derivation of a
  conversation's op slug, owned by the workspace kind: the repo workspace
  answers `projectOpSlug(projectId, attemptId)` (move `projectOpSlug` to
  project-runs `core` so web can use it), equin worktrees the basename as
  today. op-status's banner and `useWorktreeOp` read it instead of `slugOf`.
  (Exact hook — the conversation's workspace kind/project read on web — to be
  confirmed while implementing; no second spelling of the slug anywhere.)
- The banner's row opens the op detail pane (`debug/profiling/ops`) as for any
  op; the agent still gets the verdict and log from the tool answer.

### 3. Auto-build on main (new `apps/projects/plugins/auto-build`, machine)

A convergence loop per registered project, **main's backend only**
(`isMain()` from `infra/runtime-identity`; a worktree backend would fan out
the same build N times, as `build/` refuses for compositions):

- **Wants a build** (pure, unit-tested): manifest has `app.build`; main's head
  sha ≠ the `headSha` of the latest finished `app|auto` main run; no such run
  in flight. A failed build at that sha is a verdict, not retried (as equin's
  `wantsBuild`); the next advance or a manual Build is the next attempt.
- **Edges**: main's ref moving (`watchMainHead`, exported from
  `apps/projects/family` machine), the projects config changing, backend boot,
  and a build run closing (so a burst of lands during a build ends in one more
  build at the final head). Folded with `packages/coalesce`
  (`createKeyedCoalescer`, keyed by project) — no polling.
- **Acts** through `startProjectRun({ target: "main", purpose: "auto",
  checkout: project.path, command: app.build, lane: "background" }, { join: true })`
  — same runner, grant, op, row and failure reports as a person's Build.
- The build-closing edge: a small `onProjectRunClosed(listener)` export from
  project-runs machine (called from `closeRun`), not a poll.

## Critical files

- `plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/`
  `core/internal/records.ts` (purpose `auto`), `server/index.ts` (arm `where`),
  `machine/internal/job.ts` (close listener), `machine/internal/op-slug.ts`
  → core, CLAUDE.md
- `plugins/infra/plugins/worktree/core/internal/op-kind.ts` (`readsAsWorking`)
- `plugins/conversations/plugins/conversation-view/plugins/op-status/web/`
  (`op-lines.ts`, `use-worktree-op.ts`, `op-status-banner.tsx`)
- `plugins/apps/plugins/projects/plugins/auto-build/` (new: machine + pure
  decision + test), `family/machine/index.ts` (export `watchMainHead`)
- `plugins/apps/plugins/projects/CLAUDE.md`, `plugins/runs` docs unaffected

## Verification

- `./equin test` on the decision function and project-runs suites.
- Build; `query_db`: the runs union on the worktree DB returns only
  `app`/`auto` project rows.
- Register a throwaway repo with `app.build`, commit on its main → an `auto`
  run starts, the tile opens the new export; two quick commits during a build
  → exactly one more build at the final head.
- A repo conversation calling `run_project_command` → banner + chip show
  "Project command — Running a project command" (e2e via `browser_*`).
- `register_before_after` for the Build popover.

## Decided

A person's **Run** on a non-build command (Commands card, `manual`, e.g.
`check` on main) is dropped from the runs list too — builds only, as equin's
`./equin check` on main isn't listed either (user, 2026-12-10).
