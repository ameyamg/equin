import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import type { RegisteredProjectView } from "@plugins/apps/plugins/projects/plugins/shell/web";

const manifestIcon = symbol("data-object");

/**
 * What the repository declares to equin (`.equin/project.json`): the app
 * block's export folder and build command, or why there is none — a
 * missing or broken manifest is said here, never hidden.
 */
export function OverviewSection({
  project,
}: {
  project: RegisteredProjectView;
}) {
  const { manifest } = project;
  return (
    <Part.Card
      title="Manifest"
      icon={<Icon icon={manifestIcon} />}
      hint=".equin/project.json"
    >
      <Stack gap="2xs">
        {manifest.kind === "missing" && (
          <Text tone="muted">
            The repository has no .equin/project.json: its app wears the default
            name and icon, and has nothing to play.
          </Text>
        )}
        {manifest.kind === "no-app" && (
          <Text tone="muted">
            The manifest declares no "app": nothing to play.
          </Text>
        )}
        {manifest.kind === "invalid" && (
          <Text tone="destructive">{manifest.reason}</Text>
        )}
        {manifest.kind === "app" && (
          <>
            <Text>Web export: {manifest.app.dir}</Text>
            {manifest.app.build !== undefined && (
              <Text>Built by its “{manifest.app.build}” command</Text>
            )}
          </>
        )}
        {project.unknownIcon !== undefined && (
          <Text tone="destructive">
            Icon “{project.unknownIcon}” is not a Material Symbols name: the app
            wears the default icon.
          </Text>
        )}
      </Stack>
    </Part.Card>
  );
}
