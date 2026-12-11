import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Apps } from "@plugins/apps-core/web";
import { Fields } from "@plugins/fields/web";
import { AppShell } from "@plugins/primitives/plugins/app-shell/web";
import { Hints } from "@plugins/hints/web";
import { appIconIdentity, appLauncherAnchor, appLauncherHint } from "../core";
import { AppBrand } from "./components/app-brand";
import { FloatingAppLauncher } from "./components/floating-app-launcher";
import { installedAppPresentation } from "./internal/installed-app";
import { AppLauncherSlots } from "./slots";
import { PhoneActions } from "@plugins/apps-core/plugins/phone-actions/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { AppsSheet, LauncherFanEntries } from "./components/apps-sheet";
import { BackToApp, HomeLine } from "./components/launcher-lines";

export { AppLauncherSlots } from "./slots";

export { useAppManualOrder } from "./internal/app-order";

export {
  AppIconCell,
  appRow,
  appRowOverrides,
  type AppRow,
} from "./internal/installed-app";

export default {
  description:
    "The app brand every app shell draws (AppShell.Brand): the launcher — the current app's own mark — click for the composition's home app (the app gallery on main), hover or ArrowDown for a grid of every other installed app (switching exactly as the rail does) — plus, as the sidebar header, the current app's name linking to its own home. Where no app switcher frames the surface — solo (fullscreen), the desktop, or an AppEmbed, which draws no rail or tab bar — a surface that draws no brand (on the desktop, always) gets the launcher floating at the top-left of its box, revealed as the pointer nears that corner. The popover's head line (Back to <app>, when the user came from a launcher app or a surface mode) and foot line (All apps, hidden while Back already goes to the home app) are chrome regions (AppLauncherSlots.Head / Foot). On a phone neither the top-left launcher nor the floating one is drawn: the phone action button's Apps sheet (PhoneActions.Action 'apps') is the app grid there, headed by the regions' rows, and Back to <app> is its own entry in the ⋯ menu, nearest the button.",
  slots: AppLauncherSlots,
  contributions: [
    AppShell.Brand({ component: AppBrand }),
    // The popover's lines, as chrome regions (a phone draws them too).
    // Back to <app> is its own ⋯ entry on a phone, nearest the thumb.
    AppLauncherSlots.Head({ id: "back", component: BackToApp, phone: "fan" }),
    // A phone has the home app as a tile of the Apps grid (an own action of
    // the ⋯ already): no second line to it.
    AppLauncherSlots.Foot({
      id: "home",
      component: HomeLine,
      phone: "own-action",
    }),
    // The launcher's actions a phone puts in the ⋯ menu itself.
    PhoneActions.Action({
      id: "launcher",
      kind: "entries",
      component: LauncherFanEntries,
    }),
    Apps.Overlay({ id: "floating-launcher", component: FloatingAppLauncher }),
    PhoneActions.Action({
      id: "apps",
      label: "Apps",
      icon: symbol("apps"),
      component: AppsSheet,
      // It switches the apps of the tab set it is drawn in: an embed under
      // the page's button (the demo) offers its own ("Demo Apps").
      perTabSet: true,
      // "Switch apps" points at the ⋯ on a phone, where no launcher is drawn.
      anchors: [appLauncherAnchor],
    }),
    installedAppPresentation,
    Fields.Identity({ identity: appIconIdentity }),
    Hints.Hint({ hint: appLauncherHint }),
  ],
} satisfies PluginDefinition;
