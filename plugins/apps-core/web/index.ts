import { Apps } from "./slots";
import { AppFamilyFeed } from "./internal/app-families";
import {
  Core,
  type PluginDefinition,
} from "@plugins/framework/plugins/web-sdk/core";

export {
  Apps,
  type AppEntry,
  type AppFamilyContribution,
  type AppLaunch,
  type RailFramingContribution,
  type SurfaceContribution,
  type TabBarContribution,
  type OverlayContribution,
} from "./slots";
export { useActiveApp, usePathname } from "./internal/use-active-app";
export {
  familyFallbackFor,
  useAppFamilies,
  useApps,
  useFamilyMembersByHost,
  type ActiveApp,
  type RegisteredAppFamily,
} from "./internal/app-families";
export {
  isTabApp,
  matchAppForPath,
  resolveAppForPath,
  type ResolvedApp,
} from "./internal/resolve-app";
export { useAppListing, type AppListing } from "./internal/use-app-listing";
export { useListedApps } from "./internal/use-listed-apps";
export { homeApp, useHomeApp, type HomeApp } from "./internal/home-app";
export {
  routePrefixForMode,
  surfaceModeForPrefix,
  useInstallRoutePrefixes,
} from "./internal/surface-prefix";
export { useCurrentAppId } from "./use-current-app-id";
export { setFocusedApp, useFocusedAppId } from "./internal/focused-app-store";
export { appRailWidthVar } from "./internal/rail-width";
export type { Placement } from "../core";

export default {
  description:
    "App switcher rail. Wraps per-app shells; plugins contribute via Apps.App, and app families (Apps.AppFamily: a compiled host app whose members are data read at run time, each its own app) via Apps.AppFamily. useApps() is the one read of the app set (compiled apps plus every family's current members, kept by a Core.Root feed of apps-core.family-members and seeded from the boot snapshot, so readers need no live stack); the raw Apps.App read stays inside apps-core.",
  loadBearing: true,
  slots: Apps,
  contributions: [Core.Root({ component: AppFamilyFeed, scope: "page" })],
} satisfies PluginDefinition;
