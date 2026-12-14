import { afterOpen } from "@plugins/primitives/plugins/link-gesture/core";
import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";
import { useHomeApp } from "@plugins/apps-core/web";
import { useActivateApp } from "@plugins/apps-core/plugins/tabs/web";
import { PanelActionRow } from "@plugins/primitives/plugins/action-presentation/web";
import { useChromeDismiss } from "@plugins/primitives/plugins/action-presentation/plugins/chrome-region/web";
import { useActionForm } from "@plugins/primitives/plugins/action-presentation/plugins/action-form/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useReturnTarget } from "../internal/return-target";

const allAppsIcon = symbol("apps");
const backIcon = symbol("arrow-back");

/** Both lines offer a labelled row of themselves (a phone's sheet or ⋯ menu). */
const ROW_LADDER = { shrinksTo: ["row"] } as const;

/**
 * "Back to <app>" (`AppLauncherSlots.Head` `back`): the way back to where the
 * user came from (`useReturnTarget` — the launcher app the focused tab was
 * opened from, else the surface-mode app the surface left), read from the tab
 * set it is drawn in. Nothing while there is none. Picking it is that app's
 * `useActivateApp`, as its tile would be.
 */
export function BackToApp() {
  const returnTo = useReturnTarget();
  const activate = useActivateApp();
  const dismiss = useChromeDismiss();
  const form = useActionForm(ROW_LADDER);
  if (!returnTo) return null;
  const props = activationProps(afterOpen(activate(returnTo), dismiss));
  const label = `Back to ${returnTo.app.name}`;
  if (form === "row")
    return <PanelActionRow icon={backIcon} label={label} {...props} />;
  return (
    <Button variant="ghost" {...props}>
      <Icon icon={backIcon} />
      {label}
    </Button>
  );
}

/**
 * "All apps" (`AppLauncherSlots.Foot` `home`): the deployed composition's home
 * app (`useHomeApp` — on main, the app gallery), what a click on the launcher
 * itself opens. Nothing while "Back to <app>" already goes there (the home
 * app is where the user came from): two lines to one place.
 */
export function HomeLine() {
  const home = useHomeApp();
  const activate = useActivateApp();
  const returnTo = useReturnTarget();
  const dismiss = useChromeDismiss();
  const form = useActionForm(ROW_LADDER);
  if (home.kind !== "app") return null;
  const gallery = home.app;
  if (returnTo?.id === gallery.id) return null;
  // The home app's activation, as its tile's would be: on the desktop it opens
  // full screen like any other pick (`useActivateApp`).
  const props = activationProps(afterOpen(activate(gallery), dismiss));
  if (form === "row")
    return <PanelActionRow icon={allAppsIcon} label="All apps" {...props} />;
  return (
    <Button variant="ghost" {...props}>
      <Icon icon={allAppsIcon} />
      All apps
    </Button>
  );
}
