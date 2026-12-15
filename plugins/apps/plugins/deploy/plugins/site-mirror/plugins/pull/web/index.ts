import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { MirrorFreshness } from "./components/mirror-freshness";
export { useMirrorCopy, type MirrorCopy } from "./internal/use-mirror-copy";

export default {
  description:
    "MirrorFreshness({ deploymentId, setId, subject }): how fresh this computer's copy of a deployed site's mirrored set is — Synced N ago with Sync now, Copying… / Reconciling… while a pass runs, a failed pull in host-query's failure vocabulary (a site whose release predates the set: redeploy it) above the still-readable older data — asking for a pull on open when the copy is a few minutes old or missing. useMirrorCopy(deploymentId, setId): whether a whole copy is in place, and if not whether one is coming (a pull asked for) — so a reader draws a loader only while a copy is coming, never for a first copy whose pull failed.",
  contributions: [],
} satisfies PluginDefinition;
