import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { appFamilyMembersServed } from "./internal/app-families";

export {
  addressRoot,
  declaredAppPlugins,
  declaredApps,
} from "./internal/declared-apps";
export type { DeclaredAppOf } from "./internal/declared-apps";
export { Apps, knownApp, knownApps } from "./internal/app-families";
export type { AppFamilyEntry } from "./internal/app-families";

export default {
  description:
    "Every app the browser registers, readable on the server: declaredApps() — each Apps.App contribution of the plugins the backend's composition loads: whole AppRef (id, name, base path, icon, tile colour) and its launch kind (tab or surface mode), generated at build time from the web contributions; declaredAppPlugins() — the same, each with the web plugin that contributes it; addressRoot() — the home app's base path when the composition serves it at / (homeAtRoot), the prefix every address it hands out drops. App families (Apps.AppFamily: apps that are data — a compiled host app plus members read at run time, each { key, name, icon }, its id <family>.<key> and base path <host>/<key> derived): their members served live as apps-core.family-members (boot-critical), knownApps() — the declared apps plus every family's current members — and knownApp(id), which reads only the family the id belongs to.",
  contributions: [...appFamilyMembersServed.declare],
} satisfies ServerPluginDefinition;
