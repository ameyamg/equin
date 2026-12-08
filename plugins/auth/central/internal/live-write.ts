import {
  checkoutOfNamespace,
  recordAccountWrite,
} from "@plugins/auth/plugins/privileged-access/core";
import {
  readEndpointResponse,
  sendEndpointRequest,
} from "@plugins/infra/plugins/endpoints/core";
import { servedGatewayPort } from "@plugins/infra/plugins/launcher/plugins/gateway-port/core";
import {
  isNamespace,
  MAIN_WORKTREE_NAME,
  namespaceUrl,
} from "@plugins/infra/plugins/namespace/core";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";

/**
 * The bound on asking main, a peer process that may be restarting (main
 * auto-builds): a checkout's write waits at most this long, then is refused.
 */
const ASK_MAIN_MS = 10_000;

export type LiveWriteVerdict =
  { kind: "allow"; grantId: string } | { kind: "refuse"; why: string };

/**
 * May `caller` (a checkout, never main) get the `providerId` account's own
 * token for the one write `what`? Main answers from the user's account
 * windows — and logs the write before it says yes. Fails closed: a caller
 * naming no namespace, or main not answering, is refused.
 */
export async function askLiveWrite(args: {
  caller: string | undefined;
  providerId: string;
  what: string;
}): Promise<LiveWriteVerdict> {
  if (args.caller === undefined || !isNamespace(args.caller))
    return {
      kind: "refuse",
      why: "a caller that names no checkout has no live-write window",
    };
  const checkout = checkoutOfNamespace(args.caller);
  const origin = namespaceUrl(MAIN_WORKTREE_NAME, "", servedGatewayPort());
  let answer;
  try {
    const res = await sendEndpointRequest(
      (path, init) => fetch(`${origin}${path}`, init),
      recordAccountWrite,
      {},
      {
        body: { checkout, providerId: args.providerId, what: args.what },
        signal: awakeTimeoutSignal(ASK_MAIN_MS),
      },
    );
    answer = await readEndpointResponse(recordAccountWrite, res);
  } catch (err) {
    return {
      kind: "refuse",
      why: `main, which holds the user's live-write windows, could not be asked (${err instanceof Error ? err.message : String(err)}), so the write is refused`,
    };
  }
  return answer.kind === "allow"
    ? { kind: "allow", grantId: answer.grantId }
    : { kind: "refuse", why: answer.message };
}
