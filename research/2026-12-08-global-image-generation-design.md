# Image generation — implementation design

Status: design. Vision: [`2026-12-08-global-image-generation-vision.md`](./2026-12-08-global-image-generation-vision.md).
UI reference: prototype `proto-1794402256-h6epb3` (Image Studio, `~/.equin/apps/prototypes/proto-1794402256-h6epb3/index.html`).
Supervisor task: `task-1796767131-cdzl8t`. The build is split into four parts that share this doc.

## Decisions needing the user

These are the points this design cannot settle alone. Each has a recommended answer, and the design below assumes it. Changing an answer changes only the section it names.

| # | Decision | Recommendation (assumed below) | Where it matters |
|---|---|---|---|
| D1 | **Runware account and key.** Someone has to create the Runware account, add credit and paste the key in Settings → Accounts → Runware. | The user does it once the Accounts row lands (part 1). Agents never create accounts. Until then the tool and the Studio show their "connect" state. | Part 1 |
| D2 | **Default model.** | `google:gemini-nano-banana@3` (Nano Banana): fast, cheap and good at multi-turn edits. GPT Image (`openai:gpt-image@2.6-sunburst`) is offered as the quality pick. The default is a setting (`imageGenConfig.defaultModel`), so this is only its initial value. | Part 1 |
| D3 | **Which models are listed at launch.** | A curated list of 3 models: Nano Banana 3, GPT Image 2.6, and FLUX 3 (`bfl:flux@3-image`). Runware's model search is not used in v1, because each model's sizes, qualities and prices are hand-mapped (see part 1). | Part 1 |
| D4 | **Spend cap.** Any agent can call `generate_image`, and every call costs real money. | A monthly budget config (`imageGenConfig.monthlyBudgetUsd`, default **$20**). Past it, the tool and the Studio refuse with the spend so far and where to raise the cap. | Part 2 |
| D5 | **When does a Studio prompt start a conversation?** The vision says every image belongs to a conversation, and that a prompt-bar submit starts one. | **Lazily.** A prompt-bar submit runs the request directly with the exact settings the user picked: tiles appear at once and no agent is paid for. The request's conversation (a Studio thread) is launched only when the user first talks to it: Iterate, or typing in the canvas pane. Until then the canvas pane shows the request's history and an empty composer that is ready to send. The alternative, launching an agent on every submit, costs an agent turn per prompt and adds 10–20 s before the first image. It is a small switch in part 4 (`startThreadOn: "submit" \| "first-message"`). | Part 4 |
| D6 | **Iterate on an image an engineering agent made** (in a worktree conversation). | Iterate opens a **new Studio thread** about that image. Its first context is the image as a reference plus its prompt. The engineering agent's own conversation is linked from the details panel but is not written into. Talking into a coding agent's conversation to change a picture would derail its task. | Part 4 |
| D7 | **Studio thread model.** | Sonnet, set by config (`imageStudioConfig.model`, both model pickers), like Ask equin. | Part 4 |
| D8 | **Where the umbrella lives.** | `plugins/media/plugins/image-gen/` for the capability. The app is at `plugins/apps/plugins/image-studio/`. The Runware credential is at `plugins/auth/plugins/runware/`. Reasons are in [Plugin map](#plugin-map). | All |

## Context

Agents need images (website heroes, Sonata album art, empty-state art, icons), and people want them too. The vision fixes the product shape:
- an agent tool;
- a gallery-first app;
- pluggable providers, with Runware first;
- images as records;
- the shared viewer, extended rather than forked;
- every image tied to a conversation.

This doc turns that into plugins, APIs, tables and live collections. It is cut so that four agents can build in parallel.

## End-user experience (the target)

An agent in any conversation:

```
generate_image({ prompt: "isometric lighthouse on a cliff at dusk, flat vector", size: "landscape", count: 2 })
→ [image block] [image block]
  { "request": "igr-1796…", "images": [
      { "id": "img-1796…-a", "attachment": "/api/attachments/3f…", "file": "/Users/…/state/attachments/3f….png",
        "width": 1536, "height": 1024 }, … ],
    "model": "google:gemini-nano-banana@3", "costUsd": 0.078 }
```

The agent **sees** both images, because they come back as MCP image blocks. It can judge them and call again with `references: ["img-1796…-a"]` and "same, but at night". It can copy `file` into its worktree, or embed the `attachment` markdown in a page. The images show up in Image Studio under *From agents*, linked to its conversation.

A person in Image Studio:
- types "a fox in the snow, watercolor" in the floating bar and picks Square, Medium, ×4 and Nano Banana (≈ $0.17);
- presses Enter, and four tiles blur in at the top of the grid;
- opens one in the viewer, which shows **Iterate**, **Remix** and an **Info** panel (prompt, conversation, settings, cost);
- presses Iterate: the canvas opens on that request, types "make it night", and an agent thread starts. The thread calls `generate_image` with the image as a reference, and the new images land on the stage and in the history strip.

## Plugin map

```
plugins/media/plugins/image-gen/                 umbrella (namespace only + CLAUDE.md)
  plugins/providers/                             PART 1 — the provider contract (an open set) + model catalog + config
    plugins/runware/                             PART 1 — Runware as one ImageGen.Provider contribution
  plugins/images/                                PART 2 — image records, generation service, generate_image tool, spend
plugins/auth/plugins/runware/                    PART 1 — the Runware API key as an `apikey` account (core/central/web)
plugins/primitives/plugins/overlay/plugins/image-viewer   PART 3 — extension points (actions, details panel)
plugins/primitives/plugins/data-view/plugins/masonry      PART 4a — generic zoomable masonry view type
plugins/apps/plugins/image-studio/               PART 4 — the app (empty namespace + data-dirs)
  plugins/shell/                                 defineApp, Apps.App, layout, theme
  plugins/gallery/                               DataView, views, feed view type, prompt bar, viewer wiring
  plugins/canvas/                                canvas pane: stage, history strip, thread pane
  plugins/thread/                                scratch profile + task category + thread config
```

Why these homes:
- **`media/`** already is "media in equin" (player, film, ffmpeg). Generated images are media, and the capability is used outside the Studio: by agents, and later by Pages or Sonata. Putting it under `apps/image-studio` would make every agent's tool depend on an app.
- **`auth/plugins/runware`** follows `auth/cloudflare` and `auth/google-maps`. That plugin holds only the credential, and the API calls live elsewhere.
  - Unlike Cloudflare, Runware's HTTP client is kept *inside* the provider plugin, not in `integrations/runware`. The provider is its only caller. It moves to `integrations/` the day a second consumer (video, upscaling) appears.
- **No new top-level `infra/` plugin** (`plugins/infra/CLAUDE.md`).

Dependency direction, never reversed:

```
auth/runware(core) ◄── image-gen/providers/runware ──► image-gen/providers (contract)
                                                          ▲
                              image-gen/images ───────────┘   (names no provider)
                                  ▲
              apps/image-studio/* ┘   + overlay/image-viewer (extension points) + data-view/masonry
```

## Part 1 — provider contract + Runware

### Contract (`media/image-gen/providers`)

> **Landed as (part 1a, task-1796767753-exy5vm)** — the code is the contract; it differs from the sketch below:
> - **No `status()` / `ProviderStatus`.** No server code can observe an auth connect (`plugins/auth/CLAUDE.md`), so a served status could only be stale or polled. Each catalog entry names its `authProviderId`; the web reads auth's own `authState` beside it for "connected". A missing or refused key is the `not-connected` / `key-refused` `ProviderError` of a generation. So part 2's tool description lists the catalog's models (not "ready" ones), and part 4's connect screen joins the catalog with `authState`.
> - **`pricing` replaces `qualities` + `price`**: `{ kind: "flat", usdPerImage }` (no quality knob, `settings.quality` null) or `{ kind: "by-quality", usdPerImage: { low?, medium?, high? } }` (offers exactly what it prices); `modelQualities(model)` reads it.
> - Providers declare `ImageModelSpec` (a `key`, no id); the model id `<provider>/<key>` is derived at registration. Outside strings go through `parseImageModelId`.
> - `assertSettingsFit` → `assertRequestFits(model, { settings, referenceCount })` / `requestMisfits` (references are a model limit too). `estimateCostUsd` returns `{ ok: true, usd } | { ok: false, reasons }` (a render reads it mid model switch); `fitSettings(model, settings)` carries settings across a switch; `defaultSettings(model)`.
> - `resolveModel` → `resolveImageModel`; consumers generate only through `generateImages(request, signal)`: fit checked before the paid call, a success holds exactly `count` images, each exactly `model.sizes[settings.size]` (else `ImageProviderContractError` — so part 1b's `sizes` must be the pixels Runware really returns). A second provider with an id already registered is refused at registration.
> - `continueFrom` / `providerState` are stamped `{ provider, state }` (`ProviderState`); `generateImages` hands a state only to the provider that made it. Part 2 stores the stamped value.
> - `imageGenConfig.defaultModel` is **not** in part 1a: it lands with part 2, its first reader (a field whose options are the catalog's model ids).
>
> **Landed as (part 1b, task-1796768455-pvwvmm)** — `auth/plugins/runware` (an `apikey` account, `cannot-write` for worktrees, so a worktree build can test generation; the key check is an `accountManagement` / `getDetails` account read: 401 refused, 403 accepted) and `media/image-gen/providers/runware` (`runware/google:gemini-nano-banana@3`, `runware/openai:gpt-image@2.6-sunburst`, `runware/bfl:flux@3-image`, checked 2026-12-08 against each model's Runware `schema.json`). Every model uses 1:1 1024×1024, 3:2 1248×832 and 2:3 832×1248 — Runware's rows carry no size, so each image's pixels are read from its bytes and the contract's strict check applies to what Runware really made. Model settings live in `settings` (not `providerSettings`); no model takes a request `seed`; GPT Image is token-billed, so its per-quality estimate is derived. A partial batch keeps the images made; cost is Runware's own `cost` (0 for a request refused before it ran). See that plugin's CLAUDE.md.
>
> **Landed as (part 1c, task-1796768901-ar2juo)** — a direct Google provider, brought into scope by the user so Nano Banana bills their Google Cloud credits (Google AI Pro's $10/month Developer Program credit applies to any paid Gemini API key, image models included): `auth/plugins/gemini` (an `apikey` account, `cannot-write` for worktrees) and `media/image-gen/providers/google` (`google/gemini-nano-banana-3`, `google/gemini-3-pro-image`) on the Gemini API's Interactions endpoint. One call per image (count = parallel calls), multi-turn through Google's stored interaction ids, cost from each interaction's token usage. See that plugin's CLAUDE.md.

> **Landed as (Runware handoff, task-1796772525-l0xeix)** — a Runware task past its 120 s sync window (or our deadline, or a dropped connection) is no longer billed and lost: the provider contract gained a handoff (`{ ok: "handoff", ticket, checkAfterMs }` + the provider's `collect`, `collectImages`), the request row a `ticket`, and an `image-gen.collect` job asks Runware's `getResponse` until the task answers, bounded by the request's 15 min expiry. The `generate_image` tool waits for the settle over a LISTEN (`awaitRequestSettled`) and still answers its images. Design: [`2026-12-09-global-image-gen-handoff.md`](2026-12-09-global-image-gen-handoff.md).

**`core/`** is browser-safe, so the web's model picker and cost estimate use it too:

```ts
export type ImageProviderId = string & { __brand: "ImageProviderId" };
/** Globally unique: "<provider>/<model id at the provider>", e.g. "runware/google:gemini-nano-banana@3". */
export type ImageModelId = string & { __brand: "ImageModelId" };

/** A closed, named size set per model — the prompt bar's Size pill. A model maps each to its exact pixels. */
export const SIZE_PRESETS = ["square", "landscape", "portrait"] as const;
export type SizePreset = (typeof SIZE_PRESETS)[number];
export const QUALITIES = ["low", "medium", "high"] as const;
export type Quality = (typeof QUALITIES)[number];

export interface ImageModel {
  id: ImageModelId;
  provider: ImageProviderId;
  label: string;                 // "Nano Banana 3"
  family: string;                // "Google" — picker grouping
  description: string;           // one line for the picker
  sizes: Readonly<Record<SizePreset, { width: number; height: number }>>;
  qualities: readonly Quality[]; // [] = the model has no quality knob
  maxCount: number;              // per request
  maxReferences: number;         // 0 = text-to-image only
  transparency: boolean;
  /** USD per image, by quality ("standard" when qualities is empty) and preset. Data, so web and server estimate alike. */
  price: Readonly<Record<Quality | "standard", Readonly<Record<SizePreset, number>>>>;
}

export interface GenerationSettings {
  size: SizePreset;
  quality: Quality | null;       // null iff the model has no qualities
  count: number;                 // 1..model.maxCount
  transparent: boolean;
}

/** Pure; the one estimate the prompt bar shows and the budget check reserves. */
export function estimateCostUsd(model: ImageModel, s: GenerationSettings): number;
/** Throws a named error on a settings/model mismatch (count > maxCount, quality not offered, …). */
export function assertSettingsFit(model: ImageModel, s: GenerationSettings): void;

export type ProviderStatus =
  | { kind: "ready" }
  | { kind: "not-connected"; authProviderId: string }    // the Studio renders auth's <ConnectButton providerId>
  | { kind: "unavailable"; reason: string };             // central offline, key refused, …

/** Every provider's models + status, pushed live. */
export const imageModelCatalog = liveValue("image-gen.models", /* zod: { providers: [{ id, label, status, models }] } */);

export const imageGenConfig = defineConfig({ /* defaultModel: ImageModelId (dynamic enum over the catalog) */ });
```

**`server/`** holds the open set. It is a server contribution, as `TaskLaunchServer` is (`defineServerContribution`):

```ts
export interface ImageProvider {
  id: ImageProviderId;
  label: string;
  models: readonly ImageModel[];                  // static data; a dynamic catalog can come later
  status(): Promise<ProviderStatus>;
  generate(req: ProviderRequest, signal: AbortSignal): Promise<ProviderResult>;
}

export interface ProviderRequest {
  model: ImageModel;
  prompt: string;
  settings: GenerationSettings;
  /** Bytes, already resolved by the caller (part 2) — providers never read equin storage. */
  references: readonly { bytes: Uint8Array; mime: string }[];
  /** Opaque per-image state a previous result handed back (provider multi-turn chains). Runware: never set. */
  continueFrom: unknown | null;
}

export type ProviderResult =
  | { ok: true; images: readonly ProviderImage[]; costUsd: number | null /* null = provider did not report */ }
  | { ok: false; error: ProviderError };
export interface ProviderImage {
  bytes: Uint8Array; mime: string; width: number; height: number;
  revisedPrompt: string | null; seed: number | null; providerState: unknown | null;
}
/** Discriminated, so the tool tells the agent something actionable. */
export type ProviderError =
  | { kind: "not-connected" } | { kind: "key-refused" } | { kind: "out-of-credit" }
  | { kind: "content-rejected"; message: string } | { kind: "invalid-request"; message: string }
  | { kind: "provider-failed"; message: string; retryable: boolean };

export const ImageGen = { Provider: defineServerContribution<ImageProvider>("image-gen.provider") };
export function imageProviders(): readonly ImageProvider[];             // the registry
export function resolveModel(id: ImageModelId): { provider: ImageProvider; model: ImageModel };   // throws UnknownModelError
```

Rules:
- Consumers (part 2 and part 4) use only `imageProviders()`, `resolveModel()` and `imageModelCatalog`. They never name Runware.
- `generate` is one bounded network call. Its deadline is the provider's own, which is right for a third-party API. The service in part 2 never retries a deterministic failure.

### Runware (`media/image-gen/providers/runware`, `auth/runware`)

**`auth/plugins/runware`**:
- `core` holds `RUNWARE_PROVIDER_ID` and the URL where keys are made.
- `central` holds `defineAuthProvider({ kind: "apikey", apiKey: { verify } })`:
  - `verify` POSTs `[{ taskType: "authentication", apiKey }]` and accepts the key unless the answer is `invalidApiKey`. The docs don't confirm a REST-only auth task; if it fails, verify with a 1-image `low` request on the cheapest model and say so in the row.
  - `checkoutAccess` must let worktree backends read the key, so a worktree build can test generation. The `kind` value must be confirmed against `auth/google-maps`.
- `web` holds the `Auth.Provider` row with setup steps: make a key, add credit, paste.

**Provider plugin**, `server/` contributing `ImageGen.Provider(runwareProvider)`:
- **Client.** `POST https://api.runware.ai/v1`, `Authorization: Bearer <key>`. The key comes from `getTokenFromCentral({ providerId: RUNWARE_PROVIDER_ID })`. The body is one task:
  - `{ taskType: "imageInference", taskUUID, model: <AIR>, positivePrompt, width, height, numberResults: count, outputType: "base64Data", outputFormat: transparent ? "PNG" : "WEBP", includeCost: true, inputs: { referenceImages: [dataURI…] }, settings: { quality, background } }`.
  - `settings` is sent only where the model takes it (GPT Image).
- **Responses.**
  - `data[]` maps to `ProviderImage` (`imageBase64Data`, `seed`), and `costUsd` is the sum of the items' `cost`.
  - `errors[]` and the HTTP status map to `ProviderError`: 401 → `key-refused`, 402 → `out-of-credit`, `rejectedContent` → `content-rejected`, `invalid*`/`missingParameter` → `invalid-request`, anything else → `provider-failed`, with Runware's `retryable`.
  - A response holding both `data` and `errors` is a failure: the request asked for N images, and a partial batch is reported, not silently shrunk.
- **Models.** A curated `RUNWARE_MODELS` table in the plugin's `core/` (D3):
  - Each entry holds its AIR id, its `sizes` and its `price`.
  - Nano Banana uses fixed presets, e.g. 1K 16:9 is 1344×756. GPT Image takes multiples of 16 between 0.66 and 8.29 MP. FLUX 3 uses its own presets.
  - Prices are copied from Runware's model pages, with the date they were read.
  - The recorded cost is always Runware's own `cost`. The table is only for the estimate, so a stale price changes the estimate and never the books.
- **Multi-turn.** Runware keeps no provider-side chain, so `providerState` is always null. Continuity comes from the reference image, which part 2 passes.

### Builds alone?

**Yes.** The only outward dependency is `auth`, which already exists. Testing:
- the response/error mapping against recorded Runware JSON fixtures;
- `estimateCostUsd` and `assertSettingsFit` as pure functions;
- one manual live call once the key exists (D1).

## Part 2 — image records, generation service, `generate_image`

Plugin: `media/image-gen/images`.

> **Landed as (part 2, task-1796768462-j52gv4)** — the code is the contract; it differs from the sketch below:
> - **Request fields are copied onto each image row** (prompt, model, provider, settings, origin, conversationId, createdAt), so the gallery's sources and sorts are plain filters on one table, never a join. `attach` updates both tables in one transaction.
> - **A batch settles image by image, and every attempt's cost is booked** (the provider contract changed with it, at 1c's follow-up): `ProviderResult` is a batch of one slot per image (made, or its own `ProviderError`) or a whole-request failure, both carrying what the provider billed (`0` / a figure / `null` unknown). A partial batch's made images are `ready` and its others `failed` with their own error; the request is `done` when it made any. The tool's JSON lists the unmade ones under `notMade`.
> - **Failures are classified, not lumped** (`server/internal/run-failure.ts`): the provider's own failure as its `ProviderError`; the run's 200 s outer bound as `provider-failed` (retryable); the server stopping as `interrupted`; a reference deleted before the run as `invalid-request`. Only a contract breach or a failed write is `internal` and thrown (reported).
> - **`queued` before `running`, and a deadline job.** A request is inserted `queued` with a per-request `image-gen.expire` job enqueued in the same transaction (`runAt` = +15 min). The run claims `queued` → `running` once, and every settle is conditional on the state it moves from. A crashed or killed run therefore ends `failed` / `interrupted` and never stays `running`.
> - **The budget is a reservation.** `reserveAndInsert` takes a transaction-scoped advisory lock, and an unsettled request counts its estimate, so two concurrent requests never both fit. A request counts its recorded cost, or its estimate while that cost is unknown (unsettled, no cost reported, or a run that may have been charged before it failed: a timeout, an interrupted run, a failure after the provider answered); a request known not to have been charged (a provider refusal, a failure before the provider call, an expired queued request) records 0. Over budget → `ImageBudgetExceededError` (HTTP 402).
> - **`preferredModels`, not `defaultModel`.** `imageGenConfig.preferredModels` is an ordered list of model ids; the first one the catalog lists is the default (`resolvePreferredModel`). The default is `["google/gemini-nano-banana-3", "runware/google:gemini-nano-banana@3"]`. A preferred id the catalog lacks is not an error, since providers are optional: the health report's "Image models" row shows it as info. When no id resolves, the row shows attention, and a request with no model is refused, naming the catalog's models.
> - **`image-gen.spend` takes a `month` param** (`YYYY-MM`, UTC), so a reader names the month it shows and the value never silently rolls over.
> - **`image-gen.requests` is a window collection** (newest first, filterable by conversationId), not a scoped `all`.
> - **A fake provider** (`providers/fake`, model `fake/test-pattern`, free) is registered in every composition. It draws seeded test patterns, and `[fail:<kind>]` in a prompt answers that `ProviderError`.
> - **Downscaling for the agent** reuses sharp through `infra/host-fs/image`'s `resizeImageBytes` (1280 px edge). The full-size file's path is in the tool's JSON block.

### Ids and tables

Two id kinds, both stamped:
- `igr`: a **request**, the batch one call made;
- `img`: an **image**.

```
image_gen_requests                       (defineEntity)
  id            igr-…  pk
  prompt        text
  model         text      ImageModelId
  provider      text      ImageProviderId (denormalized: a model may later vanish from the catalog)
  settings      jsonb     GenerationSettings (parsedJson)
  references    jsonb     cappedList(16) of { kind: "image", id: img-… } | { kind: "attachment", id: uuid }
  origin        text      "studio" | "agent"   — who asked (see below)
  conversationId text null — the conversation that made it, or the Studio thread it was later given (D5)
  state         text      "running" | "done" | "failed"
  error         jsonb null ProviderError when failed
  costUsd       numeric null  — provider-reported total
  durationMs    int null
  createdAt / finishedAt

image_gen_images                         (defineEntity)
  id            img-…  pk
  requestId     → image_gen_requests.id  (cascade)
  index         int       position in the batch
  state         text      "pending" | "ready" | "failed"
  attachmentId  uuid null — set iff ready
  width, height int       (the preset's size while pending, the real size once ready → stable tile aspect)
  revisedPrompt text null
  seed          bigint null
  providerState jsonb null  — opaque, handed back as continueFrom
  costUsd       numeric null  — request cost / count
  createdAt

image_gen_images_attachments    Attachments.defineLink(_imageGenImages, …)    keeps the bytes from the orphan sweep
image_gen_requests_attachments  Attachments.defineLink(_imageGenRequests, …)  keeps attachment-kind references alive
```

A request inserts its N image rows in state `pending` **before** it calls the provider. The gallery's pending tiles (the prototype's blur-to-sharp) are then ordinary rows of the same collection. There is no second "in flight" source to merge. On success each row becomes `ready` with its attachment. On failure every row becomes `failed`, and the request carries the error.

**`origin`** is what "Mine" and "From agents" filter on:
- `studio` is set by the Studio endpoint, and also by a tool call from a conversation that already holds a `studio` request. That is a Studio thread: its first request is the one it was opened about.
- `agent` covers everything else.

The rule is self-contained in this plugin, which never names the Studio's profile.

### Live collections (`core/`)

```ts
export const generatedImages = liveCollection("image-gen.images", {
  from: imageGenImagesEntityRef,
  // joined request fields (serveCollection joins) so a DataView filters/sorts/groups on them:
  pick: ["state", "createdAt", "width", "height", "prompt", "model", "origin", "conversationId", "requestId", "costUsd"],
  carry: { pick: ["id", "attachmentId", "index", "revisedPrompt", "seed", "references", "settings", "error"] },
  id: "id",
  sortable: ["createdAt", "costUsd"],
  default: { orderBy: [["createdAt", "desc"]], limit: 200 },
  maxLimit: 1000,
  count: true,
});
export const imageGenRequests = liveCollection("image-gen.requests", {
  // the canvas history strip + the feed's batch headers: a conversation's requests, oldest first
  from: imageGenRequestsEntityRef, id: "id",
  all: { by: ["conversationId"], orderBy: [["createdAt", "asc"]], max: 500 },
  …
});
export const imageGenSpend = liveValue("image-gen.spend"); // { monthUsd, budgetUsd, resetsAt } — serveValue over requests.costUsd
```

`useLive(generatedImages, { where: { conversationId } })` is the canvas stage. `useLive(generatedImages, { ids })` serves the viewer's details.

### Endpoints (`core/`, the writes)

| Endpoint | Body → response | Used by |
|---|---|---|
| `POST /api/image-gen/requests` | `{ prompt, model?, settings, references?, conversationId? }` → `{ requestId, imageIds }` | Studio prompt bar, Remix |
| `POST /api/image-gen/requests/:id/attach` | `{ conversationId }` → `{}` | Studio, when a thread starts on a request (D5) |
| `DELETE /api/image-gen/images/:id` | → `{}` (the attachment link goes, so the sweep reclaims the bytes) | Studio |

The POST answers as soon as the rows are inserted. The generation runs in a `defineJob` (`image-gen.run`, `hold: "seconds"`, with a `timeoutMs` passed to the provider call). This means:
- a closed tab never loses a request;
- the tiles fill in through the live push;
- a backend restart re-runs the job, whose first step checks the request's state and no-ops one that already finished.

### The generation service (`server/`)

```ts
/** The one path: endpoint job and tool both call it. */
export async function runImageRequest(requestId: ImageRequestId, signal: AbortSignal): Promise<RunOutcome>;
export async function createImageRequest(input: NewImageRequest): Promise<{ requestId; imageIds }>; // validates, reserves, inserts
```

`createImageRequest` runs these steps in order, each a named step:
1. `resolveModel`.
2. `assertSettingsFit`.
3. The **budget check**: month spend + `estimateCostUsd` > budget means a refusal of type `BudgetExceededError` (D4).
4. Resolve the references to bytes: `img-…` → its attachment, and its `providerState` becomes `continueFrom` when it comes from the same provider; an attachment id → `readAttachmentBytes`. A tool's file path is resolved by the tool (below).
5. Insert the request and its N pending images in one transaction.

`runImageRequest`:
1. Calls `provider.generate`.
2. Stores each image with `createAttachment(bytes, "<img-id>.<ext>", mime)` and links it.
3. Marks the rows `ready` or `failed`.
4. Records the cost and duration.
5. Adds the attachments to the conversation through tasks-core's `conversationAttachments.add`, when the request has a conversation. This is what makes them *conversation attachments*.

### `generate_image` MCP tool (`machine/`)

It is in `machine/` because it reads local file paths. It is registered with `Mcp.tool`, unprofiled, so every equin-launched conversation lists it. The Studio's scratch profile lists it explicitly.

```ts
inputSchema: {
  prompt: z.string().min(1).max(8000),
  references: z.array(z.string()).max(16).optional(), // "img-…" | attachment uuid | absolute path of a file the agent can read
  model: z.string().optional(),        // ImageModelId; default imageGenConfig.defaultModel
  size: z.enum(SIZE_PRESETS).default("square"),
  quality: z.enum(QUALITIES).optional(),
  count: z.number().int().min(1).max(4).default(1),
  transparent: z.boolean().default(false),
}
```

- **The description** lists the catalog's ready models and their price per image (`liveDescription`), so the agent picks with costs in view. It also says that a follow-up edit should pass the previous image id in `references`.
- **The handler** calls `createImageRequest` (`origin` by the rule above, `conversationId` from the tool context), then `runImageRequest` **inline**. The tool waits for the images, which takes 5–60 s. That's acceptable for an MCP call, and the gallery shows the pending rows meanwhile.
- **The answer to the agent** is the answer to the vision's "how the agent sees its images":
  - **one `image` content block per image**, so the agent judges its own output;
  - then one `text` block of JSON: `{ request, images: [{ id, attachment: "/api/attachments/<uuid>", file: <attachment's disk path>, width, height }], model, costUsd, monthSpendUsd }`;
  - `file` lets a worktree agent `cp` the image into the repo, and `attachment` lets it embed the image in a page or prompt, using the same markdown form `resolvePromptAttachments` reads.
  - The image blocks are downscaled copies sized for the model's vision input. The full bytes stay in the attachment. This needs a downscale step: there is none server-side today, so use `sharp` in `machine/`, or ask Runware for a second small output if that's cheaper. The image part of the tool's answer is bounded by `count ≤ 4`.
- **Failures** throw, and the message is from `ProviderError`. Examples: "Runware is not connected — the user adds a key in Settings → Accounts → Runware"; "Monthly image budget reached ($20.00 of $20.00) — Settings → Config → Image generation".
- **Where records land.** A conversation's MCP server is its *launching backend* (`EQUIN_PARENT_URL`, `infra/mcp/check`). That is main for anything launched from the Agent Manager, so agents' images land in main's gallery even while the agent works in a worktree. A worktree build's own test conversations land in that worktree's DB, as every other record does.

### Builds alone?

**Mostly.** It needs part 1's `core/` and `server/` types: the contract (types, `ImageGen.Provider`, `resolveModel`, catalog). The first step of part 1 is to land the contract types with no Runware. Part 2 can then test against a **fake provider** in its own `server/testing/` barrel, a deterministic PNG generator, and use the same fake to drive the Studio before a Runware key exists. Part 2 does not need part 3 or part 4.

## Part 3 — image viewer extension points

Plugin: `primitives/overlay/image-viewer`.

The viewer is controlled and instance-scoped: callers render `<ImageGallery>` / `<ImageViewer>` with their own images. So the extension points are **props on the instance, carried as data**, not global contribution slots:
- the actions depend on the caller's records (the Studio knows which image is which request);
- a global slot would have every viewer in the app ask every contributor about every image.

A cross-app slot can be added later, for example "Iterate on any generated image shown anywhere", which would need an attachment → record lookup. That is a new contributor *on top of* these props, so nothing here blocks it.

```ts
// ViewerImage gains a stable caller key (the gallery already tracks the open image by key)
interface ViewerImage { …; key?: string }

export interface ViewerImageContext {
  image: ViewerImage;
  index: number;
  close(): void;
}

/** Data, so the viewer draws every action in its own chrome (compact mode folds them into ⋯, keys are listed in the help). */
export interface ViewerAction {
  id: string;
  label: string;
  icon: IconRef;
  emphasis?: "primary";          // Iterate: accent pill; at most one
  shortcut?: string;             // a VIEWER_KEYS-style key, refused at render if it collides with a built-in
  run(ctx: ViewerImageContext): void | Promise<void>;  // Button auto-pends on a promise
}

export interface ViewerExtensions {
  actions?: (ctx: ViewerImageContext) => readonly ViewerAction[];
  /** A details side region. The viewer owns the panel (toggle, `I` key, width, open state remembered in view-prefs); the caller owns its body. */
  details?: {
    label: string;               // toggle tooltip, e.g. "Info"
    render: (ctx: ViewerImageContext) => ReactNode;
  };
}

// ImageViewerProps and ImageGallery both take `extensions?: ViewerExtensions`.
// Exported for bodies: <ViewerDetailsSection title>…</ViewerDetailsSection>, <ViewerDetailsRow label>…</…>.
```

Layout and behavior:
- **Actions** render in `TopBar` after the counter and before the built-ins (copy, download, open, slideshow), followed by a separator, as in the prototype. The primary action is the accent pill.
- **Details** is a right-hand aside. `viewerArea` gains a `detailsWidth` right inset, as it already takes `STRIP_HEIGHT` at the bottom, so the stage fits the image beside the panel and the stage never sits under it.
- The panel's open state is device-local, kept in `view-prefs.ts` beside the strip and grid modes. It is hidden in slideshow mode (`chrome: "none"`).
- **Keys.** The viewer root's `onKeyDown` stops propagation. Viewer keys must not fire while focus is inside an editable element in the panel, so the panel is marked as a key boundary and the handler skips events from inside it. This matters even though v1's details panel is read-only plus links and buttons.
- **Exhibits.** Add `image-viewer/with-extensions` (two actions, a details body), so the part ships with a visual check.

### Builds alone?

**Yes, fully.** It touches only the viewer primitive. It has no knowledge of image generation. Existing callers pass nothing and are unchanged.

## Part 4 — Image Studio app

### 4a. `data-view/plugins/masonry` (generic view type)

`DataViewSlots.View({ type: "masonry", … })` is a zoomable masonry for any collection with an image field:
- **The tile** comes from a host-provided `renderTile(row, { zoom })` view option, or from a field-driven cover with the default card. **Aspect ratio** comes from declared width and height fields, so a tile reserves its box before the image loads.
- **Zoom** is a column width from 70 to 480 px, set by the slider in the view settings, ⌘-scroll or pinch. It is kept per view instance (`instance.options.zoom`).
  - Below 150 px it is *dense*.
  - Below 100 px it is a *contact sheet*: square crops, hairline gaps, no chrome.
- **Layout** is shortest-column placement, so new rows at the top don't reshuffle the others. Rows are virtualized with the DataView's window, `loadMore` on scroll.
- **Grouping** uses the DataView's group sections (by day in the prototype).

It is generic and reused later by Places photos and mail attachments. It can be built in parallel with everything else.

### 4b. The app

`plugins/apps/plugins/image-studio/`:
- an empty namespace;
- `data-dirs/index.ts` is not needed in v1, because the bytes are attachments.

**`shell`**:
- `defineApp({ id: "image-studio", name: "Image Studio", basePath: "/images", category: "create" })`;
- `Apps.App({ app, icon: mdAppIcon(MdAutoAwesome), component: ImageStudioLayout })`;
- a full-pane frame (like Places) and the app's theme, taken from the prototype.

**`gallery`** (the index pane):
- **The collection.** `<DataView>` over `generatedImages`. Its views are the prototype's sources, declared as **locked built-in views** (`viewEdits.locked`), with user-saved views from "+":

  | View | Filter | Default type (mode) |
  |---|---|---|
  | All | — | `masonry` (Grid) |
  | Mine | `origin = studio` | `image-feed` (Feed) |
  | From agents | `origin = agent` | `masonry` (Grid) |

  "Each view keeps its own mode" is exactly a view instance's `view.type`. The Grid/Feed toggle switches the active instance's type between the two types the DataView allows (`views={["masonry", "image-feed"]}`). This is DataView's own model; Places' views work the same way.
- **The `image-feed` view type** is contributed by this plugin. It is Studio-specific because it groups by request and draws the prompt, conversation title and duration over each batch's grid.
- **States.**
  - `imageModelCatalog` with every provider `not-connected` renders the **connect screen**, with auth's `ConnectButton providerId` taken from the status. It never names Runware.
  - An empty collection renders the "What should we make?" screen with suggestion chips.
  - Loading is the DataView's `loading`, never an empty grid.
- **The prompt bar** (`Composer`) is a floating bar:
  - a text editor (Enter sends);
  - an add-reference control (an upload goes to an attachment; a picked gallery image goes to `img-…`);
  - pills for Size, Quality, ×n (1..`maxCount`) and Model, from `imageModelCatalog`, grouped by `family`;
  - the estimate from `estimateCostUsd`, plus the month's spend from `imageGenSpend` in the tooltip.
  - Submit posts `POST /api/image-gen/requests` (the endpoint always records `origin: studio`) and opens the canvas on the new request (D5).
- **The viewer.** Tiles open the controlled `<ImageViewer>` (part 3) with:
  - `actions`: **Iterate** (primary) opens the canvas on the image's request and focuses it. **Remix** posts the same prompt, model and settings as a new request with no conversation, and toasts with "Open".
  - `details`: **Prompt** (with the revised prompt if any). **Conversation** shows its title and an open link; D6 applies for agent conversations. **Settings** shows size, quality, model, duration, cost and created date. **Lineage** shows the references as thumbnails, and the other images of the batch.

**`thread`** (a Studio thread is an agent-thread run, exactly the Ask equin and Places picks pattern):
- **The scratch profile** `image-studio.thread` (`defineScratchProfile`, in `machine/`):
  - an empty dir, no file tools except Read of attachment paths;
  - `mcpTools: ["generate_image", "flag_raise"]`;
  - `instructions` come from a config prompt template. They say: you are an image assistant; the request and its images you were opened about are in the first turn; continue from the focused image by passing its id in `references`; keep the user's model and settings unless asked; answer in one or two sentences.
- **A task category** "Image Studio" (one row per thread in the Agent Manager, grouped). Each thread has `subject: { kind: "image-gen.request", id: <the request it was opened about> }`, so a second Iterate on the same request reuses its thread (`useSubjectTask`).
- **`imageStudioConfig`**: the model (D7) and the instructions template.
- **The start.** `useStartThread({ profile, categoryId, filedFrom, model })`. The first prompt carries the request (prompt, settings, model), the focused image as `![](/api/attachments/…)` so the agent sees it, and the user's words. After the start the Studio posts `…/requests/:id/attach` to give the request its conversation. From then on, everything the thread makes is `origin: studio` by part 2's rule, since the conversation holds a studio request.

**`canvas`** (a pane `/images/c/:requestId`, so Esc or "← Gallery" is pane navigation):
- **Stage**: the focused request's images, large, with focus selection. The data is `useLive(generatedImages, { where: { requestId } })`.
- **History strip**: the thread's requests (`imageGenRequests` by `conversationId`), shown as clusters with arrows. Before a thread exists, it is the single request.
- **Conversation pane** (right): `<AgentThread>` for the thread's conversation once it exists. Before that it is an empty composer whose first send starts the thread (D5). Each turn's `generate_image` steps render through agent-thread's step list. The images themselves appear on the stage and in the strip through the live collection, not through thread results. Records are the one source.

### Builds alone?

- **4a**: yes, fully.
- **4b**: shell, gallery layout, prompt bar UI and canvas layout can start against part 2's `core/` declarations. They can run end to end on the fake provider once part 2's service lands.
- **Needs part 3** for Iterate, Remix and the details panel. Until then, a plain viewer works.
- **Needs part 1's catalog** for the model picker and the connect screen. The fake provider stands in until then.

## Parallelism and order

```
Part 1a  contract types (providers core+server, no Runware) ─┐   small, land first
Part 1b  auth/runware + Runware provider ─────────────────────┤   after 1a
Part 2   images: tables, collections, service, tool, fake ────┤   after 1a
Part 3   viewer extension points ─────────────────────────────┤   from day one
Part 4a  data-view masonry ───────────────────────────────────┤   from day one
Part 4b  Image Studio app ────────────────────────────────────┘   after 2's core/ (stubs on fake), 3 for viewer actions
```

- **Parts 1, 3 and 4a start in parallel immediately.**
- Part 2 starts as soon as 1a lands, a matter of hours.
- Part 4b starts its shell and layout immediately and wires data once part 2's `core/` declarations exist.

**Contract freeze points**, each owned by one part and changed only by that part's agent, who must say so in the task:
- `providers/core` and `providers/server` types (part 1);
- `images/core` collections and endpoints (part 2);
- `ViewerExtensions` (part 3).

## Verification (per part, by its agent)

- **Part 1.** Unit tests: Runware request building, plus the response and error mapping against fixture JSON (success, partial `data`+`errors`, 401, 402, `rejectedContent`); `estimateCostUsd` and `assertSettingsFit`. Then the Accounts row in Settings on the build: connect with a bad key (refused) and a good one (D1).
- **Part 2.**
  - DB tests: `createImageRequest` inserts N pending rows; `runImageRequest` with the fake provider makes them `ready` with linked attachments, conversation attachments and cost; a failure makes them `failed`; budget refusal.
  - A live conversation on the build calls `generate_image`. The transcript shows the image blocks, and `query_db` shows the rows.
- **Part 3.** Exhibit shot of `image-viewer/with-extensions` (`exhibit-shot.ts`). Unit test for the `viewerArea` inset and the key boundary. Existing viewer e2e is unchanged.
- **Part 4.**
  - e2e under `apps/image-studio/plugins/gallery/e2e/` on the fake provider: submit → pending tiles → ready; zoom to the contact sheet; the Grid/Feed toggle is kept per view; viewer Info and Remix; Iterate opens the canvas.
  - `register_before_after` against the prototype (`compare-diff.ts`).
- **End to end, once D1 is done.** A real Nano Banana request from the Studio, and one from an agent conversation. Both appear in the gallery with their recorded cost.

## Out of scope (v1)

Unchanged from the vision:
- the mask and inpainting UI;
- video, upscaling and background removal;
- direct OpenAI or Google providers;
- sharing outside equin.

Also out:
- a dynamic Runware model search (D3);
- a cross-app "Iterate anywhere" viewer slot (part 3 notes how it would land).
