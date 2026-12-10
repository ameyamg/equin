import {
  useFetchEndpoint,
  useMachineAvailability,
} from "@plugins/infra/plugins/endpoints/web";
import {
  DataViewSlots,
  type ItemActionProps,
} from "@plugins/primitives/plugins/data-view/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import type { RunRow } from "@plugins/runs/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { projectRunArm, runProjectCommandEndpoint } from "../../core";

const runIcon = symbol("replay");

/**
 * A person's Run, on every project run in every list of runs: the same
 * command again on the project's main (its own checkout), whichever checkout
 * the row ran in — an attempt's may be gone, and main is what a failure
 * report is about. The new run appears in the list live.
 */
function RunOnMain({ row }: ItemActionProps<unknown>) {
  const fetchEndpoint = useFetchEndpoint();
  const available = useMachineAvailability(runProjectCommandEndpoint).available;
  const own = projectRunArm.read(row as RunRow);
  if (own === null || !available) return null;
  return (
    <IconButton
      icon={runIcon}
      label="Run on main"
      tooltip={`Run ${own.command} again on ${own.projectId}'s main`}
      onClick={() =>
        fetchEndpoint(
          runProjectCommandEndpoint,
          { project: own.projectId, command: own.command },
          {},
        )
      }
    />
  );
}

export const runOnMainAction = DataViewSlots.CollectionItemAction({
  id: "runs:run-on-main:project",
  owner: projectRunArm,
  component: RunOnMain,
});
