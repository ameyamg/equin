import { servedGatewayPort } from "@plugins/infra/plugins/launcher/plugins/gateway-port/core";
import { namespaceUrl } from "@plugins/infra/plugins/namespace/core";
import { runtimeNamespace } from "@plugins/infra/plugins/runtime-identity/core";

/**
 * The origin and relying-party id this backend's passkeys live on: its own
 * served address (`http://equin.localhost:<port>` on main). A statement or a
 * passkey made on any other address (a LAN name, `localhost`) is refused by
 * name, never verified against the wrong site.
 */
export function expectedSite(): { origin: string; rpId: string } {
  const origin = namespaceUrl(runtimeNamespace(), "", servedGatewayPort());
  return { origin, rpId: new URL(origin).hostname };
}
