import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { useAppLinkProps } from "@plugins/apps-core/plugins/tabs/web";
import { debugApp } from "@plugins/apps/plugins/debug/plugins/shell/core";
import { navIcons } from "@plugins/ui/plugins/icons/core";
import { billingRoute } from "../panes";

/** The Billing row's trailing control: open Debug → Subscriptions & quotas. */
export function OpenBillingAction() {
  const inAppLinkProps = useAppLinkProps();
  return (
    <IconButton
      icon={navIcons.expand}
      label="Open subscriptions & quotas"
      {...inAppLinkProps(billingRoute.link(debugApp, {}))}
    />
  );
}
