# outcome-report

How an agent nobody watches (a supervisor's worker, an automation's run —
mandates granting `report.required`) hands its work back. Design:
`research/2026-11-25-global-run-handback.md`; the incident behind it,
`conv-1795638366-ye3yup` (a forced report demanded mid-conversation with the
user). Cleanup that removed the stored report:
`research/2026-11-27-tasks-outcome-report-cleanup.md`.

## The model

**A run's last message is its report**, handed back to whoever started it —
as a Claude Code subagent's final message is its result. No tool writes it,
so an agent cannot stop without reporting. Nothing stores it: the hand-back
records only a marker (which message, when — `outcome_report_handbacks`) and
emits `outcomeReport.handedBack` with the message, which the watch source
turns into the watcher's `reported` event. Whether the work landed is the
task's own `settled` / `stopped` events, not part of the hand-back.

| At a turn's end | Handed back? |
|---|---|
| Nobody but its starter in the run, nothing will wake it | yes |
| Same, but a `StopWaiver` waives (background work, a busy watched subtree, a compaction) | no — a pause, not the end |
| The user has talked to it in this run (a turn they sent, an answer to its question) | only if it said `turn_for({ to: "supervisor" })` after the user's latest word |

A hand-back resets the run: until the user speaks again, its stops are handed
back as is. A question that blocks the agent on the user is `AskUserQuestion`
(question-relay): its watchers hear `asking` once, and the user's bell rings.
Decisions (`tasks/decisions`) are the supervisor root's, not a worker's.

## Pieces (`machine/`)

- `run-state.ts` — `readRunState` (the user's latest word: turn-ledger's
  `latestPersonTurnAt` and question-relay's `latestAnswerAt`; the last
  hand-back: this conversation's `outcome_report_handbacks` row; the latest
  `turn_for` after that word) and the pure `runEnd` / `userInRun`.
- `handback.ts` — `handBackTurn`, judged as the run stood when the turn
  ended (a word the user sent after it is the next turn's): `runEnd`,
  stop-gate's `wakeReasons`, the marker upsert (stamped with the turn's end,
  keyed by its message id so one message is handed back once), then
  `outcomeReport.handedBack` carrying the message. The turn's
  `turn_for` is used up either way (marked `used_at`, kept as the turn's
  recorded verdict): every turn the user is in says again.
  Two callers, serialized per conversation: `outcome-report.hand-back` on
  `conversation.turn-completed` (the live path; its payload carries the
  final message), and `outcome-report.hand-back-backstop` on every stop
  (`conversation.statusChanged` at rest), which reads the last finished turn
  from the transcript — a turn that ended while the backend was down is
  never announced (the emitter replays only to waits keyed to the
  conversation).
- `turn-for.ts` — the `turn_for` MCP tool (visible only under the grant):
  records the agent's latest addressee in `outcome_report_turn_addressees`.
  The choice is by what is pending, not by whom the message answers:
  `supervisor` when nothing waits on the user (done, or blocked on someone
  else), even when the message answers them; `user` only while the agent
  needs their reply or decision, and it must name it (`awaiting`, stored) or
  nothing is recorded. Incident: conv-1795650215-x3qqxv answered the user's request,
  said `user`, and sat open ~10 h with nobody told.
- `stop-gate.ts` — blocks a stop only while the user is in the run and the
  agent has not said whom the turn is for.
- `question-bell.ts` — the bell when such an agent starts waiting on its
  AskUserQuestion (`agent-question:<conversationId>`, re-alerting).
- `watch-source.ts` — `reported` (a hand-back), `asking` (waiting on an
  AskUserQuestion) and `waiting-on-user` (a turn ended on `turn_for` user —
  `outcomeReport.restingOnUser`, emitted by the hand-back once per such turn,
  naming its `awaiting`). The automations' slot watcher releases on
  `reported` or `asking`. `asking` and `waiting-on-user` tell the watcher the
  user answers it, not them (`USER_OWNS_IT`): before, a supervisor heard of a
  worker resting on the user only through a `quiet` event and the digest —
  and only when nothing else in its tree ran — and answered the question
  itself (conv-1796866859-wx47uy, 2026-12-10).
- `annotation.ts` — the digest word on each task line: `waiting on the user:
  <awaiting>` (its latest conversation at rest, its latest `turn_for` said
  `user`, the user silent since) or `asking the user` (on its
  AskUserQuestion); otherwise `handed back` (its latest conversation, at
  rest, has a hand-back marker — the message itself reached the watcher in
  its `reported` event), read `handed back — idle, still open: close it
  (close_task) or reply` while that conversation is still open and waiting
  on nothing, its close not requested (`closeRequested`, which `exit_clean`
  / `close_task` write before the hand-back event goes out): a worker that
  reported but never exited (task-1796182026-lhks9h sat two days so). `close_task` (push-and-exit/close-task) is
  the supervisor's one call to close it as `exit_clean` would. Read from the recorded
  declaration, never inferred from "not handed back yet" (a stop the gate
  let through undeclared, a crash, a held turn would all read alike). A supervisor's
  `quiet` turn carries the digest, so it tells "the user is
  mid-conversation" from "done, close it".
- The Mandate line is config (`core/prompts.ts`, `outcomeReportPromptsConfig`,
  `{{turnForTool}}`), pinned by `machine/internal/prompts-unchanged.test.ts`.

## Reading it

Nothing to read: the report is the agent's last message, in its transcript
and in the watcher's `reported` event. No UI draws it separately.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Outcome reports, web half: registers the report.required Mandate line (a prompt config) for Settings → Config. Nothing is drawn: a handed-back run's report is its agent's last message, already the transcript's last line. Outcome reports — how an agent nobody watches hands its run back: owns outcome_report_handbacks (each conversation's latest hand-back: which message, when) and outcome_report_turn_addressees (whom an agent said its latest turn is for, `user` or `supervisor`), registers the report.required Mandate line (a prompt config, Settings → Config), and declares the outcomeReport.handedBack event a hand-back emits (the agent's last message) and the outcomeReport.restingOnUser event a turn ended on `turn_for` user emits (what it waits on the user for); latestHandBackAt reads a conversation's latest hand-back. The hand-back at the turn's end, the turn_for MCP tool and its stop gate, the question bell and the watch sources are the machine half.
- Web:
  - Contributes: `ConfigV2.WebRegister` "agent-instructions"
  - Uses: `config_v2.ConfigV2`
- Server:
  - Contributes:
    - `ConfigV2.Register` "agent-instructions"
    - `mandateCapability` "report.required"
    - `conversations.stop-gate` "outcome-report.turn-for"
    - `trigger` "outcome-report.hand-back"
    - `trigger` "outcome-report.hand-back-backstop"
    - `trigger` "outcome-report.question-bell"
    - `trigger` "watch.ingest"
    - `trigger` "watch.ingest"
    - `trigger` "watch.ingest"
    - `watchSource` "outcome-report"
    - `watchSource` "outcome-report.asking"
    - `watchSource` "outcome-report.resting-on-user"
    - `treeDigestAnnotation` "outcome-report"
  - Uses:
    - `config_v2.ConfigV2`
    - `database.db`
    - `database/sql-column.parsedText`
    - `infra/events.defineTriggerEvent`
    - `tasks/tasks-core._conversations`
  - DB schema:
    - `plugins/tasks/plugins/outcome-report/server/internal/tables-events.ts`
    - `plugins/tasks/plugins/outcome-report/server/internal/tables.ts`
  - Exports (types):
    - `OutcomeReportHandedBackPayload`
    - `OutcomeReportRestingOnUserPayload`
  - Exports (values):
    - `_outcomeReportHandedBackTriggers`
    - `_outcomeReportRestingOnUserTriggers`
    - `latestHandBackAt`
    - `outcomeReportHandedBack`
    - `outcomeReportRestingOnUser`
  - Register:
    - `defineTriggerEvent('outcomeReport.handedBack')`
    - `defineTriggerEvent('outcomeReport.restingOnUser')`
- Machine:
  - Uses: `tasks/orchestration/watch.watchSource`
  - Register:
    - `mcpTool('turn_for')`
    - `defineJob('outcome-report.hand-back')`
    - `defineJob('outcome-report.hand-back-backstop')`
    - `defineJob('outcome-report.question-bell')`
- Core:
  - Uses:
    - `config_v2.defineConfig`
    - `config_v2/prompts.promptField`
  - Exports (types): `TurnAddressee`
  - Exports (values):
    - `idleAfterHandBack`
    - `outcomeReportPromptsConfig`
    - `TURN_ADDRESSEES`
    - `TurnAddresseeSchema`
- Cross-plugin:
  - Imported by: `conversations/conversation-view/push-and-exit/close-task`
- Exemptions:
  - Exempts itself from: `ids:pk-declared` — `server/internal/tables-events.ts` (debt)
- Sub-plugins:
  - **`capability`** — The report.required mandate capability as plain data: an agent granted it hands each run back to whoever started it — the run's last message is its outcome report — and, once the user has talked to…

<!-- AUTOGENERATED:END -->
