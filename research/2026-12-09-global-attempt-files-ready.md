# An attempt's checkout is "not there yet" until its files exist

## Context

The push-and-exit button sat on **Close (state unknown)** for a just-launched
conversation (conv-1796854827-yw9hkk, 2026-12-09) until the tab was reopened.

Cause, from main's `live-state.jsonl` / `worktree-prepare.jsonl`:

- `attempts.worktree_path` is written by `createAttempt` in the launch
  transaction (`conversations/server/internal/lifecycle.ts` `commitConversation`),
  **before** the directory exists. The spawn job creates it later
  (`workspace.prepare` → `filesReady()`, ~1.5 s for a spare checkout, much longer
  for a cold one).
- `edited-files` (followed off `conversationWorkspaces`) read the path at 827.9 s,
  hit `WorktreeGoneError` and answered the settled `unresolved("worktree
  unavailable")`; `watchEditedFiles` watched nothing. The files appeared at
  829.3 s, but that wrote nothing to the followed row, so the value never
  recomputed: "state unknown" until the subscription was torn down.
- Same class, other readers of the checkout path: commits-graph (`"no-worktree"`),
  code-explorer's file values, plugin-changes, file-resolve — each turns
  "not created yet" into the permanent "gone".

"Not created yet" and "reaped" are different states, and only the database row
can tell a follower that the first one ended. Nothing records it today
(`checkoutState()` is a disk probe; `filesReady` sets a local variable).

## Design

### 1. The fact: `attempts.files_pending`

`boolean NOT NULL DEFAULT false` on `attempts` (`attemptFields`,
`tasks-core/core/internal/fields.ts`; `touchedBy: false` in the entity meta).

- **Default `false`** — every existing row's files exist (or were reaped, which
  stays the "gone" state). No backfill.
- **`createAttempt` writes `true`** — every new attempt is launched by a spawn
  that will create its files.
- **The spawn clears it** in `startAgent` (spawn-job.ts, the workspace's
  `filesReady` callback), before starting the runtime:
  `UPDATE attempts SET files_pending = false WHERE id = $1 AND files_pending`.
  Idempotent; a replayed `prepare` writes nothing. One new mutation in tasks-core
  (`markAttemptFilesReady(attemptId)`), exported from the server barrel.
- A spawn that dies before its files exist leaves it `true`: the conversation is
  `gone` (Restore), and a retry's `filesReady` clears it.

The flag is named for what it proves (files not written yet), so `false` never
claims more than "the launch is past that point".

### 2. The followers see no checkout until the files exist

Both follow targets carry it, additively (C39-safe):

- `attemptWorkspaces`: `pick` gains `filesPending`.
- `conversationWorkspaces`: `fields` gains `filesPending` (bound through the
  attempt join in `follow-targets.ts`).

So the flip moves both rows → every follower re-runs its loader and re-points its
watch (the framework's follow re-point already does this for a path change).

One reading of "the checkout", in tasks-core core, so no follower can read a path
whose files aren't there:

- `conversationWorkspaceOf(rows)` → `null` also while `filesPending`
  (edited-files, plugin-changes, transcript chain).
- New `attemptCheckoutOf(row)` → the path, or `null` while pending or empty —
  used by commits-graph's `onWorktree`, code-explorer's workspace / file values,
  file-resolve.

These readers already map "no path" to their not-there value; the difference is
that now it is temporary and the flip re-runs them. attempt-work is left as is:
before the files exist it reads the branch ref (absent → `no-branch`, a true
"nothing at stake yet"), and the flip of its followed `attemptWorkspaces` row plus
its ref recompute bring it current.

### 3. The button waits instead of saying "unknown"

While a git attempt's files are pending, the exit decision is **loading**, not
undecidable: `useEditedFiles` (code/web, the one hook every reader of the set
goes through) skips its read while the conversation's `conversationWorkspaces`
row is loading or says `filesPending` (a skipped read is pending) →
`deriveExitMode` returns the neutral provisional Close. A row with no checkout
and nothing pending still reads, and answers unresolved as before.
`exit-mode.ts` and the button are unchanged.

**As implemented: the gate sits in the hook and reads the tuple the loader
follows.** Two first cuts each left a 0.5–2 s flash of "Close (state unknown)"
on every launch (the `launch-close-state` e2e):

- The button alone gated, on the attempt's `attemptWorkspaces` row. But the
  review summary (`code-review-summary.tsx`) reads the same set ungated, so the
  tuple was subscribed before the files existed. It cached "worktree
  unavailable", and the button picked up that cached answer the moment it
  stopped skipping, until the server's re-run after the flip landed.
- And `attemptWorkspaces` is refilled straight from the `attempts` write,
  while the loader follows `conversationWorkspaces`, refilled through the
  attempt join's reverse route later. A server trace showed a load reading
  `filesPending: true` after the browser had already seen the flip.

So the gate moved into `useEditedFiles`, on `conversation-workspaces:rows`:
no reader can subscribe early, and none sees the flip before the follow does.

"Close (state unknown)" then means only what it says: a read failed, or the
worktree is really gone.

## Files

- `plugins/tasks/plugins/tasks-core/core/internal/fields.ts` — `filesPending`.
- `plugins/tasks/plugins/tasks-core/server/internal/tables.ts` — default, `touchedBy`.
- `plugins/tasks/plugins/tasks-core/server/internal/mutations/attempts.ts` —
  `createAttempt` writes `true`; `markAttemptFilesReady`.
- `plugins/tasks/plugins/tasks-core/core/resources.ts` — the two follow targets,
  `conversationWorkspaceOf`, `attemptCheckoutOf`.
- `plugins/tasks/plugins/tasks-core/server/internal/follow-targets.ts` — join binding.
- `plugins/conversations/server/internal/spawn-job.ts` — clear in `startAgent`.
- Readers: commits-graph `machine/internal/resources.ts`, code-explorer
  `machine/internal/{workspace,file-values,dir-value,…}.ts`, file-resolve.
- `plugins/conversations/plugins/conversation-view/plugins/code/web/use-edited-files.ts` (the gate).
- Migration: generated by `./equin build`.

## Verification

- `follow-targets-oracle.test.ts`: the flip reaches both follow targets; the old
  descriptor still parses (C39).
- Unit: `conversationWorkspaceOf` / `attemptCheckoutOf` → `null` while pending.
- Existing edited-files, commits-graph, exit-mode, spawn tests green.
- On the worktree build: launch a task, open its conversation at once. The button
  never shows "state unknown"; `live-state.jsonl` shows `edited-files` answered
  again right after the checkout's files were written; after the first turn the
  button reaches its real mode without reopening the tab.
