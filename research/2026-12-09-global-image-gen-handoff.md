# Image generation: collect long Runware tasks (handoff + collect job)

Task: task-1796772525-l0xeix (follow-up from part 1b's review; not from the user).

## Context

The Runware provider (`media/image-gen/providers/runware`) makes one sync `imageInference` POST. Runware holds a sync HTTP request **at most 120 s**. Past that, it answers `status: "processing"` and keeps running the task, and billing it, as an async task. We report `provider-failed` (`retryable: false`, cost `null`) and never fetch the images. The same happens past our own 180 s deadline, or when the connection drops after the task was sent.

Runware's examples put FLUX 3 runs at 40 s – ~6 min. Reference edits run longest, so this is the common case for edits, not an edge case.

### What Runware offers (read 2026-12-09)

- **Push: webhooks only** (`webhookURL`). A user's machine has no public URL, so we cannot use them. SSE `stream` is text-only.
- **WebSocket is not a way out.** A result is delivered only on the connection that sent its task, and the connection idles out after 120 s. Runware's current SDK (`runware/runware-typescript`, `executeWebSocketSync`) says the WebSocket sync path is "Subject to the server's 120s limit", with no fallback.
- **The documented recovery is `getResponse`:**
  - Request: `[{ taskType: "getResponse", taskUUID }]`.
  - Answer: rows with `status: processing | success`, and failures in `errors[]` with `status: "error"`.
  - It returns the task's complete set of results, including any that already came back in the sync answer.
  - Runware's own SDK polls it with backoff: first after 1 s, then +0.5 s, then ×1.5, capped at 10 s, with a 20 min budget.
  - It treats `taskNotFound` as final after 30 s.
- **Unknown until a key exists:** whether `getResponse` returns `imageBase64Data` for a task sent with `outputType: "base64Data"`. The docs show only `imageURL`.

There is no change signal we can receive. The repo's rule for that case applies: **a scheduled `defineJob`, documented.** The jobs infra makes this cheap:
- a job that re-enqueues itself with `runAt` (precedent: `recorder.save`);
- graphile's no-poll queue wake, which arms one timer for the earliest `run_at`.

## Design

### 1. Provider contract: a provider may hand a request off (`providers/server/internal/contribution.ts`)

A provider declares how it delivers. The type makes "returned pending but has no collect" unwritable (rung 2):

```ts
type ImageProviderInput =
  | { …common; delivery: "immediate"; generate(req, signal): Promise<ProviderResult> }
  | { …common; delivery: "handoff";
      generate(req, signal): Promise<ProviderResult | ProviderHandoff>;
      collect(ticket: ProviderTicket, signal): Promise<ProviderResult | ProviderHandoff> };

/** The provider is still making the images: ask again with `ticket` after `checkAfterMs`. */
interface ProviderHandoff { ok: "handoff"; ticket: ProviderTicket; checkAfterMs: number }
type ProviderTicket = JsonValue;   // opaque to callers; stored on the request row
```

- Google and fake declare `delivery: "immediate"`, with no behaviour change.
- `generateImages` keeps its checks: fit, exactly `count` slots, the exact preset sizes.
- A new `collectImages(model, ticket, signal)` applies the same result checks to what `collect` answers.
- Both answer `GenerationResult | GenerationHandoff`.
- `ImageProvider` (registered) keeps the discriminant, so consumers still name no provider.

### 2. Runware (`providers/runware/server/internal/*`)

- **`generate`** keeps the sync POST. Runware holds the request for up to 120 s, which is a server-held wait, not our polling, and it answers most runs in one call.
  - All rows answered → result (unchanged).
  - Any `processing` row for our task → `{ ok: "handoff", ticket: { taskUUID, count }, checkAfterMs: 1000 }`. Images already in the answer are dropped, because `getResponse` returns the complete set.
  - **Our deadline fired, or the connection dropped, after the POST was sent** → handoff too, instead of today's billed-and-lost `provider-failed`. The task may be running, and `getResponse` will tell.
- **`collect(ticket)`**: one `getResponse` POST, bounded by a short awake deadline (30 s), never retried. `response.ts` gains `parseCollectResponse`:
  - every row `success` → result, through the same row → slot code. A row carries `imageBase64Data`, or `imageURL`, which is fetched with the same deadline. Both are handled because which one Runware sends is unverified.
  - any `processing` → handoff, with the next delay from the ticket's check count (1 s, 1.5 s, ×1.5, capped at 10 s, as Runware's SDK does). The count lives in the ticket, so the provider owns its cadence.
  - `errors[]` → mapped as today (`mapRunwareError`), cost `null`.
  - `taskNotFound` → handoff while the ticket is younger than 30 s (Runware can say it in the first seconds), then `provider-failed`, `retryable: false`, cost `null`, naming the task UUID. A sync task whose connection dropped before Runware recorded it lands here.
  - 401/402/429/5xx on the collect call itself → handoff (the task is still paid for and may be done). This is bounded by the request deadline below, not retried forever.
- **The sync answer's `processing`/deadline wording changes.** "Still running, its images are not fetched" no longer exists: `stillRunning()` is deleted.

### 3. Request lifecycle (`images/server/internal/{service,store}.ts`, `core/internal/entity.ts`)

- **New nullable column** on `image_gen_requests`: `ticket` (json, the provider's flat ticket — Runware's carries its own `checks` and `sinceMs`).
  - Present only while `running` and waiting on the provider; every settle clears it. The migration is generated by `./equin build`.
- **`runClaimed`** is split.
  - Its tail (a `ProviderResult` → attachments, `settleBatch`/`settleFailed`, conversation attachments) becomes `settleProviderResult(request, result, durationMs)`.
  - On a handoff, it runs `storeTicket(tx, requestId, ticket)`, conditional on `state = 'running'`, and `imageGenCollectJob.enqueue({ requestId }, { tx, runAt: now + checkAfterMs })`. Both happen in one transaction.
  - It returns `RunOutcome { kind: "handed-off", request }`.
- **`image-gen.collect` job.**
  - Settings: `hold: "seconds"`, `dedup: { key: requestId }`, `maxAttempts: 3` (it is idempotent: every settle is conditional on `running`).
  - It reads the row. If the row is not `running` or has no `ticket`, it does nothing (the expiry won: the request is already `interrupted`, its spend counted at the estimate).
  - It calls `collectImages` with `ctx.signal`.
  - On a handoff, it stores the new ticket and re-enqueues itself at `runAt`, as `recorder.save` does. A collect cut short by its own 60 s bound or a stopping server, while asking the provider, re-enqueues itself with the same ticket after 5 s.
  - On a result, it calls `settleProviderResult`.
  - A collect that throws (a bug) settles `internal` through `runFailure`, as a run does.
- **The deadline stays `REQUEST_DEADLINE_MS` (15 min)**, enqueued with the request as today.
  - It covers the slowest documented run (~6 min) with room.
  - A request still handed off at 15 min is settled `interrupted` with cost `null` (the estimate). This is a bound around a third-party API, not a fix.
  - The collect job then finds the request settled and stops.
- **Outer bound.**
  - `RUN_TIMEOUT_MS` (200 s) still bounds the first call: the 120 s sync window plus the upload and download.
  - Runware's own `GENERATE_BUDGET_MS` (180 s) now ends in a handoff, not a loss.
- **Restart-safe.** The ticket is on the row and the next check is a queue row, so a restart loses nothing. The run job's `inProcess` note is reworded.

### 4. Callers

- **Studio** (`POST /api/image-gen/requests` → `image-gen.run`): nothing to do. The gallery's tiles stay `pending` until the collect settles them, and they are already live.
- **`generate_image` tool** (`images/machine/internal/tool.ts`): on `handed-off`, it waits for the request to settle and answers as usual, images included — the agent must see its own image (supervisor's review of this design).
  - The signal is the database driver's existing LISTEN session (`DatabaseDriver.listen`, the one change-feed and the schema wait use): every settle (`settleBatch`, `settleFailed`) runs `pg_notify('image_gen_request_settled', id)` in its transaction, and `awaitRequestSettled(id, boundMs)` (`images/server/internal/settle-wait.ts`, its own `image-gen-settled` session) re-reads the row once the LISTEN is active and on every wake, so a settle between the run and the LISTEN is not missed. A lost session is reopened and the row read again.
  - Bounded by `REQUEST_DEADLINE_MS` + 2 min of awake time: the expiry settles the request by then. Past it, `RequestNotSettledError`.
  - `settledOutcome(row)` rebuilds the run's outcome from the settled row (image bytes read back from their attachments).
- `RunOutcome`'s new arm is handled everywhere it is switched on. tsc enforces this.

### 5. Fake provider

`fake/test-pattern` takes a prompt mark, `[handoff:<n>]` (1–10), like its `[fail:<kind>]`: it hands off, then answers on its `n`th collect, 1 s apart. This gives the Studio and the tool a free, key-less way to exercise the handoff path. (A mark instead of the planned `fake/slow` model: no second model in the catalog, and the number of checks is chosen per request.)

## Files

- `plugins/media/plugins/image-gen/plugins/providers/server/internal/{contribution,registry}.ts`: the handoff variant, `collectImages`, and tests in `registry.test.ts`.
- `plugins/media/plugins/image-gen/plugins/providers/plugins/runware/server/internal/{generate,response,provider}.ts`, a new `collect.ts`, and `runware.test.ts` (fixtures from the docs' `getResponse` shapes).
- `plugins/media/plugins/image-gen/plugins/providers/plugins/fake/server/*`: `[handoff:<n>]`.
- `plugins/media/plugins/image-gen/plugins/images/core/internal/entity.ts` (`ticket` field), `server/internal/{service,store}.ts` (split, `storeTicket`, settle NOTIFY, collect job), a new `settle-wait.ts`, `store.test.ts`, `machine/internal/tool.ts`, `e2e/generate-image-tool.ts`.
- `plugins/database`: the `image-gen-settled` LISTEN session name (`connection` pool names, `ListenSessionName`).
- CLAUDE.md of `providers`, `runware`, `images`. A "Landed as" note in `research/2026-12-08-global-image-generation-design.md`.

## Verification

- Unit tests:
  - the Runware sync answer with `processing` → handoff; deadline or dropped connection after send → handoff;
  - `parseCollectResponse` for success with base64, success with a URL, processing, error and early or late `taskNotFound`;
  - the backoff sequence;
  - the registry: contract checks on collected results;
  - the store: `storeTicket` conditional on running; both settles clear the ticket.
- `./equin build`, then on the build:
  - the e2e `images/e2e/generate-image-tool.ts`: a Studio request with `[handoff:3]` is collected to `done` by three `image-gen.collect` runs, its ticket cleared;
  - a real agent's `generate_image` call with `[handoff:2]` waits through two collects and answers its two images as image blocks.
- Live Runware: not possible without a key. Before turning on the handoff in a real run, check that `getResponse` returns base64 or a URL. Both are handled.
