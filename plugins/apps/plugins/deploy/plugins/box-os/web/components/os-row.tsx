import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { useCombinedResources } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import {
  RelativeTime,
  useNow,
} from "@plugins/primitives/plugins/relative-time/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import type {
  SetItemProps,
  SetRows,
} from "@plugins/shell/plugins/health-report/web";
import { servers } from "@plugins/apps/plugins/deploy/plugins/servers/web";
import {
  boxOsRows,
  checkBoxOs,
  oldestSecuritySeen,
  type BoxOsFacts,
  type BoxOsRow,
  type BoxOsScope,
} from "../../core";
import { boxOsStatus } from "../internal/status";
import { Maintenance } from "./maintenance";

const refreshIcon = symbol("refresh");

/**
 * The row set's one read: every registered server, each with its last OS
 * probe — both read whole (a handful of servers), gated together so a row
 * never draws from half a snapshot.
 */
export function useBoxOsRows(): SetRows {
  const loaded = useCombinedResources({
    servers: useLive(servers),
    os: useLive(boxOsRows),
  });
  // Re-derives the time-based states (a probe going stale) as time passes.
  const now = useNow(60_000);
  switch (loaded.status) {
    case "loading":
      return { kind: "pending" };
    case "error":
      return { kind: "error", summary: loaded.error.message };
    case "ready": {
      const byServer = new Map(loaded.data.os.map((r) => [r.serverId, r]));
      return {
        kind: "ready",
        rows: loaded.data.servers.map((s) => ({
          key: s.id,
          title: `${s.name} · OS`,
          status: boxOsStatus(byServer.get(s.id), now),
        })),
      };
    }
  }
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Line className="gap-sm">
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Fill />
      <Text variant="caption" className="tabular-nums">
        {children}
      </Text>
    </Line>
  );
}

function Facts({
  row,
  facts,
  scope,
}: {
  row: BoxOsRow;
  facts: BoxOsFacts;
  scope: BoxOsScope;
}) {
  const fmt = useDateFormatter();
  const day = (ms: number) => fmt.date(ms);
  const { reboot, updates, caddy, support, rebootWindow, lastInstall } = facts;
  const oldestSeen = oldestSecuritySeen(facts, {
    securitySeen: row.securitySeen,
    caddySince: null,
  });
  return (
    <Stack gap="xs">
      <Fact label="System">
        {facts.os.prettyName} · kernel {facts.kernel}
      </Fact>
      <Fact label="Booted">{day(facts.bootedAt)}</Fact>
      <Fact label="Reboot">
        {reboot === null
          ? "Not needed"
          : `Pending since ${day(reboot.since ?? reboot.lastAskedAt)}${reboot.since === null ? " or earlier" : ""} · ${reboot.packageCount} package${reboot.packageCount === 1 ? "" : "s"}`}
      </Fact>
      <Fact label="Reboot window">
        {rebootWindow.kind === "not-read"
          ? "Not read yet"
          : rebootWindow.kind === "absent"
            ? scope === "hosts-site"
              ? "Not installed (a deploy installs it)"
              : "None (no site: no deploy keeps one)"
            : !rebootWindow.scheduled || rebootWindow.nextAt === null
              ? "Installed, not scheduled"
              : `Next ${day(rebootWindow.nextAt)}${rebootWindow.lastRanAt === null ? "" : ` · last fired ${day(rebootWindow.lastRanAt)}`}`}
      </Fact>
      <Fact label="Updates">
        {updates.kind === "unreadable"
          ? `Unreadable: ${updates.detail}`
          : `${updates.securityCount} security · ${updates.otherCount} other`}
      </Fact>
      {updates.kind === "read" && updates.securityCount > 0 ? (
        <Text variant="caption" tone="muted">
          {updates.security.slice(0, 12).join(", ")}
          {updates.securityCount > 12 ? ", …" : ""}
          {oldestSeen !== null ? ` — oldest seen ${day(oldestSeen)}` : ""}
        </Text>
      ) : null}
      <Fact label="Last installed">
        {lastInstall.kind === "not-read"
          ? "Not read yet"
          : lastInstall.kind === "none"
            ? "Nothing this month"
            : `${day(lastInstall.at)} · ${lastInstall.packageCount} package${lastInstall.packageCount === 1 ? "" : "s"}`}
      </Fact>
      {lastInstall.kind === "read" ? (
        <Text variant="caption" tone="muted">
          {lastInstall.packages.slice(0, 12).join(", ")}
          {lastInstall.packageCount > 12 ? ", …" : ""}
        </Text>
      ) : null}
      <Fact label="Package lists">
        {facts.listsUpdatedAt === null ? (
          "Never refreshed"
        ) : (
          <>
            Refreshed <RelativeTime date={new Date(facts.listsUpdatedAt)} />
          </>
        )}
      </Fact>
      <Fact label="Caddy">
        {caddy.kind === "not-installed"
          ? "Not installed"
          : caddy.installed === caddy.candidate
            ? `${caddy.installed}, current`
            : `${caddy.installed} · ${caddy.candidate} available`}
      </Fact>
      <Fact label="Standard support">
        {support.kind === "known"
          ? `${support.release} until ${support.endsOn}`
          : `Unknown (${support.reason === "no-table" ? "no distro-info table on the box" : support.reason === "release-not-listed" ? "the box's table does not list this release" : "the table gives no date"})`}
      </Fact>
    </Stack>
  );
}

/** One server's OS facts, as the last probe read them, Check now, and Maintain now. */
export function BoxOsDetail({ rowKey }: SetItemProps) {
  const os = useLive(boxOsRows, { id: rowKey });
  const server = useLive(servers, { id: rowKey });
  const check = useEndpointMutation(checkBoxOs);
  const facts =
    os.status === "ready" && os.found && os.row.read.kind === "read"
      ? os.row.read.facts
      : null;
  return (
    <Stack gap="sm">
      {os.status === "loading" ? (
        <Loading />
      ) : os.status === "error" ? (
        <Text variant="caption" tone="muted">
          {os.error.message}
        </Text>
      ) : !os.found ? (
        <Text variant="caption" tone="muted">
          Not checked yet: main checks every server every six hours.
        </Text>
      ) : os.row.read.kind === "unreadable" ? (
        <Text variant="caption" tone="muted">
          {os.row.read.message}
        </Text>
      ) : (
        <Facts
          row={os.row}
          facts={os.row.read.facts}
          scope={os.row.read.scope}
        />
      )}
      <Line className="gap-sm">
        <Text variant="caption" tone="faint">
          {os.status === "ready" && os.found ? (
            <>
              Checked <RelativeTime date={os.row.checkedAt} />, read-only as
              equin-inspect
            </>
          ) : null}
        </Text>
        <Fill />
        <Button
          variant="outline"
          onClick={() => check.mutateAsync({ params: { id: rowKey } })}
        >
          <Icon icon={refreshIcon} />
          Check now
        </Button>
      </Line>
      {server.status === "ready" && server.found ? (
        <Maintenance
          serverId={rowKey}
          serverName={server.row.name}
          mayReboot={
            facts === null ||
            facts.reboot !== null ||
            facts.updates.kind === "unreadable" ||
            facts.updates.securityCount + facts.updates.otherCount > 0
          }
        />
      ) : null}
    </Stack>
  );
}
