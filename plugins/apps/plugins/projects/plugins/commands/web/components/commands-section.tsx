import { useMemo, type ReactElement } from "react";
import {
  DataView,
  defineDataView,
  defineItemActions,
  type FieldDef,
  type ItemActionProps,
} from "@plugins/primitives/plugins/data-view/web";
import {
  useFetchEndpoint,
  useMachineAvailability,
} from "@plugins/infra/plugins/endpoints/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { runProjectCommandEndpoint } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";
import type { ProjectCommandView } from "@plugins/apps/plugins/projects/plugins/family/core";
import type { RegisteredProjectView } from "@plugins/apps/plugins/projects/plugins/shell/web";

// Marker scraped by codegen (data-views.generated.ts). Must live in web/**.
const PROJECT_COMMANDS_VIEW = defineDataView("projects.commands");

const commandsIcon = symbol("terminal");
const runIcon = symbol("play-arrow");

/** One declared command, with the project it belongs to (what Run posts). */
export interface CommandRow extends ProjectCommandView {
  project: string;
}

/** A command row's actions: Run (on the project's main). */
export const CommandActions = defineItemActions<CommandRow>();

/**
 * Run: the command on the project's main, as a person's Run (interactive
 * lane; one already running there is joined). Its run shows under Runs.
 */
function RunAction({ row }: ItemActionProps<CommandRow>): ReactElement {
  const fetchEndpoint = useFetchEndpoint();
  const machine = useMachineAvailability(runProjectCommandEndpoint);
  return (
    <IconButton
      icon={runIcon}
      label="Run on main"
      disabled={!machine.available}
      tooltip={machine.available ? `Run ${row.name} on main` : machine.message}
      onClick={(e) => {
        e.stopPropagation();
        return fetchEndpoint(
          runProjectCommandEndpoint,
          { project: row.project, command: row.name },
          {},
        );
      }}
    />
  );
}

export const commandActions = [
  CommandActions({ id: "run", component: RunAction }),
];

/**
 * The commands the repository's manifest declares (`commands`), each with
 * its command line and bounds, and Run. Absent when the manifest cannot be
 * read — the Repository card says why.
 */
export function CommandsSection({
  project,
}: {
  project: RegisteredProjectView;
}): ReactElement | null {
  const { manifest } = project;
  const rows = useMemo<CommandRow[]>(
    () =>
      manifest.kind === "ok"
        ? manifest.commands.map((c) => ({ ...c, project: project.id }))
        : [],
    [manifest, project.id],
  );
  const fields = useMemo<FieldDef<CommandRow>[]>(
    () => [
      {
        id: "name",
        label: "Command",
        type: "text",
        primary: true,
        value: (c) => c.name,
        sortable: true,
      },
      {
        id: "line",
        label: "Runs",
        type: "text",
        value: (c) => c.line,
        cell: (c) => <Text variant="code">{c.line}</Text>,
        filterable: false,
      },
      {
        id: "bounds",
        label: "Bounds",
        type: "text",
        value: (c) => `${c.units} · ${c.timeoutMinutes}`,
        cell: (c) => (
          <Text variant="caption" tone="muted">
            {`${c.units} CPU unit${c.units === 1 ? "" : "s"} · ${c.timeoutMinutes} min`}
          </Text>
        ),
        filterable: false,
      },
    ],
    [],
  );
  if (manifest.kind !== "ok") return null;
  return (
    <Part.Card
      title="Commands"
      icon={<Icon icon={commandsIcon} />}
      hint=".equin/project.json"
      layout="fill"
    >
      <Part.Full>
        <DataView<CommandRow>
          rows={rows}
          fields={fields}
          rowKey={(c) => c.name}
          views={["list"]}
          storageKey={PROJECT_COMMANDS_VIEW}
          viewOptions={{ list: { actionsAtRest: true } }}
          itemActions={CommandActions}
          emptyState='The manifest declares no "commands".'
        />
      </Part.Full>
    </Part.Card>
  );
}
