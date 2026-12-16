import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  Stack,
  selfClass,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { RunsDataView } from "@plugins/runs/web";
import { BACKUP_RUN_KIND } from "../../core";
import { runBackup } from "../../shared/endpoints";
import { ConfigGearButton } from "@plugins/config_v2/plugins/config-link/web";
import { backupConfig } from "../../shared/config";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";

const backupIcon = symbol("backup");

export interface BackupPanelProps {
  /**
   * The run whose detail pane is open, so the list highlights its row.
   *
   * A bare id, not the `{ kind, id }` pair `RunsDataView` wants: this panel is
   * pinned to the backups view and its host reads the id off the backup
   * run-detail pane's own route entry, so the kind is already known here and
   * asking the caller for it again would only be a way to get it wrong.
   */
  selectedRunId?: string;
}

export function BackupPanel({ selectedRunId }: BackupPanelProps) {
  const { mutate: triggerBackup, isPending } = useEndpointMutation(runBackup);
  return (
    // One block of the pane's page column (`layout="page"`): the pane part
    // pays the inset and says it through the edge protocol the DataView's bands read.
    <Stack gap="xl">
      <Stack gap="xs">
        <Stack direction="row" gap="md" align="center" justify="between">
          <Text as="h2" variant="heading">
            Backup
          </Text>
          <Stack
            direction="row"
            gap="md"
            align="center"
            className={rigidClass()}
          >
            <ConfigGearButton
              descriptor={backupConfig}
              label="Backup settings"
            />
          </Stack>
        </Stack>
        <Text as="p" variant="body" className="text-muted-foreground">
          Archives enabled sources and dispatches to all enabled storage
          targets.
        </Text>
      </Stack>

      {/* Held to its own width rather than stretched: a Stack aligns children
          `stretch`, which would make this a button as wide as the page
          column. `selfClass` is the child's own
          cross-axis override — a wrapper would become the flex item and take
          the alignment itself, leaving the button stretched inside it. */}
      <Button
        onClick={() => triggerBackup({})}
        loading={isPending}
        className={selfClass("start")}
      >
        <Icon icon={backupIcon} className="size-4" />
        Run Backup Now
      </Button>

      {/* The history is the shared runs surface, PINNED to its `backups` tab.
          Pinned, not defaulted: `defaultView` is only a fallback, so this panel
          would otherwise join the device-local selection the build surfaces
          share and start showing builds the moment someone clicked that tab over
          there. Pinning also drops the switcher, which is right — inside the
          Backup app this is one scoped list, not a tab strip over every ledger.

          The hand-rolled expand/collapse cards that used to live here are gone,
          and so is the disclosure row that replaced them: a run's detail is now
          a pane of its own, which is what lets the row be an ordinary
          field-driven line that obeys the Properties panel. A new backup
          arrives live, through the `runs` union window's backup arm, rather
          than through this panel re-fetching a list of its own. */}
      <RunsDataView
        pinnedView="backups"
        emptyState={<>No backups yet.</>}
        selectedRun={
          selectedRunId === undefined
            ? undefined
            : { kind: BACKUP_RUN_KIND, id: selectedRunId }
        }
      />
    </Stack>
  );
}
