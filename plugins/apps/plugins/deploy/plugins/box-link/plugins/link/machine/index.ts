import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { boxLinkRetryEndpoint } from "../core";
import { boxLinksServed, siteHealthServed } from "./internal/served";
import { boxLinkSocketWatcher, boxLinkTunnelDaemon } from "./internal/tunnel";
import { handleBoxLinkRetry } from "./internal/retry";
import { startBoxLinks, stopBoxLinks } from "./internal/link-manager";
import { publicPathProbeJob } from "./internal/public-probe";
import { deployedSites } from "./internal/sites-service";
import { ExternalService } from "@plugins/integrations/plugins/billing/server";

export default {
  description:
    "The permanent link from this computer to each deployed site's box. Real boxes are linked from main only — one SSH tunnel per server (a deploy.box-link.tunnel daemon, respawned forever 2 s → 2 min, ready once its forwards' sockets appear, stopped on a refusal no respawn can fix), one forward per deployment — and a demo's stand-in boxes from every namespace, read in-process (the stand-in's box is this instance: never a connection to its own gateway, which would hold the backend awake). One stream client per deployment reads the box's host-only NDJSON stream (45 s watchdog, bounded reconnect backoff) into the pure reducer (connecting / live / reconnecting with its cause and a 2 min grace / down / unreachable / refused / outdated), served from memory as deploy.box-links and persisted on a state change only. Probes each real site's public URL through Cloudflare once a minute (the deploy.box-link.public-probe job, main only: GET https://<hostname>/api/health — edge 52x / proxy 502-504 via Caddy / another status / no answer), keeps the public path's record (ok, or failing with its counted misses) and files a site-public-path report after three counted misses running. Folds each deployment's link, newest deploy run, running commit and public path into the one deploy.site-health value. A wake respawns every tunnel and reconnects every stream; POST /api/box-link/:deploymentId/retry does it for one link. What it links follows the targets NOTIFY.",
  contributions: [
    ExternalService(deployedSites),
    ...boxLinksServed.declare,
    ...siteHealthServed.declare,
  ],
  register: [boxLinkTunnelDaemon, boxLinkSocketWatcher, publicPathProbeJob],
  httpRoutes: {
    [boxLinkRetryEndpoint.route]: handleBoxLinkRetry,
  },
  onReady: startBoxLinks,
  onShutdown: stopBoxLinks,
} satisfies MachinePluginDefinition;
