/**
 * A boot whose files get no answer waits for the server and boots on its own;
 * only a file the server says is gone (404) reads as missing.
 *
 * Incident 2026-12-08: equin.ai's box rebooted (~25 s). Cloudflare answered the
 * page from its cached shell but held none of the page's chunks, and answered
 * each with its 521 page. The boot-failure screen (web-core index.html) said
 * "files of this build are missing — rebuild this worktree with ./equin build"
 * to public visitors, and never recovered.
 *
 *   A. the edge keeps the shell, the chunks answer 521 → "The server isn't
 *      answering" (not the failure screen), nothing reported; once the chunks
 *      answer, the page reloads and the app boots by itself.
 *   B. no answer at all (the shell and the chunks both fail to connect) → the
 *      same wait, then the app boots.
 *   C. one chunk answers 404 every time → the failure screen: missing files,
 *      naming it, with the rebuild advice (this is a local checkout).
 *
 *   ./equin run plugins/framework/plugins/web-core/e2e/boot-offline.ts [--out "$EQUIN_SCRATCH/boot-offline"]
 */
import {
  arg,
  pathUrl,
  report,
  snap,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import type { Page } from "playwright";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: "auto",
} satisfies E2eScript;

const r = report(
  "boot waits for an unreachable server instead of calling files missing",
);
const out = arg("out", "/tmp/boot-offline");

const ARTIFACTS = "**/artifacts/**";
const WAITING = "#boot-waiting-screen";
const FAILURE = "#boot-failure-screen";

const EDGE_521 = {
  status: 521,
  contentType: "text/html; charset=UTF-8",
  body: "<!DOCTYPE html><html><title>Web server is down | 521</title></html>",
};

/** Counts the page's crash reports: a wait files none. */
function countReports(page: Page): () => number {
  let n = 0;
  page.on("request", (req) => {
    if (
      req.method() === "POST" &&
      new URL(req.url()).pathname === "/api/reports"
    )
      n++;
  });
  return () => n;
}

/**
 * The app booted: the page reloaded (the probe runs up to 15 s apart), the app
 * rendered into #root and its boot screen is gone.
 */
async function booted(page: Page): Promise<boolean> {
  await page.waitForFunction(
    () =>
      (document.getElementById("root")?.childElementCount ?? 0) > 0 &&
      document.querySelector("[data-boot-state]") === null &&
      document.getElementById("boot-waiting-screen") === null,
    undefined,
    { timeout: 60_000 },
  );
  return true;
}

await withBrowser(async (h) => {
  // ── A. the edge keeps the shell, the chunks answer 521 ───────────────────
  {
    const { page } = await h.session({ label: "edge-521", capture: false });
    const reports = countReports(page);
    let down = true;
    await page.route(ARTIFACTS, (route) =>
      down ? route.fulfill(EDGE_521) : route.continue(),
    );
    await page.goto(pathUrl("/"), { waitUntil: "domcontentloaded" });
    await page.locator(WAITING).waitFor({ state: "visible", timeout: 30_000 });
    const text = await page.locator(WAITING).innerText();
    r.ok(
      "A: says the server isn't answering and that the page continues",
      text.includes("The server isn't answering") &&
        text.includes("continues on its own"),
      text,
    );
    r.eq("A: no failure screen", await page.locator(FAILURE).count(), 0);
    await snap(page, out, "a-waiting");
    // Through a few probes while still down.
    await page.waitForTimeout(4_000);
    r.eq("A: still waiting while down", await page.locator(WAITING).count(), 1);
    down = false;
    r.ok(
      "A: once the chunks answer, the app boots by itself",
      await booted(page),
    );
    r.eq("A: nothing reported", reports(), 0);
    await snap(page, out, "a-booted");
    await page.context().close();
  }

  // ── B. no answer at all ──────────────────────────────────────────────────
  {
    const { page } = await h.session({ label: "no-answer", capture: false });
    const reports = countReports(page);
    let down = true;
    let shellLoaded = false;
    await page.route("**/*", (route) => {
      const req = route.request();
      // The first navigation gets its shell (as from the edge's cache);
      // every request after it fails to connect until the server is back.
      if (req.isNavigationRequest() && !shellLoaded) {
        shellLoaded = true;
        return route.continue();
      }
      return down ? route.abort("connectionrefused") : route.continue();
    });
    await page.goto(pathUrl("/"), { waitUntil: "domcontentloaded" });
    await page.locator(WAITING).waitFor({ state: "visible", timeout: 30_000 });
    r.ok("B: waiting while nothing answers", true);
    await page.waitForTimeout(3_000);
    down = false;
    r.ok(
      "B: once the server answers, the app boots by itself",
      await booted(page),
    );
    r.eq("B: nothing reported", reports(), 0);
    await page.context().close();
  }

  // ── C. a chunk the server says is gone ───────────────────────────────────
  {
    const { page } = await h.session({ label: "missing", capture: false });
    let gone: string | null = null;
    await page.route(ARTIFACTS, (route) => {
      const url = route.request().url();
      // The entry: a file of the static closure, always fetched.
      if (gone === null && route.request().resourceType() === "script")
        gone = url;
      return url === gone
        ? route.fulfill({ status: 404, body: "not found" })
        : route.continue();
    });
    await page.goto(pathUrl("/"), { waitUntil: "domcontentloaded" });
    await page.locator(FAILURE).waitFor({ state: "visible", timeout: 30_000 });
    const text = await page.locator(FAILURE).innerText();
    r.ok(
      "C: says files are missing, names the file, advises a rebuild (local checkout)",
      text.includes("missing on the server") &&
        gone !== null &&
        text.includes(gone) &&
        text.includes("./equin build"),
      text,
    );
    await snap(page, out, "c-missing");
    await page.context().close();
  }

  await r.finish();
});
