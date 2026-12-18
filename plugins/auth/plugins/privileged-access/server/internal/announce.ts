import {
  EndpointError,
  isLostInTransit,
} from "@plugins/infra/plugins/endpoints/core";
import { callEndpoint } from "@plugins/infra/plugins/endpoints/server";
import { servedGatewayPort } from "@plugins/infra/plugins/launcher/plugins/gateway-port/core";
import {
  MAIN_COMPOSITION_ID,
  namespaceFor,
  namespaceUrl,
} from "@plugins/infra/plugins/namespace/core";
import { accountWindowsChanged } from "../../core";
import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import type { GrantRecord } from "./grants";

/**
 * Tell the checkout an account window is for that it opened, closed or wrote,
 * so its banner reads them again. Only the checkout's main-composition backend
 * is told; a composition served from the same checkout reads its windows when
 * a tab subscribes.
 *
 * A backend that is not running (its checkout is building, or gone) cannot be
 * told and needs not be: it boots holding nothing and reads main's answer when
 * it first serves the banner. A running backend holds main's last answer until
 * it is told (machine/internal/account-windows-here.ts), so a change must be
 * announced as soon as it is committed. Every other failure is thrown.
 */
export async function announceAccountWindow(grant: GrantRecord): Promise<void> {
  if (grant.kind !== "account.write" || grant.checkout === null) return;
  const ns = namespaceFor(MAIN_COMPOSITION_ID, {
    kind: "worktree",
    name: grant.checkout,
  });
  try {
    await callEndpoint(
      accountWindowsChanged,
      {},
      { origin: namespaceUrl(ns, "", servedGatewayPort()) },
    );
  } catch (err) {
    if (isLostInTransit(err)) return;
    // The gateway answers for a backend that is down (502–504) or a checkout
    // it does not serve (404), and a build older than this route 404s too.
    if (
      err instanceof EndpointError &&
      [404, 502, 503, 504].includes(err.status)
    )
      return;
    throw err;
  }
}

/** {@link announceAccountWindow} for each grant, without holding the caller: its failure is reported, never awaited. */
export function announceAccountWindows(grants: readonly GrantRecord[]): void {
  for (const grant of grants)
    void runTracked("privileged-access.announce-account-window", () =>
      announceAccountWindow(grant),
    );
}
