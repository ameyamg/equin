import type { ReactElement } from "react";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { linkProps } from "@plugins/primitives/plugins/link-gesture/web";
import { supervisorRolePane } from "../panes";
import { SupervisorRoleBadge } from "./role-badge";

/**
 * A role named by id as its pill (`SupervisorRoleBadge`), opening the role's
 * pane in the agent manager — from any app.
 */
export function SupervisorRoleLink({
  roleId,
}: {
  roleId: string;
}): ReactElement {
  const openPane = useOpenPane();
  return (
    <Button
      variant="link"
      {...linkProps(
        openPane.to(supervisorRolePane, { roleId }, { mode: "push" }),
      )}
    >
      <SupervisorRoleBadge roleId={roleId} />
    </Button>
  );
}
