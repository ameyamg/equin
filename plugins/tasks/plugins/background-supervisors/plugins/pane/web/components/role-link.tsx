import type { ReactElement } from "react";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { linkProps } from "@plugins/primitives/plugins/link-gesture/web";
import { backgroundSupervisorPane } from "../panes";
import { BackgroundSupervisorBadge } from "./role-badge";

/**
 * A background supervisor named by id as its pill (`BackgroundSupervisorBadge`), opening the role's
 * pane in the agent manager — from any app.
 */
export function BackgroundSupervisorLink({
  roleId,
}: {
  roleId: string;
}): ReactElement {
  const openPane = useOpenPane();
  return (
    <Button
      variant="link"
      {...linkProps(
        openPane.to(backgroundSupervisorPane, { roleId }, { mode: "push" }),
      )}
    >
      <BackgroundSupervisorBadge roleId={roleId} />
    </Button>
  );
}
