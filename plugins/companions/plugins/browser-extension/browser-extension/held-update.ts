/**
 * The self-update, held while the worker holds live work.
 *
 * Reloading the extension (`self-update.ts`) ends the service worker and the
 * offscreen recorder and empties `chrome.storage.session`: a recording in
 * progress is lost, and a tab in Mobile view loses where it stood. So the
 * worker publishes what a reload would end ({@link HOLDS_KEY}); a popup that
 * finds Chrome on an older manifest while the worker holds something does not
 * reload — it leaves its update waiting ({@link HELD_KEY}), and the worker
 * reloads the extension itself once it holds nothing (the recording stopped by
 * ⌥⇧R, by the tab closing, by the popup's Stop; the tab out of Mobile view).
 *
 * While the update waits, the popup (the new build) and the worker (the old
 * one) refuse each other's messages (the build stamp: their contracts may
 * differ). The popup can still end what the worker holds through a release
 * request ({@link RELEASE_KEY}): its Stop stops the recording, its Mobile view
 * switch turns the tab back.
 *
 * Everything here is read by two builds at once — a newer popup, an older
 * worker — so it is a FROZEN contract: its keys and schemas never change. A
 * change is a new key, the old one kept read until no worker writes it.
 * (Before 2026-12-18 no worker published its holds: the first update after
 * this landed still reloaded under a running recording.)
 */
import { z } from "zod";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { chrome, EXTENSION_BUILD, type StorageArea } from "./chrome-api";
import { askReopen } from "./reopen";

/** `storage.session`: what a reload would end now, in words (`[]`: nothing).
 *  Emptied by the reload itself, like everything it describes. */
const HOLDS_KEY = "self-update.holds";
const HoldsSchema = z.array(z.string());

/** `storage.local`: a popup of `build` found the worker holding work and
 *  left its update waiting. */
const HELD_KEY = "self-update.held";
const HeldSchema = z.object({ build: z.string(), askedAt: z.number() });

/** `storage.local`: the popup asks the worker to end one thing it holds. */
const RELEASE_KEY = "self-update.release";
const ReleaseSchema = z.object({
  askedAt: z.number(),
  end: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("recording") }),
    z.object({ kind: z.literal("mobile-view"), tabId: z.number().int() }),
  ]),
});
export type Release = z.infer<typeof ReleaseSchema>["end"];

/** `storage.local`: `storage.session` values carried across the reload, read
 *  back by the worker it starts (the saved recording's row the panel shows). */
const CARRIED_KEY = "self-update.carried";
const CarriedSchema = z.record(z.string(), z.unknown());

// ── The popup's half ────────────────────────────────────────────────────────

/** What the worker holds that a reload would end; `[]` under a manifest from
 *  before the `storage` permission, or a worker from before holds were
 *  published. */
export async function readHolds(): Promise<string[]> {
  const session = chrome.storage?.session;
  if (session === undefined) return [];
  const raw = (await session.get(HOLDS_KEY))[HOLDS_KEY];
  return raw === undefined ? [] : HoldsSchema.parse(raw);
}

/** Leave this build's update waiting until the worker holds nothing. */
export async function holdUpdate(): Promise<void> {
  await local().set({
    [HELD_KEY]: {
      build: EXTENSION_BUILD,
      askedAt: wallNow("expiry"),
    } satisfies z.infer<typeof HeldSchema>,
  });
}

/** Ask the worker to end `end`; once it holds nothing it applies the waiting
 *  update. */
export async function askRelease(end: Release): Promise<void> {
  await local().set({
    [RELEASE_KEY]: {
      askedAt: wallNow("expiry"),
      end,
    } satisfies z.infer<typeof ReleaseSchema>,
  });
}

/** What the panel hears for anything else it asks while the update waits. */
export function heldText(holds: string[]): string {
  return `The extension has an update waiting while it holds ${holds.join(" and ")}: it applies once that ends (Stop, or ⌥⇧R). Until then only stopping works.`;
}

// ── Both halves: what a reload must not lose ────────────────────────────────

/**
 * Copy `keys` of `storage.session` into `storage.local`, as they are (never
 * parsed here: this may be the older build's value), for the worker the
 * reload starts ({@link takeCarried}).
 */
export async function carryAcrossReload(keys: string[]): Promise<void> {
  const storage = chrome.storage;
  if (storage === undefined) return;
  await storage.local.set({ [CARRIED_KEY]: await storage.session.get(keys) });
}

/** The values carried across the last reload, handed over once. */
export async function takeCarried(): Promise<Record<string, unknown>> {
  const storage = local();
  const raw = (await storage.get(CARRIED_KEY))[CARRIED_KEY];
  if (raw === undefined) return {};
  await storage.remove(CARRIED_KEY);
  return CarriedSchema.parse(raw);
}

// ── The worker's half ───────────────────────────────────────────────────────

export interface HeldUpdateWorker {
  /** What a reload would end now, in words. */
  holds(): Promise<string[]>;
  /** End what the popup asked to end (run in the worker's queue). */
  release(end: Release): Promise<void>;
  /** The `storage.session` keys the reload must carry over. */
  carry: string[];
  /** The worker's queue: every step one at a time. */
  serial<T>(work: () => Promise<T>): Promise<T>;
}

/**
 * Install the worker's half (at its top level, as MV3 requires). Returns
 * `settle`, which the worker runs after each step of its queue: it publishes
 * the holds, and applies a waiting update once there are none.
 */
export function installHeldUpdate(
  worker: HeldUpdateWorker,
): () => Promise<void> {
  const settle = async (): Promise<void> => {
    const storage = chrome.storage;
    if (storage === undefined) return;
    const holds = await worker.holds();
    await storage.session.set({ [HOLDS_KEY]: holds });
    const raw = (await storage.local.get(HELD_KEY))[HELD_KEY];
    if (raw === undefined || holds.length > 0) return;
    await storage.local.remove(HELD_KEY);
    const held = HeldSchema.parse(raw);
    // This worker already runs that build (Chrome reloaded the extension
    // some other way): nothing waits.
    if (held.build === EXTENSION_BUILD) return;
    await carryAcrossReload(worker.carry);
    // A popup still open (its Stop ended the hold) is closed by the reload:
    // the worker it starts opens it again, on the new build.
    if (await popupOpen()) await askReopen(held.build);
    chrome.runtime.reload();
  };
  chrome.storage?.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (HELD_KEY in changes && changes[HELD_KEY]?.newValue !== undefined)
      void worker.serial(async () => undefined);
    if (RELEASE_KEY in changes && changes[RELEASE_KEY]?.newValue !== undefined)
      void worker.serial(async () => {
        const raw = (await local().get(RELEASE_KEY))[RELEASE_KEY];
        if (raw === undefined) return;
        await local().remove(RELEASE_KEY);
        await worker.release(ReleaseSchema.parse(raw).end);
      });
  });
  return settle;
}

async function popupOpen(): Promise<boolean> {
  if (chrome.runtime.getContexts === undefined) return false;
  const popups = await chrome.runtime.getContexts({ contextTypes: ["POPUP"] });
  return popups.length > 0;
}

function local(): StorageArea {
  const storage = chrome.storage;
  if (storage === undefined)
    throw new Error(
      'The extension runs without the "storage" permission: reload it (chrome://extensions).',
    );
  return storage.local;
}
