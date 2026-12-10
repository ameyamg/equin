# Image Studio in the website's live demo

Task: task-1796858797-9lza27 ("Can we add this app to the website demo? Similar to the agent manager?"), filed from `/images`.

## Context

The website's live demo (`apps/website/demos/workspace`) runs the real server code of the `agent-manager-demo` composition in a browser worker on PGlite. It starts from a snapshot the build takes once. Mail, Places, Sonata and others were each added the same way (research/2026-11-27-global-mail-in-browser-demo.md, research/2026-11-06-global-places-in-browser-demo.md). Image Studio is not in it today.

The user's answers:
- **Generation:** the gallery shows Demo's seeded images, and in place of the prompt bar the dock says generating needs equin on your computer.
- **Images:** generated now with **Google** models (not Runware).
- **Weight:** the images should not ship in the download every visitor waits for. They should load only when they are viewed, and the same should go for the demo's other data.

The last point is already filed, as the open task **task-1794949522-a7648a** ("A browser host's starting data carries every stored file … read or not"). It is proposal 4 of research/2026-11-17-apps-website-demo-enter-cost.md. Today the snapshot holds 4.1 MB of store blobs that the first screen never reads, 1.3 MB of them duplicates: Prototypes' files and thumbnails, Demo's home folder, and the before/after PNGs. This plan adopts that task as **Part 1**, so Image Studio's ~1.5 MB of pictures (Part 2) cost a visitor nothing until they open a picture.

## Part 1: snapshot blobs fetched on first read (generic, every browser host)

Pre-drawn icons, also named in the filed task, stay out of scope. They are a separate fix (drawn per glyph on request), and a follow-up task covers them.

1. **Codec** (`framework/browser-server/host-storage/core/internal/snapshot.ts`): a new format version, 3.
   - A `Uint8Array` store value at or above a threshold (16 KB) is no longer a payload range in `snapshot.bin`. It becomes `{ $hostSnapshotBlob: { hash, length, type } }`, where `hash` is the sha256 of its bytes.
   - The take writes each distinct hash once, which dedupes the 1.3 MB of duplicates.
   - Small values stay inline, because a request per tiny value costs more than it saves.
2. **Build** (`web-artifacts/core/internal/host-snapshots.ts`): writes `blobs/<hash>` beside `snapshot.bin`, precompressed as `.bin` is (JPEG/PNG sidecars only when they save ≥ 5 %). It covers them in the snapshot address.
   - `HostSnapshotRef` gains `loadBlob(hash): Promise<Uint8Array>`. It fetches from beside the generated module, checks the length and hash, and throws loudly when either is wrong.
3. **Storage** (`host-storage`):
   - On load, a store's entries keep the ref. Its type is `SnapshotBlobRef`, which is part of the store value type. An owner that holds bytes must therefore handle the ref, or tsc refuses it (rung 2).
   - `hostStorage().resolveBlob(ref)` fetches it once per hash (in-flight dedup), writes the bytes back through to IndexedDB under the same entry, and returns them.
   - Offline with no cached bytes, the read fails with a typed error that the reader shows. It never shows an empty file.
4. **The two owners that hold bytes** resolve the ref on read, never at open:
   - `infra/attachments/memory-blobs` (before/after PNGs, Mail attachments, and Part 2's images, served through `GET /api/attachments/:id`);
   - `infra/paths/data-files/memory` (Prototypes' files and thumbnails, Demo's home folder).

   Their sync accessors, if any, become async where a byte read happens. Listing, stat and size stay sync, because the ref carries `length`.
5. **Measure** with `landing/screenshot/e2e/enter-cost.ts`, before and after: the snapshot's wire bytes and click → usable. The expected snapshot is ~3.6 MB br → ~1.8 MB br.

## Part 2: Image Studio in the demo

1. **Studio: the gallery no longer waits on generation access.** This also changes main.
   - `image-studio/gallery/web/components/gallery-screen.tsx` today renders nothing but `read.message` when `useModelAccess()` is unavailable. The demo's `auth-state` is `needsMachine`, so the demo would show only that message.
   - Split the two: the DataView reads `image-gen.images` on its own. Only the dock reads `useModelAccess()`:
     - loading: the dock is pending;
     - unavailable: a dock pill with the unavailable message ("Generating images needs equin on your computer");
     - no provider connected: a Connect pill that leads to the Accounts row;
     - connected: `PromptBar`.
   - `ConnectScreen` stays as the gallery's empty state when nothing is connected and there are no images.
   - The canvas and viewer's Iterate and Remix use the same access read, so they show the same unavailable state instead of failing. The canvas's agent thread is `machine/`-launched, so it must say "needs the computer" too; check that during implementation.
2. **Composition** (`plugin-meta/composition/core/config.ts`, row `agent-manager-demo`):
   - add `apps.image-studio.**` and `media.image-gen.**`;
   - add `!media.image-gen.providers.fake.**` (a test provider, never the demo's) and `!media.image-gen.providers.runware.**` (the user's choice: Google only).
   - `withAppAdapters` then brings the `generate_image` transcript card back in, through its existing `APP_ADAPTERS` entry.
   - Update `config.test.ts`'s expected list, and let the coverage guard (`codegen/browser-host-coverage.ts`) name any read the worker doesn't serve. Each such read gets a `needsMachine` declaration or gets served.
3. **Fixture writer**, a new plugin `media/image-gen/plugins/fixtures`:
   - `core`: the `ImageGenFixture` types (requests with prompt, model, quality, size, `ago`, origin studio | agent with its conversation id, an optional `comparisonId`, and images by `dataPath`);
   - `server`: `writeImageGenFixture(fixture, { readData })`, which writes through the images plugin's own store and the attachments write path. That is the same rows a real request leaves (status `ready`, cost, attachment links), never hand-derived.

   It follows `apps/mail/fixtures`.
4. **Story and data**:
   - `story/core/internal/images.ts` holds `DEMO_IMAGES`, about 12 images. They fit Demo's story: Lisbon trip posters, a Paris café sketch, a piano-practice illustration, recipe card photos. They include one two-model comparison (two Google models side by side), a couple of Iterate steps on one request, and 2–3 images made by an agent.
   - The agent images come from one story conversation (the recipes agent making the card photos), with a `generate_image` call in its transcript in the tool's real answer shape (`formatGenerateImageAnswer`). The demo transcript then shows the new card.
   - The files go in `workspace/data/images/*.jpg`. Generate them with `generate_image` on Google models (about $0.50), downscale to ≤1024 px, and save as JPEG q≈82.
   - Add a shape test like `mail.test.ts`: every id carries `demo`, and every `dataPath` exists.
5. **Seed** (`workspace/bin/seed.ts`): a step after the mailbox, `writeImageGenFixture(DEMO_IMAGES, { readData })` → `settleJobQueue()`. `diskDemoData` gets an `images/` bucket.
6. **Website**:
   - `website/pages/apps/core/demo-places.ts` gets an `image-studio` entry (home `/images`, a shot path);
   - the catalog card opens the demo (`catalog.test.ts`);
   - re-render its `app-image-studio.jpg` with `website/e2e/app-screenshots.ts`;
   - update the demo's app lists in prose (`website/CLAUDE.md`, `demos/CLAUDE.md`, `live-demo/core/demo-page.ts`, `workspace/web/index.ts`, `workspace/CLAUDE.md`), which are already stale: none mention Isle, Places, Files or Mail.
7. **Tests**:
   - a boot-test section in `workspace/bin/browser-host.test.ts`: the images table holds `DEMO_IMAGES`, `image-gen.images` reads them, an attachment's bytes resolve (through Part 1's lazy path), and generating is refused as unavailable;
   - a new e2e, `landing/screenshot/e2e/image-studio-in-demo.ts`, following `mail-in-demo.ts`: open Image Studio from the embed's launcher, see the gallery, open a picture in the viewer, see the unavailable dock, reload, and check no page-origin `/api` requests.

## Verification

- `./equin test` on host-storage, the snapshot codec, memory-blobs, data-files/memory, the fixture writer, the story shape test, `config.test.ts` and `catalog.test.ts`.
- `./equin build`, then `./equin build --composition website`.
- Run `image-studio-in-demo.ts`, `mail-in-demo.ts`, `places-in-demo.ts` and the Prototypes/Files flows. They show Part 1's lazy blobs still serve every app.
- `enter-cost.ts` before and after, with the numbers in the push message.
- `register_before_after` for the gallery on main: with no provider connected, the gallery now shows with the Connect pill.

## Landing

Two pushes, Part 1 first. Each stands alone, and Part 1 also fixes task-1794949522-a7648a (`--fixes` naming it in the message).
