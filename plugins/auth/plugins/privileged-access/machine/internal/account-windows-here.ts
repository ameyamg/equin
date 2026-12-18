import { callEndpoint } from "@plugins/infra/plugins/endpoints/server";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import {
  EndpointError,
  isLostInTransit,
} from "@plugins/infra/plugins/endpoints/core";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { servedGatewayPort } from "@plugins/infra/plugins/launcher/plugins/gateway-port/core";
import {
  MAIN_COMPOSITION_ID,
  MAIN_WORKTREE_NAME,
  namespaceFor,
  namespaceUrl,
} from "@plugins/infra/plugins/namespace/core";
import {
  isMain,
  runtimeNamespace,
} from "@plugins/infra/plugins/runtime-identity/core";
import { serveValue } from "@plugins/network/plugins/live/machine";
import {
  accountWindowsChanged,
  accountWindowsHere,
  checkoutOfNamespace,
  readAccountWindows,
  type AccountWindows,
} from "../../core";

/**
 * Main's last answer for this checkout, held until main says it changed.
 * Main is the authority and announces every open, close, expiry and write of
 * this checkout's windows (`accountWindowsChanged`). A window past its end is
 * dropped from the held answer on the next load even before main's expiry job
 * announces it. Without the hold every subscribe asked main again: each
 * page an agent's e2e loop loaded was one GET on main, ~1,000–1,300 an hour
 * on 2026-12-18 from four checkouts (report-1797382200-pl00je).
 *
 * An announcement main could not deliver while this backend ran (a proxy
 * error, main dying between its commit and its announce) leaves the held
 * answer behind until the next change of this checkout's windows; every live
 * write is such a change (central asks main, which announces it).
 *
 * `generation` counts announcements: a read that started before one is
 * answered but not held, since main may have answered before the change.
 * Only the checkout's main-composition backend is told (announce.ts), so
 * only it holds: another composition of the checkout asks on every load.
 */
let held: AccountWindows | null = null;
let generation = 0;

/**
 * What this backend's banner shows: main's answer for this checkout (none on
 * main itself). Main not running (restarting, 502–504) or older than this
 * route (404) is answered "none", and that is the truth, not a guess: central
 * asks the same main before every live write and refuses it when main cannot
 * say yes, so no write can go live while main cannot answer. That answer is
 * not main's, so it is never held: the next load asks main again.
 */
async function loadHere(): Promise<AccountWindows> {
  if (isMain()) return { windows: [] };
  if (held !== null) {
    const now = wallNow("expiry");
    return {
      windows: held.windows.filter((w) => Date.parse(w.expiresAt) > now),
    };
  }
  const readAt = generation;
  const namespace = runtimeNamespace();
  const checkout = checkoutOfNamespace(namespace);
  let answer: AccountWindows;
  try {
    answer = await callEndpoint(
      readAccountWindows,
      { checkout },
      { origin: namespaceUrl(MAIN_WORKTREE_NAME, "", servedGatewayPort()) },
    );
  } catch (err) {
    if (isLostInTransit(err)) return { windows: [] };
    if (
      err instanceof EndpointError &&
      [404, 502, 503, 504].includes(err.status)
    )
      return { windows: [] };
    throw err;
  }
  const toldByMain =
    namespace ===
    namespaceFor(MAIN_COMPOSITION_ID, { kind: "worktree", name: checkout });
  if (toldByMain && readAt === generation) held = answer;
  return answer;
}

/**
 * The banner's value: read from main once, pushed again whenever main
 * announces a change of this checkout's windows (opened, closed, a write).
 * Desktop-only: a host with no computer answers it unavailable.
 */
export const accountWindowsHereServed = serveValue(accountWindowsHere, {
  source: "external",
  changes: "notified",
  loader: loadHere,
});

export const handleAccountWindowsChanged = implementMachine(
  accountWindowsChanged,
  async () => {
    generation++;
    held = null;
    accountWindowsHereServed.notify();
  },
);
