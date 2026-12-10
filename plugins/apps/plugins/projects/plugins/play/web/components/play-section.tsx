import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { useContentUrl } from "@plugins/primitives/plugins/embed/plugins/frame/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import type { RegisteredProjectView } from "@plugins/apps/plugins/projects/plugins/shell/web";
import { projectPlayDocument } from "../../core";

const playIcon = symbol("play-arrow");
const exportIcon = symbol("web");

/**
 * Play: the project's web export, opened top-level in a new browser tab on
 * the content host (its own origin, cross-origin isolated — a threaded
 * export needs SharedArrayBuffer, which a frame inside the app could not
 * give it). Shown only for a project whose manifest declares an `app`.
 */
export function PlaySection({ project }: { project: RegisteredProjectView }) {
  const url = useContentUrl(projectPlayDocument(project.id));
  const play = project.play;
  if (play.kind === "no-app") return null;
  const action =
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
          : `${play.dir}/index.html is not built yet`
      }
      actions={action}
    />
  );
}
