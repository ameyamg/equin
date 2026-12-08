import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { useCombinedResources } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { useConfirmDialog } from "@plugins/primitives/plugins/overlay/plugins/imperative-dialog/plugins/confirm/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { RelativeTime } from "@plugins/primitives/plugins/relative-time/web";
import { LiveLogChannel } from "@plugins/primitives/plugins/log-channels/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  DEPLOY_LOG_CHANNEL,
  deployRuns,
  deployments,
  runDeployment,
  type DeployRun,
} from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { maintenanceView } from "../internal/maintenance";

const maintainIcon = symbol("upgrade");

/** The run's outcome in one line: running, or how and when it ended. */
function LastRun({ run }: { run: DeployRun }): ReactNode {
  if (run.status === "running") {
    return (
      <>
        Maintenance running · started{" "}
        <RelativeTime date={new Date(run.startedAt)} />
      </>
    );
  }
  const ended = new Date(run.finishedAt ?? run.startedAt);
  return (
    <>
      Last maintenance {run.status === "succeeded" ? "succeeded" : "failed"}{" "}
      <RelativeTime date={ended} />
    </>
  );
}

/**
 * Run the server's own maintenance now (`./equin deploy maintain`, the
 * `maintain` deploy run): apt's daily units, then the reboot window, closed by
 * the site's health gate. Confirmed first — it may reboot the server. While it
 * runs, the deploy channel's tail; once it ends, its outcome (a failure in the
 * CLI's own words). What it installed and whether it rebooted are the OS
 * facts above, re-read when the run ends.
 */
export function Maintenance({
  serverId,
  serverName,
  mayReboot,
}: {
  serverId: string;
  serverName: string;
  /** A reboot is pending or updates are waiting: say the site will go down. */
  mayReboot: boolean;
}) {
  const loaded = useCombinedResources({
    sites: useLive(deployments, { where: { serverId } }),
    runs: useLive(deployRuns),
  });
  const run = useEndpointMutation(runDeployment);
  const confirm = useConfirmDialog();
  const fmt = useDateFormatter();

  if (loaded.status === "loading") return <Loading />;
  if (loaded.status === "error") {
    return (
      <Text variant="caption" tone="muted">
        {loaded.error.message}
      </Text>
    );
  }
  const view = maintenanceView(serverId, loaded.data.sites, loaded.data.runs);
  const sites = loaded.data.sites
    .map((s) => s.hostnames[0] ?? s.compositionId)
    .join(", ");
  const running = view.last?.status === "running";

  return (
    <Stack gap="xs">
      <Line className="gap-sm">
        <Text variant="caption" tone="muted">
          {view.last !== null ? <LastRun run={view.last} /> : null}
        </Text>
        <Fill />
        <Button
          variant="outline"
          disabled={view.blocked !== null}
          tooltip={
            view.blocked ??
            "Refresh package lists, install updates and reboot if an update asks — what the box's timers do, now"
          }
          onClick={() => {
            const site = view.site;
            if (site === null) return;
            void confirm({
              title: `Maintain ${serverName} now?`,
              description: `Refreshes its package lists, installs every waiting update through unattended-upgrades, then runs its reboot window: if an update asks for a reboot, the server reboots and ${sites || "its sites"} ${mayReboot ? "will be" : "may be"} down for about 1–2 minutes. Ends once ${site.hostnames[0] ?? site.compositionId} serves again.`,
              confirmLabel: mayReboot ? "Maintain and reboot" : "Maintain",
              onConfirm: () =>
                run.mutateAsync({
                  params: { id: site.id },
                  body: { verb: "maintain" },
                }),
            });
          }}
        >
          <Icon icon={maintainIcon} />
          Maintain now
        </Button>
      </Line>
      {view.last?.status === "failed" && view.last.message !== null ? (
        <Text variant="caption" tone="destructive">
          {view.last.message}
        </Text>
      ) : null}
      {running ? (
        <LiveLogChannel
          fmt={fmt}
          channel={DEPLOY_LOG_CHANNEL}
          className="max-h-40"
          emptyState="Nothing on the deploy channel yet."
        />
      ) : null}
    </Stack>
  );
}
