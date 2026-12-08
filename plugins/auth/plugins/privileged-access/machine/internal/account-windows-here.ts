import { callEndpoint } from "@plugins/infra/plugins/endpoints/server";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import {
  EndpointError,
  isLostInTransit,
} from "@plugins/infra/plugins/endpoints/core";
import { servedGatewayPort } from "@plugins/infra/plugins/launcher/plugins/gateway-port/core";
import {
  MAIN_WORKTREE_NAME,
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
 * What this backend's banner shows: main's answer for this checkout (none on
 * main itself). Main not running (restarting, 502–504) or older than this
 * route (404) is answered "none", and that is the truth, not a guess: central
 * asks the same main before every live write and refuses it when main cannot
 * say yes, so no write can go live while main cannot answer. Main announces
 * its windows again once it can (every open, close and write pings here).
 */
async function loadHere(): Promise<AccountWindows> {
  if (isMain()) return { windows: [] };
  try {
    return await callEndpoint(
      readAccountWindows,
      { checkout: checkoutOfNamespace(runtimeNamespace()) },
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
}

/**
 * The banner's value: read from main on each load, pushed again whenever
 * main announces a change of this checkout's windows (opened, closed, a write).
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
    accountWindowsHereServed.notify();
  },
);
