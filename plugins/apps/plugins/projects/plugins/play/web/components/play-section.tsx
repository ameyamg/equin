import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import {
  useFetchEndpoint,
  useMachineAvailability,
} from "@plugins/infra/plugins/endpoints/web";
import { runProjectCommandEndpoint } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { useContentUrl } from "@plugins/primitives/plugins/embed/plugins/frame/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import type { RegisteredProjectView } from "@plugins/apps/plugins/projects/plugins/shell/web";
import { projectPlayDocument } from "@plugins/apps/plugins/projects/plugins/shell/core";

const playIcon = symbol("play-arrow");
const exportIcon = symbol("web");
const buildIcon = symbol("build");

/**
 * Play: the project's web export, opened top-level in a new browser tab on
 * the content host (its own origin, cross-origin isolated — a threaded
 * export needs SharedArrayBuffer, which a frame inside the app could not
 * give it). Shown only for a project whose manifest declares an `app`.
 * Build runs the command the `app` block names (`app.build`) on the
 * project's main through the project runner — granted and recorded, its run
 * listed under Runs; Play turns on once the export's `index.html` is there.
 */
export function PlaySection({ project }: { project: RegisteredProjectView }) {
  const url = useContentUrl(projectPlayDocument(project.id));
  const play = project.play;
  if (play.kind === "no-app") return null;
  const build =
    project.manifest.kind === "ok" ? project.manifest.app?.build : undefined;
  const playAction =
    url.kind !== "ready" ? (
      <Text tone="muted">{url.message}</Text>
    ) : play.kind === "ready" ? (
      <Button
        variant="default"
        render={<a href={url.url} target="_blank" rel="noopener" />}
      >
        <Icon icon={playIcon} />
        Play
      </Button>
    ) : (
      <Button
        variant="default"
        disabled
        tooltip={`${play.dir}/index.html is not built yet`}
      >
        <Icon icon={playIcon} />
        Play
      </Button>
    );
  return (
    <Part.Card
      title="Web export"
      icon={<Icon icon={exportIcon} />}
      hint={
        play.kind === "ready"
          ? `${play.dir} · opens in a new tab`
          : build !== undefined
            ? `${play.dir}/index.html is not built yet: Build makes it`
            : `${play.dir}/index.html is not built yet (the manifest's app names no build command)`
      }
      actions={
        <Stack direction="row" gap="xs">
          {build !== undefined && (
            <BuildButton project={project.id} command={build} />
          )}
          {playAction}
        </Stack>
      }
    />
  );
}

/**
 * Build: the app's build command on the project's main, as a person's Run
 * (interactive lane; one already running there is joined). The run shows
 * under Runs, live.
 */
function BuildButton({
  project,
  command,
}: {
  project: string;
  command: string;
}) {
  const fetchEndpoint = useFetchEndpoint();
  const machine = useMachineAvailability(runProjectCommandEndpoint);
  return (
    <Button
      variant="outline"
      disabled={!machine.available}
      tooltip={
        machine.available
          ? `Run its “${command}” command on main`
          : machine.message
      }
      onClick={() =>
        fetchEndpoint(runProjectCommandEndpoint, { project, command }, {})
      }
    >
      <Icon icon={buildIcon} />
      Build
    </Button>
  );
}
