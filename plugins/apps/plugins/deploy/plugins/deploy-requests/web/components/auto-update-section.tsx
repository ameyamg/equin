import type { ReactNode } from "react";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { ResourceErrorInline } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Switch } from "@plugins/primitives/plugins/css/plugins/switch/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import {
  DEFAULT_AUTO_UPDATE_HOUR,
  autoUpdates,
  setAutoUpdate,
  type AutoUpdateRow,
} from "../../core";

const HOURS = Array.from({ length: 24 }, (_, h) => h);

function hourLabel(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

/** The zone this browser's clock reads in — what a new window is set in. */
function browserZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * **Auto-update** — once a day, at the hour set here, a site behind main is
 * deployed (the same update the Deploy button runs, queued with any agent's
 * request). Off until turned on.
 */
export function AutoUpdateSection({
  deploymentId,
}: {
  deploymentId: string;
}): ReactNode {
  const row = useLive(autoUpdates, { id: deploymentId });
  if (row.status === "loading") return <Loading variant="rows" count={2} />;
  if (row.status === "error") {
    return (
      <ResourceErrorInline
        variant="block"
        subject="this site's auto-update window"
        error={row.error}
        refetch={row.refetch}
      />
    );
  }
  return (
    <AutoUpdateForm
      deploymentId={deploymentId}
      current={row.found ? row.row : null}
    />
  );
}

function AutoUpdateForm({
  deploymentId,
  current,
}: {
  deploymentId: string;
  current: AutoUpdateRow | null;
}): ReactNode {
  const save = useEndpointMutation(setAutoUpdate);
  const here = browserZone();
  const window = {
    enabled: current?.enabled ?? false,
    hour: current?.hour ?? DEFAULT_AUTO_UPDATE_HOUR,
    zone: current?.zone ?? here,
  };
  const put = (patch: Partial<typeof window>) =>
    save.mutateAsync({
      params: { id: deploymentId },
      body: { ...window, ...patch },
    });

  return (
    <Stack gap="sm">
      <Cluster gap="sm">
        <Switch
          checked={window.enabled}
          aria-label="Auto-update daily"
          onCheckedChange={(enabled) => {
            void put({ enabled });
          }}
        />
        <Text as="span">
          Deploy main once a day, when the site is behind it
        </Text>
      </Cluster>
      <Cluster gap="sm">
        <Text as="span" variant="label">
          At
        </Text>
        <Select
          items={HOURS.map((h) => ({ value: String(h), label: hourLabel(h) }))}
          value={String(window.hour)}
          onValueChange={(v: string | null) => {
            if (v !== null) void put({ hour: Number(v) });
          }}
        >
          <SelectTrigger aria-label="Hour">
            <SelectValue>
              {(v: string | null) => (v === null ? "" : hourLabel(Number(v)))}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {HOURS.map((h) => (
              <SelectItem key={h} value={String(h)}>
                {hourLabel(h)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Text as="span" tone="muted">
          {window.zone}
        </Text>
        {window.zone !== here && (
          <Button variant="ghost" onClick={() => put({ zone: here })}>
            Use {here}
          </Button>
        )}
      </Cluster>
      <Text as="p" variant="caption" tone="muted">
        Agents can also deploy main right away with{" "}
        <code>./equin deploy update &lt;composition&gt;</code> to check a fix
        live; requests arriving while a deploy runs share the next one.
      </Text>
    </Stack>
  );
}
