import { useLive } from "@plugins/network/plugins/live/web";
import { ResourceErrorInline } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { RelativeTime } from "@plugins/primitives/plugins/relative-time/web";
import { BackgroundSupervisorLink } from "@plugins/tasks/plugins/background-supervisors/plugins/pane/web";
import {
  backgroundSupervisors,
  roleWithWorkspace,
} from "@plugins/tasks/plugins/background-supervisors/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import type { RegisteredProjectView } from "@plugins/apps/plugins/projects/plugins/shell/web";

const repositoryIcon = symbol("folder-code");

/**
 * The repository at a glance: the tip of its `main`, the background supervisor
 * that works in it (the one its failures on main are sent to), and what its
 * manifest declares — a missing or broken manifest is said here, never
 * hidden.
 */
export function OverviewSection({
  project,
}: {
  project: RegisteredProjectView;
}) {
  return (
    <Part.Card title="Repository" icon={<Icon icon={repositoryIcon} />}>
      <Stack gap="2xs">
        <MainHead project={project} />
        <ProjectRole project={project.id} />
        <ManifestState project={project} />
      </Stack>
    </Part.Card>
  );
}

function MainHead({ project }: { project: RegisteredProjectView }) {
  const { main } = project;
  if (main.kind === "unreadable")
    return <Text tone="destructive">main cannot be read: {main.reason}</Text>;
  return (
    <Text>
      main at{" "}
      <Text as="span" variant="code">
        {main.sha.slice(0, 10)}
      </Text>{" "}
      {main.subject} · <RelativeTime date={new Date(main.committedAt)} />
    </Text>
  );
}

/**
 * The project's role: the background supervisor whose own workspace is
 * this repository — the same rule that routes its failure reports
 * (project-runs' `roleOfProject`).
 */
function ProjectRole({ project }: { project: string }) {
  const roles = useLive(backgroundSupervisors);
  if (roles.status === "loading")
    return <Loading variant="block" className="h-5 w-40" />;
  if (roles.status === "error")
    return (
      <ResourceErrorInline
        variant="inline"
        subject="the background supervisors"
        error={roles.error}
        refetch={roles.refetch}
      />
    );
  const role = roleWithWorkspace(
    roles.data,
    (ws) => ws.kind === "repo" && ws.project === project,
  );
  return role === null ? (
    <Text tone="muted">
      No background supervisor works in this repository: a command failing on
      its main stays in Reports.
    </Text>
  ) : (
    <Text>
      Supervised by <BackgroundSupervisorLink roleId={role.id} />
    </Text>
  );
}

function ManifestState({ project }: { project: RegisteredProjectView }) {
  const { manifest } = project;
  return (
    <>
      {manifest.kind === "missing" && (
        <Text tone="muted">
          The repository has no .equin/project.json: it declares no commands,
          and its app wears the default name and icon, with nothing to play.
        </Text>
      )}
      {manifest.kind === "invalid" && (
        <Text tone="destructive">.equin/project.json: {manifest.reason}</Text>
      )}
      {manifest.kind === "ok" && manifest.app === null && (
        <Text tone="muted">
          .equin/project.json declares no "app": nothing to play.
        </Text>
      )}
      {project.unknownIcon !== undefined && (
        <Text tone="destructive">
          Icon “{project.unknownIcon}” is not a Material Symbols name: the app
          wears the default icon.
        </Text>
      )}
    </>
  );
}
