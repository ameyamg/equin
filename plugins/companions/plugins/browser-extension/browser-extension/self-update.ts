/**
 * The shell's self-update, decided by the shell alone.
 *
 * Chrome reads the popup's files from disk on every open, so the popup always
 * runs the build on disk; what can lag is the manifest and the service worker,
 * read only when the extension (re)loads. The popup sees that itself
 * (`runsThisBuild`), so it is the one place that decides to reload — never a
 * value read from elsewhere. A build that changed only the popup is not a
 * stale load: the extension build leaves the popup's files out
 * (`cli/internal/stamp-shell.ts`). (Until 2026-11-29 the page reloaded the extension
 * when the served digest differed from the popup's; on 2026-11-29 it did so
 * with the shell current on disk and in Chrome, closing the popup at open.)
 *
 * The reload closes the popup the person just opened, so the popup first asks
 * for it to be opened again (`reopen.ts`): the worker the reload starts opens
 * it. One click still shows one popup, on the new build.
 *
 * The reload ends what the worker holds (a recording, a tab in Mobile view):
 * while it holds any, the update waits and the worker applies it once it holds
 * nothing (`held-update.ts`). The saved recording's row is carried across.
 *
 * Asked once per (loaded manifest, build) pair: if reloading does not bring
 * the manifest on disk in (an extension loaded from another folder), asking
 * again would close the popup on every open.
 */
import { chrome, runsThisBuild, EXTENSION_BUILD } from "./chrome-api";
import { record } from "./popup-trace";
import { askReopen } from "./reopen";
import { STATE_KEY } from "./recorder-store";
import { carryAcrossReload, holdUpdate, readHolds } from "./held-update";

/** The last pair a reload was asked for, `<loaded manifest>→<build>`. */
const ATTEMPT_KEY = "equin.self-update.attempt";

/** Where this popup's build stands with the extension Chrome runs. */
export type SelfUpdate =
  | { kind: "current" }
  | { kind: "reloading" }
  /** Chrome runs an older build whose worker holds live work: the update
   *  waits for it to end. */
  | { kind: "held"; holds: string[] };

/** Reload the extension when Chrome runs an older manifest than this build's
 *  (it closes the popup; the reloaded worker opens it again, on the whole new
 *  shell) — unless the worker holds live work a reload would end. */
export async function updateIfStale(): Promise<SelfUpdate> {
  if (runsThisBuild()) return { kind: "current" };
  const holds = await readHolds();
  if (holds.length > 0) {
    await holdUpdate();
    record("reload-held", holds.join(", "));
    return { kind: "held", holds };
  }
  const loaded = chrome.runtime.getManifest().version_name ?? "(none)";
  const attempt = `${loaded}→${EXTENSION_BUILD}`;
  if (localStorage.getItem(ATTEMPT_KEY) === attempt) {
    record("reload-call", `skipped: already asked for ${attempt}`);
    return { kind: "current" };
  }
  localStorage.setItem(ATTEMPT_KEY, attempt);
  record(
    "reload-call",
    `stale manifest ${loaded.slice(0, 12)} → build ${EXTENSION_BUILD.slice(0, 12)}`,
  );
  // The reload whatever became of the requests: a popup left stale is worse
  // than one the person opens again (a failed request still surfaces, as the
  // trace's rejection).
  void Promise.all([
    askReopen(EXTENSION_BUILD),
    carryAcrossReload([STATE_KEY]),
  ]).finally(() => chrome.runtime.reload());
  return { kind: "reloading" };
}
