# Git surfaces for repo workspaces (review, commits graph, explorer)

## Context

A conversation in a **repo workspace** (a git worktree of a registered external
repository, `workspace/plugins/repo`) shows no Review button, commits chip,
commits graph, file explorer or edited files. The user flagged this from the
commits chip of an equin conversation: the same surfaces are missing on
external-repo conversations.

The cause is one definition: `WORKSPACE_KINDS.repo.capabilities = []`, because
the `git` capability was defined as "an equin checkout"
(`workspace/core/workspace.ts`). Every git surface gates on it (web
`requires: ["git"]`, server `missingCapability(kind, "git")`), so it hides
everything, including what is generic git work. A second predicate,
`isGitCheckout` (`repository !== null`), already says "any git checkout" and
code-explorer uses it, so repo workspaces already get file links, diffs and
commit detail. Two predicates for one idea is the flaw.

What is really equin-only: the pushes ledger and `Equin-Push` trailers, the
plugin-changes review section (equin's `plugins/` tree), the push-and-exit
flow (`lands: "equin-push"`), the build-gated surfaces, and git-watcher (it
watches only equin's `refs/heads/main`).

## Design

### 1. One meaning for `git` (workspace/core)

- `git` now means **a git checkout of some repository with a `main`**: worktree
  and repo have it, scratch does not. `repository` (`equin | project | null`)
  says which repository.
- Delete `isGitCheckout`. Its callers (code-explorer `resolve-worktree-path.ts`)
  use `hasCapability(kind, "git")`. A test asserts `git` ⇔ `repository !== null`
  for every kind.
- New capability **`equin-source`** (label "equin source"), worktree only: the
  checkout is equin's own source (its plugin tree, its push ledger). The unused
  `project-context` capability is deleted (no reader).
- Equin-only decisions read the field that already says so rather than `git`:
  - `tasks-core/.../mutations/deliveries.ts:44` refuses a delivery when
    `lands === "equin-push"` (today: `hasCapability git`, which would start
    refusing a repo `land`'s delivery).
  - push-and-exit `exit-mode.ts:126` `exitWorkspace` picks the equin push flow
    by `lands === "equin-push"` (repo keeps its current land-tool flow).

### 2. Which repository a checkout belongs to (workspace/server)

`repositoryOf(spec): RepositoryAt` → `{ root, kind: "equin" | "project",
watchedMainSha(): string | null }`, or a typed `{ none, reason }` for a scratch
dir or an unregistered project.

- equin: `ensureMainWorktreeRoot()`, `watchedMainSha = lastKnownMainSha`.
- project: `findProject(projects, spec.project).path`,
  `watchedMainSha = () => null` (always `rev-parse`).
- code-explorer's `objectStoreRoot` (`commit-values.ts`) is rewritten over it.

### 3. attempt-work measures any repository (tasks/attempt-work)

- `contextFrom` gates on `git` (so repo goes the git path) and carries the
  `RepositoryAt`.
- Every `ensureMainWorktreeRoot()` in `work.ts` (landed memo, `landedShasFrom`,
  `probeHead`/`readPending` branch-ref fallback, `watchedMainSha`,
  `decideOnStanding`) becomes the attempt's repository root.
- `readMainSha(cwd)` in `measure.ts` takes the repository's `watchedMainSha`:
  the git-watcher copy is equin's only. Today it would silently hand a repo
  attempt equin's main sha, so a repo graph would compare against the wrong tip.
- **Landed set for a project.** `land` stamps `Equin-Conversation` +
  `Equin-Attempt` but no `Equin-Push`, and `parseTrailerLog` drops a commit
  without a push id. A land is always ONE squashed commit, so for a project
  repository the landed unit is the commit itself. `readLanded` takes the unit
  as a parameter (equin: the push trailer; project: the sha). The pushes
  ingest's `parseTrailerLog` is unchanged.
- `delivered` stays a fact. A repo standing is measured from git (ahead, landed),
  with the recorded `landed` delivery as corroboration.

### 4. Recompute on a project's refs (attempt-work, commits-graph)

`recomputeOn: [refHeadServed]` hears only equin's refs. For a project attempt,
both values add a `whileFollowing` over the attempt's checkout (else the
project root when it is reaped): `acquireCheckoutWatch(path, { refs: { also:
["refs/heads/main"] }, onChange: notify })`. This is the primitive edited-files
already uses, and it resolves refs against that repository's common dir. Equin
attempts keep `refHeadServed`: the chip is in every list, and one global
watcher is cheaper than a watch per attempt.

Shape: `over` returns the path only for `kind: "project"` (null for equin, so
nothing is watched).

### 5. Edited files (conversation-view/code)

`edited-files-resource.ts:49` and `warm-job.ts:30` already gate on `git`, so
they light up from step 1. The base is `merge-base main HEAD` in the checkout,
and the watch's `refs/heads/main` resolves in that repository. Both are right
for a project as they are. No other change.

### 6. Web surfaces

- These already gate on `requires: ["git"]`, so they appear with step 1:
  - Review button (`plugins/review/web/index.ts`)
  - commits chip and graph (`commits-graph/web`)
  - Explorer (`explorer/web`, host-fs over `worktreePath`: nothing
    equin-specific)
- **Review sections get `requires`.** `Review` is
  `defineDetailSections<ReviewProps>()`. Add `requires: WorkspaceCapability[]`
  to the section contribution (required, as on `Conversation.ActionBar`). The
  review button and pane filter it with `workspaceAllows` and the conversation's
  `useAttemptWorkspaceKind`.
  - code-review: `requires: ["git"]`.
  - plugin-changes: `requires: ["equin-source"]`.
  - plugin-changes' server value also answers
    `unresolved(missingCapability(kind, "equin-source"))`, because its pane is
    reachable by URL.
- code-review's push rows read the equin pushes ledger (`worktree: "main"`
  sentinel = equin's REPO_ROOT). A repo attempt has no push rows, so that part
  renders nothing. No change is needed, and plan step 6 notes it.
- **op-status banner and chip** (`requires: ["build"]`). Since 320307ed8c its
  reads match a repo conversation's ops (`conversationOpSlugOf`:
  run_project_command, land checks), yet the banner stays hidden there.
  - Change it to `requires: ["git"]`.
  - open-app and push-profiling stay `build` (they need equin's build and
    pushes).

## Critical files

- `plugins/conversations/plugins/workspace/core/workspace.ts` (+ test)
- `plugins/conversations/plugins/workspace/server/` (new `repository-of.ts`)
- `plugins/tasks/plugins/attempt-work/server/internal/{work,measure}.ts`,
  `machine/internal/resource.ts`
- `plugins/conversations/plugins/conversation-view/plugins/commits-graph/machine/internal/{resources,compute-graph}.ts`
- `plugins/tasks/plugins/tasks-core/server/internal/mutations/deliveries.ts`
- `plugins/conversations/plugins/conversation-view/plugins/push-and-exit/web/components/exit-mode.ts`
- `plugins/code-explorer/server/internal/{commit-values,resolve-worktree-path}.ts`
- `plugins/review/web/{slots,panes}.ts(x)`, `components/review-button.tsx`, both
  section plugins, `plugin-changes` machine resource
- `plugins/conversations/plugins/conversation-view/plugins/op-status/web/index.ts`
- The CLAUDE.md files of workspace, attempt-work, commits-graph and review,
  where they describe `git` as "an equin checkout"

## Reused

- `acquireCheckoutWatch` (`infra/git/checkout-watch`)
- `findProject` / `projectsConfig` (workspace core)
- `workspaceAllows` and `useAttemptWorkspaceKind`
- `CONVERSATION_TRAILER` / `ATTEMPT_TRAILER` (`infra/git/commit-trailers`)
- `missingCapability` for the typed unresolved answers

## Verification

- Unit tests:
  - workspace capability consistency
  - `exitWorkspace` / deliveries guard by `lands`
  - `readLanded` with the sha unit over a fixture repo (land-shaped commit:
    conversation + attempt trailers, no push)
  - `contextFrom` for repo
- `./equin test` on attempt-work, commits-graph, code, workspace, review,
  code-explorer. `./equin check` (boundaries: workspace/server importing
  infra/worktree and git-watcher).
- `./equin build`, then on this worktree's build open a repo conversation (a
  registered project, e.g. the game repo):
  - Review shows Code Review and no Plugin Changes.
  - The chip reads ahead/behind the project's main.
  - The graph lists the branch's commits, and after a `land` the landed commit
    moves without a reload.
  - Explorer browses the checkout.
- An equin conversation is unchanged: chip, graph and plugin-changes are still
  there.
- `register_before_after` for the repo conversation's action bar and review pane.
