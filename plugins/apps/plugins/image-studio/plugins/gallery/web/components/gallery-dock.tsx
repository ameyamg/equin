import type { ReactNode } from "react";
import {
  Button,
  cn,
  SURFACE_LEVELS,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Theme } from "@plugins/primitives/plugins/css/plugins/theme-boundary/web";
import { subThemeScope } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { ResourceErrorInline } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { accountPane } from "@plugins/auth/web";
import {
  useModelAccess,
  type ModelAccess,
} from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import { studioComposerTheme } from "../internal/composer-theme";
import { PromptBar } from "./prompt-bar";

/**
 * The gallery's foot: what the Studio can make from here. The one reader of
 * the generation read in the gallery pane — the images themselves never wait
 * on it. Loading: a pending pill. Connected, or a host that cannot generate
 * (the website's demo): the prompt bar — disabled there, its field saying
 * why, as the conversation composer does. Nothing connected: a pill linking
 * each provider's Accounts row.
 */
export function GalleryDock(): ReactNode {
  const read = useModelAccess();
  switch (read.status) {
    case "loading":
      return (
        <DockPill>
          <Loading variant="spinner" />
        </DockPill>
      );
    case "error":
      return (
        <DockPill>
          <ResourceErrorInline
            variant="inline"
            subject="the image models"
            error={read.error}
            refetch={read.refetch}
          />
        </DockPill>
      );
    case "ready":
      return read.data.anyConnected || !read.data.generation.available ? (
        <PromptBar access={read.data} />
      ) : (
        <ConnectPill access={read.data} />
      );
  }
}

/** Nothing connected: one Connect button per account-backed provider of the catalog, each to its Accounts row. */
function ConnectPill({ access }: { access: ModelAccess }): ReactNode {
  const openPane = useOpenPane();
  const accounts = access.providers.flatMap((p) =>
    p.entry.authProviderId === null
      ? []
      : [
          {
            id: p.entry.id,
            label: p.entry.label,
            accountId: p.entry.authProviderId,
          },
        ],
  );
  return (
    <DockPill>
      <Cluster justify="center" align="center">
        <Text variant="body" tone="muted">
          {accounts.length === 0
            ? "This build offers no image provider."
            : "Connect an image model to make new images."}
        </Text>
        {accounts.map((a) => (
          <Button
            key={a.id}
            {...openPane.link(
              accountPane,
              { accountId: a.accountId },
              { mode: "root" },
            )}
          >
            Connect {a.label}
          </Button>
        ))}
      </Cluster>
    </DockPill>
  );
}

/** A pill in the prompt bar's place and glass (`studioComposerTheme`), holding a line instead of the composer. */
function DockPill({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="studio-dock">
      <Theme
        name={subThemeScope(studioComposerTheme)}
        surface="none"
        className={cn(SURFACE_LEVELS.float, "studio-composer studio-dock-pill")}
      >
        {children}
      </Theme>
    </div>
  );
}
