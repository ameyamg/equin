/**
 * One click, one popup, across the shell's self-update: a popup that finds
 * Chrome running an older manifest reloads the extension — which closes it —
 * and the worker the reload starts opens the popup again.
 *
 *   ./equin run plugins/companions/plugins/browser-extension/e2e/reload-reopen-probe.ts [--watch]
 *
 * Loads a copy of this checkout's built shell, writes a "next build" over it
 * on disk (as a real build does, Chrome not told), opens the toolbar popup as
 * a click does (`chrome.action.openPopup()`), and asserts from the popup
 * traces that the extension reloaded onto the next build and that a second
 * popup opened by itself, on that build, saying the worker opened it.
 *
 * Why this exists: until 2026-12-18 the reload left the person with no popup
 * on the first click after every build that changed the shell (8 times in 18
 * days). The other probes replace `runtime.reload` and never see what follows
 * it.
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
  SHELL_DIGEST_FILE,
  SHELL_FOLDER,
} from "@plugins/companions/plugins/browser-extension/data-dirs";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["native-helper"],
    why: "Loads a copy of this checkout's built browser extension into Chromium, rewrites it on disk as a next build and lets it reload itself.",
  },
} satisfies E2eScript;

const TIMEOUT_MS = 60_000;
const NEXT_BUILD = "reload-reopen-probe-next-build";
/** The next build's whole-shell digest (the popup's alone). */
const NEXT_SHELL = "reload-reopen-probe-next-shell";

interface ExtensionGlobal {
  chrome: {
    action: { openPopup(): Promise<void> };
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

const r = report("browser extension popup across its self-update reload");
const built = join(browserExtensionRoot(targetNamespace()), SHELL_FOLDER);
const scratch = await mkdtemp(join(tmpdir(), "equin-reopen-shell-"));
const shell = join(scratch, "shell");
await cp(built, shell, { recursive: true });
const loadedShell = (
  await readFile(
    join(browserExtensionRoot(targetNamespace()), SHELL_DIGEST_FILE),
    "utf8",
  )
).trim();
const loaded = (
  JSON.parse(await readFile(join(shell, "manifest.json"), "utf8")) as {
    version_name: string;
  }
).version_name;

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

  // The next build lands on disk; Chrome is not told.
  for (const name of await readdir(shell)) {
    if (!/\.(js|json|html)$/.test(name)) continue;
    const text = await readFile(join(shell, name), "utf8");
    await writeFile(
      join(shell, name),
      text.replaceAll(loaded, NEXT_BUILD).replaceAll(loadedShell, NEXT_SHELL),
    );
  }

  // The click: the popup, read from disk, is the next build under the loaded
  // manifest, and reloads the extension.
  const reloaded = context.waitForEvent("serviceworker", {
    predicate: (w) => w.url().includes(EXTENSION_ID),
    timeout: TIMEOUT_MS,
  });
  await worker.evaluate(() =>
    (globalThis as unknown as ExtensionGlobal).chrome.action.openPopup(),
  );
  const next = await reloaded;
  r.eq(
    "the extension reloaded onto the build on disk",
    await next.evaluate(
      () =>
        (globalThis as unknown as ExtensionGlobal).chrome.runtime.getManifest()
          .version_name,
    ),
    NEXT_BUILD,
  );
  await next.evaluate(async () => {
    const { runtime } = (globalThis as unknown as ExtensionGlobal).chrome;
    while ((await runtime.getContexts({ contextTypes: ["POPUP"] })).length < 1)
      await new Promise((resolve) => setTimeout(resolve, 20));
  });
  r.ok("a popup opened again by itself after the reload", true);

  // The traces are in the extension origin's localStorage, which any of its
  // pages reads.
  const ext = await context.newPage();
  await ext.goto(`chrome-extension://${EXTENSION_ID}/permissions.html`);
  await ext.waitForFunction(
    () =>
      (localStorage.getItem("equin.popup-trace.current") ?? "").includes(
        '"reopened"',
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
  r.eq("the reopened popup runs the next build", trace.shellDigest, NEXT_SHELL);
  const reopened = trace.events.find((e) => e.kind === "reopened");
  r.ok(
    "its trace says the worker opened it",
    reopened?.detail.startsWith("by the worker") === true,
    JSON.stringify(trace.events),
  );
  r.ok(
    "it asked for no second reload",
    !trace.events.some((e) => e.kind === "reload-call"),
    JSON.stringify(trace.events),
  );
  console.log(
    `reopened: ${reopened?.detail ?? "—"} · events: ${trace.events.map((e) => `${e.at} ${e.kind}`).join(" · ")}`,
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
  await rm(scratch, { recursive: true, force: true });
}
await r.finish();
