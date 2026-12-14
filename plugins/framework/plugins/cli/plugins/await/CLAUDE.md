# await

`./equin await [ops…]` — block until this checkout's running op writes its
verdict, print it, and exit on it.

```bash
./equin build          # run_in_background: true
./equin await build    # foreground — returns when the build ends
```

## Why it exists

A subagent that backgrounds a long op is **never woken when it finishes**. The
harness builds the completion notification and files it under the *parent*
session's queue, where nothing delivers it. Measured in `conv-1789736383-4i30`:
two teammates ended their turns on a background `check` and `test`, both exited
0 two minutes later, and neither moved again for nine hours. Upstream
`anthropics/claude-code` #88423, #87689, #85534, #92410 — all open.

So the wake-up stops being something the agent is *told* and becomes the result
of its own tool call. `background-ops` (guards) points subagents here, and the
stop-guard refuses a turn that walks away from a running op.

## It starts nothing, and kills nothing

`await` never spawns the op. That is not a simplification, it is the design:

- **The orphan guard.** `bin/index.ts` arms it for every CLI invocation, so a
  command dies with its invoking shell. An agent's foreground tool call is
  killed at 600 s — if `await` owned the build, the build would die with it.
  Keeping the op in its own harness-owned background task means the wait is
  disposable and the op is not.
- **`detached: true` has one home.** `plugins/infra/plugins/spawn/lint` reserves
  it for the supervised-run supervisor, deliberately. A second CLI-side detacher
  would be the start of the spread that lint rule exists to prevent.

Consequently `await` is **not** `detachable`: dying with its shell is right.

## What it reads

Three records, none of them new:

| question | record |
|---|---|
| is my op still running? | the op's flocked marker `~/.equin/worktrees/<slug>/ops/<opId>.json` (`infra/worktree`) |
| what did it decide? | the op log's terminal record for that `opId` (`debug/profiling/op-log`) |
| what is it blocked on? | `readOpenWait(opId)` — the same feed the build lock prints from |
| build / test detail | the deploy receipt, and the run's own `test-status-<opId>.json` (a test run that joined an in-flight identical run carries the adopted verdict in its own record) |

**The op log wins over the marker.** Every writer appends its terminal record
BEFORE it releases its marker, so the verdict is on disk by the time the marker
goes; asking the log first means a marker read a moment late can never outvote
it — `core/decide.ts` encodes the precedence, and a test pins it.

The marker's `opId` is what joins the two, and it is **required** on
`markWorktreeOpStart`. There is one marker per op, held under a kernel `flock`
for the op's life, so two `check`s in one checkout are two markers, and a
SIGKILLed op's marker reads dead the instant the process is gone. Frozen at arm
time, a wait always reports on the runs it armed on. Legacy per-kind
`ops/<kind>.json` markers from an older CLI are still read (pid liveness), and
for those the op's own pid settles "gone" vs "verdict coming".

## The four exits

`core/`'s `AWAIT_EXIT`, because three of them are not "your op failed":

| code | meaning |
|---|---|
| 0 | every awaited op ended successfully |
| 1 | one ended badly — **or died without writing a verdict at all** |
| 70 | the wait hit its own cap; nothing is wrong, call again |
| 3 | there was nothing to await |

`--max-wait` defaults to 480 s, under the 600 s cap an agent's foreground call
has, so the wait always returns something readable rather than being killed
mid-wait. `0` waits forever — for a human, never for an agent.

A **vanished** op (process gone, no terminal record — a SIGKILL, an OOM) is its
own state, not an outcome. Nobody knows what it did; calling that `failed` would
invent a verdict and calling it success would be a lie, so it says so and exits
non-zero.

## Waiting is push-based

`watchForCommand` (file-watcher's CLI barrel) over two directories — the checkout's `ops/` and the op
log's — so the wait settles on a filesystem event, not a tick; a dropped event
is the watcher's `onLost`, which re-checks. A 15 s heartbeat is the only timer:
an op SIGKILLed mid-run leaves its marker unlocked and writes nothing — no file
event will ever say so — and that must cost seconds, not the whole wait. Waiting forever on a signal that never arrives
is the exact failure this command was written to remove.

Repeated `await` calls cannot trip the poll-loop guard: the CLI name is in its
`MUTATORS` set, so every invocation classifies as `mutate` and resets the
window.

## `main-deploy [<sha>]`: main's redeploy of a pushed commit

```bash
./equin push -m "…"
./equin await main-deploy        # run_in_background: true; 70 → call again
```

Everything above waits on an op of THIS checkout. After a push, the work goes on
elsewhere: main's convergence run (started by the gateway when
`refs/heads/main` moves) builds the commit, deploys it and follows the gateway,
with nobody watching. This target waits for it and answers one verdict about
`<sha>` (default: this checkout's HEAD — after a push, the commit that landed;
a push the user lands later is waited for too):

| verdict | exit | when |
|---|---|---|
| ok | 0 | main serves a build holding `<sha>`, and the run that deployed it ended cleanly (its gateway follow included) |
| failed `{step, report}` | 1 | the step (`converge` — the run failed or died; `build`; `deploy` — built but not served; `gateway`; `database` — the PostgreSQL major upgrade, `pg-major-upgrade-failed`) and the report kind it files |
| blocked `{why}` | 1 | main will not deploy it on its own (auto-build off, nothing to compare against), or the major upgrade it declares is blocked (disk, tools, a standing failure mark) |
| — | 70 | still not landed / deploying / waiting for the run that covers it when the wait capped |
| — | 3 | `<sha>` is not a commit |

What it reads (`cli/main-deploy.ts`; the precedence is the pure
`mainDeployState` in `build/converge/core`, tested):

- **landed** — `git merge-base --is-ancestor <sha> refs/heads/main` in main's repo;
- **the run's record** — `deploy-run.json` in main's data dir
  (`worktreeArtifacts.deployRun`), which the convergence run writes under the
  deploy lock when it takes it and when it ends: the head it converged toward,
  its exit, what its builds came to, its gateway follow. A record with no end
  and a free lock is a run that died. Read BEFORE the lock, so a run starting
  in between can never read as dead;
- **the deploy lock** — held exclusively by a run for its whole life; while it
  is, the wait takes it SHARED (granted the instant the run ends, never held);
- **the served dist** — the commit main's dist names (`readServedDeployment`).

Push-based like the op wait: file events on main's `refs/heads` (the push
landing) and data dir (the record), the shared lock, and the 15 s heartbeat
for a run that died without a word.

A main whose convergence code predates the record (the first deploy of an
update that brings it) writes none: then only "served" can be seen, so it
answers ok once the dist holds `<sha>`, and otherwise keeps waiting.

The record's `database` step is main's PostgreSQL major upgrade, run after the
gateway follow (`build/converge`): `failed` answers `failed { step: "database",
report: "pg-major-upgrade-failed" }` even while main serves the commit (the
cluster is not on the major it declares), `blocked` answers blocked, `not-run`
(the gateway was being restarted) keeps waiting for the next run.

Design: [`research/2026-09-20-global-subagent-op-wakeup.md`](../../../../../../research/2026-09-20-global-subagent-op-wakeup.md).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: `./equin await` — block until this checkout's running op writes its verdict, and print it. Starts nothing; the wake-up becomes a tool result instead of a notification that may never arrive.
- Cli:
  - Uses:
    - `build/deployment.readServedDeployment`
    - `debug/profiling/op-log.OP_QUIET_MS`
    - `debug/profiling/op-log.OpStall`
    - `debug/profiling/op-log.readOpenWaitInLine`
    - `debug/profiling/op-log.readOpRecords`
    - `debug/profiling/op-log.readOpStall`
    - `infra/file-watcher.watchForCommand`
- Cross-plugin:
  - Imported by: `framework/cli/call-handoff`
- Core:
  - Exports (types):
    - `AwaitedOp`
    - `OpState`
  - Exports (values):
    - `allSettled`
    - `AWAIT_EXIT`
    - `decideStates`
    - `exitCodeFor`
    - `isTerminalOutcome`

<!-- AUTOGENERATED:END -->
