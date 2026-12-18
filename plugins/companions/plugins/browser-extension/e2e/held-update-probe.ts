/**
 * The self-update held while the worker holds live work: a popup that finds
 * Chrome running an older manifest while the worker holds a tab in Mobile
 * view does NOT reload the extension (which would end it); the worker reloads
 * it itself once that tab is gone, carrying the recorder's state across.
 *
 *   ./equin run plugins/companions/plugins/browser-extension/e2e/held-update-probe.ts [--watch]
 *
 * Loads a copy of this checkout's built shell; gives the worker a Mobile view
 * record for a tab (as `on` leaves one — a recording holds the same way, but
 * needs a real capture) and lets it publish its holds; writes a "next build"
 * over the shell on disk (Chrome not told); opens the toolbar popup; asserts
 * the popup's trace says `reload-held` and the extension kept its build; then
 * closes the tab and asserts the extension reloaded onto the next build with
 * the recorder's state carried over.
 *
 * Why this exists: until 2026-12-18 the popup's reload ended a recording in
 * progress (task-1797621076-sleyw9).
 */
import {
  cp,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  browserDisplay,
  report,
  targetNamespace,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { ensureDepViaCli } from "@plugins/infra/plugins/deps/deps";
import { launchPersistentChromium } from "@plugins/infra/plugins/deps/plugins/playwright-browser/deps";
import { chromium } from "@plugins/infra/plugins/safe-fetch/plugins/browser-fetch/deps";
import {
  EXTENSION_ID,
  PopupTraceSchema,
} from "@plugins/companions/plugins/browser-extension/core";
import {
  browserExtensionRoot,
  SHELL_FOLDER,
} from "@plugins/companions/plugins/browser-extension/data-dirs";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["native-helper"],
    why: "Loads a copy of this checkout's built browser extension into Chromium, rewrites it on disk as a next build and lets its worker apply the held update.",
  },
} satisfies E2eScript;

const TIMEOUT_MS = 60_000;
const NEXT_BUILD = "held-update-probe-next-build";

interface StorageArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

interface ExtensionGlobal {
  chrome: {
    action: { openPopup(): Promise<void> };
    tabs: {
      create(props: { url: string; active: boolean }): Promise<{
        id: number;
        windowId: number;
      }>;
      remove(id: number): Promise<void>;
    };
    storage: { session: StorageArea; local: StorageArea };
    runtime: {
      getManifest(): { version_name?: string };
      getContexts(filter: { contextTypes: string[] }): Promise<unknown[]>;
    };
    developerPrivate: {
      updateProfileConfiguration(update: {
        inDeveloperMode: boolean;
      }): Promise<void>;
    };
  };
}

const r = report(
  "browser extension self-update held by the worker's live work",
);
const built = join(browserExtensionRoot(targetNamespace()), SHELL_FOLDER);
const scratch = await mkdtemp(join(tmpdir(), "equin-held-shell-"));
const shell = join(scratch, "shell");
await cp(built, shell, { recursive: true });
const loaded = (
  JSON.parse(await readFile(join(shell, "manifest.json"), "utf8")) as {
    version_name: string;
  }
).version_name;

/** The recorder's state the reload must carry over (any valid one). */
const CARRIED_STATE = {
  kind: "idle",
  last: { kind: "failed", error: "held-update-probe" },
};

const installed = await ensureDepViaCli(chromium, {
  stdio: "inherit",
  grant: null,
});
const profile = await mkdtemp(join(tmpdir(), "equin-extension-probe-"));
const context = await launchPersistentChromium(installed, profile, {
  signals: "playwright",
  headless: false,
  args: [
    ...(browserDisplay() === "window" ? [] : ["--headless=new"]),
    `--disable-extensions-except=${shell}`,
    `--load-extension=${shell}`,
  ],
});
try {
  const tab = context.pages()[0] ?? (await context.newPage());
  // Chrome keeps an unpacked extension enabled across a reload only in
  // Developer mode (as the person's Chrome is, to have loaded it).
  await tab.goto("chrome://extensions");
  await tab.evaluate(() =>
    (
      globalThis as unknown as ExtensionGlobal
    ).chrome.developerPrivate.updateProfileConfiguration({
      inDeveloperMode: true,
    }),
  );
  await tab.goto("about:blank");
  await tab.bringToFront();
  const worker =
    context.serviceWorkers().find((w) => w.url().includes(EXTENSION_ID)) ??
    (await context.waitForEvent("serviceworker", {
      predicate: (w) => w.url().includes(EXTENSION_ID),
      timeout: TIMEOUT_MS,
    }));

  // A tab Mobile view moved, as `on` records it; then any step of the
  // worker's queue publishes its holds (a held request of its own build is
  // one, and is dropped).
  const phoneTab = await worker.evaluate(
    async ([build, state]) => {
      const { chrome } = globalThis as unknown as ExtensionGlobal;
      const t = await chrome.tabs.create({ url: "about:blank", active: false });
      await chrome.storage.session.set({
        [`mobile-view.restore.${t.id}`]: { windowId: t.windowId, index: 0 },
        "recorder.state": state,
      });
      await chrome.storage.local.set({
        "self-update.held": { build, askedAt: Date.now() },
      });
      for (;;) {
        const holds = (await chrome.storage.session.get("self-update.holds"))[
          "self-update.holds"
        ];
        if (Array.isArray(holds) && holds.length > 0) return t.id;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    },
    [loaded, CARRIED_STATE] as const,
  );
  r.ok("the worker published what a reload would end", true);

  // The next build lands on disk; Chrome is not told.
  for (const name of await readdir(shell)) {
    if (!/\.(js|json|html)$/.test(name)) continue;
    const text = await readFile(join(shell, name), "utf8");
    await writeFile(join(shell, name), text.replaceAll(loaded, NEXT_BUILD));
  }

  // The click: the popup is the next build under the loaded manifest, and
  // finds the worker holding a tab in Mobile view.
  await worker.evaluate(() =>
    (globalThis as unknown as ExtensionGlobal).chrome.action.openPopup(),
  );
  const ext = await context.newPage();
  await ext.goto(`chrome-extension://${EXTENSION_ID}/permissions.html`);
  await ext.waitForFunction(
    () =>
      (localStorage.getItem("equin.popup-trace.current") ?? "").includes(
        '"reload-held"',
      ),
    undefined,
    { timeout: TIMEOUT_MS },
  );
  const trace = PopupTraceSchema.parse(
    JSON.parse(
      await ext.evaluate(
        () => localStorage.getItem("equin.popup-trace.current") ?? "null",
      ),
    ),
  );
  r.ok(
    "the popup held the update instead of reloading",
    !trace.events.some((e) => e.kind === "reload-call"),
    JSON.stringify(trace.events),
  );
  r.eq(
    "the extension still runs the loaded build",
    await worker.evaluate(
      () =>
        (globalThis as unknown as ExtensionGlobal).chrome.runtime.getManifest()
          .version_name,
    ),
    loaded,
  );

  // The hold ends (the tab closes): the worker applies the update itself.
  const reloaded = context.waitForEvent("serviceworker", {
    predicate: (w) => w.url().includes(EXTENSION_ID),
    timeout: TIMEOUT_MS,
  });
  await worker.evaluate(
    (id) => (globalThis as unknown as ExtensionGlobal).chrome.tabs.remove(id),
    phoneTab,
  );
  const next = await reloaded;
  r.eq(
    "the worker reloaded the extension onto the build on disk",
    await next.evaluate(
      () =>
        (globalThis as unknown as ExtensionGlobal).chrome.runtime.getManifest()
          .version_name,
    ),
    NEXT_BUILD,
  );
  r.eq(
    "the recorder's state was carried across the reload",
    await next.evaluate(async () => {
      const { storage } = (globalThis as unknown as ExtensionGlobal).chrome;
      for (;;) {
        const state = (await storage.session.get("recorder.state"))[
          "recorder.state"
        ];
        if (state !== undefined)
          return (state as { last?: { error?: string } }).last?.error;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }),
    CARRIED_STATE.last.error,
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
  await rm(scratch, { recursive: true, force: true });
}
await r.finish();
